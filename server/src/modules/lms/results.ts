/**
 * What a hand-in keeps per question in its `results` (JSON): a program's tests — passed of total, and each case as the
 * judge ran it at hand-in (code.ts judgeAnswers; hidden ones whole) — and, once a teacher has marked it in the review
 * console (work.ts markQuestion), their feedback for that question. As LMS 10-5-2026 keeps a question's
 * evaluationBreakdown and feedback with its answer.
 */
export type CaseRow = { ok: boolean; hidden: boolean; sample: boolean; ms: number; input?: string; expected?: string; got?: string | null; error: string | null };
export type QResult = { passed?: number; total?: number; cases?: CaseRow[]; feedback?: string };
export type Results = Record<string, QResult>;

/** Its tests were run (at hand-in, or in the browser while answering) — not just feedback kept. */
export const judged = (r: QResult | null | undefined): r is QResult & { passed: number; total: number } => !!r && typeof r.total === 'number' && typeof r.passed === 'number';

/** For the student: a hidden case says only whether it passed — and why not, in general terms (as Run tests says it). */
export function caseForStudent(c: CaseRow): CaseRow {
  if (!c.hidden) return c;
  const why = c.ok ? null : c.error?.startsWith('It didn’t compile') ? c.error : c.error?.startsWith('Time limit') ? 'Time limit exceeded' : c.error ? 'Runtime error' : null;
  return { ok: c.ok, hidden: true, sample: false, ms: c.ms, error: why };
}

/** A hand-in's results as its student may see them: hidden cases emptied. */
export function resultsForStudent(rs: Results | null | undefined): Results {
  return Object.fromEntries(Object.entries(rs ?? {}).map(([k, r]) => [k, r.cases ? { ...r, cases: r.cases.map(caseForStudent) } : r]));
}
