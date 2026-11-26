/**
 * Drive eligibility (requirements §8). Pure functions — no database.
 *   OR within a multi-selection (batches, degrees, departments), AND between active criteria.
 *   Missing data → “Unable to assess” for that criterion, never a silent pass.
 */
import { z } from 'zod';
import { CATALOG, type RangeOp, type ScoreOp } from './catalog.js';
import { arrearsOf, derived, type Profile } from './profile.js';
import { CODING_META, CODING_PLATFORMS, type CodingPlatform } from './codingPlatforms.js';
import type { CodingSummary } from './coding.js';

const asObject = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const obj = <S extends z.ZodRawShape>(shape: S) => z.preprocess(asObject, z.object(shape));
const str = (max: number) => z.preprocess((v) => (v == null ? '' : typeof v === 'number' ? String(v) : v), z.string().trim().max(max));
const ids = z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.string().min(1).max(40)).max(100));
const pick = <T extends string>(values: readonly T[], d: T) => z.preprocess((v) => (values.includes(v as T) ? v : d), z.enum(values as unknown as [T, ...T[]]));

const range = obj({ start: str(8), op: pick(['', 'gte', 'lte', 'between', 'eq'] as const, ''), end: str(8) });
/**
 * A test score criterion. For a coding platform the student connected (LeetCode, Codeforces…), `metric` says which of
 * its numbers counts, read from the public profile; '' keeps the older meaning (a score the student typed in).
 */
const test = obj({
  uid: z.string().min(1).max(32),
  kind: pick(['coding', 'other'] as const, 'other'),
  name: str(80),
  op: pick(['gte', 'gt', 'eq', 'lte'] as const, 'gte'),
  score: str(10),
  metric: pick(['', 'solved', 'rating', 'badges'] as const, ''),
});
export type CodingMetric = 'solved' | 'rating' | 'badges';
/** The numbers in general words — for a metric a platform doesn't have. */
export const METRIC_LABEL: Record<CodingMetric, string> = { solved: 'solved count', rating: 'rating', badges: 'badges' };
/**
 * The numbers a drive test can use on each platform — the first is the default — in the platform's own words.
 * Codewars' `rating` is its honor and GfG's is its coding score (codingPlatforms.ts).
 */
export const PLATFORM_METRIC_NAMES: Record<CodingPlatform, Partial<Record<CodingMetric, string>>> = {
  leetcode: { solved: 'problems solved', rating: 'contest rating' },
  codeforces: { rating: 'contest rating', solved: 'problems solved' },
  codechef: { rating: 'contest rating', solved: 'problems solved' },
  hackerrank: { badges: 'badges', solved: 'challenges solved' },
  codewars: { solved: 'katas completed', rating: 'honor' },
  gfg: { solved: 'problems solved', rating: 'coding score' },
};
/** Which numbers each platform has, the first being the default. */
export const PLATFORM_METRICS = Object.fromEntries(CODING_PLATFORMS.map((p) => [p, Object.keys(PLATFORM_METRIC_NAMES[p]) as CodingMetric[]])) as Record<CodingPlatform, CodingMetric[]>;
/** "katas completed" — what this platform calls the number. */
export const metricName = (p: CodingPlatform, m: CodingMetric) => PLATFORM_METRIC_NAMES[p][m] ?? METRIC_LABEL[m];
/** The coding platform a test names ("LeetCode", "leetcode"…), if any. */
export function platformOf(name: string): CodingPlatform | null {
  const n = name.trim().toLowerCase();
  return CODING_PLATFORMS.find((k) => k === n || CODING_META[k].name.toLowerCase() === n) ?? null;
}
/** The metric a platform test uses: the one chosen, else the platform's default. */
const metricOf = (p: CodingPlatform, m: string): CodingMetric => (PLATFORM_METRICS[p].includes(m as CodingMetric) ? (m as CodingMetric) : PLATFORM_METRICS[p][0]!);
/** Whether any test reads numbers from coding profiles (so callers load them). */
export const usesCodingProfiles = (c: { tests: Array<{ name: string }> }) => c.tests.some((t) => platformOf(t.name));

export const criteriaSchema = obj({
  batchIds: ids,
  degreeIds: ids,
  departmentIds: ids,
  sslc: range,
  hsslc: range,
  diplomaCgpa: range,
  overallCgpa: range,
  arrears: obj({
    /** “We are not concerned about the number of arrears” — no arrear criterion at all. */
    notConcerned: z.preprocess((v) => (typeof v === 'boolean' ? v : true), z.boolean()),
    /** “Do you consider arrears?” — No = students with any arrear (current or cleared) are not considered. */
    consider: z.preprocess((v) => (typeof v === 'boolean' ? v : true), z.boolean()),
    currentSem: pick(['Yes', 'No'] as const, 'Yes'),
    history: pick(['Yes', 'No'] as const, 'Yes'),
    /** Proposed extension: a maximum number of standing arrears. */
    maxArrears: str(3),
  }),
  tests: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(test).max(10)),
});
export type Criteria = z.infer<typeof criteriaSchema>;
export type Range = Criteria['sslc'];

