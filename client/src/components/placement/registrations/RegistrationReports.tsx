'use client';

/**
 * Registrations → Reports: this season's registrations as printable reports, named like the page's own views —
 *   Class-wise summary: a row per section (or department, or batch) — students, registered, DPC verified, PC confirmed.
 *   Student-wise list: a row per student — registration (submitted on / % filled), DPC verification and PC confirmation
 *   (who and when, or who it waits with), documents, CGPA — filtered by any status, class, reviewer or roll number and
 *   grouped any way.
 * Filters fill the width; nothing shows until Generate report; Preview prints and exports (PDF / Excel live inside it).
 * Every heading sorts (up/down arrows); the printout follows the order on screen. Filters are related: picking one
 * leaves only what goes with it in the others (the students load with the tab for that; the table waits for Generate).
 * A count in the summary opens those students in the Student-wise list. Both read every student of the season once.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton, Status, type MultiOption } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { useTableSort, type TableSort } from '@/components/placement/drives/workspace/shared';
import { CountLink, FilterRows, GroupTable, Prompt, ReportFoot, ReportPicker, type GroupRow, type Head } from '@/components/placement/reports/Frame';
import { BATCH_GROUPS, classText, printData, summary } from '@/components/placement/reports/data';
import rs from '@/components/placement/reports/reports.module.css';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { facetCounts, narrow, type FacetCounts } from '@/components/reports/facets';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { Options, OptionsInUse } from '@/lib/placementDrives';
import type { ReviewStatus } from '@/lib/placementHub';
import { useMe } from '@/lib/session';
import styles from './regReports.module.css';

// ───────────────────────────── Data ─────────────────────────────

/** One student of the season, as /placement/registrations returns them (with `detail`). */
type RegStudent = {
  userId: string;
  name: string;
  roll: string | null;
  email: string;
  mobile: string | null;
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
  registration: 'Not started' | 'Draft' | 'Submitted';
  submitted: boolean;
  documents: { total: number; approved: number; rejected: number; pending: number };
  reviewStatus: ReviewStatus;
  canAct: boolean;
  pendingWith?: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  reviewNote: string | null;
  dpcReviewers: string | null;
  pcReviewers: string | null;
  cgpa: number | null;
  backlogs: number | null;
  completion?: number;
};
type Page = { items: RegStudent[]; pageCount: number };

type RegCode = 'SUBMITTED' | 'DRAFT' | 'NOT_STARTED';
type DpcCode = 'VERIFIED' | 'PENDING' | 'CHANGES';
type PcCode = 'CONFIRMED' | 'PENDING' | 'WAITING';
type DocCode = 'APPROVED' | 'REVIEW' | 'REJECTED' | 'NONE';
type Tone = 'ok' | 'warn' | 'danger' | 'progress' | 'neutral';
/** A student with where they stand at each step (DPC and PC are blank until they've registered). */
type Row = RegStudent & { reg: RegCode; dpc: DpcCode | null; pc: PcCode | null; doc: DocCode; waitingWith: string[] };

const REG: Record<RegCode, { label: string; tone: Tone }> = {
  SUBMITTED: { label: 'Registered', tone: 'ok' },
  DRAFT: { label: 'In progress', tone: 'warn' },
  NOT_STARTED: { label: 'Not started', tone: 'neutral' },
};
const DPC: Record<DpcCode, { label: string; tone: Tone }> = {
  VERIFIED: { label: 'Verified', tone: 'ok' },
  PENDING: { label: 'Not verified', tone: 'warn' },
  CHANGES: { label: 'Changes required', tone: 'danger' },
};
const PC: Record<PcCode, { label: string; tone: Tone; print: string }> = {
  CONFIRMED: { label: 'Confirmed', tone: 'ok', print: 'FINAL_SELECTED' },
  PENDING: { label: 'Confirmation pending', tone: 'warn', print: 'INVITED' },
  WAITING: { label: 'Waiting for DPC', tone: 'neutral', print: 'NOT_PARTICIPATED' },
};
const DOC: Record<DocCode, string> = { APPROVED: 'All approved', REVIEW: 'Some to review', REJECTED: 'Some rejected', NONE: 'No documents' };
const REG_ORDER: RegCode[] = ['SUBMITTED', 'DRAFT', 'NOT_STARTED'];
const DPC_ORDER: DpcCode[] = ['VERIFIED', 'PENDING', 'CHANGES'];
const PC_ORDER: PcCode[] = ['CONFIRMED', 'PENDING', 'WAITING'];
const DOC_ORDER: DocCode[] = ['APPROVED', 'REVIEW', 'REJECTED', 'NONE'];

function enrich(x: RegStudent): Row {
  const verified = x.submitted && (x.reviewStatus === 'VERIFIED' || x.reviewStatus === 'APPROVED');
  const d = x.documents;
  return {
    ...x,
    reg: x.submitted ? 'SUBMITTED' : x.registration === 'Draft' ? 'DRAFT' : 'NOT_STARTED',
    dpc: !x.submitted ? null : verified ? 'VERIFIED' : x.reviewStatus === 'CHANGES_REQUIRED' ? 'CHANGES' : 'PENDING',
    pc: !x.submitted ? null : x.reviewStatus === 'APPROVED' ? 'CONFIRMED' : verified ? 'PENDING' : 'WAITING',
    doc: !d.total ? 'NONE' : d.rejected ? 'REJECTED' : d.pending ? 'REVIEW' : 'APPROVED',
    waitingWith: x.pendingWith ? x.pendingWith.split(', ').filter(Boolean) : [],
  };
}

/** Every student of the season with the report details — once a report is generated. */
function useStudents(enabled: boolean) {
  return useQuery({
    queryKey: ['placement', 'registrations', 'list', 'report'],
    queryFn: async () => {
      const get = (page: number) => api.get<Page>('/placement/registrations', { page, pageSize: 500, detail: 1 });
      const first = await get(1);
      const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => get(i + 2)));
      return [first, ...rest].flatMap((p) => p.items).map(enrich);
    },
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

// ───────────────────────────── Filters ─────────────────────────────

type ClassF = { batches: string[]; degrees: string[]; departments: string[]; sections: string[] };
const NO_CLASS: ClassF = { batches: [], degrees: [], departments: [], sections: [] };
type RowsBy = 'section' | 'department' | 'batch';
type SummaryF = ClassF & { rowsBy: RowsBy };
const NO_SUMMARY: SummaryF = { ...NO_CLASS, rowsBy: 'section' };
type GroupBy = 'department' | 'section' | 'batch' | 'degree' | 'registration' | 'dpc' | 'pc' | 'waiting' | 'none';
export type StudentF = ClassF & { regs: string[]; dpcs: string[]; pcs: string[]; docs: string[]; waiting: string[]; rolls: string[]; groupBy: GroupBy };
const NO_STUDENT: StudentF = { ...NO_CLASS, regs: [], dpcs: [], pcs: [], docs: [], waiting: [], rolls: [], groupBy: 'department' };
const GROUP_LABEL: Record<GroupBy, string> = { department: 'Department', section: 'Section', batch: 'Batch', degree: 'Degree', registration: 'Registration', dpc: 'DPC verification', pc: 'PC confirmation', waiting: 'Waiting with', none: '' };

const pass = (picked: string[], v: string | null) => !picked.length || (!!v && picked.includes(v));
const inClass = (f: ClassF, x: Pick<RegStudent, 'batchId' | 'degreeId' | 'departmentId' | 'sectionId'>) => pass(f.batches, x.batchId) && pass(f.degrees, x.degreeId) && pass(f.departments, x.departmentId) && pass(f.sections, x.sectionId);
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const sectionText = (s: string) => (s === '—' ? 'No section' : s);
/** Current batches before passed-out ones, oldest (final year) first; then degree, department, section. */
const classOrder = (a: Pick<RegStudent, 'batchStatus' | 'batch' | 'degree' | 'department' | 'section'>, b: typeof a) =>
  (a.batchStatus === 'GRADUATED' ? 1 : 0) - (b.batchStatus === 'GRADUATED' ? 1 : 0) || numeric(a.batch, b.batch) || a.degree.localeCompare(b.degree) || a.department.localeCompare(b.department) || numeric(a.section, b.section);
const byRoll = (a: Row, b: Row) => numeric(a.roll ?? a.name, b.roll ?? b.name) || a.name.localeCompare(b.name);
const pctOf = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '—');
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const byOn = (by: string | null, at: string | null) => [by, at && fmt.date(at)].filter(Boolean).join(' · ') || null;
function docText(d: RegStudent['documents']) {
  if (!d.total) return 'No documents';
  if (d.rejected) return `${fmt.int(d.rejected)} of ${fmt.int(d.total)} rejected`;
  if (d.pending) return `${fmt.int(d.pending)} of ${fmt.int(d.total)} to review`;
  return `All ${fmt.int(d.total)} approved`;
}

