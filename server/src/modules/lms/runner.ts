/**
 * Programs run here, on the server, as SmartCliff LMS runs them — never in the browser, so a hidden test case never
 * leaves the server and the marks a program earns are worked out here. They run in Piston (a code-running service in a
 * Docker container: PISTON_URL, by default http://localhost:2000), each in its own sandbox with a time limit.
 *
 * A run: the program's files, the input it reads (stdin) → what it printed, any error, how long it took. A test: a run
 * whose output must match the expected, compared as SmartCliff LMS compares it (compare.js): line endings, spaces at
 * line ends and at either end of the whole don't count, true / false in any case, and JSON (a list or an object) by what
 * it holds, not how it's spaced.
 *
 * Who runs what (SmartCliff LMS's limits): one run at a time each, ten a minute.
 * Piston isn't running: on a development machine (env CODE_RUNNER auto, or local) Python and JavaScript run on the
 * machine itself instead (localRun.ts) — still here on the server, hidden tests and marks as before. Otherwise, and for
 * the other languages, every run says so plainly, and work handed in meanwhile waits for its teacher to mark it.
 */
import { env } from '../../config/env.js';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { localAllowed, localOnly, localTools, runLocal, type LocalTool } from './localRun.js';
import type { LANGUAGES } from './setup.js';

export type Language = (typeof LANGUAGES)[number];
export type SourceFile = { name: string; content: string };
export type RunResult = { stdout: string; stderr: string; exitCode: number | null; compileError: string | null; timedOut: boolean; ms: number; limit: number };
export type TestOutcome = { ok: boolean; got: string; error: string | null; ms: number };

/** Piston's name for each language, and the file a single-file program goes in. */
const RUNTIME: Record<Language, { language: string; file: string }> = {
  python: { language: 'python', file: 'main.py' },
  javascript: { language: 'javascript', file: 'main.js' },
  c: { language: 'c', file: 'main.c' },
  cpp: { language: 'c++', file: 'main.cpp' },
  java: { language: 'java', file: 'Main.java' },
};
export const isLanguage = (l: string): l is Language => l in RUNTIME;
/** A single program's file: Java's is named after its public class (Main when there's none), as SmartCliff LMS names it. */
export function fileFor(lang: Language, code = '') {
  if (lang !== 'java') return RUNTIME[lang].file;
  const named = /public\s+(?:final\s+)?class\s+([A-Za-z_]\w*)/.exec(code);
  return `${named?.[1] ?? 'Main'}.java`;
}

/** A student's run, and a hand-in's tests (longer, as in SmartCliff LMS). A compile gets longer still. */
const RUN_MS = 5_000;
export const JUDGE_MS = 10_000;
const COMPILE_MS = 10_000;
/** Output kept from a run — a program printing for ever is cut there. */
const MAX_OUTPUT = 64 * 1024;
/** Runs at a time, across everyone: Piston queues the rest, and a class running tests at once mustn't swamp it. */
const AT_ONCE = 4;

let busy = 0;
const waiting: Array<() => void> = [];
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  busy += 1;
  try {
    return await job();
  } finally {
    busy -= 1;
    waiting.shift()?.();
  }
}

export const DOWN = 'Programs can’t run right now — the code runner (Piston) isn’t running on the server. Tell your admin; you can still write your code and hand it in.';
export const pistonBase = () => env.PISTON_URL.replace(/\/$/, '');
const base = pistonBase;
/** Piston's name for a language. */
export const pistonName = (lang: Language) => RUNTIME[lang].language;

/**
 * The longest run Piston allows (its PISTON_RUN_TIMEOUT — 3 seconds unless it's started with more). Learnt from its
 * answer when a run asks for longer; every run after keeps within it.
 */
