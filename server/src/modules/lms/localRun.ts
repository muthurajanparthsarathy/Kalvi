/**
 * Programs run on this machine, without Piston — its own Python and Node, for a development machine where Piston isn't
 * running (env CODE_RUNNER: auto, outside production; or local). Still on the server, so hidden test cases and marks
 * stay here exactly as with Piston; only what runs them changes.
 *
 * No sandbox: a program runs as the server's own user, in a folder of its own under the temp folder (removed after),
 * with none of the server's environment (no database URL, no keys), a time limit (its whole process tree is killed) and
 * an output cap. That is why production never falls back to it.
 *
 * Python and JavaScript only — the languages this machine can run without anything installed for it (C, C++ and Java
 * need Piston's compilers).
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import type { Language, RunResult, SourceFile } from './runner.js';

/** How a language starts here: the interpreter, and its arguments before the program's file. */
export type LocalTool = { bin: string; args: string[]; live: string[] };

/** Programs fall back to this machine: never in production unless CODE_RUNNER=local asks for it. */
export const localAllowed = () => env.CODE_RUNNER === 'local' || (env.CODE_RUNNER === 'auto' && !env.isProd);
/** CODE_RUNNER=local: this machine only — Piston isn't asked. */
export const localOnly = () => env.CODE_RUNNER === 'local';

/** The real Python 3 behind the first of these that answers (a launcher or shim resolved to its interpreter). */
function findPython(): string | null {
  const names = process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python'];
  for (const name of names) {
    try {
      const r = spawnSync(name, [...(name === 'py' ? ['-3'] : []), '-c', 'import sys; print(sys.version_info[0], sys.executable)'], { encoding: 'utf8', timeout: 10_000, windowsHide: true });
      const [major, ...exe] = (r.status === 0 ? r.stdout.trim() : '').split(' ');
      if (major === '3' && exe.length) return exe.join(' ');
    } catch {
      // Not this one.
    }
  }
  return null;
}

let tools: Partial<Record<Language, LocalTool>> | null = null;
/** What this machine can run — looked for once. */
export function localTools(): Partial<Record<Language, LocalTool>> {
  if (tools) return tools;
  const found: Partial<Record<Language, LocalTool>> = {};
  const python = findPython();
  // -E -s: none of the machine's PYTHON* settings or user packages; -B: no .pyc files; -X utf8: text is UTF-8.
  if (python) found.python = { bin: python, args: ['-E', '-s', '-B', '-X', 'utf8'], live: ['-E', '-s', '-B', '-X', 'utf8', '-u'] };
  found.javascript = { bin: process.execPath, args: [], live: [] };
  logger.info({ languages: Object.keys(found) }, 'programs can run on this machine while Piston is down');
  return (tools = found);
}

/** A program's environment: what an interpreter needs to start, nothing of the server's own (its .env stays out). */
function childEnv(): NodeJS.ProcessEnv {
  const keep = ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LANG'];
  const e: NodeJS.ProcessEnv = {};
  for (const k of keep) if (process.env[k]) e[k] = process.env[k];
  return { ...e, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' };
}

/** The program's files in a folder of their own; the first is the one that runs (as Piston runs it). */
function lay(files: SourceFile[]): { dir: string; entry: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kalvi-run-'));
  let entry = '';
  for (const f of files) {
    const p = path.resolve(dir, f.name);
    if (!p.startsWith(dir + path.sep)) continue;
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, f.content, 'utf8');
    if (!entry) entry = p;
  }
  return { dir, entry };
}
const tidy = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Still in use — the temp folder's own clean-up takes it.
  }
};

/** Stops a program and whatever it started. */
function killTree(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => child.kill());
  else child.kill('SIGKILL');
}

/** Its folder taken out of what it says ("File "C:\…\kalvi-run-x\main.py"" → "File "main.py""). */
const unplace = (s: string, dir: string) => s.split(dir + path.sep).join('').split(dir).join('');

