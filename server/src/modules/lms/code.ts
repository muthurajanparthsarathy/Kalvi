/**
 * LMS — running a program question's code on the server (runner.ts), as SmartCliff LMS does:
 *   Run Code: the student's program with their own input → what it printed (or its error).
 *   Run tests: against the question's test cases → each one passed or not; a sample or visible test shows its input,
 *     expected and actual output, a hidden one only whether it passed (its input and output never leave the server).
 *   A teacher's form: the solution against the test cases being written (Run test cases), before they're saved.
 *   Hand-in: every test case, run here — the marks of a program marked from its tests come from these, not from the
 *     browser. A program that couldn't run (the runner down) gets no test result, so its teacher marks it.
 * A project (several files) runs as its files, from its main one; a single program as one file. A web page (`web`)
 * isn't run here — it shows in the browser's preview, and its teacher marks it.
 * Limits, as SmartCliff LMS's: one run at a time each, ten a minute.
 */
import { z } from 'zod';
import { errors } from '../../lib/errors.js';
import { courseAccess, needCourse, type Ctx } from './common.js';
import { activityOr404, type ActivityRow } from './content.js';
import { needsDriver, withDriver, type FnContract } from './codefn.js';
import type { CodeConfig } from './questions.js';
import type { QResult } from './results.js';
import { errorOf, fileFor, isLanguage, judge, JUDGE_MS, run, runnable, type Language, type SourceFile } from './runner.js';

type Results = Record<string, QResult>;

/** A file of a project: a plain relative path (folders with /), no way out of its folder. */
const path = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^(?!\/)(?!.*\.\.)[\w\-. /]+$/, 'File names: letters, numbers, - _ . and folders with /');
export const filesInput = z.array(z.object({ name: path, content: z.string().max(100_000) })).min(1).max(50);
/** A project's answer, as kept: its files and the one it runs from. */
export type Project = { files: SourceFile[]; main: string };

/** A project answer (JSON: { files, main }) — null: a single program. */
export function projectOf(answer: string): Project | null {
  if (!answer.startsWith('{')) return null;
  try {
    const p = JSON.parse(answer) as Project;
    const files = filesInput.safeParse(p.files);
    return files.success ? { files: files.data, main: typeof p.main === 'string' ? p.main : files.data[0]!.name } : null;
  } catch {
    return null;
  }
}
/**
 * Function based: the student wrote only the function, so the driver goes on the end before anything runs. Everything
 * else is left alone. Students never receive this — it exists only for the moments the code is compiled.
 */
function driven(lang: Language, cfg: { mode?: string | null; fn?: FnContract | null }, files: SourceFile[]): SourceFile[] {
  if (!files.length || !needsDriver(lang, cfg.mode, cfg.fn)) return files;
  const content = withDriver(lang, cfg.fn, files[0]!.content);
  return [{ name: fileFor(lang, content), content }, ...files.slice(1)];
}

/** A program answer as files: a single program in its language's file; a project's own files, its main one first. */
export function sourceOf(lang: Language, answer: string): SourceFile[] {
  const project = projectOf(answer);
  if (!project) return [{ name: fileFor(lang, answer), content: answer }];
  const main = project.files.find((f) => f.name === project.main) ?? project.files[0]!;
  return [main, ...project.files.filter((f) => f !== main)];
}

const testsInput = z.array(z.object({ input: z.string().max(5000).default(''), output: z.string().max(5000).default('') })).max(20);
export const runInput = z.object({
  /** The program: a single file's code, or a project's files. */
  code: z.string().max(100_000).optional(),
  files: filesInput.optional(),
  main: path.optional(),
  /** Run Code: the input it reads. */
  stdin: z.string().max(20_000).default(''),
  /** Run tests instead. */
  tests: z.boolean().default(false),
});

