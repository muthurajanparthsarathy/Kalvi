/**
 * Placement → Reports: the dataset (every student of the chosen passing-out batches with interest, registration,
 * drives round by round and offers, plus every drive) and the pieces each report tab shares — the structure for the
 * Batch / Degree / Department / Section filters, labels, tones and grouping.
 */
import { useQuery } from '@tanstack/react-query';
import type { MultiGroup, MultiOption } from '@/components/ui';
import { api } from '@/lib/api';
import type { Cell, ReportData, ReportGroup } from '@/components/reports/model';
import { narrow, type FacetCounts, type FacetDefs } from '@/components/reports/facets';
import type { useMe } from '@/lib/session';
import type { CodingSummary } from '@/lib/coding';

export type PlacementCode = 'PLACED' | 'IN_PROGRESS' | 'NOT_PLACED' | 'NO_DRIVE' | 'REGISTRATION' | 'NOT_INTERESTED' | 'NO_RESPONSE' | 'NOT_IN_SEASON';
export type Offer = { driveId: string; role: string; roleRecorded: boolean; ctc: number | null };
export type DriveEntry = {
  driveId: string;
  eligible: boolean;
  /** Not eligible: the first criterion missed. */
  reason: string | null;
  /** Not approved: what the staff said. */
  staffReason: string | null;
  /** Accepted and approved but kept out of the rounds. */
  flagged: boolean;
  invited: boolean;
  response: string;
  approval: string;
  attended: boolean;
  cells: string[];
  outcome: string;
  out: { no: number; name: string; absent: boolean } | null;
  offer: Omit<Offer, 'driveId'> | null;
};
export type Student = {
  userId: string;
  name: string;
  image?: string | null;
  roll: string;
  email: string;
  phone: string;
  gender: string;
  batchId: string;
  batch: string;
  passedOut: boolean;
  degreeId: string;
  degree: string;
  departmentId: string;
  department: string;
  departmentName: string;
  sectionId: string;
  section: string;
  interest: 'INTERESTED' | 'NOT_INTERESTED' | 'NO_RESPONSE' | 'NOT_IN_SEASON';
  reason: string | null;
  registered: boolean;
  verified: boolean;
  confirmed: boolean;
  cgpa: number | null;
  arrears: number | null;
  status: PlacementCode;
  statusLabel: string;
  drives: DriveEntry[];
  offers: Offer[];
  roundsAttended: number;
  roundsCleared: number;
  strength: string;
  /** Coding analytics in one line per platform (null when no coding username was added). */
  coding?: CodingSummary | null;
};
export type Drive = {
  id: string;
  code: string;
  company: string;
  companyId: string | null;
  roles: string[];
  type: string | null;
  mode: string | null;
  location: string | null;
  heldFrom: string;
  heldUntil: string;
  duration: string;
  status: 'UPCOMING' | 'ONGOING' | 'COMPLETED';
  /** The package the drive offers: "4 LPA" / "4 – 6 LPA" (null = not disclosed). */
  package: string | null;
  ctcMin: number | null;
  ctcMax: number | null;
  rounds: Array<{ no: number; name: string }>;
};
export type Dataset = { generatedAt: string; canExport: boolean; statuses: Record<PlacementCode, string>; students: Student[]; drives: Drive[] };
export type ReportOptions = { batches: Array<{ id: string; students: number }>; companies: Array<{ id: string; name: string }>; roles: string[]; canExport: boolean };
export type Structure = {
  degrees: Array<{ id: string; shortName: string; name: string }>;
  departments: Array<{ id: string; degreeId: string; code: string; name: string }>;
  batches: Array<{ id: string; degreeId: string; label: string; status: string; admissionYear: number }>;
  sections: Array<{ id: string; departmentId: string; batchId: string; name: string }>;
};

export const STATUS_ORDER: PlacementCode[] = ['PLACED', 'IN_PROGRESS', 'NOT_PLACED', 'NO_DRIVE', 'REGISTRATION', 'NOT_INTERESTED', 'NO_RESPONSE', 'NOT_IN_SEASON'];
export const STATUS_LABEL: Record<PlacementCode, string> = {
  PLACED: 'Placed',
  IN_PROGRESS: 'In drives now',
  NOT_PLACED: 'Attended, not placed',
  NO_DRIVE: 'Confirmed, no drive attended',
  REGISTRATION: 'Registration pending',
  NOT_INTERESTED: 'Not interested',
  NO_RESPONSE: 'No response',
  NOT_IN_SEASON: 'Not in a season',
};
export const STATUS_TONE: Record<PlacementCode, 'ok' | 'progress' | 'danger' | 'warn' | 'neutral'> = {
  PLACED: 'ok',
  IN_PROGRESS: 'progress',
  NOT_PLACED: 'danger',
  NO_DRIVE: 'warn',
  REGISTRATION: 'warn',
  NOT_INTERESTED: 'neutral',
  NO_RESPONSE: 'neutral',
  NOT_IN_SEASON: 'neutral',
};
/** The status pill colours in printed reports (rp-st-<key>). */
export const STATUS_PRINT: Record<PlacementCode, string> = { PLACED: 'FINAL_SELECTED', IN_PROGRESS: 'IN_PROGRESS', NOT_PLACED: 'NOT_SELECTED', NO_DRIVE: 'INVITED', REGISTRATION: 'INVITED', NOT_INTERESTED: 'NOT_PARTICIPATED', NO_RESPONSE: 'NOT_PARTICIPATED', NOT_IN_SEASON: 'NOT_PARTICIPATED' };

