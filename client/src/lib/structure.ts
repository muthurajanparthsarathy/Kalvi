/** Academic structure types + helpers shared by Structure, People and Placement screens. */
export type Structure = {
  now: { ayStart: number; month: number; academicYear: string; oddTerm: boolean; today: string };
  totals: { degrees: number; departments: number; sections: number; activeBatches: number; courses: number };
  degrees: Array<{ id: string; code: string; name: string; shortName: string; durationYears: number; level: string; regulation: string; semesters: number }>;
  departments: Array<{ id: string; degreeId: string; code: string; name: string; hod: { id: string; name: string } | null }>;
  /** Departments with no degree — non-teaching staff's (Office, Library …); not part of the structure. */
  staffDepartments?: Array<{ id: string; code: string; name: string }>;
  batches: Array<{ id: string; degreeId: string; admissionYear: number; endYear: number; label: string; status: 'UPCOMING' | 'ACTIVE' | 'GRADUATED'; semester: number; yearOfStudy: number; isFinalYear: boolean }>;
  /** `students`: who sat in it in its semester. `current`: of them, those for whom it's still their latest section. */
  sections: Array<{ id: string; departmentId: string; batchId: string; semester: number; name: string; capacity: number; advisor: { id: string; name: string } | null; students: number; current: number }>;
  unsectioned: Array<{ departmentId: string | null; batchId: string | null; count: number }>;
  courses: Array<{ departmentId: string; semester: number; count: number }>;
  terms: Array<{ batchId: string; semester: number; startsOn: string; endsOn: string; updatedAt?: string }>;
  departmentBatches: Array<{ departmentId: string; batchId: string }>;
  /** A semester enabled for some departments of a batch, with their own dates. */
  departmentTerms: Array<{ batchId: string; departmentId: string; semester: number; startsOn: string; endsOn: string; updatedAt?: string }>;
  /** What the signed-in person may do where: college-wide flags, else the areas they reach (only those are sent above). */
  access: { all: Record<StructAction, boolean>; areas: Record<StructAction, Area[]> };
  /** Set while an admin previews the structure as someone else ("View as"). */
  previewOf: { id: string; name: string } | null;
};

export type StructAction = 'view' | 'create' | 'edit' | 'delete';
/** A place in the structure — the most specific id set names it (section ⊂ batch ⊂ department ⊂ degree). */
export type AreaNode = { degreeId: string; departmentId?: string | null; batchId?: string | null; sectionId?: string | null };
export type Area = { degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; grantId?: string; manage?: boolean };
/** The node is the area itself or inside it. */
export const covers = (a: AreaNode, n: AreaNode) =>
  a.degreeId === n.degreeId && (!a.departmentId || a.departmentId === n.departmentId) && (!a.batchId || a.batchId === n.batchId) && (!a.sectionId || a.sectionId === n.sectionId);
/** The area is exactly this node. */
export const isNode = (a: AreaNode, n: AreaNode) => a.degreeId === n.degreeId && (a.departmentId ?? null) === (n.departmentId ?? null) && (a.batchId ?? null) === (n.batchId ?? null) && (a.sectionId ?? null) === (n.sectionId ?? null);
export const canAt = (s: Pick<Structure, 'access'>, action: StructAction, n: AreaNode) => s.access.all[action] || s.access.areas[action].some((a) => covers(a, n));

/**
 * What the signed-in person may change, by level (mirrors the server's checks — Server/src/college/structure-access.ts):
 * degrees college-wide; departments and whole-batch dates at the degree; batches and courses at the department;
 * sections and the department's own dates at the batch; enrollment at the section.
 */