let ceiling: number | null = null;
export const withinCeiling = (ms: number) => (ceiling ? Math.min(ms, ceiling) : ms);
/** Piston's "run_timeout cannot exceed the configured limit of 3000": that limit — null: some other answer. */
export function learnCeiling(message: string | undefined) {
  const n = Number(/run_timeout cannot exceed the configured limit of (\d+)/.exec(message ?? '')?.[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  ceiling = n;
  return n;
}

/** Which languages Piston has installed — asked once a minute at most. */
let known: { at: number; languages: Set<string> } | null = null;
export async function installed(): Promise<Set<string> | null> {
  if (known && Date.now() - known.at < 60_000) return known.languages;
  try {
    const res = await fetch(`${base()}/api/v2/runtimes`, { signal: AbortSignal.timeout(3_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = (await res.json()) as Array<{ language: string; aliases?: string[] }>;
    const languages = new Set<string>();
    for (const r of list) for (const n of [r.language, ...(r.aliases ?? [])]) languages.add(n);
    known = { at: Date.now(), languages };
    return languages;
  } catch {
    known = null;
    return null;
  }
}

/** The languages that run now — in Piston, or on this machine while it's down (null: nothing runs). */
export async function runnable(): Promise<Language[] | null> {
  const have = localOnly() ? null : await installed();
  const piston = have ? (Object.keys(RUNTIME) as Language[]).filter((l) => have.has(RUNTIME[l].language)) : [];
  const here = localAllowed() ? (Object.keys(localTools()) as Language[]) : [];
  if (!have && !here.length) return null;
  return (Object.keys(RUNTIME) as Language[]).filter((l) => piston.includes(l) || here.includes(l));
}

/** Language names as people say them. */
const SAYS: Record<Language, string> = { python: 'Python', javascript: 'JavaScript', c: 'C', cpp: 'C++', java: 'Java' };

/**
 * Where a language runs now: Piston (null) or this machine (its tool). Neither: a plain reason — the runner down (and,
 * with this machine standing in, which languages it can take), or the language not installed in Piston.
 */
export async function placeFor(lang: Language): Promise<LocalTool | null> {
  const have = localOnly() ? null : await installed();
  if (have?.has(RUNTIME[lang].language)) return null;
  const here = localAllowed() ? localTools() : {};
  const tool = here[lang];
  if (tool) return tool;
  if (have) throw errors.badRequest(`${RUNTIME[lang].language} isn’t installed in the code runner yet — tell your admin.`);
  const others = (Object.keys(here) as Language[]).map((l) => SAYS[l]);
  if (!others.length) throw errors.badRequest(DOWN);
  throw errors.badRequest(`${SAYS[lang]} programs can’t run right now — the code runner (Piston) isn’t running on the server, and without it only ${others.join(' and ')} run here. Tell your admin; you can still write your code and hand it in.`);
}

const cut = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (cut — it printed too much)` : s);

/** Runs a program once (`limit`: its run time). Throws when the runner can't be reached or doesn't have the language. */
export async function run(lang: Language, files: SourceFile[], stdin: string, limit = RUN_MS): Promise<RunResult> {
  const here = await placeFor(lang);
  if (here) return inTurn(() => runLocal(here, files, stdin, limit, MAX_OUTPUT));
  const rt = RUNTIME[lang];
  return inTurn(async () => {
    const started = Date.now();
    type Reply = null | { message?: string; compile?: { stderr?: string; output?: string; code?: number | null; signal?: string | null }; run?: { stdout?: string; stderr?: string; code?: number | null; signal?: string | null } };
    const ask = async (ms: number) => {
      try {
        const res = await fetch(`${base()}/api/v2/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: rt.language, version: '*', files, stdin, args: [], compile_timeout: COMPILE_MS, run_timeout: ms, compile_memory_limit: -1, run_memory_limit: -1 }),
          signal: AbortSignal.timeout(COMPILE_MS + ms + 10_000),
        });
        return { res, data: (await res.json().catch(() => null)) as Reply };
      } catch (err) {
        known = null;
        logger.warn({ err }, 'code runner unreachable');
        throw errors.badRequest(DOWN);
      }
    };
    let allowed = withinCeiling(limit);
    let { res, data } = await ask(allowed);
    // Piston allows less than asked (its own limit): within that, once more.
    if (res.status === 400 && learnCeiling(data?.message)) ({ res, data } = await ask((allowed = withinCeiling(limit))));
    limit = allowed;
    if (!res.ok || !data) throw errors.badRequest(data?.message ? `The code runner said: ${data.message}` : 'The code runner couldn’t run it — try again.');
    const ms = Date.now() - started;
    const compiled = data.compile;
    if (compiled && compiled.code !== 0 && compiled.code !== null && compiled.code !== undefined) {
      return { stdout: '', stderr: '', exitCode: compiled.code, compileError: cut(compiled.stderr || compiled.output || 'It didn’t compile.'), timedOut: compiled.signal === 'SIGKILL', ms, limit };
    }
    const r = data.run ?? {};
    return { stdout: cut(r.stdout ?? ''), stderr: cut(r.stderr ?? ''), exitCode: r.code ?? null, compileError: null, timedOut: r.signal === 'SIGKILL', ms, limit };
  });
}

/** Output as compared: line endings, spaces at line ends and at either end of the whole don't count. */
export const clean = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim();

const looksJson = (s: string) => (s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'));
const sameJson = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object);
    return ka.length === Object.keys(b as object).length && ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
};
/** Whether a program's output is the expected one (SmartCliff LMS's compare.js, as it compares in practice). */
export function same(got: string, expected: string) {
  const g = clean(got);
  const e = clean(expected);
  if (g === e) return true;
  if (looksJson(g) && looksJson(e)) {
    try {
      return sameJson(JSON.parse(g), JSON.parse(e));
    } catch {
      return false;
    }
  }
  const bool = (x: string) => (/^(true|false)$/i.test(x) ? x.toLowerCase() : x);
  return bool(g) === bool(e);
}

/** What went wrong in a run, in a line or a few — null: nothing. */
export function errorOf(r: RunResult) {
  if (r.compileError) return `It didn’t compile:\n${r.compileError}`;
  if (r.timedOut) return `Time limit exceeded — stopped after ${r.limit / 1000} seconds. Is there an endless loop, or is it waiting for more input?`;
  if (r.exitCode !== 0 && r.exitCode !== null) return r.stderr.trim() || `It stopped with an error (exit code ${r.exitCode}).`;
  return null;
}

/**
 * A program against test cases, a few at a time. A compile error ends it early — every test fails the same way. A run
 * killed with nothing printed is tried once more (a slow first start), as SmartCliff LMS does. `limit`: each run's time.
 */
export async function judge(lang: Language, files: SourceFile[], tests: Array<{ input: string; output: string }>, limit = RUN_MS): Promise<TestOutcome[]> {
  const out: TestOutcome[] = new Array(tests.length);
  let next = 0;
  let broken: string | null = null;
  const worker = async () => {
    while (next < tests.length) {
      const i = next++;
      const t = tests[i]!;
      if (broken) {
        out[i] = { ok: false, got: '', error: broken, ms: 0 };
        continue;
      }
      let r = await run(lang, files, t.input, limit);
      if (r.timedOut && !r.stdout && !r.compileError) r = await run(lang, files, t.input, limit);
      const error = errorOf(r);
      if (r.compileError) broken = error;
      out[i] = { ok: !error && same(r.stdout, t.output), got: r.stdout, error, ms: r.ms };
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, tests.length) }, worker));
  return out;
}