export const useReportOptions = () => useQuery({ queryKey: ['placement', 'reports', 'options'], queryFn: () => api.get<ReportOptions>('/placement/reports/options'), staleTime: 60_000 });
export const useStructure = () => useQuery({ queryKey: ['placement', 'options'], queryFn: () => api.get<Structure>('/placement/options'), staleTime: 5 * 60_000 });
/** The dataset for these batches ([] = every batch with placement data) — only once a report is generated. */
export function useDataset(batchIds: string[] | null) {
  const key = batchIds ? [...batchIds].sort().join(',') : null;
  return useQuery({
    queryKey: ['placement', 'reports', 'data', key],
    queryFn: () => api.get<Dataset>('/placement/reports/data', key ? { batchIds: key } : undefined),
    enabled: batchIds !== null,
    staleTime: 30_000,
  });
}

/** Every student with placement data (all batches), loaded with the tab — the filters list only related values from it. */
export const useAllData = () => useDataset([]);

// ── Filters ──

/** Student filters every tab shares: Batch, Degree, Department, Section. */
export type ClassFilters = { batches: string[]; degrees: string[]; departments: string[]; sections: string[] };
export const NO_CLASS: ClassFilters = { batches: [], degrees: [], departments: [], sections: [] };
/** The Students tab's filters — other tabs open it with some of these set (a count clicked). */
export type StudentGroup = 'department' | 'company' | 'role' | 'degree' | 'section' | 'batch' | 'status' | 'none';
export type StudentFilters = ClassFilters & { statuses: string[]; companies: string[]; roles: string[]; outs: string[]; rolls: string[]; groupBy: StudentGroup };
export const NO_STUDENT_FILTERS: StudentFilters = { ...NO_CLASS, statuses: [], companies: [], roles: [], outs: [], rolls: [], groupBy: 'department' };
const pass = (picked: string[], v: string) => !picked.length || picked.includes(v);
export const inClass = (f: ClassFilters, x: Pick<Student, 'batchId' | 'degreeId' | 'departmentId' | 'sectionId'>) => pass(f.batches, x.batchId) && pass(f.degrees, x.degreeId) && pass(f.departments, x.departmentId) && pass(f.sections, x.sectionId);