export function rightsOf(s: Pick<Structure, 'access' | 'previewOf'>, opts: { peopleEdit?: boolean } = {}) {
  const off = !!s.previewOf; // a preview never changes anything
  const at = (action: StructAction, n: AreaNode) => !off && canAt(s, action, n);
  const all = (action: StructAction) => !off && s.access.all[action];
  return {
    addDegree: all('create'),
    editDegree: all('edit'),
    removeDegree: all('delete'),
    importSheet: all('create'),
    history: !off && s.access.all.view,
    addDepartment: (degreeId: string) => at('create', { degreeId }),
    editDepartment: (d: { degreeId: string }) => at('edit', { degreeId: d.degreeId }),
    removeDepartment: (d: { degreeId: string }) => at('delete', { degreeId: d.degreeId }),
    addBatch: (d: { id: string; degreeId: string }) => at('create', { degreeId: d.degreeId, departmentId: d.id }),
    removeBatch: (d: { id: string; degreeId: string }) => at('delete', { degreeId: d.degreeId, departmentId: d.id }),
    addSection: (d: { id: string; degreeId: string }, batchId: string) => at('create', { degreeId: d.degreeId, departmentId: d.id, batchId }),
    editSection: (d: { id: string; degreeId: string }, batchId: string) => at('edit', { degreeId: d.degreeId, departmentId: d.id, batchId }),
    removeSection: (d: { id: string; degreeId: string }, batchId: string) => at('delete', { degreeId: d.degreeId, departmentId: d.id, batchId }),
    /** People → edit (their People scope), or managing this section (or above it) through "Managed by". */
    enroll: (d: { id: string; degreeId: string }, batchId: string, sectionId: string | null) =>
      !off && (!!opts.peopleEdit || s.access.areas.edit.some((a) => a.grantId && covers(a, { degreeId: d.degreeId, departmentId: d.id, batchId, sectionId: sectionId ?? a.sectionId }))),
    batchDates: (b: { id: string; degreeId: string }) => at('edit', { degreeId: b.degreeId, batchId: b.id }),
    deptDates: (b: { id: string; degreeId: string }, departmentId: string) => at('edit', { degreeId: b.degreeId, departmentId, batchId: b.id }),
    addCourse: (d: { id: string; degreeId: string }) => at('create', { degreeId: d.degreeId, departmentId: d.id }),
    removeCourse: (d: { id: string; degreeId: string }) => at('delete', { degreeId: d.degreeId, departmentId: d.id }),
  };
}
export type Rights = ReturnType<typeof rightsOf>;

/** "B.E. › CSE › 2024–2028 › Section A" */
export function areaLabel(s: Pick<Structure, 'degrees' | 'departments' | 'batches' | 'sections'>, a: AreaNode, sectionWord = 'Section') {
  const sec = a.sectionId ? s.sections.find((x) => x.id === a.sectionId) : null;
  return [
    s.degrees.find((d) => d.id === a.degreeId)?.shortName,
    a.departmentId ? s.departments.find((d) => d.id === a.departmentId)?.code : null,
    a.batchId ? s.batches.find((b) => b.id === a.batchId)?.label : null,
    sec ? `${sectionWord} ${sec.name}` : null,
  ]
    .filter(Boolean)
    .join(' › ');
}

/** Areas the signed-in person reaches when it isn't the whole college — for the "You manage …" banner. */
export function reachOf(s: Pick<Structure, 'access'>) {
  if (s.access.all.view) return null;
  const key = (a: Area) => [a.degreeId, a.departmentId, a.batchId, a.sectionId].join('|');
  const uniq = (xs: Area[]) => xs.filter((a, i) => xs.findIndex((b) => key(b) === key(a)) === i);
  // The widest areas first; one inside another is left out.
  const top = (xs: Area[]) => uniq(xs).filter((a) => !xs.some((b) => key(b) !== key(a) && covers(b, a)));
  const manage = top(s.access.areas.edit.length ? s.access.areas.edit : s.access.areas.create);
  const view = top(s.access.areas.view).filter((a) => !manage.some((m) => covers(m, a)));
  return { manage, view };
}

/**
 * A section belongs to one semester of its batch (Semester 1 may run A only, Semester 2 A and B). The semester a
 * department's batch takes its sections from now: the one it's in — or, until that has its own, the last before it.
 */
