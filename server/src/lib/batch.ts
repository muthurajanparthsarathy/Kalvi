/**
 * Batch is DERIVED from admission year + degree duration — never typed.
 * B.E. (4 yr), admission 2026 → 2026–2030. Integrated M.Tech (5 yr) → 2026–2031.
 */
export function deriveBatch(admissionYear: number, durationYears: number) {
  const endYear = admissionYear + durationYears;
  return { admissionYear, endYear, label: `${admissionYear}–${endYear}` };
}

/**
 * Academic year starts in June. Returns the starting calendar year of the
 * academic year that contains (year, month) — Oct 2026 → 2026, Feb 2027 → 2026.
 */
export function academicYearStart(year: number, month: number): number {
  return month >= 6 ? year : year - 1;
}

export type BatchPosition = {
  semester: number;
  status: 'UPCOMING' | 'ACTIVE' | 'GRADUATED';
  yearOfStudy: number;
  total: number;
  isFinalYear: boolean;
  oddTerm: boolean;
};

export type TermDates = { semester: number; startsOn: Date | string; endsOn: Date | string };
const dayOf = (v: Date | string) => (typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10));

/** A batch's dates with one department's own dates laid over them (same semester → the department's). */
export function withDepartmentTerms<T extends TermDates>(batch: T[], department: T[]): T[] {
  return [...batch.filter((b) => !department.some((d) => d.semester === b.semester)), ...department];
}

/**
 * Where a batch is on `today` (YYYY-MM-DD). Semesters only get dates when someone enables them — nothing is filled in
 * automatically. Once an enabled semester has started, the batch is in the latest one that has, and stays there until
 * the next one is enabled and starts (after the last one ends it has completed). Until any enabled semester starts
 * (or with none enabled), the month rule below gives an estimate so the rest of the app keeps working.
 */
export function positionOnDate(admissionYear: number, durationYears: number, today: string, saved: TermDates[] = []): BatchPosition {
  const total = durationYears * 2;
  const [y, m] = today.split('-').map(Number) as [number, number];
  const started = saved
    .map((x) => ({ semester: x.semester, startsOn: dayOf(x.startsOn), endsOn: dayOf(x.endsOn) }))
    .filter((x) => x.semester >= 1 && x.semester <= total && x.startsOn <= today)
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn) || b.semester - a.semester)[0];
  if (!started) return batchPosition(admissionYear, durationYears, academicYearStart(y, m), m);
  if (started.semester === total && today > started.endsOn) return { semester: total, status: 'GRADUATED', yearOfStudy: durationYears + 1, total, isFinalYear: false, oddTerm: total % 2 === 1 };
  const semester = started.semester;
  const yearOfStudy = Math.ceil(semester / 2);
  return { semester, status: 'ACTIVE', yearOfStudy, total, isFinalYear: yearOfStudy === durationYears, oddTerm: semester % 2 === 1 };
}

/** Current semester for a batch by the month alone (odd term Jun–Nov, even Dec–May). */
export function batchPosition(admissionYear: number, durationYears: number, ayStart: number, month: number): BatchPosition {
  const yearOfStudy = ayStart - admissionYear + 1;
  const oddTerm = month >= 6 && month <= 11;
  const total = durationYears * 2;
  const sem = (yearOfStudy - 1) * 2 + (oddTerm ? 1 : 2);
  if (yearOfStudy < 1) return { semester: 0, status: 'UPCOMING', yearOfStudy, total, isFinalYear: false, oddTerm };
  if (sem > total) return { semester: total, status: 'GRADUATED', yearOfStudy, total, isFinalYear: false, oddTerm };
  return { semester: sem, status: 'ACTIVE', yearOfStudy, total, isFinalYear: yearOfStudy === durationYears, oddTerm };
}