export const BATCH_GROUPS: MultiGroup[] = [
  { key: 'current', label: 'Current batches', empty: 'No current batches' },
  { key: 'passed', label: 'Passed out batches', empty: 'No passed-out batches yet' },
];
/** Options for the class filters from the college structure; batches carry their students with placement data. */
export function classOptions(s: Structure | undefined, o: ReportOptions | undefined, f: ClassFilters) {
  const degreeName = (id: string) => s?.degrees.find((x) => x.id === id)?.shortName ?? '';
  const underDegree = (degreeId: string) => !f.degrees.length || f.degrees.includes(degreeId);
  const counted = new Map((o?.batches ?? []).map((b) => [b.id, b.students]));
  const batches: MultiOption[] = (s?.batches ?? [])
    .filter((b) => underDegree(b.degreeId) && (counted.has(b.id) || f.batches.includes(b.id)))
    .sort((a, b) => b.admissionYear - a.admissionYear || degreeName(a.degreeId).localeCompare(degreeName(b.degreeId)))
    .map((b) => ({ value: b.id, label: b.label, hint: degreeName(b.degreeId), count: counted.get(b.id) ?? 0, group: b.status === 'GRADUATED' ? 'passed' : 'current' }));
  const degrees: MultiOption[] = (s?.degrees ?? []).map((g) => ({ value: g.id, label: g.shortName, hint: g.name }));
  // Students' departments only (those of a degree — not staff ones like Library or Security), by their full name,
  // the degree beside it; a degree picked → only its departments.
  const departments: MultiOption[] = (s?.departments ?? [])
    .filter((x) => !!x.degreeId && underDegree(x.degreeId))
    .sort((a, b) => degreeName(a.degreeId).localeCompare(degreeName(b.degreeId)) || a.name.localeCompare(b.name))
    .map((x) => ({ value: x.id, label: x.name, hint: degreeName(x.degreeId) || undefined }));
  const sections: MultiOption[] = (s?.sections ?? [])
    .filter((x) => (!f.departments.length || f.departments.includes(x.departmentId)) && (!f.batches.length || f.batches.includes(x.batchId)))
    .map((x) => ({ value: x.id, label: `Section ${x.name}`, hint: [s?.departments.find((d) => d.id === x.departmentId)?.code, s?.batches.find((b) => b.id === x.batchId)?.label].filter(Boolean).join(' · ') }));
  return { batches, degrees, departments, sections };
}
/** Related filters: what each row carries for the class filters (`of` finds the student in a row). */
export const classFacets = <R,>(of: (r: R) => Student): FacetDefs<R> => ({
  batches: (r) => of(r).batchId,
  degrees: (r) => of(r).degreeId,
  departments: (r) => of(r).departmentId,
  sections: (r) => of(r).sectionId,
});
export const classPicked = (f: ClassFilters) => ({ batches: f.batches, degrees: f.degrees, departments: f.departments, sections: f.sections });
/** The class options, less what doesn't go with the other filters (unchanged until the data is in). */
export function narrowClass(o: ReturnType<typeof classOptions>, facets: FacetCounts | null, f: ClassFilters) {
  if (!facets) return o;
  return { batches: narrow(o.batches, facets.batches, f.batches), degrees: narrow(o.degrees, facets.degrees, f.degrees), departments: narrow(o.departments, facets.departments, f.departments), sections: narrow(o.sections, facets.sections, f.sections) };
}
/** Each student's drives as (student, entry, drive) rows — the company-side reports filter these. */
export type Pair = { x: Student; e: DriveEntry; d: Drive };
export function pairsOf(data: Dataset | undefined, keep: (p: Pair) => boolean = () => true): Pair[] {
  const drives = new Map((data?.drives ?? []).map((d) => [d.id, d]));
  const out: Pair[] = [];
  for (const x of data?.students ?? []) for (const e of x.drives) {
    const d = drives.get(e.driveId);
    if (d && keep({ x, e, d })) out.push({ x, e, d });
  }
  return out;
}

/** "B.E. 2023–2027, B.Tech 2023–2027" — the picked values as words, for the printed Filters line. */
export function classText(s: Structure | undefined, f: ClassFilters) {
  const names = (ids: string[], of: (id: string) => string | undefined) => ids.map((id) => of(id) ?? '').filter(Boolean).join(', ');
  return [
    f.batches.length && `Batch ${names(f.batches, (id) => s?.batches.find((b) => b.id === id)?.label)}`,
    f.degrees.length && names(f.degrees, (id) => s?.degrees.find((d) => d.id === id)?.shortName),
    f.departments.length && names(f.departments, (id) => s?.departments.find((d) => d.id === id)?.name),
    f.sections.length && `Section ${names(f.sections, (id) => s?.sections.find((x) => x.id === id)?.name)}`,
  ].filter(Boolean) as string[];
}
/** Picked values, then "+n" past two. */
export const summary = (values: string[], labelOf: (v: string) => string = (v) => v) => {
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
};
export const optionsFrom = <T,>(rows: T[], valueOf: (x: T) => string | string[], labelOf: (v: string) => string = (v) => v): MultiOption[] => {
  const counts = new Map<string, number>();
  for (const r of rows) for (const v of ([] as string[]).concat(valueOf(r))) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => labelOf(a[0]).localeCompare(labelOf(b[0]), undefined, { numeric: true })).map(([value, count]) => ({ value, label: labelOf(value), count }));
};

// ── Numbers ──

export const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '—');
export const lpa = (n: number | null | undefined) => (n == null ? null : `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} LPA`);
/** Highest / average package of these offers (only those with a package). */
export function packages(list: Array<{ ctc: number | null }>) {
  const v = list.map((x) => x.ctc).filter((x): x is number => x != null);
  if (!v.length) return { high: null, avg: null, low: null };
  return { high: Math.max(...v), low: Math.min(...v), avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 };
}

// ── Printing ──

type Me = NonNullable<ReturnType<typeof useMe>['data']>;
/** The ReportData every tab hands to Print preview. */
export function printData(me: Me | undefined, title: string, filters: string[], counts: string, summaryRows: Array<[string, Cell]>, groups: ReportGroup[], generated: string): ReportData {
  const college = me?.college;
  return {
    title,
    filters: filters.join(' · '),
    counts,
    generated,
    college: {
      name: college?.name ?? 'Kalvi',
      initials: college?.initials ?? 'K',
      brandColor: college?.brandColor ?? '#17181b',
      code: college?.code ?? '',
      meta: ['Placement cell', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
    },
    summary: summaryRows,
    groups,
  };
}