export function readCriteria(raw: unknown): Criteria {
  const r = criteriaSchema.safeParse(raw ?? {});
  return r.success ? r.data : criteriaSchema.parse({});
}

const num = (v: string | number | null | undefined) => {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function rangeActive(r: Range): boolean {
  const op = CATALOG.rangeOps.find((o) => o.value === r.op);
  return !!op && (!op.start || num(r.start) != null) && (!op.end || num(r.end) != null);
}
export function rangeText(r: Range, unit = ''): string {
  if (!rangeActive(r)) return '—';
  const t: Record<RangeOp, string> = { gte: `≥ ${r.start}${unit}`, lte: `≤ ${r.end}${unit}`, between: `${r.start}${unit} – ${r.end}${unit}`, eq: `= ${r.start}${unit}` };
  return t[r.op as RangeOp];
}
function inRange(v: number, r: Range): boolean {
  const s = num(r.start)!;
  const e = num(r.end)!;
  return { gte: v >= s, lte: v <= e, between: v >= s && v <= e, eq: v === s }[r.op as RangeOp];
}
function scoreOk(v: number, op: ScoreOp, target: number): boolean {
  return { gte: v >= target, gt: v > target, eq: v === target, lte: v <= target }[op];
}
const opLabel = (op: ScoreOp) => CATALOG.scoreOps.find((o) => o.value === op)?.label ?? '≥';

/** Nearly eligible: how far past a limit a mark or score can be (the client says 5% too: NEARLY_WITHIN). */
const NEARLY = 0.05;
function rangeClose(v: number, r: Range): boolean {
  const s = num(r.start);
  const e = num(r.end);
  if ((r.op === 'gte' || r.op === 'between') && s != null && v < s) return v >= s * (1 - NEARLY);
  if ((r.op === 'lte' || r.op === 'between') && e != null && v > e) return v <= e * (1 + NEARLY);
  return false;
}
function scoreClose(v: number, op: ScoreOp, target: number): boolean {
  if (op === 'gte' || op === 'gt') return v >= target * (1 - NEARLY);
  return op === 'lte' && v <= target * (1 + NEARLY);
}

/** Problems with the criteria themselves (Step 2 of the drive form). */
export function criteriaIssues(c: Criteria): Array<{ path: string; message: string }> {
  const out: Array<{ path: string; message: string }> = [];
  // Only the degree is required; no department / batch chosen means every one of the chosen degree(s).
  if (!c.degreeIds.length) out.push({ path: 'criteria.degreeIds', message: 'Choose at least one eligible degree' });
  for (const [k, label, max] of [['sslc', 'SSLC %', 100], ['hsslc', 'HSSLC %', 100], ['diplomaCgpa', 'Diploma CGPA', CATALOG.gpaScale], ['overallCgpa', 'Overall CGPA', CATALOG.gpaScale]] as const) {
    const r = c[k];
    if (!r.op) continue;
    const op = CATALOG.rangeOps.find((o) => o.value === r.op)!;
    const s = num(r.start);
    const e = num(r.end);
    if (op.start && (s == null || s < 0 || s > max)) out.push({ path: `criteria.${k}.start`, message: `${label}: enter a start value between 0 and ${max}` });
    if (op.end && (e == null || e < 0 || e > max)) out.push({ path: `criteria.${k}.end`, message: `${label}: enter an end value between 0 and ${max}` });
    if (r.op === 'between' && s != null && e != null && e < s) out.push({ path: `criteria.${k}.end`, message: `${label}: end value is below the start value` });
  }
  if (c.arrears.maxArrears && (num(c.arrears.maxArrears) == null || num(c.arrears.maxArrears)! < 0)) out.push({ path: 'criteria.arrears.maxArrears', message: 'Arrear limit is a whole number' });
  c.tests.forEach((t, i) => {
    if (!t.name) out.push({ path: `criteria.tests.${i}.name`, message: `Test ${i + 1}: add the test name` });
    if (num(t.score) == null) out.push({ path: `criteria.tests.${i}.score`, message: `Test ${i + 1}: add the required score` });
    const p = platformOf(t.name);
    if (p && t.metric && !PLATFORM_METRICS[p].includes(t.metric)) out.push({ path: `criteria.tests.${i}.metric`, message: `Test ${i + 1}: ${CODING_META[p].name} has no ${METRIC_LABEL[t.metric]}` });
  });
  return out;
}

export type Labels = { batch: (id: string) => string; degree: (id: string) => string; department: (id: string) => string };

/** Plain-language criteria lines (drive summary, invitation email). */
export function criteriaLines(c: Criteria, L: Labels): string[] {
  const out: string[] = [];
  if (c.degreeIds.length) out.push(`Degree: ${c.degreeIds.map(L.degree).join(', ')}`);
  out.push(`Department: ${c.departmentIds.length ? c.departmentIds.map(L.department).join(', ') : 'all departments'}`);
  out.push(`Batch: ${c.batchIds.length ? c.batchIds.map(L.batch).join(', ') : 'all batches'}`);
  if (rangeActive(c.sslc)) out.push(`SSLC: ${rangeText(c.sslc, '%')}`);
  if (rangeActive(c.hsslc)) out.push(`HSSLC: ${rangeText(c.hsslc, '%')}`);
  if (rangeActive(c.diplomaCgpa)) out.push(`Diploma CGPA: ${rangeText(c.diplomaCgpa)}`);
  if (rangeActive(c.overallCgpa)) out.push(`Overall CGPA: ${rangeText(c.overallCgpa)}`);
  const A = c.arrears;
  if (A.notConcerned) out.push('Arrears: not a criterion');
  else if (!A.consider) out.push('Arrears: students with arrears are not considered');
  else out.push(`Arrears: current-semester arrears ${A.currentSem === 'Yes' ? 'allowed' : 'not allowed'}, history of arrears ${A.history === 'Yes' ? 'allowed' : 'not allowed'}${num(A.maxArrears) != null ? `, at most ${A.maxArrears}` : ''}`);
  for (const t of c.tests.filter((x) => x.name)) {
    const p = platformOf(t.name);
    if (p && t.metric) out.push(`${CODING_META[p].name} ${metricName(p, metricOf(p, t.metric))} ${opLabel(t.op)} ${t.score} (read from the student’s ${CODING_META[p].name} profile)`);
    else out.push(`${t.kind === 'coding' ? 'Coding test' : 'Test'} ${t.name} ${opLabel(t.op)} ${t.score}`);
  }
  return out;
}

export type Student = { batchId: string | null; degreeId: string | null; departmentId: string | null; pgStudent: boolean };
export type Reason = { criterion: string; status: 'pass' | 'fail' | 'unknown'; text: string };
export type Eligibility = 'ELIGIBLE' | 'INELIGIBLE' | 'UNABLE_TO_ASSESS';

/**
 * Evaluate one approved student against a drive's criteria. `coding` = their coding profiles (coding.ts), used by
 * tests that name a coding platform. `nearly`: ineligible, but every miss is a mark or score just past its limit. A wrong
 * batch, degree or department, an arrear or a missing number is never a near miss.
 */
export function evaluate(s: Student, p: Profile, c: Criteria, L: Labels, coding: CodingSummary | null = null): { result: Eligibility; reasons: Reason[]; nearly: boolean } {
  const reasons: Reason[] = [];
  const close = new Set<Reason>();
  const add = (criterion: string, status: Reason['status'], text: string, near = false) => {
    const reason = { criterion, status, text };
    reasons.push(reason);
    if (near) close.add(reason);
  };

  const list = (label: string, allowed: string[], value: string | null, name: (id: string) => string) => {
    if (!allowed.length) return;
    if (value && allowed.includes(value)) add(label, 'pass', `${name(value)} is eligible`);
    else add(label, 'fail', `${value ? name(value) : 'Not set'} is not in ${allowed.map(name).join(', ')}`);
  };
  list('Batch', c.batchIds, s.batchId, L.batch);
  list('Degree', c.degreeIds, s.degreeId, L.degree);
  list('Department', c.departmentIds, s.departmentId, L.department);

  const d = derived(p, s.pgStudent);
  const range = (label: string, r: Range, value: number | null, unit = '') => {
    if (!rangeActive(r)) return;
    if (value == null) return add(label, 'unknown', `${label} not provided (needs ${rangeText(r, unit)})`);
    if (inRange(value, r)) add(label, 'pass', `${value}${unit} meets ${rangeText(r, unit)}`);
    else add(label, 'fail', `${value}${unit} does not meet ${rangeText(r, unit)}`, rangeClose(value, r));
  };
  range('SSLC %', c.sslc, d.sslcPct, '%');
  range('HSSLC %', c.hsslc, d.hslcPct, '%');
  range('Diploma CGPA', c.diplomaCgpa, d.diplomaCgpa);
  range('Overall CGPA', c.overallCgpa, d.overallCgpa);

  const A = c.arrears;
  if (!A.notConcerned) {
    const ar = arrearsOf(p);
    if (!ar.known) add('Arrears', 'unknown', 'Semester arrear details not provided');
    else if (!A.consider) {
      if (ar.total > 0) add('Arrears', 'fail', `Students with arrears are not considered (current ${ar.current}, cleared ${ar.history})`);
      else add('Arrears', 'pass', 'No arrears');
    } else {
      const notes: string[] = [];
      if (A.currentSem === 'No' && ar.current > 0) notes.push(`${ar.current} current arrear${ar.current === 1 ? '' : 's'} not allowed`);
      if (A.history === 'No' && ar.history > 0) notes.push(`history of ${ar.history} cleared arrear${ar.history === 1 ? '' : 's'} not allowed`);
      const max = num(A.maxArrears);
      if (max != null && ar.current > max) notes.push(`${ar.current} arrears exceeds the limit of ${max}`);
      if (notes.length) add('Arrears', 'fail', notes.join('; '));
      else add('Arrears', 'pass', `Within the arrear policy (current ${ar.current})`);
    }
  }

  const scores = [...p.certifications.employability.map((x) => ({ n: x.platform, s: x.score })), ...p.certifications.otherAssessments.map((x) => ({ n: x.name, s: x.score }))];
  for (const t of c.tests) {
    if (!t.name) continue;
    const label = `${t.kind === 'coding' ? 'Coding test' : 'Test'}: ${t.name}`;
    const hit = scores.find((x) => x.n.trim().toLowerCase() === t.name.trim().toLowerCase() && num(x.s) != null);
    const target = num(t.score);
    const platform = platformOf(t.name);
    if (platform && target != null) {
      // A coding platform: the number from the student's public profile counts; a typed score is shown beside it.
      const name = CODING_META[platform].name;
      const metric = metricOf(platform, t.metric);
      const what = metricName(platform, metric);
      const line = coding?.platforms.find((x) => x.platform === platform);
      const value = line && (line.status === 'OK' || line.status === 'ERROR') ? (metric === 'solved' ? line.solved : metric === 'rating' ? line.rating : line.badges) : null;
      const plabel = `${name} ${what}`;
      const fromProfile = (v: number) => {
        const typed = hit ? ` · typed by the student: ${hit.s}` : '';
        if (scoreOk(v, t.op, target)) add(plabel, 'pass', `${v.toLocaleString('en-US')} on the ${name} profile ${opLabel(t.op)} ${target}${typed}`);
        else add(plabel, 'fail', `${v.toLocaleString('en-US')} on the ${name} profile does not meet ${opLabel(t.op)} ${target}${typed}`, scoreClose(v, t.op, target));
      };
      if (t.metric && value != null) {
        fromProfile(value);
        continue;
      }
      // A test saved before profiles were read (no metric chosen): its score may mean anything, so a typed score still
      // decides — the profile's number is shown beside it. With no typed score, the profile's default number counts.
      if (!t.metric && hit) {
        const v = num(hit.s)!;
        const beside = value != null ? ` · ${what} on the ${name} profile: ${value.toLocaleString('en-US')}` : '';
        if (scoreOk(v, t.op, target)) add(label, 'pass', `Score ${v} (typed by the student) ${opLabel(t.op)} ${target}${beside}`);
        else add(label, 'fail', `Score ${v} (typed by the student) does not meet ${opLabel(t.op)} ${target}${beside}`, scoreClose(v, t.op, target));
        continue;
      }
      if (!t.metric && value != null) {
        fromProfile(value);
        continue;
      }
      const why = !line
        ? `${name} username not added`
        : line.status === 'NOT_FOUND'
          ? `No ${name} profile named “${line.handle}”`
          : line.status === 'PENDING'
            ? `${name} profile not read yet`
            : `No ${what} on the ${name} profile yet`;
      add(plabel, 'unknown', `${why} (needs ${what} ${opLabel(t.op)} ${target})`);
      continue;
    }
    if (!hit || target == null) {
      add(label, 'unknown', `${t.name} score not provided`);
      continue;
    }
    const v = num(hit.s)!;
    if (scoreOk(v, t.op, target)) add(label, 'pass', `Score ${v} ${opLabel(t.op)} ${target}`);
    else add(label, 'fail', `Score ${v} does not meet ${opLabel(t.op)} ${target}`, scoreClose(v, t.op, target));
  }

  const result: Eligibility = reasons.some((r) => r.status === 'fail') ? 'INELIGIBLE' : reasons.some((r) => r.status === 'unknown') ? 'UNABLE_TO_ASSESS' : 'ELIGIBLE';
  return { result, reasons, nearly: result === 'INELIGIBLE' && reasons.every((r) => r.status === 'pass' || close.has(r)) };
}

/** The first failing (or unknown) criterion — the short reason for tables. */
export function headline(reasons: Reason[]): string | null {
  return (reasons.find((r) => r.status === 'fail') ?? reasons.find((r) => r.status === 'unknown'))?.text ?? null;
}
