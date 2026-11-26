/**
 * LMS — a program run live, as SmartCliff LMS's live compiler runs one: what it prints streams to the student's console
 * as it prints, and what they type goes to it while it runs (input() waits for them). It runs in Piston too, over its
 * WebSocket (/api/v2/connect) — so nothing else is needed (SmartCliff LMS's needed Redis and a compiler service). While
 * Piston is down on a development machine, Python and JavaScript run live on the machine itself (localRun.ts).
 *
 * The browser starts a run with the program (POST …/live): the answer stays open and streams the run, a JSON line an
 * event — { type: 'session', id } first, then 'started', 'stage' (compile, run), 'out' (stdout / stderr), 'exit',
 * 'error'. What they type goes to POST /live/<id>/input, a line at a time; Stop (or Ctrl+C) to POST /live/<id>/stop.
 * Closing the console (or the page) stops the program.
 *
 * Limits, as SmartCliff LMS's gateway: one program at a time each ("You already have a program running…"), 20 runs a
 * minute, 64 KB a file and 256 KB a project, 50 files, 4096 bytes of input at a time. A run stops after LIVE_MS (or
 * Piston's own limit, if lower), and after 256 KB of output.
 */
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { programOf, runInput, runnableQuestion } from './code.js';
import type { Ctx } from './common.js';
import { openLocalRun } from './localRun.js';
import { DOWN, isLanguage, learnCeiling, pistonBase, pistonName, placeFor, withinCeiling, type Language, type SourceFile } from './runner.js';

/** How long a live program may run — it waits for its student's typing, so longer than a test's run. */
const LIVE_MS = 120_000;
const COMPILE_MS = 10_000;
const MAX_OUTPUT = 256 * 1024;
const FILE_BYTES = 64 * 1024;
const PROJECT_BYTES = 256 * 1024;

export type RunEvent =
  | { type: 'started'; limit: number }
  | { type: 'stage'; stage: string }
  | { type: 'out'; stream: 'stdout' | 'stderr'; data: string }
  | { type: 'exit'; stage: string; code: number | null; signal: string | null; stopped: boolean; limit: number }
  | { type: 'error'; message: string }
  | { type: 'closed' };
export type Run = { input: (data: string) => boolean; kill: () => void; close: () => void };

/**
 * A program running in Piston, live: its events as they come (`emit`), ending with 'closed'. Asked for longer than
 * Piston allows, it starts again within Piston's limit (once).
 */
export function openRun(lang: Language, files: SourceFile[], emit: (e: RunEvent) => void, url = pistonBase()): Run {
  let ws: WebSocket | null = null;
  let out = 0;
  let stopped = false;
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    emit({ type: 'closed' });
  };
  const kill = () => {
    stopped = true;
    try {
      ws?.send(JSON.stringify({ type: 'signal', signal: 'SIGKILL' }));
    } catch {
      // Ended already.
    }
  };
  const open = (again: boolean) => {
    let me: WebSocket;
    try {
      me = new WebSocket(`${url.replace(/^http/, 'ws')}/api/v2/connect`);
    } catch (err) {
      logger.warn({ err }, 'live runner unreachable');
      emit({ type: 'error', message: DOWN });
      return finish();
    }
    ws = me;
    let retrying = false;
    const limit = withinCeiling(LIVE_MS);
    me.onopen = () => {
      me.send(JSON.stringify({ type: 'init', language: pistonName(lang), version: '*', files, args: [], compile_timeout: COMPILE_MS, run_timeout: limit, compile_memory_limit: -1, run_memory_limit: -1 }));
      emit({ type: 'started', limit });
    };
    me.onmessage = (m) => {
      let e: { type?: string; stage?: string; stream?: string; data?: string; code?: number | null; signal?: string | null; message?: string };
      try {
        e = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (e.type === 'stage') emit({ type: 'stage', stage: e.stage ?? '' });
      else if (e.type === 'data' && (e.stream === 'stdout' || e.stream === 'stderr')) {
        const data = e.data ?? '';
        out += Buffer.byteLength(data);
        if (out > MAX_OUTPUT) {
          if (!stopped) emit({ type: 'out', stream: 'stderr', data: '\n… it printed too much — stopped.\n' });
          return kill();
        }
        emit({ type: 'out', stream: e.stream, data });
      } else if (e.type === 'exit') {
        // A compile that failed ends the run; a run's end ends it.
        if (e.stage === 'run' || (e.stage === 'compile' && e.code !== 0)) emit({ type: 'exit', stage: e.stage, code: e.code ?? null, signal: e.signal ?? null, stopped, limit });
      } else if (e.type === 'error') {
        if (!again && learnCeiling(e.message)) {
          retrying = true;
          try {
            me.close();
          } catch {
            // Closing anyway.
          }
          return open(true);
        }
        emit({ type: 'error', message: e.message ? `The code runner said: ${e.message}` : 'The code runner couldn’t run it — try again.' });
      }
    };
    me.onerror = () => {
      if (!retrying && ws === me) emit({ type: 'error', message: DOWN });
    };
    me.onclose = () => {
      if (!retrying && ws === me) finish();
    };
  };
  open(false);
  return {
    input: (data) => {
      if (closed || !ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify({ type: 'data', stream: 'stdin', data }));
      return true;
    },
    kill,
    close: () => {
      try {
        ws?.close();
      } catch {
        // Closed already.
      }
      finish();
    },
  };
}

