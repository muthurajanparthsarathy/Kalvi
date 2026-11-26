'use client';

/**
 * A module's People page → Add: everyone in the institution not in the module yet, Students / Staff (ExistingPicker).
 * First the module's category and its roles, then the list — searched and filtered (staff: department, type, employment,
 * designation, employee ID; students: degree, department, batch, roll number) — tick one or more, Add: they're in at
 * once with the roles picked (none: View only); the rest of what they have stays as it is. Their access is changed later
 * from their row (row menu → <Module> access, ModuleAccessDialog). Placement students are ticked and join the active
 * season instead. Server: /people/module/:module/{candidates,add,access,join}.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Avatar, Button, Checkbox, Dialog, EmptyState, ErrorState, MultiSelect, Notice, SearchInput, Segmented, SkeletonLines, Tabs, useToast } from '@/components/ui';
import { QUICK_LEVELS } from '@/components/settings/PermissionsTable';
import { ListPager } from '@/components/placement/ListControls';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { LEVEL_HINT, LEVEL_LABEL } from '@/lib/roles';
import { useTerm } from '@/lib/session';

export type Candidate = {
  id: string;
  name: string;
  email: string;
  kind: string | null;
  code: string | null;
  designation: string | null;
  employment: 'FULL_TIME' | 'PART_TIME' | null;
  degree: { id: string; shortName: string } | null;
  department: { id: string; code: string; name: string } | null;
  batch: string | null;
  roles: Array<{ key: string; name: string }>;
  categories: string[];
  member: boolean;
};
/** A role to give in the module: what it gives there (`keys`); `isNew` = a role name not made yet (made when given). */
type RoleOption = { id: string; name: string; keys: string[]; forStudents: boolean; isNew?: boolean };
type ModuleRoles = { categoryName: string; roles: RoleOption[]; otherRoles: RoleOption[] };
type Candidates = ModuleRoles & { items: Candidate[]; counts: { students: number; staff: number }; categories: Array<{ key: string; name: string }> };
type Group = 'students' | 'staff';
type Access = ModuleRoles & {
  person: { id: string; name: string; kind: string | null; roles: string[] };
  member: boolean;
  moduleName: string;
  /** The college's category for the module (Dynamic fields → Role categories). */
  categoryName: string;
  heldRoleIds: string[];
  allHeldRoleIds: string[];
  /** What their roles outside the category give here. */
  otherRoleKeys: string[];
  /** `parent`: the key of the resource this one sits inside — listed indented under it. */
  resources: Array<{ key: string; label: string; hint: string | null; actions: string[]; parent?: string | null }>;
  fromRole: string[];
  has: string[];
  mayGive: string[];
};

const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;
/** Add's two steps (the people, then their access) open at one size — Next and Back don't jump. */
const STEP_WIDTH = 1180;
const STEP_HEIGHT = 'h-[min(860px,calc(var(--app-h)-32px))]';
const ACTION_LABEL: Record<string, string> = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', export: 'Export' };
/** Quick access, as in Roles & access: View only · Contribute · Manage (the server's LEVEL_ACTIONS for VIEW, CONTRIBUTE, FULL). */
const QUICK_ACTIONS: Record<(typeof QUICK_LEVELS)[number], string[]> = { VIEW: ['view'], CONTRIBUTE: ['view', 'create', 'edit'], FULL: [...ACTIONS] };

/** The category's roles to pick (names not made yet say so). Students get student roles. */
function roleChoices(r: ModuleRoles, students: boolean) {
  const fits = (x: RoleOption) => x.isNew || x.forStudents === students;
  const hint = (x: RoleOption) => (x.isNew ? 'New role — made when you add them' : `${x.keys.length} permission${x.keys.length === 1 ? '' : 's'} here`);
  return { options: r.roles.filter(fits).map((x) => ({ value: x.id, label: x.name, hint: hint(x) })) };
}

