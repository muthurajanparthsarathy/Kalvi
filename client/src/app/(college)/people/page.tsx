'use client';

/**
 * People directory. Students / Staff tabs, tiles (Total · Active · Inactive · Recently added — click one to filter), then a wide
 * search with "Show filters", Bulk upload (/people/import) and Add student / Add staff — Students adds students only, Staff
 * adds everyone else. The filters open on the next row and share its width — Batch, Degree,
 * Department, Section, Roll number for students; Role, Degree, Department, Employee ID for staff. Every column heading sorts with
 * up/down arrows. The table opens a person's details; ⋯ holds the row actions. Ticked people (or everyone the filters
 * match) get the bulk bar: invite, module access, move section, make inactive (with Undo) and delete (type the count
 * to confirm). Filtering, sorting and paging happen on
 * the server. The Reports tab (?tab=reports) generates a department-wise report with print preview.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import {
  Avatar,
  BulkBar,
  BulkButton,
  Button,
  ButtonLink,
  Checkbox,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MultiSelect,
  Notice,
  Select,
  Skeleton,
  SkeletonLines,
  Status,
  Toggle,
  useToast,
  type MultiGroup,
  type MultiOption,
} from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ClearFilters, ListPager, RowMenu, RowMenuButton, RowMenuSeparator, SearchField } from '@/components/placement/ListControls';
import { FiltersToggle, SortButton, SortPair, useTableSort } from '@/components/placement/drives/workspace/shared';
import { PageTabs } from '@/components/placement/PageTabs';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { STATUS_META, type AccountStatus, type PeoplePage, type PersonDetail, type PersonRow } from '@/lib/people';
import { useCan, useMe, useTerm } from '@/lib/session';
import { isCurrentSection, type Structure } from '@/lib/structure';
import { AddPersonDrawer } from './AddPersonDrawer';
import { BulkDeleteDialog, DeletePersonDialog, PersonInspector, type Deleted } from './PersonParts';
import { SendNoticeDialog, useCanSendNotices } from '@/components/people/SendNotice';
import { PeopleReport } from './PeopleReport';
import styles from './people.module.css';

/** Two account states: Active = can sign in (signed in already, or still invited); Inactive = switched off. */
type AccountState = 'active' | 'inactive';
const STATUSES_OF: Record<AccountState, AccountStatus[]> = { active: ['ACTIVE', 'INVITED', 'NOT_INVITED', 'BOUNCED'], inactive: ['DISABLED'] };
const PAGE_SIZES = [25, 50, 100];
const BATCH_GROUPS: MultiGroup[] = [
  { key: 'current', label: 'Current batches', empty: 'No current batches' },
  { key: 'passed', label: 'Passed out batches', empty: 'No passed-out batches yet' },
];

type Counts = { total: number; active: number; pending: number; inactive: number; recent?: number };
type Summary = Counts & { students: number; faculty: number; staff: number; inGroup?: Counts };
/** "Recently added" = added in the last this-many days (the server counts the same window). */
const RECENT_DAYS = 30;
/** The filters; each holds any number of values (none = everyone). Batches are ids, sections are sectionKey()s. */
/** `signin`: yes = has signed in at least once, no = never signed in yet (one picked filters; both = everyone). */
type Picks = { batch: string[]; degree: string[]; department: string[]; section: string[]; code: string[]; role: string[]; signin: string[] };
const NONE: Picks = { batch: [], degree: [], department: [], section: [], code: [], role: [], signin: [] };
const csv = (v: string[]) => (v.length ? v.join(',') : undefined);
/** One section across its semester rows (a passed-out batch keeps one per semester): department · batch · name. */
const sectionKey = (x: { departmentId: string; batchId: string; name: string }) => `${x.departmentId}|${x.batchId}|${x.name}`;

function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const id = setTimeout(() => setD(v), ms);
    return () => clearTimeout(id);
  }, [v, ms]);
  return d;
}

function TableSkeleton() {
  return (
    <div className={styles.loading} aria-busy="true" aria-label="Loading people">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className={styles.skeletonRow}>
          <Skeleton w={30} h={30} className="rounded-full!" />
          <div className={styles.skeletonText}><Skeleton w={['40%', '32%', '46%'][i % 3]} h={10} /><Skeleton w="20%" h={8} /></div>
          <Skeleton w={110} h={10} />
          <Skeleton w={150} h={10} />
          <Skeleton w={80} h={10} />
        </div>
      ))}
    </div>
  );
}