export function sectionSemester(s: Pick<Structure, 'batches' | 'sections'>, departmentId: string, batchId: string) {
  const now = Math.max(1, s.batches.find((b) => b.id === batchId)?.semester ?? 1);
  const have = s.sections.filter((x) => x.departmentId === departmentId && x.batchId === batchId).map((x) => x.semester);
  const earlier = have.filter((n) => n <= now);
  return earlier.length ? Math.max(...earlier) : have.length ? Math.min(...have) : now;
}

/** A semester's sections (`rows`: one department's batch): its own, or — until it has its own — the last one's before it. */
export function sectionsInSemester<T extends { semester: number }>(rows: T[], semester: number) {
  const from = Math.max(0, ...rows.filter((x) => x.semester <= semester).map((x) => x.semester));
  return rows.filter((x) => x.semester === from);
}

/** One of the sections a batch uses now. */
export function isCurrentSection(s: Pick<Structure, 'batches' | 'sections'>, x: { departmentId: string; batchId: string; semester: number }) {
  return s.batches.some((y) => y.id === x.batchId) && x.semester === sectionSemester(s, x.departmentId, x.batchId);
}

/** Batch is derived — never typed. */
export function deriveBatch(admissionYear: number, durationYears: number) {
  return { admissionYear, endYear: admissionYear + durationYears, label: `${admissionYear}–${admissionYear + durationYears}` };
}

/** Which admission year is in semester `sem` this academic year. */
export function admissionForSemester(ayStart: number, sem: number) {
  return ayStart - Math.ceil(sem / 2) + 1;
}

export function semesterOf(ayStart: number, oddTerm: boolean, admissionYear: number) {
  const year = ayStart - admissionYear + 1;
  return (year - 1) * 2 + (oddTerm ? 1 : 2);
}

/** Default calendar window of semester `n` for a batch (odd Jun–Nov, even Dec–May). */
export function defaultTerm(admissionYear: number, n: number) {
  const ay = admissionYear + Math.floor((n - 1) / 2);
  return n % 2 ? { startsOn: `${ay}-06-01`, endsOn: `${ay}-11-30` } : { startsOn: `${ay}-12-01`, endsOn: `${ay + 1}-05-31` };
}