/** Count of each value, as filter options. */
function countBy<T>(items: T[], keysOf: (x: T) => Array<{ value: string; label: string; hint?: string } | null>) {
  const m = new Map<string, { value: string; label: string; hint?: string; count: number }>();
  for (const x of items) for (const k of keysOf(x)) if (k) m.set(k.value, { ...k, count: (m.get(k.value)?.count ?? 0) + 1 });
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

const TYPE_LABEL: Record<string, string> = { FACULTY: 'Teaching', STAFF: 'Non-teaching' };
const EMPLOYMENT_LABEL: Record<string, string> = { FULL_TIME: 'Full time', PART_TIME: 'Part time' };

/** Everyone in the institution, Students / Staff — search, filter, tick one or more, Add. */
export function ExistingPicker({
  module,
  moduleName,
  initialGroup,
  onClose,
  onAdd,
  adding,
  hidden,
}: {
  module: string;
  moduleName: string;
  initialGroup: Group;
  onClose: () => void;
  /** The people picked, and the roles chosen above the list — they're added with them. */
  onAdd: (people: Candidate[], group: Group, roleIds: string[]) => void;
  /** Adding them now (the button waits). */
  adding?: boolean;
  /** The next step is open: kept as it is (roles, ticks, filters) for Back, just not shown. */
  hidden?: boolean;
}) {
  const t = useTerm();
  const [group, setGroup] = useState<Group>(initialGroup);
  const [search, setSearch] = useState('');
  const [degreeIds, setDegreeIds] = useState<string[]>([]);
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [codes, setCodes] = useState<string[]>([]);
  // Staff: teaching / non-teaching, full / part time, designation. Students: batch.
  const [types, setTypes] = useState<string[]>([]);
  const [employments, setEmployments] = useState<string[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [batches, setBatches] = useState<string[]>([]);
  const [selected, setSelected] = useState<Map<string, Candidate>>(new Map());
  // The category's roles to give.
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Another tab: other people — the filters and ticks start again.
  useEffect(() => {
    setDegreeIds([]);
    setDepartmentIds([]);
    setCodes([]);
    setTypes([]);
    setEmployments([]);
    setDesignations([]);
    setBatches([]);
    setSelected(new Map());
    setRoleIds([]);
  }, [group]);
  const list = useQuery({ queryKey: ['module-candidates', module, group], queryFn: () => api.get<Candidates>(`/people/module/${module}/candidates`, { group }) });
  const all = list.data?.items ?? [];
  const students = group === 'students';
  const codeWord = students ? 'Roll no.' : 'Employee ID';
  // Placement students join the season (no roles to pick); anyone else gets the roles picked above, then their access.
  const joining = module === 'placement' && students;

  // Each filter, as a test of one person. A filter's options (and their counts) come from the people every OTHER filter
  // and the search let through — pick Cleaning, and Type shows only the types the Cleaning staff have, with their counts.
  const term = search.trim().toLowerCase();
  const tests = {
    search: (x: Candidate) => !term || [x.name, x.email, x.code, x.designation, ...x.roles.map((r) => r.name)].some((v) => v?.toLowerCase().includes(term)),
    degrees: (x: Candidate) => !degreeIds.length || (!!x.degree && degreeIds.includes(x.degree.id)),
    departments: (x: Candidate) => !departmentIds.length || (!!x.department && departmentIds.includes(x.department.id)),
    codes: (x: Candidate) => !codes.length || (!!x.code && codes.includes(x.code)),
    types: (x: Candidate) => !types.length || (!!x.kind && types.includes(x.kind)),
    employments: (x: Candidate) => !employments.length || (!!x.employment && employments.includes(x.employment)),
    designations: (x: Candidate) => !designations.length || (!!x.designation && designations.includes(x.designation.trim())),
    batches: (x: Candidate) => !batches.length || (!!x.batch && batches.includes(x.batch)),
  };
  type Facet = Exclude<keyof typeof tests, 'search'>;
  const facets = useMemo(() => {
    const others = (skip: Facet) => all.filter((x) => (Object.keys(tests) as Array<keyof typeof tests>).every((k) => k === skip || tests[k](x)));
    // What's picked stays listed (at 0) so it can be taken off.
    const keep = (opts: ReturnType<typeof countBy>, picked: string[], label: (v: string) => string) => [
      ...opts,
      ...picked.filter((v) => !opts.some((o) => o.value === v)).map((v) => ({ value: v, label: label(v), count: 0 })),
    ];
    const nameOf = (find: (x: Candidate) => { value: string; label: string } | null) => (v: string) => all.map(find).find((o) => o?.value === v)?.label ?? v;
    const degreeOf = (x: Candidate) => (x.degree ? { value: x.degree.id, label: x.degree.shortName } : null);
    const deptOf = (x: Candidate) => (x.department ? { value: x.department.id, label: x.department.name } : null);
    return {
      degrees: keep(countBy(others('degrees'), (x) => [degreeOf(x)]), degreeIds, nameOf(degreeOf)),
      departments: keep(countBy(others('departments'), (x) => [deptOf(x)]), departmentIds, nameOf(deptOf)),
      codes: keep(countBy(others('codes'), (x) => [x.code ? { value: x.code, label: x.code, hint: x.name } : null]), codes, (v) => v),
      types: keep(countBy(others('types'), (x) => [x.kind && TYPE_LABEL[x.kind] ? { value: x.kind, label: TYPE_LABEL[x.kind]! } : null]), types, (v) => TYPE_LABEL[v] ?? v),
      employments: keep(countBy(others('employments'), (x) => [x.employment ? { value: x.employment, label: EMPLOYMENT_LABEL[x.employment]! } : null]), employments, (v) => EMPLOYMENT_LABEL[v] ?? v),
      designations: keep(countBy(others('designations'), (x) => [x.designation?.trim() ? { value: x.designation.trim(), label: x.designation.trim() } : null]), designations, (v) => v),
      batches: keep(countBy(others('batches'), (x) => [x.batch ? { value: x.batch, label: x.batch } : null]), batches, (v) => v),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, term, degreeIds, departmentIds, codes, types, employments, designations, batches]);
  const shown = all.filter((x) => (Object.keys(tests) as Array<keyof typeof tests>).every((k) => tests[k](x)));
  const pickable = shown.filter((x) => !x.member);
  // A page at a time (the table scrolls inside); a new search, filter or tab starts again at page 1.
  useEffect(() => setPage(1), [group, search, degreeIds, departmentIds, codes, types, employments, designations, batches, pageSize]);
  const pageRows = shown.slice((page - 1) * pageSize, page * pageSize);
  const toggle = (x: Candidate, on: boolean) =>
    setSelected((cur) => {
      const n = new Map(cur);
      if (on) n.set(x.id, x);
      else n.delete(x.id);
      return n;
    });
  const filtered = degreeIds.length + departmentIds.length + codes.length + types.length + employments.length + designations.length + batches.length > 0;
  const clearFilters = () => (setDegreeIds([]), setDepartmentIds([]), setCodes([]), setTypes([]), setEmployments([]), setDesignations([]), setBatches([]));
  const pick = (x: Candidate) => toggle(x, !selected.has(x.id));
  const choices = list.data ? roleChoices(list.data, students) : null;

  return (
    <Dialog
      open={!hidden}
      onClose={onClose}
      width={STEP_WIDTH}
      className={STEP_HEIGHT}
      title={`Add existing people to ${moduleName}`}
      description={
        joining
          ? 'Students not in this placement season yet — tick them to add them.'
          : `People in the institution who aren’t in ${moduleName} yet — pick their roles, tick one or more, Add. No role picked: they can view ${moduleName}.`
      }
      footer={
        <>
          <span className="mr-auto text-12 text-ink-3">
            Pick one or more · <b className="font-semibold text-ink">{fmt.int(selected.size)}</b> selected
          </span>
          <Button onClick={onClose}>Cancel</Button>
          {joining ? (
            <Button variant="primary" icon="plus" disabled={!selected.size} onClick={() => onAdd([...selected.values()], group, [])}>
              Add{selected.size ? ` ${fmt.int(selected.size)}` : ''}
            </Button>
          ) : (
            // Add: they're in at once, with the roles picked above.
            <Button variant="primary" icon="plus" disabled={!selected.size} loading={adding} onClick={() => onAdd([...selected.values()], group, roleIds)}>
              Add{selected.size ? ` ${fmt.int(selected.size)}` : ''}
            </Button>
          )}
        </>
      }
    >
      <div className="shrink-0">
      <Tabs
        label="Students or staff"
        value={group}
        onChange={setGroup}
        items={[
          { value: 'students', label: t('label.student', { plural: true }), count: list.data ? fmt.int(list.data.counts.students) : undefined },
          { value: 'staff', label: 'Staff', count: list.data ? fmt.int(list.data.counts.staff) : undefined },
        ]}
      />
      </div>
      {/* The category, then its roles — given to whoever is clicked below (changeable in the next step). */}
      {!joining && list.data && choices && (
        <div className="grid shrink-0 grid-cols-[220px_minmax(0,1fr)] items-end gap-3 max-[760px]:grid-cols-1">
          <span className="flex flex-col gap-1">
            <span className="text-125 font-medium text-[#2B2D31]">Category</span>
            <span className="flex h-9 items-center rounded-7 border border-hairline bg-subtle px-3 text-13 font-medium text-ink">{list.data.categoryName}</span>
          </span>
          <span className="flex flex-col gap-1">
            <span className="text-125 font-medium text-[#2B2D31]">Roles</span>
            <MultiSelect
              size="lg"
              label="Roles to give"
              allLabel={choices.options.length ? `Pick roles in ${list.data.categoryName}` : 'No roles in this category yet'}
              searchable
              options={choices.options}
              value={roleIds}
              onChange={setRoleIds}
              empty="No roles in this category yet — add them in Roles & access"
            />
          </span>
        </div>
      )}
      <div className="grid shrink-0 grid-cols-4 items-center gap-2.5 max-[900px]:grid-cols-2 max-[640px]:grid-cols-1">
        <SearchInput label="Search people" value={search} onChange={setSearch} placeholder={`Search name, email, role or ${codeWord.toLowerCase()}`} className="col-span-2 w-full max-[640px]:col-span-1" />
        {students && (
          <MultiSelect
            label="Degree"
            allLabel="All degrees"
            icon="tree"
            options={facets.degrees}
            value={degreeIds}
            onChange={(v) => {
              setDegreeIds(v);
              if (v.length) setDepartmentIds((ids) => ids.filter((id) => all.some((x) => x.department?.id === id && x.degree && v.includes(x.degree.id))));
            }}
            empty="No degrees here"
          />
        )}
        <MultiSelect label="Department" allLabel="All departments" icon="building" searchable options={facets.departments} value={departmentIds} onChange={setDepartmentIds} panelWidth={300} empty="No departments here" />
        {!students && <MultiSelect label="Type" allLabel="All types" icon="user" options={facets.types} value={types} onChange={setTypes} empty="None here" />}
        {!students && <MultiSelect label="Employment" allLabel="Full & part time" icon="clock" options={facets.employments} value={employments} onChange={setEmployments} empty="None here" />}
        {!students && <MultiSelect label="Designation" allLabel="All designations" icon="tag" searchable options={facets.designations} value={designations} onChange={setDesignations} panelWidth={300} empty="None here" />}
        {students && <MultiSelect label={t('label.batch')} allLabel={`All ${t('label.batch', { plural: true, lower: true })}`} icon="calendar" searchable options={facets.batches} value={batches} onChange={setBatches} panelWidth={300} empty="None here" />}
        <MultiSelect label={codeWord} allLabel={students ? 'All roll numbers' : 'All employee IDs'} icon="user" searchable options={facets.codes} value={codes} onChange={(v) => setCodes(v.slice(0, 200))} panelWidth={300} empty="None here" />
        <span className="col-span-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-ink-3 max-[900px]:col-span-2 max-[640px]:col-span-1">
          <span>
            {!list.data ? 'Loading…' : `${fmt.int(shown.length)} ${students ? t('label.student', { plural: true, lower: true }) : 'staff'}`}
            {list.data && shown.length !== pickable.length && ` · ${fmt.int(shown.length - pickable.length)} already in ${moduleName}`}
            {selected.size > 0 && (
              <>
                {' · '}
                <b className="font-semibold text-accent-ink">{fmt.int(selected.size)} selected</b>
              </>
            )}
          </span>
          <button type="button" className="font-medium text-link hover:underline disabled:text-ink-4 disabled:no-underline" disabled={!pickable.length} onClick={() => setSelected((cur) => new Map([...cur, ...pickable.map((x) => [x.id, x] as const)]))}>
            Select all shown
          </button>
          <button type="button" className="font-medium text-ink-3 hover:text-ink disabled:text-ink-4" disabled={!selected.size} onClick={() => setSelected(new Map())}>
            Clear all
          </button>
          {filtered && (
            <button type="button" className="font-medium text-link hover:underline" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </span>
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <SkeletonLines rows={8} />
      ) : !shown.length ? (
        <EmptyState title={all.length ? 'Nobody matches' : `Everyone is in ${moduleName} already`} compact>
          {all.length ? 'Try another name or change the filters.' : 'Add a new person instead.'}
        </EmptyState>
      ) : (
        <>
        {/* Its own scroll area (header row stays put), then the pages. */}
        <div className="min-h-[260px] flex-1 overflow-y-auto rounded-12 border border-hairline [scrollbar-width:thin]">
          <table className="w-full table-fixed border-collapse text-13">
            <colgroup>
              <col style={{ width: 48 }} />
              <col style={{ width: '27%' }} />
              <col style={{ width: '24%' }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: '17%' }} />
              <col />
            </colgroup>
            <thead>
              <tr className="sticky top-0 z-[1] bg-subtle text-left text-12 font-semibold uppercase tracking-[.04em] text-ink-3 shadow-[0_1px_0_var(--color-hairline)]">
                <th className="py-2.5 pl-4">
                  {/* Everyone the search and filters show (not those already in it). */}
                  <Checkbox
                    label="Select everyone shown"
                    checked={pickable.length > 0 && pickable.every((x) => selected.has(x.id))}
                    indeterminate={pickable.some((x) => selected.has(x.id)) && !pickable.every((x) => selected.has(x.id))}
                    disabled={!pickable.length}
                    onChange={(on) => setSelected((cur) => (on ? new Map([...cur, ...pickable.map((x) => [x.id, x] as const)]) : new Map([...cur].filter(([id]) => !pickable.some((x) => x.id === id)))))}
                  />
                </th>
                <th className="py-2.5 pl-2">Name</th>
                <th className="py-2.5">Email</th>
                <th className="py-2.5">Role</th>
                <th className="py-2.5">{students ? t('label.batch') : 'Designation'}</th>
                <th className="py-2.5 pr-4">Dept</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((x) => {
                const on = selected.has(x.id);
                return (
                  <tr
                    key={x.id}
                    onClick={(e) => !x.member && !(e.target as HTMLElement).closest('label, button, input') && pick(x)}
                    className={cx('border-t border-line-soft transition-colors', x.member ? 'bg-subtle/50 text-ink-3' : on ? 'cursor-pointer bg-accent-row/60' : 'cursor-pointer hover:bg-shell/60')}
                  >
                    <td className="py-2.5 pl-4">
                      <Checkbox label={`Pick ${x.name}`} checked={on || x.member} disabled={x.member} onChange={(v) => toggle(x, v)} />
                    </td>
                    <td className="py-2.5 pl-2">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar initials={fmt.initials(x.name)} size={30} tone={x.member ? 'neutral' : 'accent'} />
                        <span className="flex min-w-0 flex-col leading-tight">
                          <span className={cx('truncate font-medium', x.member ? 'text-ink-2' : 'text-ink')}>{x.name}</span>
                          <span className="flex min-w-0 items-center gap-1.5 text-12 text-ink-4">
                            {x.code && <span className="mono truncate">{x.code}</span>}
                            {x.member && <span className="shrink-0 rounded-full bg-accent-row px-1.5 py-px text-11 font-medium text-accent-ink">In {moduleName}</span>}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="truncate py-2.5 pr-3 text-ink-2" title={x.email}>
                      {x.email}
                    </td>
                    <td className="truncate py-2.5 pr-3 text-ink-2" title={x.roles.map((r) => r.name).join(', ')}>
                      {x.roles.map((r) => r.name).join(', ') || '—'}
                    </td>
                    <td className="truncate py-2.5 pr-3 text-ink-2">{(students ? x.batch : x.designation) || '—'}</td>
                    <td className="truncate py-2.5 pr-4 text-ink-2" title={x.department?.name}>
                      {x.department?.code ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="shrink-0">
          <ListPager total={shown.length} page={page} pageSize={pageSize} pageSizes={[25, 50, 100]} onPage={setPage} onPageSize={setPageSize} one="person" many="people" />
        </div>
        </>
      )}
    </Dialog>
  );
}

/**
 * What one person — or several picked together — can do in the module: tick across View / Create / Edit / Delete /
 * Approve / Export, then save. Several people get the same ticks (each is saved for them).
 */
export function ModuleAccessDialog({
  module,
  userIds,
  names,
  initialRoles,
  onBack,
  onClose,
  onSaved,
}: {
  module: string;
  userIds: string[];
  names?: string[];
  /**
   * Roles picked before the person was clicked (Add → the category's roles): they're given as they are — shown, not
   * changed here — and their access starts ticked. Left out (row menu → access): roles can be changed here.
   */
  initialRoles?: string[];
  /** Back to the step before (Add → the people list, as it was). */
  onBack?: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const many = userIds.length > 1;
  // One person: what they have now. Several: the module's permissions (from the first), starting empty.
  const q = useQuery({ queryKey: ['module-access', module, userIds[0]], queryFn: () => api.get<Access>(`/people/module/${module}/access/${userIds[0]}`) });
  const a = q.data;
  const [picked, setPicked] = useState<Set<string> | null>(null);
  // Their roles in the module's category: picked first — their default access fills the ticks, then change any.
  const [roles, setRoles] = useState<string[]>([]);
  const keysOf = (ids: string[]) => [...(a?.roles ?? []), ...(a?.otherRoles ?? [])].filter((r) => ids.includes(r.id)).flatMap((r) => r.keys);
  useEffect(() => {
    if (!a) return;
    const given = initialRoles ?? [];
    const start = [...new Set([...(many ? [] : a.heldRoleIds), ...given])];
    setRoles(start);
    setPicked(new Set([...(many ? [] : a.has), ...keysOf(given)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, many]);
  const pickRoles = (ids: string[]) => {
    setRoles(ids);
    setPicked(new Set([...(many ? [] : (a?.otherRoleKeys ?? [])), ...keysOf(ids)]));
  };
  const may = new Set(a?.mayGive ?? []);
  const had = new Set(many ? [] : (a?.has ?? []));
  const fromRole = new Set([...(many ? [] : (a?.otherRoleKeys ?? [])), ...keysOf(roles)]);
  // A permission can be ticked when you have it yourself or their roles give it; what they have can always go.
  const can = (k: string) => may.has(k) || had.has(k) || fromRole.has(k);
  const all = (a?.resources ?? []).flatMap((r) => r.actions.map((x) => `${r.key}.${x}`));
  // A quick level's permissions in this module (those you may give).
  const levelKeys = (l: (typeof QUICK_LEVELS)[number]) => (a?.resources ?? []).flatMap((r) => r.actions.filter((x) => QUICK_ACTIONS[l].includes(x)).map((x) => `${r.key}.${x}`)).filter((k) => can(k));
  const toggle = (k: string, on: boolean) =>
    setPicked((cur) => {
      const n = new Set(cur ?? []);
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });
  const save = useMutation({
    mutationFn: async () => {
      const keys = [...(picked ?? [])];
      const failed: string[] = [];
      for (const [i, id] of userIds.entries()) {
        try {
          await api.put(`/people/module/${module}/access/${id}`, { keys, roleIds: roles });
        } catch (e) {
          failed.push(`${names?.[i] ?? 'Someone'}: ${(e as Error).message}`);
        }
      }
      return { failed };
    },
    onSuccess: ({ failed }) => {
      const done = userIds.length - failed.length;
      const who = many ? `${fmt.plural(done, 'person', 'people')}` : a!.person.name;
      if (done) toast({ message: picked?.size ? `${who} can use ${a!.moduleName} now` : `${who} no longer ${many ? 'have' : 'has'} ${a!.moduleName}` });
      if (failed.length) toast({ message: failed.join(' · '), tone: 'error' });
      void qc.invalidateQueries({ queryKey: ['module-people'] });
      void qc.invalidateQueries({ queryKey: ['module-access'] });
      void qc.invalidateQueries({ queryKey: ['module-candidates'] });
      void qc.invalidateQueries({ queryKey: ['people'] });
      onSaved();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const rolesChanged = !many && !!a && (roles.length !== a.heldRoleIds.length || roles.some((id) => !a.heldRoleIds.includes(id)));
  // From Add: the roles were chosen in the step before — shown, not changed.
  const rolesFixed = initialRoles !== undefined;
  const roleName = (id: string) => [...(a?.roles ?? []), ...(a?.otherRoles ?? [])].find((r) => r.id === id)?.name ?? '';
  const choices = a ? roleChoices(a, a.person.kind === 'STUDENT') : null;
  const changed = !!picked && (many ? picked.size > 0 || roles.length > 0 : rolesChanged || picked.size !== had.size || [...picked].some((k) => !had.has(k)));
  const count = picked?.size ?? 0;
  const title = !a ? 'Module access' : many ? `${fmt.plural(userIds.length, 'person', 'people')} · ${a.moduleName}` : `${a.person.name} · ${a.moduleName}`;
  return (
    <Dialog
      open
      onClose={onClose}
      // From Add: the same size as the people list before it.
      width={STEP_WIDTH}
      className={onBack ? STEP_HEIGHT : undefined}
      title={title}
      description={
        a
          ? many
            ? `${(names ?? []).slice(0, 4).join(', ')}${userIds.length > 4 ? ` and ${userIds.length - 4} more` : ''} — tick what they can do in ${a.moduleName}. Everything else they have stays as it is.`
            : `${a.person.roles.join(' · ') || 'No role'} — tick what they can do in ${a.moduleName}. Everything else they have stays as it is.`
          : undefined
      }
      footer={
        <>
          {onBack && (
            <Button onClick={onBack} disabled={save.isPending}>
              <Icon name="chevLeft" size={14} />
              Back
            </Button>
          )}
          <span className="mr-auto text-12 text-ink-3">{a ? `${fmt.int(count)} of ${fmt.int(all.length)} permissions` : ''}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!a || !changed} onClick={() => save.mutate()}>
            {a && (many || !a.member) ? `Give ${a.moduleName}` : 'Save access'}
          </Button>
        </>
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !a || !picked ? (
        <SkeletonLines rows={6} />
      ) : (
        <>
          {(many || !a.member) && (
            <Notice tone="info">
              {many ? 'They aren’t' : `${a.person.name} isn’t`} in {a.moduleName} yet — saving switches it on for them with what you tick.
            </Notice>
          )}
          {/* Category (this module's) → its roles → their default access, below. */}
          <div className="grid grid-cols-[200px_minmax(0,1fr)] items-end gap-3 max-[640px]:grid-cols-1">
            <span className="flex flex-col gap-1">
              <span className="text-125 font-medium text-[#2B2D31]">Category</span>
              <span className="flex h-9 items-center rounded-7 border border-hairline bg-subtle px-3 text-13 font-medium text-ink">{a.categoryName}</span>
            </span>
            {rolesFixed ? (
              // Chosen in the step before (Add) — given as they are.
              <span className="flex flex-col gap-1">
                <span className="text-125 font-medium text-[#2B2D31]">Roles</span>
                <span className={cx('flex min-h-9 items-center rounded-7 border border-hairline bg-subtle px-3 py-1.5 text-13 font-medium', roles.length ? 'text-ink' : 'text-ink-3')}>
                  {roles.map((id) => roleName(id)).join(', ') || 'No role — only what you tick below'}
                </span>
              </span>
            ) : (
              <span className="flex flex-col gap-1">
                <span className="text-125 font-medium text-[#2B2D31]">Roles in {a.categoryName}</span>
                <MultiSelect
                  size="lg"
                  label={`Roles in ${a.categoryName}`}
                  allLabel={choices?.options.length ? 'Pick roles — their access fills in below' : 'No roles in this category yet — add them in Roles & access'}
                  searchable
                  options={choices?.options ?? []}
                  value={roles}
                  onChange={pickRoles}
                  empty="No roles in this category yet — add them in Roles & access"
                />
              </span>
            )}
          </div>
          {/* Quick access, as in Roles & access — or tick each permission below. */}
          <div className="flex flex-wrap items-center gap-3 text-12" title={QUICK_LEVELS.map((l) => `${LEVEL_LABEL[l]}: ${LEVEL_HINT[l].toLowerCase()}`).join('\n')}>
            <span className="font-medium text-ink-2">Quick access</span>
            <Segmented
              size="sm"
              label={`${a.moduleName} quick access`}
              value={QUICK_LEVELS.find((l) => levelKeys(l).length === picked.size && levelKeys(l).every((k) => picked.has(k))) ?? null}
              onChange={(l) => setPicked(new Set(levelKeys(l)))}
              options={QUICK_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))}
            />
            <span className="text-ink-4">or tick each permission below</span>
            <button type="button" className="font-medium text-ink-3 hover:text-danger" onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <span className="ml-auto text-ink-4">● from their roles</span>
          </div>
          <div className="overflow-x-auto rounded-10 border border-hairline">
            <table className="w-full min-w-[620px] border-collapse text-13">
              <thead>
                <tr className="bg-subtle text-12 text-ink-3">
                  <th className="px-3 py-2 text-left font-medium">Permission</th>
                  {ACTIONS.map((x) => (
                    <th key={x} className="w-[68px] px-1 py-2 text-center font-medium">
                      {ACTION_LABEL[x]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {a.resources.map((r) => (
                  <tr key={r.key} className="border-t border-line-soft">
                    <td className={cx('py-2 align-top', r.parent ? 'relative pl-9 pr-3' : 'px-3')}>
                      {/* A page inside another one: stepped in, on the line it hangs from. */}
                      {r.parent && <span aria-hidden="true" className="absolute bottom-1/2 left-4 top-0 w-2 rounded-bl-[4px] border-b border-l border-line" />}
                      <span className="block font-medium text-ink">{r.label}</span>
                      {r.hint && <span className="block text-12 leading-snug text-ink-4">{r.hint}</span>}
                    </td>
                    {ACTIONS.map((x) => {
                      const k = `${r.key}.${x}`;
                      if (!r.actions.includes(x))
                        return (
                          <td key={x} className="text-center text-ink-4">
                            —
                          </td>
                        );
                      return (
                        <td key={x} className="text-center align-middle">
                          <span className="relative inline-flex">
                            <Checkbox label={`${r.label} · ${ACTION_LABEL[x]}`} checked={picked.has(k)} disabled={!can(k)} onChange={(v) => toggle(k, v)} />
                            {fromRole.has(k) && <span className="absolute -right-1.5 -top-1 h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Placement → Students → Existing: add the students to the running season. */
export function useJoinSeason(module: string, onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async (people: Candidate[]) => {
      let season = '';
      const failed: string[] = [];
      for (const c of people) {
        try {
          season = (await api.post<{ season: string }>(`/people/module/${module}/join/${c.id}`)).season;
        } catch (e) {
          failed.push((e as Error).message);
        }
      }
      return { added: people.length - failed.length, season, failed };
    },
    onSuccess: (r) => {
      if (r.added) toast({ message: `${fmt.plural(r.added, 'student')} added to ${r.season}` });
      if (r.failed.length) toast({ message: [...new Set(r.failed)].slice(0, 3).join(' · '), tone: 'error' });
      void qc.invalidateQueries({ queryKey: ['module-people'] });
      void qc.invalidateQueries({ queryKey: ['module-candidates'] });
      onDone();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
}
