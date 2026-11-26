import { academicYearStart, positionOnDate, type BatchPosition, type TermDates } from '../lib/batch.js';
import { clock } from '../lib/clock.js';

/** Current academic year for a college timezone (June–May). */
export function currentAcademic(tz = clock.timezone) {
  const year = clock.year(tz);
  const month = clock.month(tz);
  return { ayStart: academicYearStart(year, month), month, year };
}

/** Today in the college's time zone (YYYY-MM-DD). */
export function todayIn(tz = clock.timezone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(clock.now());
}

/**
 * Which semester a batch is in today. The semesters' dates decide (Semesters page): pass the batch's saved
 * `terms` — without them every semester follows the usual Jun–Nov / Dec–May calendar.
 */
export function positionOf(batch: { admissionYear: number; terms?: TermDates[] | null }, durationYears: number, tz?: string): BatchPosition {
  return positionOnDate(batch.admissionYear, durationYears, todayIn(tz), batch.terms ?? []);
}

/** Admission years that should exist as running batches for a degree right now. */
export function activeAdmissionYears(durationYears: number, tz?: string): number[] {
  const { ayStart } = currentAcademic(tz);
  return Array.from({ length: durationYears }, (_, i) => ayStart - durationYears + 1 + i);
}

/** Final-year batches are placement-eligible by default. */
export function isFinalYear(batch: { admissionYear: number }, durationYears: number, tz?: string) {
  return positionOf(batch, durationYears, tz).isFinalYear;
}
