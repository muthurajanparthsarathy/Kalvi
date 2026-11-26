'use client';

/**
 * Placement → Registrations (requirements §8): how far each class has got with placement registration this season —
 * Registered → DPC verification (department checked documents and marks) → PC confirmation (placement cell confirmed;
 * confirmed students enter drive eligibility). Tiles filter by stage; filters (status, batch — current and passed-out,
 * degree, department, section) sit open on the page and stretch to fill the row. The table groups sections under their
 * department; "Student-wise list" (beside the Section filter) lists every student as a plain row in its place — there a
 * wide search leads, "Show filters" opens the filters (plus Roll number) on the next row. Counts and names in the class table open their students the same way. The view and filters live in the URL.
 * In the student list, staff tick students (or all of them shown) and, from the bottom bar: approve them (one stage each —
 * DPC verification or PC confirmation, where it's the viewer's step), send them back with a note, or "Send notification".
 * Reports (?tab=reports): the class-wise summary and the student-wise list as printable reports.
 * Every heading of both tables sorts (up/down arrows); until one is clicked, classes keep their order (final year first).
 */
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar, BulkButton, Button, ButtonLink, Checkbox, EmptyState, ErrorState, MultiSelect, Notice, Skeleton, type MultiGroup, type MultiOption } from '@/components/ui';
import { SendNoticeDialog, useCanSendNotices, type NoticeDraft } from '@/components/people/SendNotice';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ClearFilters, ListPager, SearchField } from '@/components/placement/ListControls';
import { FiltersToggle, SortButton, SortPair, StudentCell, useTableSort } from '@/components/placement/drives/workspace/shared';
import { PageTabs } from '@/components/placement/PageTabs';
import { Reviewers } from '@/components/placement/registrations/Reviewers';
import { RegistrationReports, type ReportKind } from '@/components/placement/registrations/RegistrationReports';
import { BulkApproveDialog, BulkSendBackDialog } from '@/components/placement/registrations/BulkReview';
import type { ReviewersData } from '@/components/placement/registrations/model';
import rs from '@/components/reports/report.module.css';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Options, OptionsInUse } from '@/lib/placementDrives';
import type { ReviewStatus } from '@/lib/placementHub';
import { useCan } from '@/lib/session';
import styles from './registrations.module.css';

type Group = {
  key: string;
  batchId: string | null;
  batch: string;
  batchStatus: string | null;
  degreeId: string | null;
  degree: string;
  departmentId: string | null;
  department: string;
  departmentName: string;
  sectionId: string | null;
  section: string;
  total: number;
  registered: number;
  notRegistered: number;
  verified: number;
  notVerified: number;
  confirmed: number;
  notConfirmed: number;
};
type Counts = Pick<Group, 'total' | 'registered' | 'notRegistered' | 'verified' | 'notVerified' | 'confirmed' | 'notConfirmed'>;
type Dashboard = { season: { name: string }; items: Group[]; totals: Counts };
type StageKey = Exclude<keyof Counts, 'total'>;
/** A department within a batch and degree, with its sections. */
type DeptGroup = { key: string; head: Group; sections: Group[]; total: number };
/** One student of the season, as the registration list returns them. */
type Student = Pick<Group, 'batchId' | 'batch' | 'batchStatus' | 'degreeId' | 'degree' | 'departmentId' | 'department' | 'departmentName' | 'sectionId' | 'section'> & {
  userId: string;
  name: string;
  image: string | null;
  roll: string | null;
  registration: 'Not started' | 'Draft' | 'Submitted';
  submitted: boolean;
  documents: { total: number; approved: number; rejected: number; pending: number };
  reviewStatus: ReviewStatus;
  /** The next step (DPC verification or PC confirmation) is this viewer's. */
  canAct: boolean;
  /** This viewer can still review documents or send it back, though the step isn't theirs now. */
  canEdit?: boolean;
  /** Who the next step waits for (the class's DPC or PC reviewers). */
  pendingWith?: string | null;
};
type StudentPage = { items: Student[]; total: number; pageCount: number };
type View = 'classes' | 'students';
/** The filters both views share. */
type Filters = { stages: string[]; batches: string[]; degrees: string[]; departments: string[]; sections: string[] };
const NO_FILTERS: Filters = { stages: [], batches: [], degrees: [], departments: [], sections: [] };
type Tone = 'ok' | 'warn' | 'muted';

/** The six stage columns, in pairs; `tone` colours the count. */
const STAGES: Array<{ key: StageKey; label: string; tone: Tone; pair: string }> = [
  { key: 'registered', label: 'Registered', tone: 'ok', pair: 'reg' },
  { key: 'notRegistered', label: 'Not registered', tone: 'muted', pair: 'reg' },
  { key: 'verified', label: 'Verified', tone: 'ok', pair: 'dpc' },
  { key: 'notVerified', label: 'Not verified', tone: 'warn', pair: 'dpc' },
  { key: 'confirmed', label: 'Confirmed', tone: 'ok', pair: 'pc' },
  { key: 'notConfirmed', label: 'Not confirmed', tone: 'warn', pair: 'pc' },
];
const STAGE_GROUPS: MultiGroup[] = [
  { key: 'reg', label: 'Registration' },
  { key: 'dpc', label: 'DPC verification' },
  { key: 'pc', label: 'PC confirmation' },
  { key: 'you', label: 'Your step' },
];
/** Student list only: registrations whose next step (DPC verification or PC confirmation) is the viewer's. */
const YOURS = 'yours';
const BATCH_GROUPS: MultiGroup[] = [
  { key: 'current', label: 'Current batches', empty: 'No current batches' },
  { key: 'passed', label: 'Passed out batches', empty: 'No passed-out batches yet' },
];
const PAGE_SIZES = [25, 50, 100];
const csv = (v: string[]) => (v.length ? v.join(',') : undefined);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const pctOf = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%');
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const sectionText = (s: string) => (s === '—' ? 'No section' : s);
const pass = (picked: string[], id: string | null) => !picked.length || (!!id && picked.includes(id));
/** The student search: name or roll number. */
const matches = (q: string, x: { name: string; roll: string | null }) => {
  const t = q.trim().toLowerCase();
  return !t || x.name.toLowerCase().includes(t) || (x.roll ?? '').toLowerCase().includes(t);
};