/** An ISO day (YYYY-MM-DD) moved by `days`. */
export function shiftDay(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Semesters run in order: each starts after the previous one ends and ends before the next one starts.
 * Returns what's wrong in plain words, or null.
 */
export function semesterProblem(n: number, v: { startsOn: string; endsOn: string }, prev?: { endsOn: string } | null, next?: { startsOn: string } | null) {
  if (!v.startsOn || !v.endsOn) return 'Pick both dates.';
  if (v.endsOn <= v.startsOn) return 'The end date must be after the start date.';
  if (prev && v.startsOn <= prev.endsOn) return `Sem ${n} must start after Sem ${n - 1} ends (${fmtDay(prev.endsOn)}).`;
  if (next && v.endsOn >= next.startsOn) return `Sem ${n} must end before Sem ${n + 1} starts (${fmtDay(next.startsOn)}) — change Sem ${n + 1} first if needed.`;
  return null;
}

/** A semester's dates for the whole batch — only when it's enabled (nothing is filled in automatically). */
export function termOf(s: Pick<Structure, 'terms'>, b: { id: string }, n: number) {
  const saved = s.terms.find((x) => x.batchId === b.id && x.semester === n);
  return saved ? { startsOn: saved.startsOn, endsOn: saved.endsOn } : null;
}

/** A department's dates for a semester: its own, else the batch's, else none (not enabled). */
export function deptTermOf(s: Pick<Structure, 'terms' | 'departmentTerms'>, b: { id: string }, departmentId: string, n: number) {
  const own = s.departmentTerms.find((x) => x.batchId === b.id && x.departmentId === departmentId && x.semester === n);
  if (own) return { startsOn: own.startsOn, endsOn: own.endsOn, own: true };
  const batch = termOf(s, b, n);
  return batch ? { ...batch, own: false } : null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-06-01" → "1 Jun 2026" (no timezone shifts). */
export function fmtDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MON[(m ?? 1) - 1]} ${y}`;
}

export type SemInfo = {
  semester: number;
  /** Enabled for the whole batch: its dates. */
  batch: { startsOn: string; endsOn: string } | null;
  /** Enabled for some departments with their own dates. */
  depts: Array<{ departmentId: string; startsOn: string; endsOn: string }>;
  /** What to show: the batch's dates, else the departments' span; null = not enabled anywhere. */
  span: { startsOn: string; endsOn: string } | null;
};
/** Every semester of a batch: enabled for the whole batch, for some departments, or not at all. */
export function batchTerms(s: Pick<Structure, 'terms' | 'departmentTerms'>, b: { id: string }, total: number): SemInfo[] {
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const batch = termOf(s, b, n);
    const depts = s.departmentTerms.filter((x) => x.batchId === b.id && x.semester === n).map((x) => ({ departmentId: x.departmentId, startsOn: x.startsOn, endsOn: x.endsOn }));
    const span = batch ?? (depts.length ? { startsOn: depts.map((d) => d.startsOn).sort()[0]!, endsOn: depts.map((d) => d.endsOn).sort().pop()! } : null);
    return { semester: n, batch, depts, span };
  });
}

export type SemState = 'done' | 'now' | 'break' | 'upcoming';
/** Where semester `n` of a batch stands today: done, running now, just ended (the next hasn't started), or upcoming. */
export function semState(b: { status: string; semester: number }, n: number, today: string, endsOn?: string | null): SemState {
  if (b.status === 'GRADUATED') return 'done';
  if (b.status === 'UPCOMING') return 'upcoming';
  if (n < b.semester) return 'done';
  if (n > b.semester) return 'upcoming';
  return endsOn && today > endsOn ? 'break' : 'now';
}

/** "14 Jul" */
export function shortDay(iso: string) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MON[(m ?? 1) - 1]}`;
}
/** "Jul–Nov 2026" / "Dec–May ’27" */
export function monthSpan(startsOn: string, endsOn: string) {
  const [ys, ms] = startsOn.split('-').map(Number) as [number, number];
  const [ye, me] = endsOn.split('-').map(Number) as [number, number];
  return ys === ye ? `${MON[ms - 1]}–${MON[me - 1]} ${ye}` : `${MON[ms - 1]}–${MON[me - 1]} ’${String(ye).slice(2)}`;
}
/** "Jun–Nov ’27" — always the short year, for tight spots. */
export function shortSpan(startsOn: string, endsOn: string) {
  const [, ms] = startsOn.split('-').map(Number) as [number, number];
  const [ye, me] = endsOn.split('-').map(Number) as [number, number];
  return `${MON[ms - 1]}–${MON[me - 1]} ’${String(ye).slice(2)}`;
}
/** Days from one ISO day to another. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** A semester's length: "20 weeks" (or days when short). */
export function spanLabel(startsOn: string, endsOn: string) {
  const d = daysBetween(startsOn, endsOn) + 1;
  return d >= 14 ? `${Math.round(d / 7)} weeks` : `${d} day${d === 1 ? '' : 's'}`;
}

/** A course of a department's semester (every batch of the department uses the list). */
export type Course = { id: string; code: string; name: string; credits: number; kind: string; semesterNumber: number };
export const COURSE_KINDS = [
  { value: 'THEORY', label: 'Theory' },
  { value: 'LAB', label: 'Lab' },
  { value: 'PRACTICAL', label: 'Practical' },
  { value: 'INTEGRATED', label: 'Theory + Lab' },
  { value: 'ELECTIVE', label: 'Elective' },
  { value: 'PROJECT', label: 'Project' },
] as const;
export const kindLabel = (k: string) => COURSE_KINDS.find((x) => x.value === k)?.label ?? k;
