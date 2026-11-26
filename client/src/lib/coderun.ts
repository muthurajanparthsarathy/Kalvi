/**
 * Programs run on the server (server: modules/lms/runner.ts → Piston), as SmartCliff LMS runs them — every language, and
 * a hidden test case's input and output never reach the browser. Here: the languages, and the ways a program runs while
 * it's written — Run Code (with an input), Run tests (the question's test cases), and a teacher's check of a solution
 * against the test cases in the question form. A web page (`web`: HTML, CSS and JavaScript) isn't run — it shows in a
 * preview, and its teacher marks it.
 */
import { api } from './api';

export type Language = 'python' | 'javascript' | 'c' | 'cpp' | 'java' | 'web';
export type TestCase = { input: string; output: string };

/** `runs`: it runs on the server (when its runner has the language); `file`: a single program's file. */
export const LANGUAGES: Record<Language, { label: string; runs: boolean; file: string }> = {
  python: { label: 'Python', runs: true, file: 'main.py' },
  javascript: { label: 'JavaScript', runs: true, file: 'main.js' },
  c: { label: 'C', runs: true, file: 'main.c' },
  cpp: { label: 'C++', runs: true, file: 'main.cpp' },
  java: { label: 'Java', runs: true, file: 'Main.java' },
  web: { label: 'HTML / CSS / JS', runs: false, file: 'index.html' },
};
/** A single program's file name (Java's after its public class, as the server names it). */
export const fileOf = (lang: Language, code = '') => (lang === 'java' ? `${/public\s+(?:final\s+)?class\s+([A-Za-z_]\w*)/.exec(code)?.[1] ?? 'Main'}.java` : LANGUAGES[lang].file);

/** The program sent: a single file's code, or a project's files and the one it runs from. */
export type Program = { code: string } | { files: Array<{ name: string; content: string }>; main: string };
export type RunReply = { output: string; stderr: string; error: string | null; ms: number };
/** One test: a hidden one says only whether it passed. */
export type CaseResult = { ok: boolean; hidden: boolean; sample: boolean; ms: number; input?: string; expected?: string; got?: string; error: string | null };
export type TestsReply = { passed: number; total: number; cases: CaseResult[] };

const path = (activityId: string, questionId: string) => `/lms/activities/${activityId}/questions/${questionId}/run`;
/** Run Code: once, with this input. */
export const runProgram = (activityId: string, questionId: string, program: Program, stdin: string) => api.post<RunReply>(path(activityId, questionId), { ...program, stdin, tests: false });
/** Run tests: against every test case of the question. */
export const runTests = (activityId: string, questionId: string, program: Program) => api.post<TestsReply>(path(activityId, questionId), { ...program, tests: true });
/**
 * A teacher's form: a program (its solution) with an input, or against the test cases being written. `activityId` null:
 * a question being written in LMS → Question bank, which has no activity behind it (server bank/check).
 */
export const checkProgram = (
  activityId: string | null,
  language: Language,
  program: Program,
  opts: { stdin?: string; testCases?: TestCase[]; mode?: 'function' | 'starter' | null; fn?: unknown },
) =>
  api.post<RunReply | TestsReply>(activityId ? `/lms/activities/${activityId}/check` : '/lms/bank/check', {
    ...program,
    language,
    stdin: opts.stdin ?? '',
    tests: !!opts.testCases,
    testCases: opts.testCases ?? [],
    // Function based: the form's unsaved contract, so the driver wraps the solution the same way it will a hand-in.
    mode: opts.mode ?? null,
    fn: opts.fn ?? null,
  });
/** Whether programs run now, and in which languages. */
export const runnerState = () => api.get<{ up: boolean; languages: Language[] }>('/lms/runner');