/** Where a student stands at each stage — the same rules as the class counts. */
function stagesOf(x: Student): Record<StageKey, boolean> {
  const verified = x.submitted && (x.reviewStatus === 'VERIFIED' || x.reviewStatus === 'APPROVED');
  const confirmed = x.submitted && x.reviewStatus === 'APPROVED';
  return { registered: x.submitted, notRegistered: !x.submitted, verified, notVerified: x.submitted && !verified, confirmed, notConfirmed: x.submitted && !confirmed };
}
/** Current batches before passed-out ones, oldest (final year, the placement batch) first; then degree, department, section. */
const classOrder = (a: Pick<Group, 'batchStatus' | 'batch' | 'degree' | 'department' | 'section'>, b: typeof a) =>
  (a.batchStatus === 'GRADUATED' ? 1 : 0) - (b.batchStatus === 'GRADUATED' ? 1 : 0) || numeric(a.batch, b.batch) || a.degree.localeCompare(b.degree) || a.department.localeCompare(b.department) || numeric(a.section, b.section);
/** Rows of a table that merge down while `keyOf` stays the same: how many rows the cell at `i` spans (0 = merged above). */
function spanOf<T>(rows: T[], i: number, keyOf: (x: T) => string) {
  if (i > 0 && keyOf(rows[i - 1]!) === keyOf(rows[i]!)) return 0;
  let n = 1;
  while (i + n < rows.length && keyOf(rows[i + n]!) === keyOf(rows[i]!)) n++;
  return n;
}
const kBatch = (g: Pick<Group, 'batchId'>) => `${g.batchId}`;
const kDegree = (g: Pick<Group, 'batchId' | 'degreeId'>) => `${g.batchId}|${g.degreeId}`;
const kDept = (g: Pick<Group, 'batchId' | 'degreeId' | 'departmentId'>) => `${g.batchId}|${g.degreeId}|${g.departmentId}`;

/** A count that opens its students in the table; zero is quiet. */
function Count({ n, tone, onOpen }: { n: number; tone: Tone; onOpen: () => void }) {
  if (!n) return <span className={styles.zero}>0</span>;
  return (
    <button type="button" onClick={onOpen} className={cx(styles.count, tone === 'ok' ? styles.countOk : tone === 'warn' ? styles.countWarn : styles.countMuted)} title="Show these students">
      {fmt.int(n)}
    </button>
  );
}

/** A student's stage as a pill, in the count colours. */
function Pill({ tone, children, title }: { tone: Tone; children: string; title?: string }) {
  return <span className={cx(styles.pill, tone === 'ok' ? styles.countOk : tone === 'warn' ? styles.countWarn : styles.countMuted)} title={title}>{children}</span>;
}

/** Documents still open while DPC verification is pending. */
/** What "Edit approval" lets this viewer do at the registration's step. */
const editTitle = (x: Student) =>
  x.reviewStatus === 'APPROVED'
    ? `Confirmed — send ${x.name}’s registration back if something is wrong (PC)`
    : x.reviewStatus === 'VERIFIED'
      ? `You verified it — change your verification or send it back before the PC confirms (DPC)`
      : x.reviewStatus === 'CHANGES_REQUIRED'
        ? `Sent back — waiting for ${x.name} to correct and resubmit; review replaced documents (DPC)`
        : `Review ${x.name}’s documents (DPC)`;

function docsLine(d: Student['documents']) {
  if (!d.total) return 'No documents';
  if (d.rejected) return `${fmt.int(d.rejected)} rejected`;
  if (d.pending) return `${fmt.int(d.pending)} of ${fmt.int(d.total)} to review`;
  return `All ${fmt.int(d.total)} approved`;
}

// ── Sorting: until a heading is clicked, rows keep the class order ──
const DEFAULT_SORT = { key: 'default', dir: 'asc' as const };
/** Blanks (not registered yet) sort last either way. */
const nullsLast = (a: number | string | null, b: number | string | null, dir: number) =>
  a == null || b == null ? (a == null && b == null ? 0 : a == null ? 1 : -1) : dir * (typeof a === 'number' && typeof b === 'number' ? a - b : numeric(String(a), String(b)));
// Ascending puts what still needs work first.
const regRank = (x: Student) => (x.submitted ? 2 : x.registration === 'Draft' ? 1 : 0);
const dpcRank = (x: Student) => (!x.submitted ? null : stagesOf(x).verified ? 2 : x.reviewStatus === 'CHANGES_REQUIRED' ? 0 : 1);
const pcRank = (x: Student) => (!x.submitted ? null : stagesOf(x).confirmed ? 2 : stagesOf(x).verified ? 1 : 0);
const STUDENT_SORTS: Record<string, (a: Student, b: Student, dir: number) => number> = {
  name: (a, b, dir) => dir * a.name.localeCompare(b.name),
  roll: (a, b, dir) => nullsLast(a.roll, b.roll, dir),
  batch: (a, b, dir) => dir * numeric(a.batch, b.batch),
  degree: (a, b, dir) => dir * a.degree.localeCompare(b.degree),
  department: (a, b, dir) => dir * a.department.localeCompare(b.department),
  section: (a, b, dir) => dir * numeric(a.section, b.section),
  registration: (a, b, dir) => dir * (regRank(a) - regRank(b)),
  dpc: (a, b, dir) => nullsLast(dpcRank(a), dpcRank(b), dir),
  pc: (a, b, dir) => nullsLast(pcRank(a), pcRank(b), dir),
};
/** A class row's value for a heading (the stage columns are counts). */
const classValue = (g: Group, key: string): string | number =>
  key === 'batch' ? g.batch : key === 'degree' ? g.degree : key === 'department' ? g.department : key === 'section' ? g.section : (g[key as StageKey] ?? 0);

