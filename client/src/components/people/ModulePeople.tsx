'use client';

/**
 * A module's People page (Hall booking → People, Placement → People): everyone active in the module — its staff
 * (module on for them and something to do there) and its students (Placement: the active season's) — searched and
 * paged. `tabs` splits Students / Staff like Institution → People; without it, one list of everyone. Search is always
 * there; the filters (role, degree, department, designation, type, full / part time, ID) open from the Filters button —
 * each lists only what the other filters leave, with how many.
 *
 * What you can do here comes from the module's own People permissions (`hall.people.*`, `placement.people.*`), like
 * Institution → People: Create = add someone with a role that works in the module · Edit = edit, invite, password reset ·
 * Delete = take off the module (switched off for them; the account stays — people are deleted in Institution → People
 * only) · Approve = make active / inactive · Export = download. Each reaches only the people in the module: the shared
 * forms and dialogs run inside <PeopleVia>, so their calls carry `via=<module>`. Server: GET /people/module/:module.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Avatar, BulkBar, BulkButton, Button, Checkbox, Drawer, EmptyState, ErrorState, MultiSelect, SearchInput, SkeletonLines, Tabs, Toggle, useConfirm, useToast } from '@/components/ui';
import { SendNoticeDialog, useCanSendNotices } from './SendNotice';
import { PageBar } from '@/components/shell/PageBar';
import { ListPager, RowMenu, RowMenuButton, RowMenuSeparator } from '@/components/placement/ListControls';
import { SortButton, SortPair, useTableSort } from '@/components/placement/drives/workspace/shared';
import { AddPersonDrawer } from '@/app/(college)/people/AddPersonDrawer';
import { PersonInspector } from '@/app/(college)/people/PersonParts';
import { ExistingPicker, ModuleAccessDialog, useJoinSeason, type Candidate } from './ModuleAccess';
import styles from '@/app/(college)/people/people.module.css';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { STATUS_META, type PersonDetail, type PersonRow } from '@/lib/people';
import { PeopleVia, viaPath } from '@/lib/peopleVia';
import { useCan, useTerm } from '@/lib/session';

// The same rows (and table) as Institution → People.
type Row = PersonRow;
type Page = {
  items: Row[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
  counts: { students: number; staff: number; all: number };
  /** What this tab (and search) holds, with how many — the filters list these. `codes` are roll numbers / employee IDs. */
  facets: {
    roles: Array<{ key: string; name: string; count: number }>;
    kinds: Array<{ kind: string; count: number }>;
    degrees: Array<{ id: string; shortName: string; name: string; count: number }>;
    departments: Array<{ id: string; code: string; name: string; degreeId: string; count: number }>;
    codes: Array<{ code: string; name: string }>;
    designations: Array<{ value: string; count: number }>;
    employments: Array<{ value: string; count: number }>;
  };
};
type Group = 'all' | 'students' | 'staff';

const KIND: Record<string, string> = { STUDENT: 'Student', FACULTY: 'Teaching', STAFF: 'Non-teaching' };
const EMPLOYMENT: Record<string, string> = { FULL_TIME: 'Full time', PART_TIME: 'Part time' };
const PAGE_SIZES = [25, 50, 100];
// The People table's own easing (people.module.css reads it from its page wrapper).
const EASE = { '--ease-out': 'cubic-bezier(.2, .7, .2, 1)' } as CSSProperties;