/** One run at a time each, and ten a minute (SmartCliff LMS's limits). */
const running = new Set<string>();
const recent = new Map<string, number[]>();
async function limited<T>(userId: string, job: () => Promise<T>) {
  if (running.has(userId)) throw errors.conflict('A previous run is still in progress.');
  const now = Date.now();
  const mine = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (mine.length >= 10) throw errors.conflict('Too many runs — try again in a minute.');
  recent.set(userId, [...mine, now]);
  running.add(userId);
  try {
    return await job();
  } finally {
    running.delete(userId);
  }
}

/** A program question someone may run now: staff to try it out, students while it takes answers. Its language, and its config. */
export async function runnableQuestion(ctx: Ctx, activityId: string, questionId: string) {
  const act = await activityOr404(ctx, activityId);
  const a = await courseAccess(ctx, act.courseId);
  if (!a.can.staff && !(a.can.submit && act.status === 'PUBLISHED')) throw errors.forbidden('You can’t run programs here');
  const q = act.questions.find((x) => x.id === questionId && x.type === 'CODE');
  if (!q) throw errors.notFound('Question');
  const cfg = q.config as CodeConfig;
  if (!isLanguage(cfg.language)) throw errors.badRequest('A web page isn’t run on the server — it shows in the preview.');
  return { lang: cfg.language, cfg, staff: a.can.staff };
}

export function programOf(lang: Language, v: { code?: string; files?: SourceFile[]; main?: string }) {
  const files = v.files ? sourceOf(lang, JSON.stringify({ files: v.files, main: v.main ?? v.files[0]!.name })) : v.code !== undefined ? sourceOf(lang, v.code) : null;
  if (!files || !files.some((f) => f.content.trim())) throw errors.badRequest('Write some code first');
  return files;
}

/** Each test's outcome as shown — `open`: hidden tests' inputs and outputs too (staff). */
function casesOf(tests: Array<{ input: string; output: string; sample?: boolean; hidden?: boolean }>, outcomes: Awaited<ReturnType<typeof judge>>, open: boolean) {
  return tests.map((t, i) => {
    const o = outcomes[i]!;
    // A hidden test says only whether it passed — and why not, in general terms.
    if (t.hidden && !open) return { ok: o.ok, hidden: true, sample: false, ms: o.ms, error: o.ok ? null : o.error?.startsWith('It didn’t compile') ? o.error : o.error?.startsWith('Time limit') ? 'Time limit exceeded' : o.error ? 'Runtime error' : null };
    return { ok: o.ok, hidden: !!t.hidden, sample: !!t.sample, ms: o.ms, input: t.input, expected: t.output, got: o.got, error: o.error };
  });
}

export async function runQuestion(ctx: Ctx, activityId: string, questionId: string, v: z.infer<typeof runInput>) {
  const { lang, cfg, staff } = await runnableQuestion(ctx, activityId, questionId);
  const files = driven(lang, cfg, programOf(lang, v));
  return limited(ctx.userId, async () => {
    if (!v.tests) {
      const r = await run(lang, files, v.stdin);
      return { output: r.stdout, stderr: r.stderr, error: errorOf(r), ms: r.ms };
    }
    if (!cfg.tests.length) throw errors.badRequest('No test cases are configured for this question.');
    const outcomes = await judge(lang, files, cfg.tests);
    return { passed: outcomes.filter((o) => o.ok).length, total: outcomes.length, cases: casesOf(cfg.tests, outcomes, staff) };
  });
}