type Live = { userId: string; run: Run | null; done: boolean };
const sessions = new Map<string, Live>();
const starts = new Map<string, number[]>();

export const inputInput = z.object({ data: z.string().max(4096, 'Up to 4096 characters at a time') });

/** Starts a live run and streams it (this request's response stays open until the program ends). */
export async function startLive(ctx: Ctx, activityId: string, questionId: string, v: z.infer<typeof runInput>, req: Request, res: Response) {
  const { lang } = await runnableQuestion(ctx, activityId, questionId);
  return liveRun(ctx, lang, v, req, res);
}

/**
 * Try it yourself (a Notion page's code snippet, opened in its own window): the same live run, in the language the
 * snippet is written in — no exercise behind it. Anyone in the LMS may; the same limits apply (one at a time, 20 a
 * minute, the size caps).
 */
export const tryInput = runInput.extend({ language: z.string() });
export async function startTry(ctx: Ctx, v: z.infer<typeof tryInput>, req: Request, res: Response) {
  if (!isLanguage(v.language)) throw errors.badRequest('This language can’t be run here.');
  return liveRun(ctx, v.language, v, req, res);
}

async function liveRun(ctx: Ctx, lang: Language, v: z.infer<typeof runInput>, req: Request, res: Response) {
  const files = programOf(lang, v);
  if (files.some((f) => Buffer.byteLength(f.content) > FILE_BYTES)) throw errors.badRequest('Keep each file under 64 KB.');
  if (files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > PROJECT_BYTES) throw errors.badRequest('Keep the whole project under 256 KB.');
  if ([...sessions.values()].some((s) => s.userId === ctx.userId && !s.done)) throw errors.conflict('You already have a program running in another tab. Stop it first.');
  const now = Date.now();
  const mine = (starts.get(ctx.userId) ?? []).filter((t) => now - t < 60_000);
  if (mine.length >= 20) throw errors.conflict('Too many runs in a minute. Please wait a moment.');
  starts.set(ctx.userId, [...mine, now]);
  // Piston (null), or this machine while Piston is down — else a plain reason why it can't run.
  const here = await placeFor(lang);

  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  // Not held back or compressed on the way: each line goes as it's written.
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const send = (event: Record<string, unknown>) => {
    if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
  };
  const id = randomUUID();
  const live: Live = { userId: ctx.userId, run: null, done: false };
  sessions.set(id, live);
  // Something every 15 seconds, so nothing on the way closes a quiet run (a program waiting for typing).
  const heartbeat = setInterval(() => send({ type: 'ping' }), 15_000);
  const end = () => {
    if (live.done) return;
    live.done = true;
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
    setTimeout(() => sessions.delete(id), 5_000);
  };
  send({ type: 'session', id });
  const emit = (e: RunEvent) => (e.type === 'closed' ? end() : send(e));
  live.run = here ? openLocalRun(here, files, emit, LIVE_MS, MAX_OUTPUT) : openRun(lang, files, emit);
  // The console closed (or the page): the program stops. (The response's close — the request's comes once its body is read.)
  void req;
  res.on('close', () => {
    if (live.done) return;
    live.run?.kill();
    live.run?.close();
  });
}

function sessionOf(ctx: Ctx, id: string) {
  const live = sessions.get(id);
  if (!live || live.userId !== ctx.userId) throw errors.notFound('Run');
  return live;
}

/** What the student typed (a line, its Enter included) — to the program, while it runs. */
export function inputLive(ctx: Ctx, id: string, v: z.infer<typeof inputInput>) {
  const live = sessionOf(ctx, id);
  if (live.done || !live.run?.input(v.data)) throw errors.conflict('The program has ended.');
  return { ok: true };
}

/** Stop (or Ctrl+C). */
export function stopLive(ctx: Ctx, id: string) {
  const live = sessionOf(ctx, id);
  if (!live.done) live.run?.kill();
  return { ok: true };
}