export function ModulePeople({ module, moduleName, tabs, intro }: { module: 'hall' | 'placement' | 'lms'; moduleName: string; tabs?: boolean; intro: string }) {
  const t = useTerm();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const may = {
    create: can(`${module}.people.create`),
    edit: can(`${module}.people.edit`),
    delete: can(`${module}.people.delete`),
    approve: can(`${module}.people.approve`),
    export: can(`${module}.people.export`),
  };
  const [group, setGroup] = useState<Group>(tabs ? 'students' : 'all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const { sort, toggle: sortBy, ariaSort } = useTableSort({ key: 'name', dir: 'asc' });
  // Filters (each "any of"): role, type (Teaching / Non-teaching / Student), degree, department, designation, full /
  // part time, and roll number (students) or employee ID (staff). Shown when Filters is open.
  const [showFilters, setShowFilters] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [degreeIds, setDegreeIds] = useState<string[]>([]);
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [employments, setEmployments] = useState<string[]>([]);
  const [codes, setCodes] = useState<string[]>([]);
  const activeFilters = [roles, kinds, degreeIds, departmentIds, designations, employments, codes].filter((x) => x.length).length;
  const filtered = activeFilters > 0;
  const clear = () => (setRoles([]), setKinds([]), setDegreeIds([]), setDepartmentIds([]), setDesignations([]), setEmployments([]), setCodes([]));
  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [q, group, roles, kinds, degreeIds, departmentIds, designations, employments, codes, pageSize, sort.key, sort.dir]);
  // Another tab holds other people — the filters start again there.
  useEffect(clear, [group]);
  const query = {
    q: q || undefined,
    group: group === 'all' ? undefined : group,
    roles: roles.join(',') || undefined,
    kinds: kinds.join(',') || undefined,
    degreeIds: degreeIds.join(',') || undefined,
    departmentIds: departmentIds.join(',') || undefined,
    designations: designations.join(',') || undefined,
    employments: employments.join(',') || undefined,
    codes: codes.join(',') || undefined,
    page,
    pageSize,
    sort: sort.key,
    dir: sort.dir,
  };
  const list = useQuery({ queryKey: ['module-people', module, query], queryFn: () => api.get<Page>(`/people/module/${module}`, query), placeholderData: keepPreviousData });
  const d = list.data;
  const students = group === 'students';
  const rows = d?.items ?? [];
  const first = ((d?.page ?? page) - 1) * pageSize;

  // Row actions — each call carries the module (its People permissions, its people only).
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<PersonDetail | null>(null);
  // Add: someone already in the college — pick them, then their roles and what they can do here (students join the season instead).
  const [picking, setPicking] = useState(false);
  const [accessFor, setAccessFor] = useState<{ ids: string[]; names: string[]; roleIds?: string[] } | null>(null);
  const confirm = useConfirm();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['module-people'] });
    void qc.invalidateQueries({ queryKey: ['people'] });
  };
  const fail = (e: Error) => toast({ message: e.message, tone: 'error' });
  const setActive = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => api.post(viaPath(`/people/${v.id}/deactivate`, module), { reactivate: v.active }),
    onSuccess: (_r, v) => {
      toast({
        message: v.active ? 'Account reactivated' : 'Account deactivated — they’re signed out everywhere',
        undo: v.active ? undefined : () => setActive.mutateAsync({ id: v.id, active: true }).then(() => undefined),
      });
      refresh();
    },
    onError: fail,
  });
  const sendInvite = useMutation({
    mutationFn: (id: string) => api.post<{ status: string }>(viaPath(`/people/${id}/invite`, module)),
    onSuccess: (r) => {
      toast({ message: r.status === 'BOUNCED' ? 'The invite bounced — check the email address' : 'Invite sent', tone: r.status === 'BOUNCED' ? 'error' : undefined });
      refresh();
    },
    onError: fail,
  });
  const resetPw = useMutation({ mutationFn: (id: string) => api.post(viaPath(`/people/${id}/reset-password`, module)), onSuccess: () => toast({ message: 'Password reset link sent' }), onError: fail });
  const editPerson = async (id: string) => {
    try {
      setEditing(await api.get<PersonDetail>(`/people/${id}`, { via: module }));
    } catch (e) {
      fail(e as Error);
    }
  };
  // Remove from the module (Delete here): it's switched off for them — gone from this list and their menu, and they're
  // told. Their account stays: people are deleted in Institution → People only.
  const removeFrom = useMutation({
    mutationFn: (ids: string[]) => api.post<{ removed: number; skipped: Array<{ name: string; why: string }> }>(`/people/module/${module}/remove`, { userIds: ids }),
    onSuccess: (r) => {
      const skip = r.skipped[0];
      toast({ message: `${fmt.plural(r.removed, 'person', 'people')} taken off ${moduleName}${skip ? ` · ${r.skipped.length} skipped (${skip.name}: ${skip.why})` : ''}`, tone: !r.removed && skip ? 'error' : undefined });
      setSelected(new Set());
      refresh();
    },
    onError: fail,
  });
  const askRemove = async (ids: string[], names: string[]) => {
    const who = names.length === 1 ? names[0]! : fmt.plural(ids.length, 'person', 'people');
    const ok = await confirm({
      title: `Take ${who} off ${moduleName}?`,
      body: `${moduleName} closes for them and they leave this list — they’re told in their inbox. Their account stays (people are deleted in Institution → People). Add them again any time.`,
      action: 'Remove',
    });
    if (ok) removeFrom.mutate(ids);
  };
  // Export: the list as it's filtered now, as a spreadsheet (CSV).
  const exportHref = api.url('/people/export', { ...query, page: undefined, pageSize: undefined, via: module });

  // Ticking rows, for the bulk actions this person has: invite (Edit), active / inactive (Approve), remove from the module (Delete).
  const canSelect = may.edit || may.approve || may.delete;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // "Send notification" to the ticked people — inbox, email or both (staff only).
  const canSend = useCanSendNotices();
  const [sending, setSending] = useState(false);
  const ids = [...selected];
  useEffect(() => setSelected(new Set()), [group]);
  // Names of everyone seen, so the delete dialog can say who goes (selection spans pages).
  const known = useRef(new Map<string, { name: string; code: string | null }>());
  useEffect(() => {
    for (const r of rows) known.current.set(r.id, { name: r.name, code: r.code });
  }, [rows]);
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someOnPage = rows.some((r) => selected.has(r.id));
  const togglePage = (on: boolean) =>
    setSelected((cur) => {
      const n = new Set(cur);
      rows.forEach((r) => (on ? n.add(r.id) : n.delete(r.id)));
      return n;
    });
  const toggleRow = (id: string, on: boolean) =>
    setSelected((cur) => {
      const n = new Set(cur);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const bulkInvite = useMutation({
    mutationFn: (v: string[]) => api.post<{ queued: number; skipped: number }>(viaPath('/people/bulk/invite', module), { ids: v }),
    onSuccess: (r) => {
      toast({ message: `${fmt.plural(r.queued, 'invite')} on the way${r.skipped ? ` · ${r.skipped} skipped (active or inactive)` : ''}` });
      setSelected(new Set());
      refresh();
    },
    onError: fail,
  });
  const bulkActive = useMutation({
    mutationFn: (v: { ids: string[]; active: boolean }) => api.post<{ updated: number; skipped: number; ids: string[] }>(viaPath('/people/bulk/active', module), v),
    onSuccess: (r, v) => {
      toast({
        message: v.active ? `${fmt.plural(r.updated, 'person', 'people')} active again` : `${fmt.plural(r.updated, 'person', 'people')} made inactive — signed out everywhere${r.skipped ? ` · ${r.skipped} skipped` : ''}`,
        undo: v.active || !r.ids.length ? undefined : () => bulkActive.mutateAsync({ ids: r.ids, active: true }).then(() => undefined),
      });
      setSelected(new Set());
      refresh();
    },
    onError: fail,
  });
  const addLabel = students ? `Add ${t('label.student', { lower: true })}` : 'Add users';
  const joinSeason = useJoinSeason(module, () => setPicking(false));
  // Add → the people ticked are in at once, with the roles picked (none: View only).
  const addPeople = useMutation({
    mutationFn: (v: { people: Candidate[]; roleIds: string[] }) =>
      api.post<{ added: number; failed: Array<{ id: string; message: string }> }>(`/people/module/${module}/add`, { userIds: v.people.map((x) => x.id), roleIds: v.roleIds }),
    onSuccess: (r, v) => {
      if (r.added) toast({ message: r.added === 1 ? `${v.people[0]!.name} added to ${moduleName}` : `${fmt.int(r.added)} people added to ${moduleName}` });
      if (r.failed.length) toast({ message: `${r.failed.length} not added — ${r.failed[0]!.message}`, tone: 'error' });
      setPicking(false);
      refresh();
    },
    onError: fail,
  });
  const facets = d?.facets;
  const codeWord = students ? 'Roll number' : group === 'staff' ? 'Employee ID' : 'Roll no. / Employee ID';
  // Departments of the degrees picked (all, with none picked), under their degree.
  const deptGroups = (facets?.degrees ?? []).filter((g) => !degreeIds.length || degreeIds.includes(g.id));
  const deptOptions = (facets?.departments ?? [])
    .filter((x) => !degreeIds.length || degreeIds.includes(x.degreeId))
    .map((x) => ({ value: x.id, label: `${x.code} · ${x.name}`, count: x.count, group: x.degreeId }));

  return (
    <PeopleVia value={module}>
      <PageBar crumbs={[moduleName, 'People']} meta={d ? `${fmt.int(d.counts.all)} ${d.counts.all === 1 ? 'person' : 'people'}` : undefined} />
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-7 pb-16 pt-5 max-[900px]:px-4" style={EASE}>
        <header className="flex flex-wrap items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">People in {moduleName}</h1>
            <p className="text-13 text-ink-3">{intro}</p>
          </div>
          {(may.export || may.create) && (
            <div className="flex shrink-0 items-center gap-2">
              {may.export && (
                <a href={exportHref} download className="inline-flex h-9 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium text-ink hover:bg-hover">
                  Export
                </a>
              )}
              {may.create && (
                // People join from the college's own (People → Add staff adds them there).
                <Button variant="primary" icon="plus" onClick={() => setPicking(true)}>
                  {addLabel}
                </Button>
              )}
            </div>
          )}
        </header>
        {tabs && (
          <Tabs
            label="Students or staff"
            value={group}
            onChange={setGroup}
            items={[
              { value: 'students', label: 'Students', count: d ? fmt.int(d.counts.students) : undefined },
              { value: 'staff', label: 'Staff', count: d ? fmt.int(d.counts.staff) : undefined },
            ]}
          />
        )}
        {/* Search, and the Filters button — the filters open underneath it. */}
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput label={`Search people in ${moduleName}`} value={search} onChange={setSearch} placeholder={students ? 'Search name, roll no. or email' : 'Search name, ID or email'} className="w-full max-w-[420px]" />
          <button
            type="button"
            aria-expanded={showFilters}
            aria-controls="module-people-filters"
            onClick={() => setShowFilters((x) => !x)}
            className={cx(
              'inline-flex h-9 items-center gap-1.5 rounded-7 border px-3 text-13 font-medium transition-colors',
              showFilters || filtered ? 'border-accent bg-accent-row text-accent-ink' : 'border-control bg-white text-ink hover:bg-hover',
            )}
          >
            <Icon name="filter" size={14} />
            Filters
            {filtered && <span className="num rounded-full bg-accent px-1.5 text-115 font-semibold text-white">{activeFilters}</span>}
            <Icon name="chevDown" size={13} className={cx('transition-transform', showFilters && 'rotate-180')} />
          </button>
          {filtered && (
            <button type="button" onClick={clear} className="text-12 font-medium text-link hover:underline">
              Clear filters
            </button>
          )}
          {d && (
            <span className="ml-auto text-12 text-ink-3">
              {filtered || q ? `${fmt.int(d.total)} shown · ` : ''}
              {!tabs ? `${fmt.int(d.counts.staff)} staff · ${fmt.int(d.counts.students)} students` : `${fmt.int(students ? d.counts.students : d.counts.staff)} in all`}
            </span>
          )}
        </div>
        {showFilters && (
          // Each lists only what the other filters (and the search) leave, with how many.
          <div id="module-people-filters" className="grid grid-cols-4 items-end gap-3 rounded-12 border border-hairline bg-subtle/60 p-3 max-[1000px]:grid-cols-2 max-[640px]:grid-cols-1">
            {!students && (
              <FilterField label="Role">
                <MultiSelect
                  label="Role"
                  allLabel="All roles"
                  icon="tag"
                  searchable
                  options={(facets?.roles ?? []).map((r) => ({ value: r.key, label: r.name, count: r.count }))}
                  value={roles}
                  onChange={setRoles}
                  empty="No roles here"
                />
              </FilterField>
            )}
            <FilterField label="Degree">
              <MultiSelect
                label="Degree"
                allLabel="All degrees"
                icon="tree"
                options={(facets?.degrees ?? []).map((g) => ({ value: g.id, label: g.shortName, hint: g.name, count: g.count }))}
                value={degreeIds}
                // Departments of a degree no longer picked drop out.
                onChange={(v) => {
                  setDegreeIds(v);
                  if (v.length) setDepartmentIds((ids) => ids.filter((id) => v.includes(facets?.departments.find((x) => x.id === id)?.degreeId ?? '')));
                }}
                empty="No degrees here"
              />
            </FilterField>
            <FilterField label="Department">
              <MultiSelect
                label="Department"
                allLabel="All departments"
                icon="building"
                searchable
                options={deptOptions}
                groups={deptGroups.length > 1 ? deptGroups.map((g) => ({ key: g.id, label: g.shortName })) : undefined}
                value={departmentIds}
                onChange={setDepartmentIds}
                panelWidth={300}
                empty="No departments here"
              />
            </FilterField>
            {!students && (
              <FilterField label="Designation">
                <MultiSelect
                  label="Designation"
                  allLabel="All designations"
                  icon="tag"
                  searchable
                  options={(facets?.designations ?? []).map((x) => ({ value: x.value, label: x.value, count: x.count }))}
                  value={designations}
                  onChange={setDesignations}
                  panelWidth={300}
                  empty="No designations here"
                />
              </FilterField>
            )}
            {!students && (
              <FilterField label="Type">
                <MultiSelect
                  label="Type"
                  allLabel="All types"
                  icon="person"
                  options={(facets?.kinds ?? []).map((k) => ({ value: k.kind, label: KIND[k.kind] ?? k.kind, count: k.count }))}
                  value={kinds}
                  onChange={setKinds}
                  empty="None here"
                />
              </FilterField>
            )}
            {!students && (
              <FilterField label="Full / part time">
                <MultiSelect
                  label="Full or part time"
                  allLabel="Full & part time"
                  icon="clock"
                  options={(facets?.employments ?? []).map((x) => ({ value: x.value, label: EMPLOYMENT[x.value] ?? x.value, count: x.count }))}
                  value={employments}
                  onChange={setEmployments}
                  empty="None here"
                />
              </FilterField>
            )}
            <FilterField label={codeWord}>
              <MultiSelect
                label={codeWord}
                allLabel={students ? 'All roll numbers' : group === 'staff' ? 'All employee IDs' : 'All IDs'}
                icon="user"
                searchable
                options={(facets?.codes ?? []).map((c) => ({ value: c.code, label: c.code, hint: c.name }))}
                value={codes}
                onChange={(v) => setCodes(v.slice(0, 100))}
                panelWidth={300}
                empty={`No ${codeWord.toLowerCase()}s here`}
              />
            </FilterField>
          </div>
        )}
        {list.isError ? (
          <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
        ) : (
          <section className={styles.directory} aria-label={`People in ${moduleName}`}>
            {!d ? (
              <SkeletonLines rows={6} />
            ) : !rows.length ? (
              <EmptyState title={q || filtered ? 'Nobody matches' : `Nobody in ${moduleName} yet`} className={styles.empty}>
                {q || filtered ? 'Try another name or filter.' : 'People show here once the module is on for them and their role gives them something to do in it.'}
              </EmptyState>
            ) : (
              <div className={cx(styles.scroll, list.isFetching && list.isPlaceholderData && styles.fetching)} role="region" aria-label="People table" tabIndex={0}>
                <table className={styles.table}>
                  <caption className="sr-only">{students ? 'Students with programme, batch and section, contact and account status' : 'People with department, role, contact and account status'}</caption>
                  <colgroup>
                    {canSelect && <col className={styles.colCheck} />}
                    <col className={styles.colIndex} />
                    <col style={{ width: '25%' }} />
                    <col style={{ width: '24%' }} />
                    <col style={{ width: students ? 130 : '16%' }} />
                    <col style={{ width: '25%' }} />
                    <col style={{ width: 132 }} />
                    <col className={styles.colMenu} />
                  </colgroup>
                  <thead>
                    <tr>
                      {canSelect && (
                        <th scope="col" className={styles.check}>
                          <Checkbox label="Select everyone on this page" checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage} />
                        </th>
                      )}
                      <th scope="col" className={styles.index}>
                        S.No
                      </th>
                      <th scope="col" aria-sort={ariaSort('name', 'roll')}>
                        <SortPair top={{ key: 'name', label: 'Name' }} sub={{ key: 'roll', label: students ? 'Roll no.' : group === 'staff' ? 'Employee ID' : 'Roll no. / Employee ID' }} sort={sort} onSort={sortBy} />
                      </th>
                      <th scope="col" aria-sort={ariaSort('degree', 'department')}>
                        <SortPair top={{ key: 'degree', label: t('label.degree') }} sub={{ key: 'department', label: t('label.department') }} sort={sort} onSort={sortBy} />
                      </th>
                      {students ? (
                        <th scope="col" aria-sort={ariaSort('batch', 'section')}>
                          <SortPair top={{ key: 'batch', label: t('label.batch') }} sub={{ key: 'section', label: t('label.section') }} sort={sort} onSort={sortBy} />
                        </th>
                      ) : (
                        <th scope="col" aria-sort={ariaSort('role')}>
                          <SortButton label="Role" sortKey="role" sort={sort} onSort={sortBy} />
                        </th>
                      )}
                      <th scope="col" aria-sort={ariaSort('email', 'mobile')}>
                        <SortPair top={{ key: 'email', label: 'Email' }} sub={{ key: 'mobile', label: 'Mobile' }} sort={sort} onSort={sortBy} />
                      </th>
                      <th scope="col" aria-sort={ariaSort('status')}>
                        <SortButton label="Status" sortKey="status" sort={sort} onSort={sortBy} />
                      </th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody key={`${group}-${d.page}-${sort.key}-${sort.dir}`}>
                    {rows.map((r, i) => {
                      const on = selected.has(r.id);
                      const active = r.status !== 'DISABLED';
                      return (
                        <tr
                          key={r.id}
                          className={cx(styles.row, on && styles.rowOn, !active && styles.rowInactive)}
                          style={{ animationDelay: `${Math.min(i, 14) * 20}ms` }}
                          onClick={(event) => {
                            if ((event.target as HTMLElement).closest('a, button, input, label, [role="dialog"]') || window.getSelection()?.toString()) return;
                            setViewing(r.id);
                          }}
                        >
                          {canSelect && (
                            <td className={styles.check}>
                              <Checkbox label={`Select ${r.name}`} checked={on} onChange={(v) => toggleRow(r.id, v)} />
                            </td>
                          )}
                          <td className={styles.index}>{first + i + 1}</td>
                          <td>
                            <div className={styles.person}>
                              <Avatar initials={fmt.initials(r.name)} src={r.image} size={30} tone={active ? 'accent' : 'neutral'} />
                              <div className={styles.personText}>
                                <button type="button" className={styles.personName} onClick={() => setViewing(r.id)} title={`Open ${r.name}`}>
                                  {r.name}
                                </button>
                                <span className={styles.sub}>{r.code ? <code>{r.code}</code> : r.kind === 'STUDENT' ? 'No roll number' : r.designation || 'No employee ID'}</span>
                              </div>
                            </div>
                          </td>
                          <td>
                            {r.department || r.degree ? (
                              // The degree, the department's name under it (no codes); staff without a degree: their department.
                              <div className={styles.stack}>
                                <span className={styles.strong}>{r.degree ?? r.department?.name}</span>
                                {r.degree && (
                                  <span className={styles.sub} title={r.department?.name}>
                                    {r.department?.name ?? '—'}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className={styles.none}>—</span>
                            )}
                          </td>
                          <td>
                            {students ? (
                              r.batch || r.section ? (
                                <div className={styles.stack}>
                                  <span className={cx(styles.strong, 'num')}>{r.batch ?? '—'}</span>
                                  <span className={styles.sub}>{r.section ? `${t('label.section')} ${r.section}` : `No ${t('label.section', { lower: true })}`}</span>
                                </div>
                              ) : (
                                <span className={styles.none}>—</span>
                              )
                            ) : r.roles.length || r.designation ? (
                              <div className={styles.stack} title={[r.designation, ...r.roles].filter(Boolean).join(' · ')}>
                                <span className={styles.chip}>{r.roles[0] ?? r.designation}</span>
                                {r.roles.length > 1 && <span className={styles.sub}>{r.roles.slice(1).join(' · ')}</span>}
                              </div>
                            ) : (
                              <span className={styles.none}>—</span>
                            )}
                          </td>
                          <td>
                            <div className={styles.stack}>
                              <a href={`mailto:${r.email}`} className={styles.contact} title={r.email}>
                                <Icon name="mail" size={12} />
                                <span>{r.email}</span>
                              </a>
                              {r.mobile ? (
                                <a href={`tel:${r.mobile.replace(/[^\d+]/g, '')}`} className={cx(styles.contact, styles.contactSub)}>
                                  <Icon name="phone" size={12} />
                                  <span className="num">{r.mobile}</span>
                                </a>
                              ) : (
                                <span className={cx(styles.sub, styles.none)}>No mobile</span>
                              )}
                            </div>
                          </td>
                          <td>
                            {/* Approve: switch them active / inactive here. */}
                            <span className={styles.statusCell}>
                              <Toggle checked={active} disabled={!may.approve || setActive.isPending} onChange={(v) => setActive.mutate({ id: r.id, active: v })} label={active ? `Deactivate ${r.name}` : `Reactivate ${r.name}`} />
                              <span className={styles.statusText} style={{ color: STATUS_META[active ? 'ACTIVE' : 'DISABLED'].color }}>
                                {active ? 'Active' : 'Inactive'}
                              </span>
                            </span>
                          </td>
                          <td>
                            <div className={styles.actionsCell}>
                              <RowMenu label={`Actions for ${r.name}`}>
                                {(close) => (
                                  <>
                                    <RowMenuButton icon="eye" onClick={() => (close(), setViewing(r.id))}>
                                      View details
                                    </RowMenuButton>
                                    {may.edit && (
                                      <RowMenuButton icon="edit" onClick={() => (close(), void editPerson(r.id))}>
                                        Edit
                                      </RowMenuButton>
                                    )}
                                    {may.edit && !(module === 'placement' && r.kind === 'STUDENT') && (
                                      <RowMenuButton icon="lock" onClick={() => (close(), setAccessFor({ ids: [r.id], names: [r.name] }))}>
                                        {moduleName} access
                                      </RowMenuButton>
                                    )}
                                    {may.edit && r.status !== 'ACTIVE' && (
                                      <RowMenuButton icon="mail" disabled={r.status === 'DISABLED'} hint={r.status === 'DISABLED' ? 'Inactive' : undefined} onClick={() => (close(), sendInvite.mutate(r.id))}>
                                        {r.status === 'NOT_INVITED' ? 'Send invite' : 'Resend invite'}
                                      </RowMenuButton>
                                    )}
                                    {may.edit && r.status === 'ACTIVE' && (
                                      <RowMenuButton icon="lock" onClick={() => (close(), resetPw.mutate(r.id))}>
                                        Send password reset
                                      </RowMenuButton>
                                    )}
                                    {may.delete && (
                                      <>
                                        <RowMenuSeparator />
                                        <RowMenuButton icon="x" danger onClick={() => (close(), void askRemove([r.id], [r.name]))}>
                                          Remove from {moduleName}…
                                        </RowMenuButton>
                                      </>
                                    )}
                                  </>
                                )}
                              </RowMenu>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {d && d.total > 0 && <ListPager total={d.total} page={d.page} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="person" many="people" />}
          </section>
        )}
      </div>
      <Drawer open={!!viewing} onClose={() => setViewing(null)} title="Person details" width={440}>
        {viewing && <PersonInspector id={viewing} onEdit={(p) => setEditing(p)} />}
      </Drawer>
      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        {canSend && (
          <BulkButton icon="inbox" onClick={() => setSending(true)}>
            Send notification
          </BulkButton>
        )}
        {may.edit && (
          <BulkButton icon="mail" disabled={bulkInvite.isPending} onClick={() => bulkInvite.mutate(ids)}>
            Send invite
          </BulkButton>
        )}
        {may.approve && (
          <>
            <BulkButton disabled={bulkActive.isPending} onClick={() => bulkActive.mutate({ ids, active: true })}>
              Make active
            </BulkButton>
            <BulkButton icon="lock" disabled={bulkActive.isPending} onClick={() => bulkActive.mutate({ ids, active: false })}>
              Make inactive
            </BulkButton>
          </>
        )}
        {may.delete && (
          <BulkButton icon="x" danger disabled={removeFrom.isPending} onClick={() => void askRemove(ids, ids.map((id) => known.current.get(id)?.name ?? '').filter(Boolean))}>
            Remove from {moduleName}…
          </BulkButton>
        )}
      </BulkBar>
      {sending && (
        <SendNoticeDialog
          userIds={ids}
          names={ids.map((id) => known.current.get(id)?.name).filter((n): n is string => !!n)}
          from={`${moduleName} → People`}
          onClose={() => setSending(false)}
          onSent={() => setSelected(new Set())}
        />
      )}
      {picking && (
        <ExistingPicker
          module={module}
          moduleName={moduleName}
          initialGroup={students ? 'students' : 'staff'}
          onClose={() => setPicking(false)}
          // Placement students join the season; everyone else is added at once with the roles picked.
          onAdd={(people, g, roleIds) => (module === 'placement' && g === 'students' ? joinSeason.mutate(people) : addPeople.mutate({ people, roleIds }))}
          adding={addPeople.isPending || joinSeason.isPending}
        />
      )}
      {accessFor && (
        <ModuleAccessDialog
          module={module}
          userIds={accessFor.ids}
          names={accessFor.names}
          initialRoles={accessFor.roleIds}
          // From Add: Back to the list; Cancel / save close both.
          onBack={picking ? () => setAccessFor(null) : undefined}
          onClose={() => (setAccessFor(null), setPicking(false))}
          onSaved={() => (setAccessFor(null), setPicking(false), refresh())}
        />
      )}
      <AddPersonDrawer open={!!editing} onClose={() => (setEditing(null), refresh())} editing={editing} />
    </PeopleVia>
  );
}

/** A filter in the Filters panel, with its name above. */
function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-12 font-medium text-ink-3">{label}</span>
      {children}
    </div>
  );
}