// ── Sorting ──
/** Until a heading is clicked, rows keep the report's own order (classes, then roll number). */
const DEFAULT_SORT: TableSort = { key: 'default', dir: 'asc' };
/** Blanks sort last either way. */
const nullsLast = <T,>(a: T | null | undefined, b: T | null | undefined, dir: number, f: (p: T, q: T) => number) =>
  a == null || b == null ? (a == null && b == null ? 0 : a == null ? 1 : -1) : dir * f(a, b);
const byDate = (p: string, q: string) => p.localeCompare(q);
// Ascending puts what still needs work first.
const REG_RANK: Record<RegCode, number> = { NOT_STARTED: 0, DRAFT: 1, SUBMITTED: 2 };
const DPC_RANK: Record<DpcCode, number> = { CHANGES: 0, PENDING: 1, VERIFIED: 2 };
const PC_RANK: Record<PcCode, number> = { WAITING: 0, PENDING: 1, CONFIRMED: 2 };
const DOC_RANK: Record<DocCode, number> = { REJECTED: 0, REVIEW: 1, NONE: 2, APPROVED: 3 };
const STUDENT_SORTS: Record<string, (a: Row, b: Row, dir: number) => number> = {
  name: (a, b, dir) => dir * a.name.localeCompare(b.name),
  roll: (a, b, dir) => nullsLast(a.roll, b.roll, dir, numeric),
  dept: (a, b, dir) => dir * `${a.degree} ${a.department}`.localeCompare(`${b.degree} ${b.department}`),
  batch: (a, b, dir) => dir * numeric(`${a.batch} ${a.section}`, `${b.batch} ${b.section}`),
  section: (a, b, dir) => dir * numeric(a.section, b.section),
  registration: (a, b, dir) => dir * (REG_RANK[a.reg] - REG_RANK[b.reg] || (a.completion ?? 0) - (b.completion ?? 0)),
  submitted: (a, b, dir) => nullsLast(a.submittedAt, b.submittedAt, dir, byDate),
  dpc: (a, b, dir) => nullsLast(a.dpc, b.dpc, dir, (p, q) => DPC_RANK[p] - DPC_RANK[q]),
  verified: (a, b, dir) => nullsLast(a.verifiedAt, b.verifiedAt, dir, byDate),
  pc: (a, b, dir) => nullsLast(a.pc, b.pc, dir, (p, q) => PC_RANK[p] - PC_RANK[q]),
  confirmed: (a, b, dir) => nullsLast(a.confirmedAt, b.confirmedAt, dir, byDate),
  documents: (a, b, dir) => dir * (DOC_RANK[a.doc] - DOC_RANK[b.doc]),
  cgpa: (a, b, dir) => nullsLast(a.cgpa, b.cgpa, dir, (p, q) => p - q),
  backlogs: (a, b, dir) => nullsLast(a.backlogs, b.backlogs, dir, (p, q) => p - q),
};

/** Batch (current / passed out), degree, department and section options from the college structure, with this season's counts. */
function classOptions(s: Options | undefined, counts: OptionsInUse['counts'] | undefined, f: ClassF) {
  const degreeName = (id: string) => s?.degrees.find((x) => x.id === id)?.shortName ?? '';
  const underDegree = (degreeId: string) => !f.degrees.length || f.degrees.includes(degreeId);
  const batches: MultiOption[] = (s?.batches ?? [])
    .filter((b) => underDegree(b.degreeId))
    .sort((a, b) => b.admissionYear - a.admissionYear || degreeName(a.degreeId).localeCompare(degreeName(b.degreeId)))
    .map((b) => ({ value: b.id, label: b.label, hint: [degreeName(b.degreeId), b.status === 'UPCOMING' && 'Starting'].filter(Boolean).join(' · '), count: counts?.batch[b.id] ?? 0, group: b.status === 'GRADUATED' ? 'passed' : 'current' }));
  const degrees: MultiOption[] = (s?.degrees ?? []).map((g) => ({ value: g.id, label: g.shortName, hint: g.name, count: counts?.degree[g.id] ?? 0 }));
  // Students' departments only (those of a degree — not staff ones like Library or Security).
  const departments: MultiOption[] = (s?.departments ?? []).filter((x) => !!x.degreeId && underDegree(x.degreeId)).map((x) => ({ value: x.id, label: x.name, hint: degreeName(x.degreeId), count: counts?.department[x.id] ?? 0 }));
  const sections: MultiOption[] = (s?.sections ?? [])
    .filter((x) => (!f.departments.length || f.departments.includes(x.departmentId)) && (!f.batches.length || f.batches.includes(x.batchId)) && underDegree(s?.batches.find((b) => b.id === x.batchId)?.degreeId ?? ''))
    .map((x) => ({ value: x.id, label: `Section ${x.name}`, hint: [s?.departments.find((d) => d.id === x.departmentId)?.code, s?.batches.find((b) => b.id === x.batchId)?.label].filter(Boolean).join(' · '), count: counts?.section[x.id] ?? 0 }));
  return { batches, degrees, departments, sections };
}

/** The class filters' options narrowed to what goes with every other filter. */
const narrowClass = (o: ReturnType<typeof classOptions>, facets: FacetCounts, f: ClassF) => ({
  batches: narrow(o.batches, facets.batches, f.batches),
  degrees: narrow(o.degrees, facets.degrees, f.degrees),
  departments: narrow(o.departments, facets.departments, f.departments),
  sections: narrow(o.sections, facets.sections, f.sections),
});
const CLASS_FACETS = { batches: (x: Row) => x.batchId, degrees: (x: Row) => x.degreeId, departments: (x: Row) => x.departmentId, sections: (x: Row) => x.sectionId };