/** Every student of the season (the list pages at 500); the page filters them locally. */
function useAllStudents(enabled: boolean) {
  return useQuery({
    queryKey: ['placement', 'registrations', 'list', 'all'],
    queryFn: async () => {
      const get = (page: number) => api.get<StudentPage>('/placement/registrations', { page, pageSize: 500 });
      const first = await get(1);
      const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => get(i + 2)));
      return [first, ...rest].flatMap((p) => p.items);
    },
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

function Registrations() {
  const params = useSearchParams();
  const listOf = (k: string) => params.get(k)?.split(',').filter(Boolean) ?? [];
  const [view, setView] = useState<View>(() => (params.get('view') === 'students' ? 'students' : 'classes'));
  // Registrations | DPC & PC reviewers (who verifies and who confirms, for which classes) | Reports.
  const [tab, setTab] = useState<'registrations' | 'reports' | 'reviewers'>(() => {
    const t = params.get('tab');
    return t === 'reviewers' || t === 'reports' ? t : 'registrations';
  });
  const [reportKind, setReportKind] = useState<ReportKind>(() => (params.get('report') === 'students' ? 'students' : 'classes'));
  // Only College Admin — or whoever the admin gives Placement → DPC & PC reviewers — sees that tab.
  const can = useCan();
  const canReviewers = can('placement.reviewers.view');
  const onReviewers = tab === 'reviewers' && canReviewers;
  const onReports = tab === 'reports';
  // Once opened, the Reports tab stays mounted (hidden), so a generated report survives a visit to the other tabs.
  const [reportsSeen, setReportsSeen] = useState(onReports);
  useEffect(() => {
    if (onReports) setReportsSeen(true);
  }, [onReports]);
  const [stages, setStages] = useState<string[]>(() => listOf('stage').filter((k) => k === YOURS || STAGES.some((st) => st.key === k)));
  const [batches, setBatches] = useState<string[]>(() => listOf('batch'));
  const [degrees, setDegrees] = useState<string[]>(() => listOf('degree'));
  const [departments, setDepartments] = useState<string[]>(() => listOf('department'));
  const [sections, setSections] = useState<string[]>(() => listOf('section'));
  const [rolls, setRolls] = useState<string[]>(() => listOf('roll'));
  const [search, setSearch] = useState(() => params.get('q') ?? '');
  // The student list's filter row opens by itself when it arrives filtered (a count, or a link back from a student).
  const [showFilters, setShowFilters] = useState(() => params.get('view') === 'students' && ['stage', 'batch', 'degree', 'department', 'section', 'roll'].some((k) => params.get(k)));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const students = view === 'students';
  const classSort = useTableSort(DEFAULT_SORT);
  const studentSort = useTableSort(DEFAULT_SORT);

  // The view and filters go in the URL, so coming back from a student keeps them.
  useEffect(() => {
    const q = new URLSearchParams();
    if (onReports) {
      // The Reports tab keeps its own filters; only the report shown goes in the URL.
      q.set('tab', 'reports');
      if (reportKind === 'students') q.set('report', 'students');
      const url = `${window.location.pathname}?${q.toString()}`;
      if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url);
      return;
    }
    if (onReviewers) q.set('tab', 'reviewers');
    if (students) q.set('view', 'students');
    const put = (k: string, v: string[]) => v.length && q.set(k, v.join(','));
    put('stage', stages);
    put('batch', batches);
    put('degree', degrees);
    put('department', departments);
    put('section', sections);
    if (students) put('roll', rolls);
    if (students && search.trim()) q.set('q', search.trim());
    const url = `${window.location.pathname}${q.size ? `?${q.toString()}` : ''}`;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url);
  }, [onReports, reportKind, onReviewers, students, stages, batches, degrees, departments, sections, rolls, search]);
  useEffect(() => setPage(1), [view, stages, batches, degrees, departments, sections, rolls, search, pageSize, studentSort.sort]);
  // Ticked students (the student list): a new filter or search starts the selection again.
  const canSend = useCanSendNotices();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [bulk, setBulk] = useState<'approve' | 'back' | null>(null);
  useEffect(() => setSel(new Set()), [view, stages, batches, degrees, departments, sections, rolls, search]);

  // Every batch, degree, department and section in the college (so passed-out batches show too),
  // and how many students of this season each one has.
  const structure = useQuery({ queryKey: ['placement', 'options'], queryFn: () => api.get<Options>('/placement/options'), staleTime: 5 * 60_000 });
  const inUse = useQuery({ queryKey: ['placement', 'options', 'in-use', 'registration'], queryFn: () => api.get<OptionsInUse>('/placement/options/in-use', { for: 'registration' }), staleTime: 30_000 });
  const query = { batchIds: csv(batches), degreeIds: csv(degrees), departmentIds: csv(departments), sectionIds: csv(sections) };
  const q = useQuery({ queryKey: ['placement', 'registrations', 'dashboard', query], queryFn: () => api.get<Dashboard>('/placement/registrations/dashboard', query), retry: false, placeholderData: (prev) => prev });
  const list = useAllStudents(students);
  const reviewers = useQuery({ queryKey: ['placement', 'reviewers'], queryFn: () => api.get<ReviewersData>('/placement/reviewers'), staleTime: 30_000, enabled: canReviewers });
  const d = q.data;
  const s = structure.data;
  const counts = inUse.data?.counts;

  // ── Filter options ──
  const degreeName = (id: string) => s?.degrees.find((x) => x.id === id)?.shortName ?? '';
  const underDegree = (degreeId: string) => !degrees.length || degrees.includes(degreeId);
  const batchOptions: MultiOption[] = (s?.batches ?? [])
    .filter((b) => underDegree(b.degreeId))
    .sort((a, b) => b.admissionYear - a.admissionYear || degreeName(a.degreeId).localeCompare(degreeName(b.degreeId)))
    .map((b) => ({ value: b.id, label: b.label, hint: [degreeName(b.degreeId), b.status === 'UPCOMING' && 'Starting'].filter(Boolean).join(' · '), count: counts?.batch[b.id] ?? 0, group: b.status === 'GRADUATED' ? 'passed' : 'current' }));
  const degreeOptions: MultiOption[] = (s?.degrees ?? []).map((g) => ({ value: g.id, label: g.shortName, hint: g.name, count: counts?.degree[g.id] ?? 0 }));
  const departmentOptions: MultiOption[] = (s?.departments ?? []).filter((x) => underDegree(x.degreeId)).map((x) => ({ value: x.id, label: x.name, hint: degreeName(x.degreeId), count: counts?.department[x.id] ?? 0 }));
  const sectionOptions: MultiOption[] = (s?.sections ?? [])
    .filter((x) => (!departments.length || departments.includes(x.departmentId)) && (!batches.length || batches.includes(x.batchId)) && underDegree(s?.batches.find((b) => b.id === x.batchId)?.degreeId ?? ''))
    .map((x) => ({ value: x.id, label: `Section ${x.name}`, hint: [s?.departments.find((dp) => dp.id === x.departmentId)?.code, s?.batches.find((b) => b.id === x.batchId)?.label].filter(Boolean).join(' · '), count: counts?.section[x.id] ?? 0 }));
  const stageOptions: MultiOption[] = [
    ...STAGES.map((st) => ({ value: st.key, label: st.label, count: d?.totals[st.key], group: st.pair })),
    ...(students ? [{ value: YOURS, label: 'Waiting for you', hint: 'Your DPC verification or PC confirmation', count: list.data?.filter((x) => x.canAct).length, group: 'you' }] : []),
  ];
  // Narrowing the degree keeps only departments, batches and sections under it.
  const pickDegrees = (v: string[]) => {
    setDegrees(v);
    if (!v.length || !s) return;
    setDepartments((cur) => cur.filter((id) => v.includes(s.departments.find((x) => x.id === id)?.degreeId ?? '')));
    setBatches((cur) => cur.filter((id) => v.includes(s.batches.find((x) => x.id === id)?.degreeId ?? '')));
    setSections([]);
  };
  const pickDepartments = (v: string[]) => {
    setDepartments(v);
    setSections((cur) => cur.filter((id) => !v.length || v.includes(s?.sections.find((x) => x.id === id)?.departmentId ?? '')));
  };

  // ── Classes: sections grouped under their department (in its batch and degree), keeping only matching stages ──
  const rows = useMemo(() => {
    const picked = stages.filter((k) => k !== YOURS);
    return (d?.items ?? []).filter((g) => !picked.length || picked.some((k) => g[k as StageKey] > 0));
  }, [d, stages]);
  const groups = useMemo<DeptGroup[]>(() => {
    const map = new Map<string, DeptGroup>();
    for (const g of rows) {
      const key = kDept(g);
      const cur = map.get(key) ?? { key, head: g, sections: [], total: 0 };
      cur.sections.push(g);
      cur.total += g.total;
      map.set(key, cur);
    }
    return [...map.values()].sort((x, y) => classOrder(x.head, y.head));
  }, [rows]);
  const sum = (k: keyof Counts) => rows.reduce((n, g) => n + g[k], 0);
  // Section rows in table order (or a heading's order); batch, degree and department merge down consecutive rows.
  const ordered = useMemo(() => {
    const list = groups.flatMap((g) => g.sections);
    const { key, dir } = classSort.sort;
    if (key === 'default') return list;
    const d = dir === 'asc' ? 1 : -1;
    return [...list].sort((p, q) => {
      const a = classValue(p, key);
      const b = classValue(q, key);
      return d * (typeof a === 'number' && typeof b === 'number' ? a - b : numeric(String(a), String(b))) || classOrder(p, q);
    });
  }, [groups, classSort.sort]);
  const deptTotal = (g: Group) => groups.find((x) => x.key === kDept(g))?.total ?? g.total;

  // ── Students: the same filters, plus roll numbers; in class order, then roll number ──
  const all = list.data;
  const inClass = useMemo(
    () => (all ?? []).filter((x) => pass(batches, x.batchId) && pass(degrees, x.degreeId) && pass(departments, x.departmentId) && pass(sections, x.sectionId)),
    [all, batches, degrees, departments, sections],
  );
  const shown = useMemo(
    () =>
      inClass
        .filter((x) => matches(search, x) && (!stages.length || stages.some((k) => (k === YOURS ? x.canAct : stagesOf(x)[k as StageKey]))) && (!rolls.length || rolls.includes(x.roll ?? '')))
        .sort((a, b) => {
          const by = STUDENT_SORTS[studentSort.sort.key];
          return (by ? by(a, b, studentSort.sort.dir === 'asc' ? 1 : -1) : 0) || classOrder(a, b) || numeric(a.roll ?? a.name, b.roll ?? b.name);
        }),
    [inClass, search, stages, rolls, studentSort.sort],
  );
  // Every roll number in the picked classes, with the student's name under it (the search finds either).
  const rollOptions = useMemo<MultiOption[]>(
    () => inClass.filter((x) => x.roll).sort((a, b) => numeric(a.roll!, b.roll!)).map((x) => ({ value: x.roll!, label: x.roll!, hint: `${x.name} · ${x.department}` })),
    [inClass],
  );
  const stageSum = (k: StageKey) => shown.filter((x) => stagesOf(x)[k]).length;
  // Of the ticked students: whose next step is the viewer's (DPC on pending, PC on verified), and who they can send back.
  const ticked = shown.filter((x) => sel.has(x.userId));
  const toVerify = ticked.filter((x) => x.canAct && x.reviewStatus === 'PENDING_VERIFICATION').map((x) => x.userId);
  const toConfirm = ticked.filter((x) => x.canAct && x.reviewStatus === 'VERIFIED').map((x) => x.userId);
  const toReturn = ticked.filter((x) => (x.canAct || x.canEdit) && x.submitted && x.reviewStatus !== 'CHANGES_REQUIRED').map((x) => x.userId);
  const approveCount = toVerify.length + toConfirm.length;
  const allShown = shown.length > 0 && shown.every((x) => sel.has(x.userId));
  const someShown = shown.some((x) => sel.has(x.userId));
  const tick = (id: string, on: boolean) => setSel((cur) => {
    const next = new Set(cur);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  // What the message starts with: a reminder when the list is the students who haven't registered.
  const draft: NoticeDraft = stages.length === 1 && stages[0] === 'notRegistered'
    ? { title: 'Complete your placement registration', message: `Your placement registration${d ? ` for ${d.season.name}` : ''} isn’t submitted yet. Please fill it in and submit it soon — only registered students can take part in the drives.`, href: '/me/placement/register', hrefLabel: 'their placement registration' }
    : { href: '/me/placement', hrefLabel: 'their placement page' };
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages);
  const visible = shown.slice((current - 1) * pageSize, current * pageSize);

  const t = d?.totals;
  const activeFilters = [stages, batches, degrees, departments, sections, students ? rolls : []].filter((v) => v.length > 0).length;
  const filtering = activeFilters > 0 || (students && !!search.trim());
  const clearFilters = () => (setStages([]), setBatches([]), setDegrees([]), setDepartments([]), setSections([]), setRolls([]));
  const clearAll = () => (clearFilters(), setSearch(''));
  const onlyStage = (k: StageKey) => setStages((cur) => (cur.length === 1 && cur[0] === k ? [] : [k]));
  const is = (k: StageKey) => stages.length === 1 && stages[0] === k;
  // The class view's filters from before the student list opened. "Class-wise summary" puts them back — so a count's
  // filters don't stay behind — or clears every filter when they're unknown (the list was opened from a link).
  const before = useRef<Filters | null>(null);
  const remember = () => (before.current = { stages, batches, degrees, departments, sections });
  const switchView = () => {
    if (students) {
      const f = before.current ?? NO_FILTERS;
      before.current = null;
      setStages(f.stages);
      setBatches(f.batches);
      setDegrees(f.degrees);
      setDepartments(f.departments);
      setSections(f.sections);
      // Roll numbers and the search only narrow the student list.
      setRolls([]);
      setSearch('');
      setView('classes');
    } else {
      remember();
      setShowFilters(activeFilters > 0);
      setView('students');
    }
  };
  /** A class (or one of its stages) from the class table → its students, in the same table. */
  const openStudents = (at: Partial<Pick<Group, 'batchId' | 'degreeId' | 'departmentId' | 'sectionId'>>, stage?: StageKey) => {
    remember();
    setBatches(at.batchId ? [at.batchId] : []);
    setDegrees(at.degreeId ? [at.degreeId] : []);
    setDepartments(at.departmentId ? [at.departmentId] : []);
    setSections(at.sectionId ? [at.sectionId] : []);
    setStages(stage ? [stage] : []);
    setRolls([]);
    setSearch('');
    setShowFilters(true);
    setView('students');
    window.scrollTo({ top: 0 });
  };

  const noSeason = q.error instanceof ApiError && q.error.status === 404;
  const loading = <div className={rs.loading}>{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>;
  const nothing = (noMatch: string) => (
    <EmptyState title={filtering ? noMatch : 'No students in this season yet'} className={styles.empty} actions={filtering ? <Button icon="x" onClick={clearAll}>{students && search.trim() ? 'Clear search and filters' : 'Clear filters'}</Button> : undefined}>
      {filtering ? (students && search.trim() ? 'Try another name or roll number, or change the filters.' : 'Change or clear the filters — a passed-out batch only shows if its students are in this season.') : 'Students appear here once the season includes their batch.'}
    </EmptyState>
  );

  const filterControls = (
    <>
      <MultiSelect icon="check" label="Status" allLabel="All statuses" options={stageOptions} groups={STAGE_GROUPS} value={stages} onChange={setStages} className={styles.filter} />
      <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={batchOptions} groups={BATCH_GROUPS} value={batches} onChange={setBatches} searchable panelWidth={280} className={styles.filter} />
      <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={degrees} onChange={pickDegrees} panelWidth={260} className={styles.filter} />
      <MultiSelect icon="building" label="Department" allLabel="All departments" options={departmentOptions} value={departments} onChange={pickDepartments} searchable panelWidth={300} className={styles.filter} />
      <MultiSelect icon="columns" label="Section" allLabel="All sections" options={sectionOptions} value={sections} onChange={setSections} searchable panelWidth={260} empty="Pick a department or batch first, or no sections exist" className={styles.filter} />
    </>
  );
  const viewSwitch = (
    <button type="button" onClick={switchView} className={cx(styles.viewToggle, students && styles.viewToggleBack)} title={students ? 'Show registration counts by batch, department and section' : 'Show one row per student with their registration status'}>
      <Icon name={students ? 'columns' : 'person'} size={13} />
      {students ? 'Class-wise summary' : 'Student-wise list'}
    </button>
  );

  return (
    <>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Registrations', ...(onReviewers ? ['DPC & PC reviewers'] : onReports ? ['Reports'] : [])]} meta={d ? `Season ${d.season.name}` : undefined} />
      <PageTabs
        label="Registrations"
        value={onReviewers ? 'reviewers' : onReports ? 'reports' : 'registrations'}
        onChange={setTab}
        items={[
          { value: 'registrations', label: 'Registrations', icon: 'file', count: t?.total },
          ...(canReviewers ? [{ value: 'reviewers' as const, label: 'DPC & PC reviewers', icon: 'user' as const, count: reviewers.data?.reviewers.length }] : []),
          { value: 'reports', label: 'Reports', icon: 'chart' },
        ]}
      />
      {(onReports || reportsSeen) && (
        <div hidden={!onReports}>
          <div className={styles.content} role="tabpanel" aria-label="Reports">
            {noSeason ? (
              <Notice tone="info">There’s no active placement season yet. Start one in Placement → Overview.</Notice>
            ) : (
              <RegistrationReports options={s} counts={counts} kind={reportKind} onKind={setReportKind} />
            )}
          </div>
        </div>
      )}
      {onReviewers ? (
        <div className={styles.content} role="tabpanel" aria-label="DPC and PC reviewers">
          <Reviewers options={s} />
        </div>
      ) : onReports ? null : (
      <div className={styles.content} role="tabpanel" aria-label="Registrations">
        {noSeason ? (
          <Notice tone="info">There’s no active placement season yet. Start one in Placement → Overview.</Notice>
        ) : (
          <>
            <StatTiles label="Registration progress">
              <StatTile index={0} label="Students" tone="orange" icon="person" value={t?.total} ratio={t && (t.total ? t.registered / t.total : 0)} ratioLabel={t && `${pctOf(t.registered, t.total)} have registered`} onClick={() => setStages([])} />
              <StatTile index={1} label="Registered" tone="teal" icon="file" value={t?.registered} ratio={t && (t.total ? t.registered / t.total : 0)} ratioLabel={t && `${pctOf(t.registered, t.total)} of students · ${fmt.int(t.notRegistered)} not yet`} onClick={() => onlyStage('registered')} active={is('registered')} />
              <StatTile index={2} label="DPC verified" tone="indigo" icon="eye" value={t?.verified} ratio={t && (t.registered ? t.verified / t.registered : 0)} ratioLabel={t && `${pctOf(t.verified, t.registered)} of registered · ${fmt.int(t.notVerified)} waiting`} onClick={() => onlyStage('verified')} active={is('verified')} />
              <StatTile index={3} label="PC confirmed" tone="green" icon="check" value={t?.confirmed} ratio={t && (t.registered ? t.confirmed / t.registered : 0)} ratioLabel={t && `${pctOf(t.confirmed, t.registered)} of registered · ${fmt.int(t.notConfirmed)} waiting`} onClick={() => onlyStage('confirmed')} active={is('confirmed')} />
            </StatTiles>

            {/* Status first, then batch (current and passed out), degree, department, section — and in the student list,
                roll number. Classes: the filters sit open and share the row, the view switch right after them. Students: a wide
                search, "Show filters" and the view switch; the filters open on the next row. */}
            {students ? (
              <>
                <div className={styles.toolbar}>
                  <SearchField value={search} onChange={setSearch} label="Search students" placeholder="Search by student name or roll number" className={styles.searchWide} />
                  <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={activeFilters} controls="student-filters" />
                  {viewSwitch}
                </div>
                {showFilters && (
                  <div id="student-filters" className={cx(styles.filters, styles.filterRow)} role="group" aria-label="Filter students">
                    {filterControls}
                    <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={rolls} onChange={setRolls} searchable panelWidth={280} empty={list.data ? 'No roll numbers in these classes' : 'Loading students…'} className={styles.filter} />
                    {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
                  </div>
                )}
              </>
            ) : (
              <div className={styles.filters} role="group" aria-label="Filter registrations">
                {filterControls}
                {viewSwitch}
                {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
              </div>
            )}

            {students ? (
              list.isError ? (
                <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
              ) : !all ? (
                loading
              ) : !shown.length ? (
                nothing('No students match these filters')
              ) : (
                <>
                  <div className={styles.scroll} role="region" aria-label="Students" tabIndex={0}>
                    {/* A plain list — one row per student with their own batch, degree, department and section (no merged groups). */}
                    <table className={cx(styles.table, styles.students)}>
                      <thead>
                        <tr>
                          {canSend && (
                            <th className={styles.check}>
                              <Checkbox label={`Select all ${shown.length} students shown`} checked={allShown} indeterminate={!allShown && someShown} onChange={(v) => setSel(v ? new Set(shown.map((x) => x.userId)) : new Set())} />
                            </th>
                          )}
                          <th className={styles.sno}>S.No</th>
                          <th aria-sort={studentSort.ariaSort('name', 'roll')}>
                            <SortPair top={{ key: 'name', label: 'Student' }} sub={{ key: 'roll', label: 'Roll no.' }} sort={studentSort.sort} onSort={studentSort.toggle} />
                          </th>
                          {(
                            [
                              ['batch', 'Batch'],
                              ['degree', 'Degree'],
                              ['department', 'Department'],
                              ['section', 'Section'],
                              ['registration', 'Registration'],
                              ['dpc', 'DPC verification'],
                              ['pc', 'PC confirmation'],
                            ] as const
                          ).map(([key, label]) => (
                            <th key={key} aria-sort={studentSort.ariaSort(key)}>
                              <SortButton label={label} sortKey={key} sort={studentSort.sort} onSort={studentSort.toggle} />
                            </th>
                          ))}
                          <th className={styles.action}>Action</th>
                        </tr>
                      </thead>
                      <tbody key={`${current}-${pageSize}`}>
                        {visible.map((x, i) => {
                          const st = stagesOf(x);
                          return (
                            <tr key={x.userId} className={cx(styles.row, sel.has(x.userId) && styles.picked)} style={{ animationDelay: `${Math.min(i, 14) * 18}ms` }}>
                              {canSend && (
                                <td className={styles.check}>
                                  <Checkbox label={`Select ${x.name}`} checked={sel.has(x.userId)} onChange={(v) => tick(x.userId, v)} />
                                </td>
                              )}
                              <td className={styles.sno}>{(current - 1) * pageSize + i + 1}</td>
                              <td>
                                <StudentCell userId={x.userId} name={x.name} roll={x.roll} image={x.image} />
                              </td>
                              <td>
                                <span className={styles.batch}>{x.batch}</span>
                                {x.batchStatus === 'GRADUATED' && <em className={styles.passedInline}>Passed out</em>}
                              </td>
                              <td>{x.degree}</td>
                              <td title={x.departmentName}>{x.department}</td>
                              <td>{sectionText(x.section)}</td>
                              <td>
                                {x.submitted ? <Pill tone="ok">Registered</Pill> : x.registration === 'Draft' ? <Pill tone="muted" title="Started, not submitted yet">Draft</Pill> : <Pill tone="muted">Not registered</Pill>}
                              </td>
                              <td>
                                {!x.submitted ? (
                                  <span className={styles.zero}>—</span>
                                ) : st.verified ? (
                                  <Pill tone="ok">Verified</Pill>
                                ) : (
                                  <>
                                    <Pill tone="warn">{x.reviewStatus === 'CHANGES_REQUIRED' ? 'Changes required' : 'Not verified'}</Pill>
                                    <small className={styles.docs}>{docsLine(x.documents)}</small>
                                  </>
                                )}
                              </td>
                              <td>
                                {!x.submitted ? (
                                  <span className={styles.zero}>—</span>
                                ) : st.confirmed ? (
                                  <Pill tone="ok">Confirmed</Pill>
                                ) : st.verified ? (
                                  <>
                                    <Pill tone="warn">PC confirmation pending</Pill>
                                    {x.pendingWith && <small className={styles.docs}>with {x.pendingWith}</small>}
                                  </>
                                ) : (
                                  <Pill tone="muted" title="PC can confirm only after DPC verification">Waiting for DPC</Pill>
                                )}
                              </td>
                              {/* Step by step. Waiting on this viewer: the highlighted "Verify / reject" (DPC, registered) or "Confirm / reject"
                                  (PC, verified). "Edit approval": the DPC until the PC confirms (after verifying, change it or send it back),
                                  then only the PC (send it back). Otherwise "View". */}
                              <td className={styles.action}>
                                {!x.submitted ? (
                                  <span className={styles.zero}>—</span>
                                ) : x.canAct ? (
                                  <ButtonLink
                                    size="sm"
                                    variant="primary"
                                    icon="check"
                                    href={`/placement/registrations/${x.userId}`}
                                    className={styles.act}
                                    title={x.reviewStatus === 'VERIFIED' ? `DPC verified — confirm ${x.name}’s registration, or send it back (PC confirmation)` : `Check ${x.name}’s documents and details, then verify — or send it back (DPC verification)`}
                                  >
                                    {x.reviewStatus === 'VERIFIED' ? 'Confirm / reject' : 'Verify / reject'}
                                  </ButtonLink>
                                ) : (
                                  <ButtonLink size="sm" variant="ghost" icon={x.canEdit ? 'edit' : 'eye'} href={`/placement/registrations/${x.userId}`} className={styles.view} title={x.canEdit ? editTitle(x) : `Open ${x.name}’s registration`}>
                                    {x.canEdit ? 'Edit approval' : 'View'}
                                  </ButtonLink>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={canSend ? 7 : 6}>Total · {plural(shown.length, 'student', 'students')}</td>
                          <td>{fmt.int(stageSum('registered'))} registered</td>
                          <td>{fmt.int(stageSum('verified'))} verified</td>
                          <td>{fmt.int(stageSum('confirmed'))} confirmed</td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {shown.length > PAGE_SIZES[0]! && <ListPager total={shown.length} page={current} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="student" many="students" />}
                  {/* Ticked students: the bar sits at the bottom of the window (portalled so nothing can pin it to a panel). */}
                  {canSend && sel.size > 0 && typeof document !== 'undefined' && createPortal(
                    <BulkBar count={sel.size} onClear={() => setSel(new Set())} noun={sel.size === 1 ? 'student selected' : 'students selected'}>
                      {sel.size < shown.length && <BulkButton icon="check" onClick={() => setSel(new Set(shown.map((x) => x.userId)))}>Select all {fmt.int(shown.length)}</BulkButton>}
                      {(approveCount > 0 || toReturn.length > 0) && (
                        <>
                          <BulkButton icon="check" disabled={!approveCount} onClick={() => setBulk('approve')}>
                            {toConfirm.length && !toVerify.length ? 'Confirm' : toVerify.length && !toConfirm.length ? 'Verify' : 'Approve'} {fmt.int(approveCount)}
                          </BulkButton>
                          <BulkButton icon="edit" disabled={!toReturn.length} onClick={() => setBulk('back')}>
                            Send back {fmt.int(toReturn.length)}
                          </BulkButton>
                        </>
                      )}
                      <BulkButton icon="inbox" onClick={() => setSending(true)}>Send notification</BulkButton>
                    </BulkBar>,
                    document.body,
                  )}
                  {bulk === 'approve' && <BulkApproveDialog verify={toVerify} confirm={toConfirm} others={ticked.length - approveCount} onClose={() => setBulk(null)} onDone={() => setSel(new Set())} />}
                  {bulk === 'back' && <BulkSendBackDialog ids={toReturn} others={ticked.length - toReturn.length} onClose={() => setBulk(null)} onDone={() => setSel(new Set())} />}
                  {sending && (
                    <SendNoticeDialog
                      userIds={[...sel]}
                      names={shown.filter((x) => sel.has(x.userId)).map((x) => x.name)}
                      from="Placement → Registrations"
                      draft={draft}
                      onClose={() => setSending(false)}
                      onSent={() => setSel(new Set())}
                    />
                  )}
                </>
              )
            ) : q.isError ? (
              <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
            ) : !d ? (
              loading
            ) : !rows.length ? (
              nothing('No classes match these filters')
            ) : (
              <div className={cx(styles.scroll, q.isFetching && styles.refreshing)} role="region" aria-label="Registrations by class" tabIndex={0}>
                {/* Batch, degree and department merge down their rows, with lines around them; counts open the students. */}
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th rowSpan={2} className={styles.sno}>S.No</th>
                      {(
                        [
                          ['batch', 'Batch'],
                          ['degree', 'Degree'],
                          ['department', 'Department (count)'],
                          ['section', 'Section (count)'],
                        ] as const
                      ).map(([key, label]) => (
                        <th key={key} rowSpan={2} className={styles.line} aria-sort={classSort.ariaSort(key)}>
                          <SortButton label={label} sortKey={key} sort={classSort.sort} onSort={classSort.toggle} />
                        </th>
                      ))}
                      <th colSpan={2} className={cx(styles.band, styles.line)}>Registration</th>
                      <th colSpan={2} className={cx(styles.band, styles.line)} title="The department checked every document and the marks">DPC verification</th>
                      <th colSpan={2} className={styles.band} title="The placement cell confirmed the registration — confirmed students enter drive eligibility">PC confirmation</th>
                    </tr>
                    <tr>
                      {STAGES.map((st, j) => (
                        <th key={st.key} className={cx(j % 2 === 1 && j < 5 && styles.line)} aria-sort={classSort.ariaSort(st.key)}>
                          <SortButton label={st.label} sortKey={st.key} sort={classSort.sort} onSort={classSort.toggle} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ordered.map((x, i) => {
                      const sb = spanOf(ordered, i, kBatch);
                      const sd = spanOf(ordered, i, kDegree);
                      const sp = spanOf(ordered, i, kDept);
                      const at = { batchId: x.batchId, degreeId: x.degreeId, departmentId: x.departmentId, sectionId: x.sectionId };
                      return (
                        <tr key={x.key} className={styles.row} style={{ animationDelay: `${Math.min(i, 14) * 18}ms` }}>
                          <td className={styles.sno}>{i + 1}</td>
                          {sb > 0 && (
                            <td rowSpan={sb} className={cx(styles.merged, styles.line)}>
                              <span className={styles.batch}>{x.batch}</span>
                              {x.batchStatus === 'GRADUATED' && <em className={styles.passed}>Passed out</em>}
                            </td>
                          )}
                          {sd > 0 && <td rowSpan={sd} className={cx(styles.merged, styles.line)}>{x.degree}</td>}
                          {sp > 0 && (
                            <td rowSpan={sp} className={cx(styles.merged, styles.line)}>
                              <button type="button" onClick={() => openStudents({ batchId: x.batchId, degreeId: x.degreeId, departmentId: x.departmentId })} className={styles.link} title={`${x.departmentName} — show these students`}>
                                {x.department}
                              </button>{' '}
                              <span className={styles.paren}>({fmt.int(deptTotal(x))})</span>
                            </td>
                          )}
                          <td className={styles.line}>
                            <button type="button" onClick={() => openStudents(at)} className={styles.link} title="Show these students">{sectionText(x.section)}</button>{' '}
                            <span className={styles.paren}>({fmt.int(x.total)})</span>
                          </td>
                          {STAGES.map((st, j) => (
                            <td key={st.key} className={cx(j % 2 === 1 && j < 5 && styles.line)}>
                              <Count n={x[st.key]} tone={st.tone} onOpen={() => openStudents(at, st.key)} />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className={styles.line}>Total · {plural(groups.length, 'class', 'classes')}</td>
                      <td className={styles.line}>{fmt.int(sum('total'))} students</td>
                      {STAGES.map((st, j) => <td key={st.key} className={cx(j % 2 === 1 && j < 5 && styles.line)}>{fmt.int(sum(st.key))}</td>)}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {(students ? shown.length > 0 : d && rows.length > 0) && (
              <p className={styles.note}>
                <Icon name="info" size={12} />
                DPC verification — the department checked every document and the marks. PC confirmation — the placement cell confirmed the registration; confirmed students enter drive eligibility.
              </p>
            )}
          </>
        )}
      </div>
      )}
    </>
  );
}

export default function RegistrationsPage() {
  return (
    <Suspense>
      <Registrations />
    </Suspense>
  );
}