/** Runs a program once, here: its input, then what it printed — as Piston's run answers. */
export function runLocal(tool: LocalTool, files: SourceFile[], stdin: string, limit: number, maxOutput: number): Promise<RunResult> {
  const { dir, entry } = lay(files);
  return new Promise<RunResult>((resolve) => {
    const started = Date.now();
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    let over = false;
    let child: ChildProcessWithoutNullStreams;
    const done = (r: Omit<RunResult, 'ms' | 'limit' | 'compileError'>) => {
      tidy(dir);
      resolve({ ...r, compileError: null, ms: Date.now() - started, limit });
    };
    try {
      child = spawn(tool.bin, [...tool.args, entry], { cwd: dir, env: childEnv(), windowsHide: true });
    } catch (e) {
      return done({ stdout: '', stderr: `It couldn’t start: ${(e as Error).message}`, exitCode: 1, timedOut: false });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, limit);
    const take = (into: Buffer[]) => (b: Buffer) => {
      if (over) return;
      size += b.length;
      if (size > maxOutput) {
        over = true;
        into.push(b.subarray(0, Math.max(0, b.length - (size - maxOutput))));
        killTree(child);
        return;
      }
      into.push(b);
    };
    child.stdout.on('data', take(out));
    child.stderr.on('data', take(err));
    child.stdin.on('error', () => undefined); // It ended without reading all its input.
    child.on('error', (e) => {
      clearTimeout(timer);
      done({ stdout: '', stderr: `It couldn’t start: ${e.message}`, exitCode: 1, timedOut: false });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString('utf8') + (over ? '\n… (cut — it printed too much)' : '');
      done({ stdout, stderr: unplace(Buffer.concat(err).toString('utf8'), dir), exitCode: timedOut ? null : code, timedOut });
    });
    child.stdin.end(stdin);
  });
}

export type LiveEvent =
  | { type: 'started'; limit: number }
  | { type: 'stage'; stage: string }
  | { type: 'out'; stream: 'stdout' | 'stderr'; data: string }
  | { type: 'exit'; stage: string; code: number | null; signal: string | null; stopped: boolean; limit: number }
  | { type: 'closed' };

/** A program running here, live: what it prints as it prints, what's typed to it while it runs (live.ts's Run). */
export function openLocalRun(tool: LocalTool, files: SourceFile[], emit: (e: LiveEvent) => void, limit: number, maxOutput: number) {
  const { dir, entry } = lay(files);
  let stopped = false;
  let timedOut = false;
  let closed = false;
  let size = 0;
  const finish = () => {
    if (closed) return;
    closed = true;
    tidy(dir);
    emit({ type: 'closed' });
  };
  const child = spawn(tool.bin, [...tool.live, entry], { cwd: dir, env: childEnv(), windowsHide: true });
  const kill = () => {
    stopped = true;
    killTree(child);
  };
  const timer = setTimeout(() => {
    timedOut = true;
    killTree(child);
  }, limit);
  emit({ type: 'started', limit });
  emit({ type: 'stage', stage: 'run' });
  const pass = (stream: 'stdout' | 'stderr') => (b: Buffer) => {
    if (stopped) return;
    size += b.length;
    if (size > maxOutput) {
      emit({ type: 'out', stream: 'stderr', data: '\n… it printed too much — stopped.\n' });
      return kill();
    }
    emit({ type: 'out', stream, data: unplace(b.toString('utf8'), dir) });
  };
  child.stdout.on('data', pass('stdout'));
  child.stderr.on('data', pass('stderr'));
  child.stdin.on('error', () => undefined);
  child.on('error', (e) => {
    clearTimeout(timer);
    emit({ type: 'out', stream: 'stderr', data: `It couldn’t start: ${e.message}\n` });
    emit({ type: 'exit', stage: 'run', code: 1, signal: null, stopped, limit });
    finish();
  });
  child.on('close', (code, signal) => {
    clearTimeout(timer);
    emit({ type: 'exit', stage: 'run', code: stopped || timedOut ? null : code, signal: stopped || timedOut ? 'SIGKILL' : (signal ?? null), stopped, limit });
    finish();
  });
  return {
    input: (data: string) => {
      if (closed || child.stdin.destroyed) return false;
      child.stdin.write(data);
      return true;
    },
    kill,
    // Ends when the program has (its 'close' above), so its folder goes once nothing holds it.
    close: kill,
  };
}