function ClassFilters<F extends ClassF>({ o, f, set }: { o: ReturnType<typeof classOptions>; f: F; set: <K extends keyof F>(key: K) => (v: F[K]) => void }) {
  return (
    <>
      <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches') as (v: string[]) => void} searchable panelWidth={280} />
      <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees') as (v: string[]) => void} panelWidth={260} />
      <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments') as (v: string[]) => void} searchable panelWidth={300} />
      <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections') as (v: string[]) => void} searchable panelWidth={260} empty="Pick a department or batch first, or no sections exist" />
    </>
  );
}

/** What's being picked (`f`) and what the shown report was generated with (`applied`); a preset generates at once. */
function useDraft<F extends object>(empty: F, preset?: Partial<F> | null) {
  const start = preset ? { ...empty, ...preset } : empty;
  const [f, setF] = useState<F>(start);
  const [applied, setApplied] = useState<F | null>(preset ? start : null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(preset ? new Date() : null);
  const set = <K extends keyof F>(key: K) => (v: F[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const filtering = JSON.stringify(f) !== JSON.stringify(empty);
  const apply = () => {
    setApplied(f);
    setGeneratedAt(new Date());
  };
  return { f, set, applied, a: applied ?? empty, generatedAt, apply, reset: () => setF(empty), changed, filtering };
}

const Loading = () => <div className={rs.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>;

// ───────────────────────────── The tab ─────────────────────────────

export type ReportKind = 'classes' | 'students';

export function RegistrationReports({ options, counts, kind, onKind }: { options: Options | undefined; counts: OptionsInUse['counts'] | undefined; kind: ReportKind; onKind: (k: ReportKind) => void }) {
  // Each report keeps its filters and table while you switch; each is drawn once it's been opened.
  const [seen, setSeen] = useState<Set<ReportKind>>(() => new Set([kind]));
  // A count in the summary: the student list opens with those filters and the report already generated.
  const [preset, setPreset] = useState<{ n: number; f: Partial<StudentF> } | null>(null);
  const pick = (k: ReportKind) => {
    onKind(k);
    setSeen((cur) => new Set(cur).add(k));
  };
  const openStudents = (f: Partial<StudentF>) => {
    setPreset((cur) => ({ n: (cur?.n ?? 0) + 1, f }));
    pick('students');
    window.scrollTo({ top: 0 });
  };
  const shown = seen.has(kind) ? seen : new Set(seen).add(kind);
  return (
    <div className={rs.grouped}>
      <ReportPicker
        value={kind}
        onChange={pick}
        items={[
          { value: 'classes', label: 'Class-wise summary', hint: 'Counts for each section, department or batch — registered, DPC verified, PC confirmed.' },
          { value: 'students', label: 'Student-wise list', hint: 'One row per student — registration, DPC verification and PC confirmation, with who and when.' },
        ]}
      />
      {shown.has('classes') && (
        <div role="tabpanel" aria-label="Class-wise summary" hidden={kind !== 'classes'}>
          <ClassSummary options={options} counts={counts} onOpenStudents={openStudents} />
        </div>
      )}
      {shown.has('students') && (
        <div role="tabpanel" aria-label="Student-wise list" hidden={kind !== 'students'}>
          <StudentList key={preset?.n ?? 0} preset={preset?.f} options={options} counts={counts} />
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── Class-wise summary ─────────────────────────────

type Tally = { total: number; registered: number; notRegistered: number; draft: number; verified: number; notVerified: number; changes: number; confirmed: number; notConfirmed: number };
const zero = (): Tally => ({ total: 0, registered: 0, notRegistered: 0, draft: 0, verified: 0, notVerified: 0, changes: 0, confirmed: 0, notConfirmed: 0 });
function add(t: Tally, x: Row) {
  t.total++;
  if (x.reg === 'SUBMITTED') t.registered++;
  else t.notRegistered++;
  if (x.reg === 'DRAFT') t.draft++;
  if (x.dpc === 'VERIFIED') t.verified++;
  if (x.dpc === 'PENDING' || x.dpc === 'CHANGES') t.notVerified++;
  if (x.dpc === 'CHANGES') t.changes++;
  if (x.pc === 'CONFIRMED') t.confirmed++;
  if (x.pc === 'PENDING' || x.pc === 'WAITING') t.notConfirmed++;
}
type StageKey = 'total' | 'registered' | 'notRegistered' | 'verified' | 'notVerified' | 'confirmed' | 'notConfirmed';
/** A count → the student list's status filters. */
const STAGE_FILTER: Record<StageKey, Partial<StudentF>> = {
  total: {},
  registered: { regs: ['SUBMITTED'] },
  notRegistered: { regs: ['DRAFT', 'NOT_STARTED'] },
  verified: { dpcs: ['VERIFIED'] },
  notVerified: { dpcs: ['PENDING', 'CHANGES'] },
  confirmed: { pcs: ['CONFIRMED'] },
  notConfirmed: { pcs: ['PENDING', 'WAITING'] },
};
type SumLine = { key: string; x: Row; at: Partial<ClassF>; t: Tally; dpc: Set<string>; pc: Set<string> };
type SumGroup = { key: string; x: Row; t: Tally; lines: SumLine[] };
const ROWS_LABEL: Record<RowsBy, string> = { section: 'section', department: 'department', batch: 'batch' };
/** Headings of the merged cells — sorting by one reorders the groups; any other heading ranks every row on its own. */
const GROUP_SORT_KEYS: Record<RowsBy, string[]> = { section: ['batch', 'degree', 'department', 'deptStudents'], department: ['batch', 'degree'], batch: [] };
function sumValue(x: Row, t: Tally, key: string): string | number {
  switch (key) {
    case 'batch': return x.batch;
    case 'degree': return x.degree;
    case 'department': return x.department;
    case 'section': return x.section;
    case 'deptStudents': return t.total;
    case 'confirmedPct': return t.total ? t.confirmed / t.total : 0;
    default: return t[key as keyof Tally] ?? 0;
  }
}
const compare = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : numeric(String(a), String(b)));
function sortSummary(groups: SumGroup[], rowsBy: RowsBy, sort: TableSort): SumGroup[] {
  if (sort.key === 'default') return groups;
  const dir = sort.dir === 'asc' ? 1 : -1;
  if (GROUP_SORT_KEYS[rowsBy].includes(sort.key)) return [...groups].sort((p, q) => dir * compare(sumValue(p.x, p.t, sort.key), sumValue(q.x, q.t, sort.key)) || classOrder(p.x, q.x));
  // The merged cells part wherever the new order splits a group.
  return groups
    .flatMap((g) => g.lines.map((l) => ({ g, l })))
    .sort((p, q) => dir * compare(sumValue(p.l.x, p.l.t, sort.key), sumValue(q.l.x, q.l.t, sort.key)) || classOrder(p.l.x, q.l.x))
    .map(({ g, l }) => ({ key: l.key, x: g.x, t: g.t, lines: [l] }));
}

function ClassSummary({ options, counts, onOpenStudents }: { options: Options | undefined; counts: OptionsInUse['counts'] | undefined; onOpenStudents: (f: Partial<StudentF>) => void }) {
  const { data: me } = useMe();
  const r = useDraft<SummaryF>(NO_SUMMARY);
  const q = useStudents(true);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const facets = useMemo(() => facetCounts(q.data ?? [], CLASS_FACETS, { batches: f.batches, degrees: f.degrees, departments: f.departments, sections: f.sections }), [q.data, f]);
  const o = q.data ? narrowClass(classOptions(options, counts, f), facets, f) : classOptions(options, counts, f);
  const generate = () => {
    if (r.applied) void q.refetch();
    r.apply();
  };

  // Groups (batch · degree · department for sections; batch · degree for departments; one per batch) and their lines.
  const { groups, total } = useMemo(() => {
    const map = new Map<string, SumGroup>();
    const total = zero();
    for (const x of q.data ?? []) {
      if (!inClass(a, x)) continue;
      const gk = a.rowsBy === 'section' ? `${x.batchId}|${x.degreeId}|${x.departmentId}` : `${x.batchId}|${x.degreeId}`;
      const lk = a.rowsBy === 'section' ? `${gk}|${x.sectionId}` : a.rowsBy === 'department' ? `${gk}|${x.departmentId}` : gk;
      const g = map.get(gk) ?? { key: gk, x, t: zero(), lines: [] };
      let line = g.lines.find((l) => l.key === lk);
      if (!line) {
        const at: Partial<ClassF> =
          a.rowsBy === 'batch' ? { batches: x.batchId ? [x.batchId] : [] }
          : a.rowsBy === 'department' ? { batches: x.batchId ? [x.batchId] : [], departments: x.departmentId ? [x.departmentId] : [] }
          : { batches: x.batchId ? [x.batchId] : [], departments: x.departmentId ? [x.departmentId] : [], sections: x.sectionId ? [x.sectionId] : [] };
        line = { key: lk, x, at, t: zero(), dpc: new Set(), pc: new Set() };
        g.lines.push(line);
      }
      add(line.t, x);
      add(g.t, x);
      add(total, x);
      if (x.dpcReviewers) line.dpc.add(x.dpcReviewers);
      if (x.pcReviewers) line.pc.add(x.pcReviewers);
      map.set(gk, g);
    }
    const list = [...map.values()].sort((p, q2) => classOrder(p.x, q2.x));
    for (const g of list) g.lines.sort((p, q2) => classOrder(p.x, q2.x));
    return { groups: list, total };
  }, [q.data, a]);
  const lineCount = groups.reduce((n, g) => n + g.lines.length, 0);
  const { sort, toggle: onSort } = useTableSort(DEFAULT_SORT);
  const view = useMemo(() => sortSummary(groups, a.rowsBy, sort), [groups, a.rowsBy, sort]);

  // A count → those students in the Student-wise list (this report's classes, narrowed to the row).
  const open = (at: Partial<ClassF>, k: StageKey) => () =>
    onOpenStudents({ batches: a.batches, degrees: a.degrees, departments: a.departments, sections: a.sections, ...at, ...STAGE_FILTER[k], groupBy: a.rowsBy === 'section' ? 'section' : a.rowsBy === 'batch' ? 'batch' : 'department' });

  // ── Screen table ──
  const batchHead: Head = { label: 'Batch', sortKey: 'batch' };
  const degreeHead: Head = { label: 'Degree', sortKey: 'degree' };
  const groupHeads: Head[] =
    a.rowsBy === 'section' ? [batchHead, degreeHead, { label: 'Department', sub: 'students', sortKey: 'department', subSortKey: 'deptStudents' }]
    : a.rowsBy === 'department' ? [batchHead, degreeHead]
    : [];
  const lineHeads: Head[] = [
    a.rowsBy === 'section' ? { label: 'Section', sortKey: 'section' } : a.rowsBy === 'department' ? { label: 'Department', sortKey: 'department' } : { label: 'Batch', sub: 'Degree', sortKey: 'batch', subSortKey: 'degree' },
    { label: 'Students', num: true, sortKey: 'total' },
    { label: 'Registered', num: true, band: 'Registration', sortKey: 'registered' },
    { label: 'Not registered', num: true, band: 'Registration', sortKey: 'notRegistered' },
    { label: 'Verified', num: true, band: 'DPC verification', sortKey: 'verified' },
    { label: 'Not verified', num: true, band: 'DPC verification', sortKey: 'notVerified' },
    { label: 'Confirmed', num: true, band: 'PC confirmation', sortKey: 'confirmed' },
    { label: 'Not confirmed', num: true, band: 'PC confirmation', sortKey: 'notConfirmed' },
    { label: 'Confirmed', sub: '% of students', num: true, sortKey: 'confirmedPct' },
  ];
  const countCells = (t: Tally, at: Partial<ClassF>, links = true) => {
    const c = (k: StageKey, n: number, tone?: string) => <span key={k} className={cx(n > 0 && tone)}><CountLink n={n} onOpen={links ? open(at, k) : undefined} /></span>;
    return [
      c('total', t.total),
      c('registered', t.registered),
      c('notRegistered', t.notRegistered),
      c('verified', t.verified),
      c('notVerified', t.notVerified, styles.warnText),
      c('confirmed', t.confirmed, styles.okText),
      c('notConfirmed', t.notConfirmed, styles.warnText),
      <span key="pct" className={rs.pctBar}><i style={{ ['--w' as string]: t.total ? `${Math.round((t.confirmed / t.total) * 100)}%` : '0%' }} />{pctOf(t.confirmed, t.total)}</span>,
    ];
  };
  const batchCell = (x: Row) => (
    <span key="b" className={rs.stack}>
      <span className={rs.nowrap}>{x.batch}</span>
      {x.batchStatus === 'GRADUATED' && <em className={styles.passed}>Passed out</em>}
    </span>
  );
  const tableRows: GroupRow[] = view.map((g) => ({
    key: g.key,
    cells:
      a.rowsBy === 'section'
        ? [batchCell(g.x), g.x.degree, <span key="d" className={rs.stack}><b className={rs.strong} title={g.x.departmentName}>{g.x.department}</b><span className={rs.sub}>{plural(g.t.total, 'student', 'students')}</span></span>]
        : a.rowsBy === 'department' ? [batchCell(g.x), g.x.degree] : [],
    lines: g.lines.map((l) => ({
      key: l.key,
      cells: [
        a.rowsBy === 'section' ? (
          <span key="s" className={rs.nowrap}>{sectionText(l.x.section)}</span>
        ) : a.rowsBy === 'department' ? (
          <span key="d" className={rs.stack}><b className={rs.strong}>{l.x.department}</b><span className={rs.sub}>{l.x.degree}</span></span>
        ) : (
          <span key="b" className={rs.stack}><b className={rs.strong}>{l.x.batch}</b><span className={rs.sub}>{[l.x.degree, l.x.batchStatus === 'GRADUATED' && 'Passed out'].filter(Boolean).join(' · ')}</span></span>
        ),
        ...countCells(l.t, l.at),
      ],
    })),
  }));
  const foot = ['', <span key="t" className={rs.nowrap}>Total · {plural(lineCount, ROWS_LABEL[a.rowsBy], `${ROWS_LABEL[a.rowsBy]}s`)}</span>, ...Array.from({ length: groupHeads.length }, () => ''), ...countCells(total, {}, false)];

  // ── Print ──
  const spec = useMemo<ReportSpec>(() => {
    const classLevel = (k: 'batch' | 'degree' | 'department'): 'group' | 'line' => (a.rowsBy === 'batch' || (a.rowsBy === 'department' && k === 'department') ? 'line' : 'group');
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Class', level: 'line', num: true, on: true },
      { key: 'batch', label: 'Batch', section: 'Class', level: classLevel('batch'), on: true },
      { key: 'degree', label: 'Degree', section: 'Class', level: classLevel('degree'), on: true },
      ...(a.rowsBy !== 'batch' ? [{ key: 'department', label: 'Department', section: 'Class', level: classLevel('department'), on: true }] : []),
      ...(a.rowsBy === 'section' ? [{ key: 'section', label: 'Section', section: 'Class', level: 'line' as const, on: true }] : []),
      { key: 'total', label: 'Students', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'registered', label: 'Registered', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'notRegistered', label: 'Not registered', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'draft', label: 'Registration in progress', section: 'Counts', level: 'line', num: true },
      { key: 'regPct', label: 'Registered %', section: 'Counts', level: 'line', num: true },
      { key: 'verified', label: 'DPC verified', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'notVerified', label: 'Not verified', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'changes', label: 'Changes required', section: 'Counts', level: 'line', num: true },
      { key: 'confirmed', label: 'PC confirmed', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'notConfirmed', label: 'Not confirmed', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'confirmedPct', label: 'Confirmed %', section: 'Counts', level: 'line', num: true, on: true },
      { key: 'dpcReviewer', label: 'DPC reviewer', section: 'Reviewers', level: 'line' },
      { key: 'pcReviewer', label: 'PC reviewer', section: 'Reviewers', level: 'line' },
    ];
    return {
      id: `registrations-classes-${a.rowsBy}`,
      fields,
      layout: { title: 'Placement registration summary', signatory: 'Placement Officer', orientation: 'landscape' },
      filename: 'registration-summary',
      groupNoun: a.rowsBy === 'section' ? ['department', 'departments'] : ['batch', 'batches'],
      lineNoun: [ROWS_LABEL[a.rowsBy], `${ROWS_LABEL[a.rowsBy]}s`],
      empty: 'No students in these classes.',
      nameKey: a.rowsBy === 'section' ? 'department' : 'batch',
    };
  }, [a.rowsBy]);
  const figures = (t: Tally) => ({ total: t.total, registered: t.registered, notRegistered: t.notRegistered, draft: t.draft, regPct: pctOf(t.registered, t.total), verified: t.verified, notVerified: t.notVerified, changes: t.changes, confirmed: t.confirmed, notConfirmed: t.notConfirmed, confirmedPct: pctOf(t.confirmed, t.total) });
  let sno = 0;
  const printGroups: ReportGroup[] = [
    ...view.map((g) => ({
      key: g.key,
      head: { batch: g.x.batch, degree: g.x.degree, department: g.x.department },
      lines: g.lines.map((l): Record<string, Cell> => ({
        sno: ++sno,
        batch: l.x.batch,
        degree: l.x.degree,
        department: l.x.department,
        section: sectionText(l.x.section),
        ...figures(l.t),
        dpcReviewer: [...l.dpc].join(', ') || 'Placement Officer',
        pcReviewer: [...l.pc].join(', ') || 'Placement Officer',
      })),
    })),
    ...(lineCount > 1 ? [{ key: 'total', head: { batch: 'Total' }, lines: [{ sno: null, batch: 'Total', ...figures(total) }] }] : []),
  ];
  const data = printData(
    me,
    'Placement registration summary',
    classText(options, a),
    `${plural(total.total, 'student', 'students')} · ${plural(lineCount, ROWS_LABEL[a.rowsBy], `${ROWS_LABEL[a.rowsBy]}s`)}`,
    [['Students', total.total], ['Registered', total.registered], ['Not registered', total.notRegistered], ['DPC verified', total.verified], ['PC confirmed', total.confirmed], ['Confirmed %', pctOf(total.confirmed, total.total)]],
    printGroups,
    fmt.dayTime(r.generatedAt ?? new Date()),
  );

  const ready = r.applied !== null && !!q.data;
  return (
    <section className={rs.panel} aria-label="Class-wise summary">
      <FilterRows
        rows={[
          {
            label: 'Students',
            content: (
              <>
                <ClassFilters o={o} f={f} set={set} />
                <ToolbarSelect icon="columns" label="One row per" value={f.rowsBy} onChange={(v) => set('rowsBy')(v as RowsBy)}>
                  <option value="section">A row per section</option>
                  <option value="department">A row per department</option>
                  <option value="batch">A row per batch</option>
                </ToolbarSelect>
              </>
            ),
          },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.applied !== null && q.isFetching} ready={ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={generate} hint="Leave the filters as they are for every class this season. Any count opens those students in the Student-wise list." />

      {!r.applied ? (
        <Prompt title="Generate a class-wise summary" onGenerate={generate}>
          Registration progress for each class this season — students, registered, DPC verified and PC confirmed — a row per section, department or batch.
        </Prompt>
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !ready ? (
        <Loading />
      ) : (
        <>
          <div className={rs.figures}>
            <div className={rs.figure}><span>Students</span><b>{fmt.int(total.total)}</b><small>{plural(lineCount, ROWS_LABEL[a.rowsBy], `${ROWS_LABEL[a.rowsBy]}s`)}</small></div>
            <div className={rs.figure}><span>Registered</span><b>{fmt.int(total.registered)}</b><small>{pctOf(total.registered, total.total)} of students</small></div>
            <div className={rs.figure}><span>DPC verified</span><b>{fmt.int(total.verified)}</b><small>{pctOf(total.verified, total.registered)} of registered</small></div>
            <div className={cx(rs.figure, rs.figureOk)}><span>PC confirmed</span><b>{fmt.int(total.confirmed)}</b><small>{pctOf(total.confirmed, total.total)} of students</small></div>
            <div className={rs.figure}><span>Not registered</span><b>{fmt.int(total.notRegistered)}</b><small>{fmt.int(total.draft)} in progress</small></div>
          </div>
          <GroupTable label="Class-wise registration summary" groupHeads={groupHeads} lineHeads={lineHeads} rows={tableRows} numbering="line" noun={a.rowsBy === 'section' ? ['department', 'departments'] : ['batch', 'batches']} minWidth={960} foot={lineCount > 1 ? foot : undefined} sort={sort} onSort={onSort} />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}

// ───────────────────────────── Student-wise list ─────────────────────────────

function StudentList({ preset, options, counts }: { preset?: Partial<StudentF> | null; options: Options | undefined; counts: OptionsInUse['counts'] | undefined }) {
  const { data: me } = useMe();
  const r = useDraft<StudentF>(NO_STUDENT, preset);
  const q = useStudents(true);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const all = useMemo(() => q.data ?? [], [q.data]);
  // Related filters: each lists only what goes with the others, counted.
  const facets = useMemo(
    () =>
      facetCounts(
        all,
        { ...CLASS_FACETS, regs: (x) => x.reg, dpcs: (x) => x.dpc, pcs: (x) => x.pc, docs: (x) => x.doc, waiting: (x) => x.waitingWith, rolls: (x) => x.roll },
        { batches: f.batches, degrees: f.degrees, departments: f.departments, sections: f.sections, regs: f.regs, dpcs: f.dpcs, pcs: f.pcs, docs: f.docs, waiting: f.waiting, rolls: f.rolls },
      ),
    [all, f],
  );
  const known = q.data ? facets : ({} as FacetCounts);
  const o = q.data ? narrowClass(classOptions(options, counts, f), facets, f) : classOptions(options, counts, f);
  const generate = () => {
    if (r.applied) void q.refetch();
    r.apply();
  };

  // ── Rows and groups ──
  const rows = useMemo(
    () =>
      all.filter(
        (x) => inClass(a, x) && pass(a.regs, x.reg) && pass(a.dpcs, x.dpc) && pass(a.pcs, x.pc) && pass(a.docs, x.doc) && (!a.waiting.length || x.waitingWith.some((w) => a.waiting.includes(w))) && pass(a.rolls, x.roll),
      ),
    [all, a],
  );
  const grouped = a.groupBy !== 'none';
  const groups = useMemo(() => {
    const groupOf = (x: Row): { key: string; label: string; sub: string; order: string } => {
      const at = (i: number) => String(i).padStart(2, '0');
      switch (a.groupBy) {
        case 'department': return { key: `${x.departmentId}`, label: x.department, sub: x.degree, order: '' };
        case 'section': return { key: `${x.batchId}|${x.departmentId}|${x.sectionId}`, label: `${x.department} · ${x.section === '—' ? 'No section' : `Section ${x.section}`}`, sub: `${x.degree} · ${x.batch}`, order: '' };
        case 'batch': return { key: `${x.batchId}`, label: x.batch, sub: [x.degree, x.batchStatus === 'GRADUATED' && 'Passed out'].filter(Boolean).join(' · '), order: '' };
        case 'degree': return { key: `${x.degreeId}`, label: x.degree, sub: '', order: '' };
        case 'registration': return { key: x.reg, label: REG[x.reg].label, sub: '', order: at(REG_ORDER.indexOf(x.reg)) };
        case 'dpc': return x.dpc ? { key: x.dpc, label: DPC[x.dpc].label, sub: '', order: at(DPC_ORDER.indexOf(x.dpc)) } : { key: 'none', label: 'Not registered yet', sub: '', order: '99' };
        case 'pc': return x.pc ? { key: x.pc, label: PC[x.pc].label, sub: '', order: at(PC_ORDER.indexOf(x.pc)) } : { key: 'none', label: 'Not registered yet', sub: '', order: '99' };
        // A person's DPC queue and PC queue are separate groups.
        case 'waiting': {
          if (!x.pendingWith) return { key: 'none', label: 'Not waiting on anyone', sub: '', order: '1' };
          const step = x.dpc === 'PENDING' ? 'DPC verification' : 'PC confirmation';
          return { key: `${x.pendingWith}|${step}`, label: x.pendingWith, sub: step, order: `0${x.pendingWith}|${step}` };
        }
        default: return { key: x.userId, label: '', sub: '', order: '' };
      }
    };
    const map = new Map<string, { key: string; label: string; sub: string; order: string; rows: Row[] }>();
    for (const x of rows) {
      const g = groupOf(x);
      const cur = map.get(g.key) ?? { ...g, rows: [] };
      cur.rows.push(x);
      map.set(g.key, cur);
    }
    const list = [...map.values()];
    list.forEach((g) => g.rows.sort((p, q2) => (a.groupBy === 'none' || a.groupBy === 'section' || a.groupBy === 'department' ? 0 : classOrder(p, q2)) || byRoll(p, q2)));
    if (a.groupBy === 'none') return list.sort((p, q2) => classOrder(p.rows[0]!, q2.rows[0]!) || byRoll(p.rows[0]!, q2.rows[0]!));
    if (['registration', 'dpc', 'pc', 'waiting'].includes(a.groupBy)) return list.sort((p, q2) => p.order.localeCompare(q2.order));
    return list.sort((p, q2) => classOrder(p.rows[0]!, q2.rows[0]!));
  }, [rows, a.groupBy]);
  // A heading sorts the students inside each group (the group heading sorts the groups); with no grouping, the whole list.
  const { sort, toggle: onSort } = useTableSort(DEFAULT_SORT);
  const view = useMemo(() => {
    if (sort.key === 'default') return groups;
    const dir = sort.dir === 'asc' ? 1 : -1;
    if (sort.key === 'group') return [...groups].sort((p, q2) => dir * numeric(p.order || p.label, q2.order || q2.label));
    const by = STUDENT_SORTS[sort.key];
    if (!by) return groups;
    if (!grouped) return [...groups].sort((p, q2) => by(p.rows[0]!, q2.rows[0]!, dir) || byRoll(p.rows[0]!, q2.rows[0]!));
    return groups.map((g) => ({ ...g, rows: [...g.rows].sort((p, q2) => by(p, q2, dir) || byRoll(p, q2)) }));
  }, [groups, sort, grouped]);

  // ── Filter options (counts within the picked classes, once generated) ──
  const regOptions = narrow(REG_ORDER.map((k) => ({ value: k, label: REG[k].label, hint: k === 'DRAFT' ? 'Started, not submitted yet' : undefined })), known.regs, f.regs);
  const dpcOptions = narrow(DPC_ORDER.map((k) => ({ value: k, label: DPC[k].label, hint: k === 'PENDING' ? 'Registered, waiting for DPC verification' : k === 'CHANGES' ? 'Sent back to the student' : undefined })), known.dpcs, f.dpcs);
  const pcOptions = narrow(PC_ORDER.map((k) => ({ value: k, label: PC[k].label, hint: k === 'PENDING' ? 'DPC verified, waiting for PC' : undefined })), known.pcs, f.pcs);
  const docOptions = narrow(DOC_ORDER.map((k) => ({ value: k, label: DOC[k] })), known.docs, f.docs);
  const waitingOptions = narrow([...new Set(all.flatMap((x) => x.waitingWith))].sort((p, q2) => p.localeCompare(q2)).map((v) => ({ value: v, label: v })), known.waiting, f.waiting);
  const allRolls = useMemo<MultiOption[]>(() => all.filter((x) => x.roll).sort(byRoll).map((x) => ({ value: x.roll!, label: x.roll!, hint: `${x.name} · ${x.department}` })), [all]);
  const rollOptions = narrow(allRolls, known.rolls, f.rolls);

  // ── Screen table ──
  // The class column, less what the group already says (none at all when grouped by section).
  const showDept = a.groupBy !== 'department' && a.groupBy !== 'section';
  const showClass = a.groupBy !== 'section';
  const lineHeads: Head[] = [
    { label: 'Student', sub: 'Roll no.', sortKey: 'name', subSortKey: 'roll' },
    ...(!showClass ? [] : showDept ? [{ label: 'Degree · Dept', sub: 'Batch · Section', sortKey: 'dept', subSortKey: 'batch' }] : [{ label: 'Batch', sub: 'Section', sortKey: 'batch', subSortKey: 'section' }]),
    { label: 'Registration', sub: 'Submitted on', sortKey: 'registration', subSortKey: 'submitted' },
    { label: 'DPC verification', sub: 'By · on', sortKey: 'dpc', subSortKey: 'verified' },
    { label: 'PC confirmation', sub: 'By · on', sortKey: 'pc', subSortKey: 'confirmed' },
    { label: 'Documents', sortKey: 'documents' },
    { label: 'CGPA', sub: 'Arrears', num: true, sortKey: 'cgpa', subSortKey: 'backlogs' },
  ];
  const none = <span className={rs.none}>—</span>;
  const lineCells = (x: Row) => [
    <span key="s" className={rs.stack}>
      <Link href={`/placement/registrations/${x.userId}`} className={rs.link}>{x.name}</Link>
      <span className={cx(rs.sub, rs.mono)}>{x.roll || 'No roll number'}</span>
    </span>,
    ...(!showClass
      ? []
      : showDept
        ? [<span key="p" className={rs.stack}><span className={rs.nowrap} title={x.departmentName}>{x.degree} · {x.department}</span><span className={cx(rs.sub, rs.nowrap)}>{x.batch} · {sectionText(x.section)}</span></span>]
        : [<span key="p" className={rs.stack}><span className={rs.nowrap}>{x.batch}</span><span className={rs.sub}>{x.section === '—' ? 'No section' : `Section ${x.section}`}</span></span>]),
    <span key="r" className={styles.statusCell}>
      <Status tone={REG[x.reg].tone}>{REG[x.reg].label}</Status>
      <span className={rs.sub}>{x.submittedAt ? fmt.date(x.submittedAt) : x.completion != null ? `${x.completion}% filled` : '—'}</span>
    </span>,
    !x.dpc ? (
      <span key="d">{none}</span>
    ) : (
      <span key="d" className={styles.statusCell}>
        <Status tone={DPC[x.dpc].tone}>{DPC[x.dpc].label}</Status>
        <span className={rs.sub} title={x.reviewNote ?? undefined}>{x.dpc === 'VERIFIED' ? byOn(x.verifiedBy, x.verifiedAt) ?? '—' : x.dpc === 'PENDING' ? `with ${x.pendingWith ?? 'Placement Officer'}` : x.reviewNote || 'Sent back to the student'}</span>
      </span>
    ),
    !x.pc ? (
      <span key="c">{none}</span>
    ) : (
      <span key="c" className={styles.statusCell}>
        <Status tone={PC[x.pc].tone}>{PC[x.pc].label}</Status>
        <span className={rs.sub}>{x.pc === 'CONFIRMED' ? byOn(x.confirmedBy, x.confirmedAt) ?? '—' : x.pc === 'PENDING' ? `with ${x.pendingWith ?? 'Placement Officer'}` : 'After DPC verification'}</span>
      </span>
    ),
    <span key="o" className={cx(rs.nowrap, x.doc === 'NONE' && rs.none, x.doc === 'REJECTED' && styles.badText, x.doc === 'REVIEW' && styles.warnText)}>{docText(x.documents)}</span>,
    x.cgpa != null ? (
      <span key="g" className={rs.stack}><span>{x.cgpa.toFixed(2)}</span><span className={rs.sub}>{x.backlogs ? plural(x.backlogs, 'arrear', 'arrears') : 'No arrears'}</span></span>
    ) : (
      <span key="g">{none}</span>
    ),
  ];
  const tableRows: GroupRow[] = view.map((g) => ({
    key: g.key,
    cells: grouped ? [<span key="g" className={cx(rs.stack, styles.groupCell)}><b className={rs.strong}>{g.label}</b><span className={cx(rs.sub, styles.wrap)}>{[g.sub, plural(g.rows.length, 'student', 'students')].filter(Boolean).join(' · ')}</span></span>] : [],
    lines: g.rows.map((x) => ({ key: x.userId, cells: lineCells(x) })),
  }));

  // ── Figures ──
  const n = (pred: (x: Row) => boolean) => rows.filter(pred).length;
  const registered = n((x) => x.reg === 'SUBMITTED');
  const verified = n((x) => x.dpc === 'VERIFIED');
  const confirmed = n((x) => x.pc === 'CONFIRMED');
  const sentBack = n((x) => x.dpc === 'CHANGES');
  const yours = n((x) => x.canAct);

  // ── Print ──
  const spec = useMemo<ReportSpec>(() => {
    const g = a.groupBy;
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      ...(g !== 'none' ? [{ key: 'group', label: GROUP_LABEL[g], section: 'Group', level: 'group' as const, on: true }] : []),
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line', on: !['degree', 'department', 'section'].includes(g) },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: g !== 'department' && g !== 'section' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: g !== 'batch' && g !== 'section' },
      { key: 'section', label: 'Section', section: 'Student', level: 'line', on: g !== 'section' },
      { key: 'registration', label: 'Registration', section: 'Registration', level: 'line', on: g !== 'registration' },
      { key: 'submitted', label: 'Submitted on', section: 'Registration', level: 'line', on: true },
      { key: 'filled', label: 'Form filled %', section: 'Registration', level: 'line', num: true },
      { key: 'documents', label: 'Documents', section: 'Registration', level: 'line' },
      { key: 'dpc', label: 'DPC verification', section: 'DPC verification', level: 'line', on: g !== 'dpc' },
      { key: 'verifiedBy', label: 'Verified by', section: 'DPC verification', level: 'line' },
      { key: 'verifiedOn', label: 'Verified on', section: 'DPC verification', level: 'line' },
      { key: 'pc', label: 'PC confirmation', section: 'PC confirmation', level: 'line', on: g !== 'pc' },
      { key: 'confirmedBy', label: 'Confirmed by', section: 'PC confirmation', level: 'line' },
      { key: 'confirmedOn', label: 'Confirmed on', section: 'PC confirmation', level: 'line' },
      { key: 'waiting', label: 'Waiting with', section: 'Reviewers', level: 'line', on: g !== 'waiting' },
      { key: 'dpcReviewer', label: 'DPC reviewer', section: 'Reviewers', level: 'line' },
      { key: 'pcReviewer', label: 'PC reviewer', section: 'Reviewers', level: 'line' },
      { key: 'note', label: 'Changes asked', section: 'Reviewers', level: 'line' },
      { key: 'cgpa', label: 'CGPA', section: 'Academics', level: 'line', num: true },
      { key: 'backlogs', label: 'Arrears', section: 'Academics', level: 'line', num: true },
      { key: 'email', label: 'Email', section: 'Contact', level: 'line' },
      { key: 'mobile', label: 'Mobile', section: 'Contact', level: 'line' },
    ];
    const noun = (GROUP_LABEL[g] || 'student').toLowerCase();
    return {
      id: `registrations-students-${g}`,
      fields,
      layout: { title: 'Student registration report', signatory: 'Placement Officer', orientation: 'landscape' },
      filename: 'student-registration-report',
      groupNoun: [noun, noun.endsWith('s') ? noun : `${noun}s`],
      lineNoun: ['student', 'students'],
      empty: 'No students match these filters.',
      nameKey: g !== 'none' ? 'group' : 'name',
      statusKey: 'pc',
    };
  }, [a.groupBy]);
  // The group as printed — short, so the column stays narrow: "B.E. CSE", "CSE · A (2023–2027)", "Priya Raman (DPC verification)".
  const printLabel = (g: (typeof groups)[number]) => {
    const x = g.rows[0]!;
    if (a.groupBy === 'department') return `${x.degree} ${x.department}`;
    if (a.groupBy === 'section') return `${x.department} · ${sectionText(x.section)} (${x.batch})`;
    if (a.groupBy === 'batch') return `${x.batch} (${x.degree})`;
    return g.sub && a.groupBy === 'waiting' ? `${g.label} (${g.sub})` : g.label;
  };
  let sno = 0;
  const printGroups: ReportGroup[] = view.map((g) => ({
    key: g.key,
    head: { group: printLabel(g) },
    lines: g.rows.map((x): Record<string, Cell> => ({
      sno: ++sno,
      roll: x.roll,
      name: x.name,
      degree: x.degree,
      department: x.department,
      batch: x.batch,
      section: sectionText(x.section),
      registration: REG[x.reg].label,
      submitted: x.submittedAt ? fmt.date(x.submittedAt) : null,
      filled: x.completion != null ? `${x.completion}%` : null,
      documents: docText(x.documents),
      dpc: x.dpc ? DPC[x.dpc].label : null,
      verifiedBy: x.dpc === 'VERIFIED' ? x.verifiedBy : null,
      verifiedOn: x.dpc === 'VERIFIED' && x.verifiedAt ? fmt.date(x.verifiedAt) : null,
      pc: x.pc ? PC[x.pc].label : null,
      _status: x.pc ? PC[x.pc].print : null,
      confirmedBy: x.pc === 'CONFIRMED' ? x.confirmedBy : null,
      confirmedOn: x.pc === 'CONFIRMED' && x.confirmedAt ? fmt.date(x.confirmedAt) : null,
      waiting: x.pendingWith ?? null,
      dpcReviewer: x.dpcReviewers ?? 'Placement Officer',
      pcReviewer: x.pcReviewers ?? 'Placement Officer',
      note: x.reviewNote,
      cgpa: x.cgpa != null ? x.cgpa.toFixed(2) : null,
      backlogs: x.backlogs,
      email: x.email,
      mobile: x.mobile,
    })),
  }));
  const label = (codes: string[], of: Record<string, { label: string } | string>) => summary(codes, (c) => { const v = of[c]; return typeof v === 'string' ? v : (v?.label ?? c); });
  const appliedText = [
    a.regs.length && `Registration: ${label(a.regs, REG)}`,
    a.dpcs.length && `DPC: ${label(a.dpcs, DPC)}`,
    a.pcs.length && `PC: ${label(a.pcs, PC)}`,
    a.docs.length && `Documents: ${label(a.docs, DOC)}`,
    a.waiting.length && `Waiting with ${summary(a.waiting)}`,
    ...classText(options, a),
    a.rolls.length && `Roll no. ${summary(a.rolls)}`,
  ].filter(Boolean) as string[];
  const data = printData(
    me,
    'Student registration report',
    appliedText,
    plural(rows.length, 'student', 'students'),
    [['Students', rows.length], ['Registered', registered], ['DPC verified', verified], ['PC confirmed', confirmed], ['Not registered', rows.length - registered]],
    printGroups,
    fmt.dayTime(r.generatedAt ?? new Date()),
  );

  const ready = r.applied !== null && !!q.data;
  return (
    <section className={rs.panel} aria-label="Student-wise list">
      <FilterRows
        rows={[
          {
            label: 'Status',
            content: (
              <>
                <MultiSelect icon="file" label="Registration" allLabel="All registration statuses" options={regOptions} value={f.regs} onChange={set('regs')} panelWidth={260} />
                <MultiSelect icon="eye" label="DPC verification" allLabel="All DPC statuses" options={dpcOptions} value={f.dpcs} onChange={set('dpcs')} panelWidth={280} />
                <MultiSelect icon="check" label="PC confirmation" allLabel="All PC statuses" options={pcOptions} value={f.pcs} onChange={set('pcs')} panelWidth={260} />
                <MultiSelect icon="file" label="Documents" allLabel="All document statuses" options={docOptions} value={f.docs} onChange={set('docs')} panelWidth={240} />
                <MultiSelect icon="user" label="Waiting with" allLabel="All reviewers" options={waitingOptions} value={f.waiting} onChange={set('waiting')} searchable panelWidth={260} empty={q.data ? 'Nobody in these filters has a step waiting' : 'Loading students…'} />
              </>
            ),
          },
          {
            label: 'Students',
            content: (
              <>
                <ClassFilters o={o} f={f} set={set} />
                <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={f.rolls} onChange={set('rolls')} searchable panelWidth={280} empty={q.data ? 'No students in these filters' : 'Loading students…'} />
                <ToolbarSelect icon="columns" label="Group the report" value={f.groupBy} onChange={(v) => set('groupBy')(v as GroupBy)}>
                  <option value="department">Group by department</option>
                  <option value="section">Group by section</option>
                  <option value="batch">Group by batch</option>
                  <option value="degree">Group by degree</option>
                  <option value="registration">Group by registration</option>
                  <option value="dpc">Group by DPC verification</option>
                  <option value="pc">Group by PC confirmation</option>
                  <option value="waiting">Group by who it waits with</option>
                  <option value="none">No grouping</option>
                </ToolbarSelect>
              </>
            ),
          },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.applied !== null && q.isFetching} ready={ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={generate} hint="Combine any statuses and classes — for example, not registered yet in CSE, or everything waiting with one DPC reviewer." />

      {!r.applied ? (
        <Prompt title="Generate a student-wise list" onGenerate={generate}>
          Every student with where their registration stands — submitted on, verified by, confirmed by, documents and CGPA. Combine any filters and group it any way.
        </Prompt>
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !ready ? (
        <Loading />
      ) : (
        <>
          <div className={rs.figures}>
            <div className={rs.figure}><span>Students</span><b>{fmt.int(rows.length)}</b>{grouped && <small>{plural(groups.length, GROUP_LABEL[a.groupBy].toLowerCase(), GROUP_LABEL[a.groupBy].toLowerCase().endsWith('s') ? GROUP_LABEL[a.groupBy].toLowerCase() : `${GROUP_LABEL[a.groupBy].toLowerCase()}s`)}</small>}</div>
            <div className={rs.figure}><span>Registered</span><b>{fmt.int(registered)}</b><small>{fmt.int(rows.length - registered)} not yet</small></div>
            <div className={rs.figure}><span>DPC verified</span><b>{fmt.int(verified)}</b><small>{pctOf(verified, registered)} of registered</small></div>
            <div className={cx(rs.figure, rs.figureOk)}><span>PC confirmed</span><b>{fmt.int(confirmed)}</b><small>{pctOf(confirmed, registered)} of registered</small></div>
            {sentBack > 0 && <div className={cx(rs.figure, rs.figureBad)}><span>Sent back</span><b>{fmt.int(sentBack)}</b><small>changes required</small></div>}
            {yours > 0 && <div className={rs.figure} title="Your DPC verification or PC confirmation"><span>Waiting for you</span><b>{fmt.int(yours)}</b></div>}
          </div>
          <GroupTable label="Student registration report" groupHeads={grouped ? [{ label: GROUP_LABEL[a.groupBy], sortKey: 'group' }] : []} lineHeads={lineHeads} rows={tableRows} numbering="line" noun={grouped ? ['group', 'groups'] : ['student', 'students']} minWidth={1000} sort={sort} onSort={onSort} />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}