/** A teacher's form: its solution (or any code) against the test cases being written, or with an input — before they're saved. */
export const checkInput = runInput.extend({
  language: z.string(),
  testCases: testsInput.default([]),
  /** The form's unsaved execution setup, so Run tests drives a function the same way a hand-in does. */
  mode: z.enum(['function', 'starter']).nullish(),
  fn: z.object({ name: z.string(), returns: z.string(), params: z.array(z.object({ name: z.string(), type: z.string() })) }).nullish(),
});
export async function checkQuestion(ctx: Ctx, activityId: string, v: z.infer<typeof checkInput>) {
  const act = await activityOr404(ctx, activityId);
  await needCourse(ctx, act.courseId, 'editActivities', 'You can’t change this course’s activities');
  if (!isLanguage(v.language)) throw errors.badRequest('A web page isn’t run on the server — it shows in the preview.');
  const lang = v.language;
  const files = driven(lang, { mode: v.mode, fn: (v.fn ?? null) as FnContract | null }, programOf(lang, v));
  return limited(ctx.userId, async () => {
    if (!v.tests) {
      const r = await run(lang, files, v.stdin);
      return { output: r.stdout, stderr: r.stderr, error: errorOf(r), ms: r.ms };
    }
    const tests = v.testCases.filter((t) => t.input.trim() || t.output.trim());
    if (!tests.length) throw errors.badRequest('Add a test case with its input and output first.');
    const outcomes = await judge(lang, files, tests);
    return { passed: outcomes.filter((o) => o.ok).length, total: outcomes.length, cases: casesOf(tests, outcomes, true) };
  });
}

/**
 * The same, for a question being written in LMS → Question bank: there is no activity behind it, so the right to add or
 * change bank questions is what's asked for (bank.ts), and the course's languages don't narrow it.
 */
export async function checkBankProgram(ctx: Ctx, v: z.infer<typeof checkInput>) {
  if (!ctx.access.perms.has('lms.bank.create') && !ctx.access.perms.has('lms.bank.edit')) throw errors.forbidden('You can’t write question bank questions');
  if (!isLanguage(v.language)) throw errors.badRequest('A web page isn’t run on the server — it shows in the preview.');
  const lang = v.language;
  const files = driven(lang, { mode: v.mode, fn: (v.fn ?? null) as FnContract | null }, programOf(lang, v));
  return limited(ctx.userId, async () => {
    if (!v.tests) {
      const r = await run(lang, files, v.stdin);
      return { output: r.stdout, stderr: r.stderr, error: errorOf(r), ms: r.ms };
    }
    const tests = v.testCases.filter((t) => t.input.trim() || t.output.trim());
    if (!tests.length) throw errors.badRequest('Add a test case with its input and output first.');
    const outcomes = await judge(lang, files, tests);
    return { passed: outcomes.filter((o) => o.ok).length, total: outcomes.length, cases: casesOf(tests, outcomes, true) };
  });
}

/**
 * Every program answer against all its test cases, here at hand-in — its marks come from these. One that can't run now
 * (the runner down, its language not installed, a web page) gets no result: its teacher marks it.
 */
export async function judgeAnswers(act: Pick<ActivityRow, 'questions'>, answers: Record<string, string | string[]>): Promise<Results> {
  const results: Results = {};
  const programs = act.questions.filter((q) => q.type === 'CODE' && typeof answers[q.id] === 'string' && (answers[q.id] as string).trim());
  if (!programs.length) return results;
  const langs = await runnable();
  if (!langs) return results;
  await Promise.all(
    programs.map(async (q) => {
      const cfg = q.config as CodeConfig;
      if (!cfg.tests?.length || !isLanguage(cfg.language) || !langs.includes(cfg.language)) return;
      try {
        const o = await judge(cfg.language, driven(cfg.language, cfg, sourceOf(cfg.language, answers[q.id] as string)), cfg.tests, JUDGE_MS);
        // Each case kept with the hand-in (hidden ones whole — whoever marks sees them; a student's view takes them out:
        // casesFor), so marking and the student's grades show what passed and what it printed, as LMS's evaluation does.
        results[q.id] = { passed: o.filter((x) => x.ok).length, total: o.length, cases: casesOf(cfg.tests, o, true) };
      } catch {
        // The runner went down part way: marked by hand.
      }
    }),
  );
  return results;
}

/** Whether programs run now, and in which languages (the question form and the exercise's page say so). */
export async function runnerState() {
  const langs = await runnable();
  return { up: !!langs, languages: langs ?? [] };
}