function PeopleDirectory() {
  const t = useTerm();
  const can = useCan();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const [group, setGroup] = useState<'students' | 'staff'>(params.get('group') === 'staff' ? 'staff' : 'students');
  const [tab, setTab] = useState<'students' | 'staff' | 'reports'>(params.get('tab') === 'reports' ? 'reports' : group);
  const isStudents = group === 'students';

  const summary = useQuery({ queryKey: ['people', 'summary', group], queryFn: () => api.get<Summary>('/people/summary', { group }) });
  const rolesQ = useQuery({ queryKey: ['roles', 'list'], queryFn: () => api.get<{ items: Array<{ key: string; name: string; waiting: boolean; group: string; personKind: string | null }> }>('/roles'), enabled: can('core.roles.view') });
  const roleOptions = (rolesQ.data?.items ?? []).filter((r) => !r.waiting && (r.group === 'Students' || r.personKind === 'STUDENT') === isStudents);
  const structure = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure'), enabled: can('core.structure.view') });
  const s = structure.data;
  // Deep links from Structure: ?batch=<id> becomes the Batch filter; ?section=<id> the Section filter once the structure is here.
  const [picks, setPicks] = useState<Picks>(() => ({ ...NONE, batch: params.get('batch') ? [params.get('batch')!] : [], department: params.get('department') ? [params.get('department')!] : [], degree: params.get('degree') ? [params.get('degree')!] : [] }));
  const [sectionLink, setSectionLink] = useState<string | null>(params.get('section'));
  const [account, setAccount] = useState<AccountState | null>(null);
  // ?recent=1 (after a bulk upload, or from its note to the HODs) opens on "Recently added".
  const [recentOnly, setRecentOnly] = useState(params.get('recent') === '1');
  const [showFilters, setShowFilters] = useState(() => !!(params.get('batch') || params.get('section') || params.get('department') || params.get('degree')));
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  // Straight after an upload the newest people come first.
  const { sort, toggle: sortBy, ariaSort } = useTableSort(params.get('recent') === '1' ? { key: 'created', dir: 'desc' } : { key: 'name', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // "Send notification" to the ticked people — inbox, email or both (staff only).
  const canSend = useCanSendNotices();
  const [sending, setSending] = useState(false);
  // Names of everyone seen or selected, so the delete dialog can say who goes (selection spans pages).
  const known = useRef(new Map<string, { name: string; code: string | null }>());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  // The last delete, undoable until `until` — kept for this browser tab, so it survives going to another page and back.
  const [lastDelete, setLastDelete] = useState<Deleted | null>(null);
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(LAST_DELETE) ?? 'null') as Deleted | null;
      if (d && new Date(d.until).getTime() > Date.now()) setLastDelete(d);
    } catch {
      /* nothing kept */
    }
  }, []);
  useEffect(() => {
    if (!lastDelete) return sessionStorage.removeItem(LAST_DELETE);
    sessionStorage.setItem(LAST_DELETE, JSON.stringify(lastDelete));
    const id = setTimeout(() => setLastDelete(null), Math.max(0, new Date(lastDelete.until).getTime() - Date.now()));
    return () => clearTimeout(id);
  }, [lastDelete]);
  const undoDelete = useMutation({
    mutationFn: (d: Deleted) => api.post<{ restored: number; skipped: Array<{ name: string; why: string }> }>(`/people/deleted/${d.undoId}/undo`),
    onSuccess: (r) => {
      toast({ message: `${fmt.plural(r.restored, 'person', 'people')} brought back${r.skipped.length ? ` · ${r.skipped.length} couldn’t be — ${[...new Set(r.skipped.map((x) => x.why))].join(', ')}` : ''}`, tone: r.skipped.length ? 'info' : 'success' });
      setLastDelete(null);
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
    },
    onError: (e: Error) => {
      toast({ message: e.message, tone: 'error' });
      setLastDelete(null);
    },
  });
  const onDeleted = (d: Deleted) => {
    setLastDelete(d);
    toast({ message: `${d.label} deleted`, undo: () => undoDelete.mutateAsync(d).then(() => undefined), duration: 15000 });
  };
  const [viewing, setViewing] = useState<string | null>(params.get('person'));
  const [deleting, setDeleting] = useState<PersonRow | null>(null);
  const [addOpen, setAddOpen] = useState(params.get('add') === '1');
  const [editing, setEditing] = useState<PersonDetail | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);

  // Old links to the import drawer go to the Bulk upload page.
  useEffect(() => {
    if (params.get('import')) router.replace(group === 'staff' ? '/people/import?group=staff' : '/people/import');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!s || !sectionLink) return;
    const x = s.sections.find((y) => y.id === sectionLink);
    if (x) setPicks((cur) => ({ ...cur, section: [sectionKey(x)] }));
    setSectionLink(null);
  }, [s, sectionLink]);
  useEffect(() => setPage(1), [group, q, picks, account, recentOnly, sort, pageSize, sectionLink]);
  useEffect(() => setSelected(new Set()), [group, q, picks, account, recentOnly, sectionLink]);

  // A picked section stands for every semester row of it.
  const sectionIds = (s?.sections ?? []).filter((x) => picks.section.includes(sectionKey(x))).map((x) => x.id);
  const classQuery = { degreeIds: csv(picks.degree), departmentIds: csv(picks.department), batchIds: csv(picks.batch), sectionIds: sectionLink ?? (picks.section.length ? csv(sectionIds) : undefined) };
  const signedIn = picks.signin.length === 1 ? picks.signin[0] : undefined;
  const query = { group, q: q || undefined, ...classQuery, codes: csv(picks.code), roles: csv(picks.role), statuses: account ? STATUSES_OF[account].join(',') : undefined, addedWithin: recentOnly ? RECENT_DAYS : undefined, signedIn, page, pageSize, sort: sort.key, dir: sort.dir };
  const list = useQuery({ queryKey: ['people', 'list', query], queryFn: () => api.get<PeoplePage>('/people', query), placeholderData: keepPreviousData, enabled: tab !== 'reports' && !(picks.section.length && !s) });
  // Roll numbers (students) or employee IDs (staff) of the people the other filters leave.
  const codeQuery = { group, ...classQuery, roles: csv(picks.role) };
  const codes = useQuery({ queryKey: ['people', 'codes', codeQuery], queryFn: () => api.get<{ items: Array<{ code: string; name: string; department: string | null }> }>('/people/codes', codeQuery), enabled: showFilters && tab !== 'reports', staleTime: 60_000, placeholderData: keepPreviousData });
  const rows = list.data?.items ?? [];
  useEffect(() => {
    for (const r of list.data?.items ?? []) known.current.set(r.id, { name: r.name, code: r.code });
  }, [list.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selected.size && !document.querySelector('[role="dialog"]')) setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  // ── Filter options (from the institution's structure), each narrowed by the ones before it ──
  const degreeName = (id: string) => s?.degrees.find((d) => d.id === id)?.shortName ?? '';
  const under = (degreeId: string) => !picks.degree.length || picks.degree.includes(degreeId);
  const batchOptions: MultiOption[] = (s?.batches ?? [])
    .filter((b) => under(b.degreeId))
    .sort((a, b) => b.admissionYear - a.admissionYear || degreeName(a.degreeId).localeCompare(degreeName(b.degreeId)))
    .map((b) => ({ value: b.id, label: b.label, hint: [degreeName(b.degreeId), b.status === 'UPCOMING' && 'Starting'].filter(Boolean).join(' · '), group: b.status === 'GRADUATED' ? 'passed' : 'current' }));
  const degreeOptions: MultiOption[] = (s?.degrees ?? []).map((d) => ({ value: d.id, label: d.shortName, hint: d.name }));
  const departmentOptions: MultiOption[] = (s?.departments ?? []).filter((d) => under(d.degreeId)).map((d) => ({ value: d.id, label: d.code, hint: `${degreeName(d.degreeId)} · ${d.name}` }));
  const sectionOptions: MultiOption[] = (() => {
    if (!s) return [];
    const seen = new Map<string, MultiOption & { order: number }>();
    for (const x of s.sections) {
      const b = s.batches.find((y) => y.id === x.batchId);
      if (!b || !under(b.degreeId) || !isCurrentSection(s, x)) continue;
      if (picks.department.length && !picks.department.includes(x.departmentId)) continue;
      if (picks.batch.length && !picks.batch.includes(x.batchId)) continue;
      const key = sectionKey(x);
      if (!seen.has(key)) seen.set(key, { value: key, label: `${t('label.section')} ${x.name}`, hint: [s.departments.find((d) => d.id === x.departmentId)?.code, b.label].filter(Boolean).join(' · '), order: b.admissionYear });
    }
    return [...seen.values()].sort((a, b) => b.order - a.order || (a.hint ?? '').localeCompare(b.hint ?? '') || a.label.localeCompare(b.label)).map(({ order: _order, ...o }) => o);
  })();
  const codeOptions: MultiOption[] = (codes.data?.items ?? []).map((x) => ({ value: x.code, label: x.code, hint: [x.name, x.department].filter(Boolean).join(' · ') }));
  const roleFilter: MultiOption[] = roleOptions.map((r) => ({ value: r.key, label: r.name }));
  const pick = (key: keyof Picks) => (v: string[]) => setPicks((cur) => ({ ...cur, [key]: v }));
  // Narrowing a filter drops the values below it that no longer belong (degree → departments, batches, sections).
  const pickDegrees = (v: string[]) =>
    setPicks((cur) => ({
      ...cur,
      degree: v,
      department: v.length ? cur.department.filter((id) => v.includes(s?.departments.find((d) => d.id === id)?.degreeId ?? '')) : cur.department,
      batch: v.length ? cur.batch.filter((id) => v.includes(s?.batches.find((b) => b.id === id)?.degreeId ?? '')) : cur.batch,
      section: v.length ? [] : cur.section,
    }));
  const pickBatches = (v: string[]) => setPicks((cur) => ({ ...cur, batch: v, section: v.length ? cur.section.filter((k) => v.includes(k.split('|')[1]!)) : cur.section }));
  const pickDepartments = (v: string[]) => setPicks((cur) => ({ ...cur, department: v, section: v.length ? cur.section.filter((k) => v.includes(k.split('|')[0]!)) : cur.section }));
  const activeFilters = Object.values(picks).filter((v) => v.length > 0).length + (sectionLink ? 1 : 0);
  const filtering = !!q || activeFilters > 0 || !!account || recentOnly;
  const clearFilters = () => {
    setPicks(NONE);
    setSectionLink(null);
  };
  const clearAll = () => {
    setSearch('');
    clearFilters();
    setAccount(null);
    setRecentOnly(false);
    router.replace(isStudents ? '/people' : '/people?group=staff', { scroll: false });
  };
  const switchTab = (next: 'students' | 'staff' | 'reports') => {
    if (next === tab) return;
    setTab(next);
    if (next === 'reports') return router.replace('/people?tab=reports', { scroll: false });
    if (next !== group) {
      setGroup(next);
      clearFilters();
      setAccount(null);
      setRecentOnly(false);
      setSearch('');
    }
    router.replace(next === 'staff' ? '/people?group=staff' : '/people', { scroll: false });
  };

  // ── Tiles: counts for this tab; click Active / Inactive / Recently added to filter ──
  const sum = summary.data?.inGroup ?? summary.data;
  const activeCount = sum ? sum.active + sum.pending : undefined;
  const share = (n: number | undefined) => (sum && sum.total ? (n ?? 0) / sum.total : 0);
  const pct = (n: number | undefined) => `${Math.round(share(n) * 100)}%`;
  const toggleAccount = (v: AccountState) => setAccount((cur) => (cur === v ? null : v));
  const groupNoun = isStudents ? t('label.student', { plural: true, lower: true }) : 'staff';

  const canToggle = can('core.people.delete');
  const canEditPeople = can('core.people.edit');
  // Ticking is for the bulk actions — editing ones, or deleting.
  const canSelect = canEditPeople || canToggle;

  // Row actions
  const setActive = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => api.post(`/people/${v.id}/deactivate`, { reactivate: v.active }),
    onSuccess: (_r, v) => {
      toast({
        message: v.active ? 'Account reactivated' : 'Account deactivated — they’re signed out everywhere',
        undo: v.active ? undefined : () => setActive.mutateAsync({ id: v.id, active: true }).then(() => undefined),
      });
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const sendOne = useMutation({
    mutationFn: (id: string) => api.post<{ status: string }>(`/people/${id}/invite`),
    onSuccess: (r) => {
      toast({ message: r.status === 'BOUNCED' ? 'The invite bounced — check the email address' : 'Invite sent', tone: r.status === 'BOUNCED' ? 'error' : undefined });
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const resetPw = useMutation({
    mutationFn: (id: string) => api.post(`/people/${id}/reset-password`),
    onSuccess: () => toast({ message: 'Password reset link sent' }),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const editPerson = async (id: string) => {
    try {
      setEditing(await api.get<PersonDetail>(`/people/${id}`));
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };
  const invite = useMutation({
    mutationFn: (ids: string[]) => api.post<{ queued: number; skipped: number }>('/people/bulk/invite', { ids }),
    onSuccess: (r) => {
      toast({ message: `${r.queued} invite${r.queued === 1 ? '' : 's'} queued${r.skipped ? ` · ${r.skipped} already active` : ''}` });
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const access = useMutation({
    mutationFn: (v: { moduleKey: string; enabled: boolean; ids: string[] }) => api.post<{ updated: number }>('/people/bulk/module-access', v),
    onSuccess: (r, v) => {
      toast({ message: `${me?.modules.find((m) => m.key === v.moduleKey)?.name} ${v.enabled ? 'on' : 'off'} for ${r.updated} people`, undo: () => access.mutateAsync({ ...v, enabled: !v.enabled }).then(() => undefined) });
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
  });
  // Module access: the modules' own role categories (built in — Placement, LMS, Hall booking …) that you have.
  const roleCats = useQuery({ queryKey: ['fields', 'role-categories'], queryFn: () => api.get<{ items: Array<{ key: string; name: string; module: string | null }> }>('/fields/role-categories'), staleTime: 60_000 });
  const accessModules = (roleCats.data?.items ?? []).filter((c) => c.module && me?.modules.some((m) => m.key === c.module));

  // Everyone the filters match (up to 2,000), for the bulk actions.
  const filterQuery = { group, q: q || undefined, ...classQuery, codes: csv(picks.code), roles: csv(picks.role), statuses: account ? STATUSES_OF[account].join(',') : undefined, addedWithin: recentOnly ? RECENT_DAYS : undefined, signedIn };
  const selectMatching = useMutation({
    mutationFn: () => api.get<{ total: number; items: Array<{ id: string; name: string; code: string | null }> }>('/people/ids', filterQuery),
    onSuccess: (r) => {
      for (const x of r.items) known.current.set(x.id, { name: x.name, code: x.code });
      setSelected(new Set(r.items.map((x) => x.id)));
      if (r.total > r.items.length) toast({ message: `Selected the first ${fmt.int(r.items.length)} of ${fmt.int(r.total)} — narrow the filters for the rest`, tone: 'info' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const bulkActive = useMutation({
    mutationFn: (v: { ids: string[]; active: boolean }) => api.post<{ updated: number; skipped: number; ids: string[] }>('/people/bulk/active', v),
    onSuccess: (r, v) => {
      toast({
        message: v.active ? `${fmt.plural(r.updated, 'person', 'people')} active again` : `${fmt.plural(r.updated, 'person', 'people')} made inactive — signed out everywhere${r.skipped ? ` · ${r.skipped} skipped` : ''}`,
        undo: v.active || !r.ids.length ? undefined : () => bulkActive.mutateAsync({ ids: r.ids, active: true }).then(() => undefined),
      });
      if (!v.active) {
        setSelected(new Set());
        setBulkDeleting(false);
      }
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const ids = [...selected];
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someOnPage = rows.some((r) => selected.has(r.id));
  const togglePage = (on: boolean) => setSelected((cur) => { const n = new Set(cur); rows.forEach((r) => (on ? n.add(r.id) : n.delete(r.id))); return n; });
  const toggleRow = (id: string, on: boolean) => setSelected((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const first = ((list.data?.page ?? page) - 1) * pageSize;

  return (
    <div className={styles.wrap}>
      <PageBar crumbs={['Institution', 'People']} />
      <PageTabs
        label="People"
        value={tab}
        onChange={switchTab}
        items={[
          { value: 'students', label: t('label.student', { plural: true }), icon: 'user', count: summary.data?.students },
          { value: 'staff', label: 'Staff', icon: 'building', count: summary.data ? summary.data.total - summary.data.students : undefined },
          { value: 'reports', label: 'Reports', icon: 'chart' },
        ]}
      />
      {tab === 'reports' ? (
        <div className={styles.content} role="tabpanel" aria-label="Reports">
          <PeopleReport
            initialWho={group}
            structure={s}
            roles={(rolesQ.data?.items ?? []).filter((r) => !r.waiting).map((r) => ({ key: r.key, name: r.name, student: r.group === 'Students' || r.personKind === 'STUDENT' }))}
          />
        </div>
      ) : (
      <div className={styles.content} role="tabpanel" aria-label={isStudents ? t('label.student', { plural: true }) : 'Staff'}>
        <StatTiles label="Accounts">
          <StatTile index={0} label={isStudents ? `Total ${groupNoun}` : 'Total staff'} tone="indigo" icon="user" value={sum?.total} ratio={sum ? share(activeCount) : undefined} ratioLabel={`${pct(activeCount)} active`} onClick={() => (setAccount(null), setRecentOnly(false))} />
          <StatTile index={1} label="Active" tone="green" icon="check" value={activeCount} ratio={sum ? share(activeCount) : undefined} ratioLabel={sum?.pending ? `${pct(activeCount)} of ${groupNoun} · ${fmt.int(sum.pending)} not signed in yet` : `${pct(activeCount)} of ${groupNoun}`} onClick={() => toggleAccount('active')} active={account === 'active'} />
          <StatTile index={2} label="Inactive" tone="slate" icon="lock" value={sum?.inactive} ratio={sum ? share(sum.inactive) : undefined} ratioLabel={`${pct(sum?.inactive)} are switched off`} onClick={() => toggleAccount('inactive')} active={account === 'inactive'} />
          <StatTile index={3} label="Recently added" tone="cyan" icon="plus" value={sum?.recent} ratio={sum ? share(sum.recent) : undefined} ratioLabel={`Added in the last ${RECENT_DAYS} days`} onClick={() => setRecentOnly((v) => !v)} active={recentOnly} />
        </StatTiles>

        <section className={styles.directory} aria-label={isStudents ? t('label.student', { plural: true }) : 'Staff'}>
          {/* A wide search, "Show filters" and Add person on one row; the filters open on the next and share its width. */}
          <div className={styles.toolbar}>
            <SearchField value={search} onChange={setSearch} label="Search people" placeholder={isStudents ? 'Search by name, roll number, email or mobile' : 'Search by name, employee ID, email or mobile'} className={styles.search} />
            <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={activeFilters} controls="people-filters" />
            {can('core.people.create') && (
              <>
                <ButtonLink href={isStudents ? '/people/import' : '/people/import?group=staff'} icon="upload" className={styles.secondary}>Bulk upload</ButtonLink>
                <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)} className={styles.primary}>{isStudents ? `Add ${t('label.student', { lower: true })}` : 'Add staff'}</Button>
              </>
            )}
          </div>
          {showFilters && (
            <div id="people-filters" className={styles.filterRow} role="group" aria-label="Filter people">
              {!isStudents && roleFilter.length > 0 && <MultiSelect icon="person" label="Role" allLabel="All roles" options={roleFilter} value={picks.role} onChange={pick('role')} searchable panelWidth={260} className={styles.filter} />}
              {isStudents && <MultiSelect icon="calendar" label={t('label.batch')} allLabel={`All ${t('label.batch', { plural: true, lower: true })}`} options={batchOptions} groups={BATCH_GROUPS} value={picks.batch} onChange={pickBatches} searchable panelWidth={280} className={styles.filter} empty="No batches set up yet" />}
              <MultiSelect icon="tree" label={t('label.degree')} allLabel={`All ${t('label.degree', { plural: true, lower: true })}`} options={degreeOptions} value={picks.degree} onChange={pickDegrees} panelWidth={260} className={styles.filter} empty="No degrees set up yet" />
              <MultiSelect icon="building" label={t('label.department')} allLabel={`All ${t('label.department', { plural: true, lower: true })}`} options={departmentOptions} value={picks.department} onChange={pickDepartments} searchable panelWidth={300} className={styles.filter} empty="No departments set up yet" />
              {isStudents && <MultiSelect icon="columns" label={t('label.section')} allLabel={`All ${t('label.section', { plural: true, lower: true })}`} options={sectionOptions} value={picks.section} onChange={pick('section')} searchable panelWidth={260} className={styles.filter} empty="No sections in these classes" />}
              <MultiSelect icon="tag" label={isStudents ? 'Roll number' : 'Employee ID'} allLabel={isStudents ? 'All roll numbers' : 'All employee IDs'} options={codeOptions} value={picks.code} onChange={pick('code')} searchable panelWidth={300} className={styles.filter} empty={codes.data ? (isStudents ? 'No roll numbers in these classes' : 'No employee IDs for these filters') : 'Loading…'} />
              {/* Signed in at least once, or never yet — an account reads Active either way until they do. */}
              <MultiSelect
                icon="lock"
                label="Sign-in"
                allLabel="Signed in or not"
                options={[
                  { value: 'yes', label: 'Signed in', hint: 'At least once', count: list.data?.signedInCounts?.yes },
                  { value: 'no', label: 'Never signed in', hint: 'Not yet', count: list.data?.signedInCounts?.no },
                ]}
                value={picks.signin}
                onChange={pick('signin')}
                panelWidth={240}
                className={styles.filter}
              />
              {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
            </div>
          )}

          {/* The last delete can be undone for 15 minutes. */}
          {lastDelete && (
            <p className={cx(styles.selectLine, styles.undoLine)}>
              <span>
                {lastDelete.label} deleted · you can undo it until <b className="num">{fmt.time12(lastDelete.until)}</b>
              </span>
              <button type="button" disabled={undoDelete.isPending} onClick={() => undoDelete.mutate(lastDelete)}>
                {undoDelete.isPending ? 'Bringing back…' : 'Undo delete'}
              </button>
            </p>
          )}
          {list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : !list.data ? (
            <TableSkeleton />
          ) : !rows.length ? (
            <EmptyState
              title={filtering ? 'No one matches' : `No ${groupNoun} yet`}
              className={styles.empty}
              actions={
                filtering ? (
                  <Button icon="x" onClick={clearAll}>Clear filters</Button>
                ) : can('core.people.create') ? (
                  <>
                    <ButtonLink variant="primary" icon="upload" href={isStudents ? '/people/import' : '/people/import?group=staff'}>Bulk upload</ButtonLink>
                    <Button icon="plus" onClick={() => setAddOpen(true)}>{isStudents ? `Add one ${t('label.student', { lower: true })}` : 'Add one staff member'}</Button>
                  </>
                ) : undefined
              }
            >
              {filtering ? 'Try another search or change the filters.' : 'One account per person — modules read it, nothing is entered twice.'}
            </EmptyState>
          ) : (
            <>
              {/* Everyone on the page ticked → offer everyone the filters match. */}
              {canSelect && allOnPage && list.data.total > rows.length && (
                <p className={styles.selectLine}>
                  {selected.size >= list.data.total ? (
                    <>
                      <span>All <b className="num">{fmt.int(selected.size)}</b> {groupNoun} that match are selected.</span>
                      <button type="button" onClick={() => setSelected(new Set())}>Clear selection</button>
                    </>
                  ) : (
                    <>
                      <span>All <b className="num">{fmt.int(rows.length)}</b> on this page are selected.</span>
                      <button type="button" disabled={selectMatching.isPending} onClick={() => selectMatching.mutate()}>
                        {selectMatching.isPending ? 'Selecting…' : `Select all ${fmt.int(list.data.total)} ${groupNoun} that match`}
                      </button>
                    </>
                  )}
                </p>
              )}
            <div className={cx(styles.scroll, list.isFetching && list.isPlaceholderData && styles.fetching)} role="region" aria-label="People table" tabIndex={0}>
              <table className={styles.table}>
                <caption className="sr-only">{isStudents ? 'Students with programme, batch and section, contact and account status' : 'Staff with department, role, contact and account status'}</caption>
                <colgroup>
                  {canSelect && <col className={styles.colCheck} />}
                  <col className={styles.colIndex} />
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '24%' }} />
                  <col style={{ width: isStudents ? 130 : '16%' }} />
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
                    <th scope="col" className={styles.index}>S.No</th>
                    <th scope="col" aria-sort={ariaSort('name', 'roll')}>
                      <SortPair top={{ key: 'name', label: 'Name' }} sub={{ key: 'roll', label: isStudents ? 'Roll no.' : 'Employee ID' }} sort={sort} onSort={sortBy} />
                    </th>
                    <th scope="col" aria-sort={ariaSort('degree', 'department')}>
                      <SortPair top={{ key: 'degree', label: t('label.degree') }} sub={{ key: 'department', label: t('label.department') }} sort={sort} onSort={sortBy} />
                    </th>
                    {isStudents ? (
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
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody key={`${group}-${list.data.page}-${sort.key}-${sort.dir}`}>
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
                              <button type="button" className={styles.personName} onClick={() => setViewing(r.id)} title={`Open ${r.name}`}>{r.name}</button>
                              <span className={styles.sub}>{r.code ? <code>{r.code}</code> : isStudents ? 'No roll number' : r.designation || 'No employee ID'}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          {r.department || r.degree ? (
                            // The degree, the department's name under it (no codes); staff without a degree: their department.
                            <div className={styles.stack}>
                              <span className={styles.strong}>{r.degree ?? r.department?.name}</span>
                              {r.degree && <span className={styles.sub} title={r.department?.name}>{r.department?.name ?? '—'}</span>}
                            </div>
                          ) : (
                            <span className={styles.none}>—</span>
                          )}
                        </td>
                        <td>
                          {isStudents ? (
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
                            <a href={`mailto:${r.email}`} className={styles.contact} title={r.email}><Icon name="mail" size={12} /><span>{r.email}</span></a>
                            {r.mobile ? <a href={`tel:${r.mobile.replace(/[^\d+]/g, '')}`} className={cx(styles.contact, styles.contactSub)}><Icon name="phone" size={12} /><span className="num">{r.mobile}</span></a> : <span className={cx(styles.sub, styles.none)}>No mobile</span>}
                          </div>
                        </td>
                        <td>
                          <span className={styles.statusCell}>
                            <Toggle checked={active} disabled={!canToggle || setActive.isPending} onChange={(v) => setActive.mutate({ id: r.id, active: v })} label={active ? `Deactivate ${r.name}` : `Reactivate ${r.name}`} />
                            <span className={styles.statusText} style={{ color: STATUS_META[active ? 'ACTIVE' : 'DISABLED'].color }}>{active ? 'Active' : 'Inactive'}</span>
                          </span>
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            <RowMenu label={`Actions for ${r.name}`}>
                              {(close) => (
                                <>
                                  <RowMenuButton icon="eye" onClick={() => (close(), setViewing(r.id))}>View details</RowMenuButton>
                                  {canEditPeople && <RowMenuButton icon="edit" onClick={() => (close(), void editPerson(r.id))}>Edit</RowMenuButton>}
                                  {canEditPeople && r.status !== 'ACTIVE' && (
                                    <RowMenuButton icon="mail" disabled={r.status === 'DISABLED'} hint={r.status === 'DISABLED' ? 'Inactive' : undefined} onClick={() => (close(), sendOne.mutate(r.id))}>
                                      {r.status === 'NOT_INVITED' ? 'Send invite' : 'Resend invite'}
                                    </RowMenuButton>
                                  )}
                                  {canEditPeople && r.status === 'ACTIVE' && <RowMenuButton icon="lock" onClick={() => (close(), resetPw.mutate(r.id))}>Send password reset</RowMenuButton>}
                                  {canToggle && (
                                    <>
                                      <RowMenuSeparator />
                                      <RowMenuButton icon="trash" danger onClick={() => (close(), setDeleting(r))}>Delete…</RowMenuButton>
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
            </>
          )}
          {list.data && list.data.total > 0 && <ListPager total={list.data.total} page={list.data.page} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="person" many="people" />}
        </section>
      </div>
      )}
      <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
        {canSend && (
          <BulkButton icon="inbox" onClick={() => setSending(true)}>
            Send notification
          </BulkButton>
        )}
        <BulkButton icon="mail" onClick={() => invite.mutate(ids)}>
          Send invite
        </BulkButton>
        {accessModules.length > 0 && (
          <Menu
            placement="top"
            dark
            trigger={({ toggle }) => (
              <BulkButton onClick={toggle}>
                Module access <Icon name="chevDown" size={12} />
              </BulkButton>
            )}
          >
            {(close) =>
              accessModules.map((c) => (
                <Fragment key={c.key}>
                  <MenuLabel dark>{c.name}</MenuLabel>
                  <MenuItem dark onClick={() => { access.mutate({ moduleKey: c.module!, enabled: true, ids }); close(); }}>
                    Turn on
                  </MenuItem>
                  <MenuItem dark onClick={() => { access.mutate({ moduleKey: c.module!, enabled: false, ids }); close(); }}>
                    Turn off
                  </MenuItem>
                </Fragment>
              ))
            }
          </Menu>
        )}
        {isStudents && <BulkButton onClick={() => setMoveOpen(true)}>Move {t('label.section', { lower: true })}</BulkButton>}
        {canToggle && (
          <>
            <BulkButton icon="lock" disabled={bulkActive.isPending} onClick={() => bulkActive.mutate({ ids, active: false })}>
              Make inactive
            </BulkButton>
            <BulkButton icon="trash" danger onClick={() => setBulkDeleting(true)}>
              Delete {fmt.int(selected.size)}…
            </BulkButton>
          </>
        )}
      </BulkBar>

      {sending && (
        <SendNoticeDialog
          userIds={ids}
          names={ids.map((id) => known.current.get(id)?.name).filter((n): n is string => !!n)}
          from={isStudents ? 'People → Students' : 'People → Staff'}
          onClose={() => setSending(false)}
          onSent={() => setSelected(new Set())}
        />
      )}
      <Drawer open={!!viewing} onClose={() => setViewing(null)} title="Person details" width={440}>
        {viewing && <PersonInspector id={viewing} onEdit={(p) => setEditing(p)} />}
      </Drawer>
      <DeletePersonDialog person={deleting} onClose={() => setDeleting(null)} onDeleted={onDeleted} />
      {bulkDeleting && (
        <BulkDeleteDialog
          ids={ids}
          known={known.current}
          onClose={() => setBulkDeleting(false)}
          onMakeInactive={() => bulkActive.mutate({ ids, active: false })}
          inactivePending={bulkActive.isPending}
          onDone={() => setSelected(new Set())}
          onDeleted={onDeleted}
        />
      )}
      <AddPersonDrawer open={addOpen} group={group} onClose={() => { setAddOpen(false); if (params.get('add')) router.replace(isStudents ? '/people' : '/people?group=staff'); }} />
      <AddPersonDrawer open={!!editing} onClose={() => setEditing(null)} editing={editing} />
      {s && <MoveSectionDialog open={moveOpen} onClose={() => setMoveOpen(false)} ids={ids} s={s} rows={rows} onDone={() => setSelected(new Set())} />}
    </div>
  );
}

function MoveSectionDialog({ open, onClose, ids, s, rows, onDone }: { open: boolean; onClose: () => void; ids: string[]; s: Structure; rows: PersonRow[]; onDone: () => void }) {
  const t = useTerm();
  const qc = useQueryClient();
  const toast = useToast();
  const details = useQuery({ queryKey: ['people', 'move', ids], queryFn: () => Promise.all(ids.slice(0, 50).map((id) => api.get<PersonDetail>(`/people/${id}`))), enabled: open && ids.length > 0 });
  const keys = new Set(details.data?.filter((d) => d.kind === 'STUDENT').map((d) => `${d.academic.department?.id}|${d.academic.batch?.id}`));
  const single = keys.size === 1 ? [...keys][0]!.split('|') : null;
  const sections = single ? s.sections.filter((x) => x.departmentId === single[0] && x.batchId === single[1] && isCurrentSection(s, x)) : [];
  const [target, setTarget] = useState('');
  const m = useMutation({
    mutationFn: () => api.post<{ moved: number; skipped: number; previous: Array<{ id: string; sectionId: string | null }> }>('/people/bulk/move-section', { ids, sectionId: target }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      toast({
        message: `Moved ${r.moved} to ${t('label.section')} ${sections.find((x) => x.id === target)?.name}${r.skipped ? ` · ${r.skipped} skipped` : ''}`,
        undo: async () => {
          await api.post('/people/bulk/move-section/undo', { previous: r.previous });
          void qc.invalidateQueries({ queryKey: ['people'] });
        },
      });
      onDone();
      onClose();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Move ${ids.length} to another ${t('label.section', { lower: true })}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!target} loading={m.isPending} onClick={() => m.mutate()}>
            Move
          </Button>
        </>
      }
    >
      {details.isLoading ? (
        <SkeletonLines rows={2} />
      ) : !single ? (
        <p className="text-13 text-ink-3">Pick {t('label.student', { plural: true, lower: true })} from one {t('label.department', { lower: true })} and {t('label.batch', { lower: true })} — {t('label.section', { plural: true, lower: true })} belong to both.</p>
      ) : (
        <Field label={t('label.section')}>
          {(id) => (
            <Select id={id} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose</option>
              {sections.map((x) => (
                <option key={x.id} value={x.id}>
                  {t('label.section')} {x.name} · {x.students} {t('label.student', { plural: true, lower: true })}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </Dialog>
  );
}

export default function Page() {
  return (
    <Suspense>
      <PeopleDirectory />
    </Suspense>
  );
}

const LAST_DELETE = 'kalvi.people.lastDelete';
