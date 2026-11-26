/**
 * A program run live (server: modules/lms/live.ts): its output arrives as it prints, a JSON line an event, on the
 * request that started it; what's typed goes to the run while it's going, and Stop ends it. Leaving (abort) ends it too.
 */
import { api, ApiError } from './api';
import type { Program } from './coderun';

export type LiveEvent =
  | { type: 'session'; id: string }
  | { type: 'started'; limit: number }
  | { type: 'stage'; stage: string }
  | { type: 'out'; stream: 'stdout' | 'stderr'; data: string }
  | { type: 'exit'; stage: string; code: number | null; signal: string | null; stopped: boolean; limit: number }
  | { type: 'error'; message: string }
  | { type: 'ping' };

export type LiveRun = { send: (line: string) => Promise<void>; stop: () => Promise<void>; abort: () => void; done: Promise<void> };

/**
 * A Python program run live in the browser (lib/pyodide.ts), as LMS 10-5-2026 runs one — the same events as a run on the
 * server, so the console is the same: Python is downloaded on the first run ('stage' load), what it prints comes as it
 * prints, input() shows its prompt and waits for a line, and Stop ends it.
 */
export function startPython(program: Program, onEvent: (e: LiveEvent) => void): LiveRun {
  const files = 'code' in program ? [{ path: 'main.py', content: program.code }] : program.files.map((f) => ({ path: f.name, content: f.content }));
  const entry = 'code' in program ? 'main.py' : program.main;
  const code = 'code' in program ? program.code : (program.files.find((f) => f.name === program.main)?.content ?? '');
  let handle: { provideInput: (t: string) => void; stop: () => void } | null = null;
  let stopped = false;
  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  const exit = (code: number | null, wasStopped: boolean) => onEvent({ type: 'exit', stage: 'run', code, signal: null, stopped: wasStopped, limit: 0 });
  onEvent({ type: 'stage', stage: 'load' });
  void import('./pyodide')
    .then(({ runInteractivePython, tidyTraceback }) =>
      runInteractivePython(
        code,
        {
          onStdout: (t) => onEvent({ type: 'out', stream: 'stdout', data: `${t}\n` }),
          onStderr: (t) => onEvent({ type: 'out', stream: 'stderr', data: `${t}\n` }),
          // input("prompt"): the prompt, and the student types right after it.
          onInputRequest: (prompt) => prompt && onEvent({ type: 'out', stream: 'stdout', data: prompt }),
          onReady: () => onEvent({ type: 'stage', stage: 'run' }),
          onDone: (error) => {
            if (stopped || error === 'Execution stopped.') exit(null, true);
            else if (error) {
              onEvent({ type: 'out', stream: 'stderr', data: `${tidyTraceback(error, entry)}\n` });
              exit(1, false);
            } else exit(0, false);
            finish();
          },
        },
        files,
      ),
    )
    .then((h) => {
      handle = h;
      if (stopped) h.stop();
    })
    .catch((e: unknown) => {
      onEvent({ type: 'error', message: (e as Error)?.message ?? 'Python couldn’t start.' });
      finish();
    });
  const stop = async () => {
    stopped = true;
    handle?.stop();
  };
  return { done, send: async (line) => handle?.provideInput(line.replace(/\n$/, '')), stop, abort: () => void stop() };
}

export function startLive(activityId: string, questionId: string, program: Program, onEvent: (e: LiveEvent) => void): LiveRun {
  return liveAt(`/lms/activities/${activityId}/questions/${questionId}/live`, program, onEvent);
}

/** Try it yourself: a snippet run live in its own language, with no exercise behind it (server: live.ts → startTry). */
export function startTry(language: string, program: Program, onEvent: (e: LiveEvent) => void): LiveRun {
  return liveAt('/lms/try/live', { ...program, language }, onEvent);
}

function liveAt(path: string, body: object, onEvent: (e: LiveEvent) => void): LiveRun {
  const stop = new AbortController();
  let id: string | null = null;
  const done = (async () => {
    let res: Response;
    try {
      res = await fetch(api.url(path), { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal });
    } catch {
      if (!stop.signal.aborted) onEvent({ type: 'error', message: 'The run couldn’t start — check your connection.' });
      return;
    }
    if (!res.ok || !res.body) {
      const e = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      onEvent({ type: 'error', message: e?.error?.message ?? 'The run couldn’t start — try again.' });
      return;
    }
    const reader = res.body.getReader();
    const text = new TextDecoder();
    let held = '';
    try {
      for (;;) {
        const { value, done: over } = await reader.read();
        if (over) break;
        held += text.decode(value, { stream: true });
        const lines = held.split('\n');
        held = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const e = JSON.parse(line) as LiveEvent;
          if (e.type === 'session') id = e.id;
          if (e.type !== 'ping') onEvent(e);
        }
      }
    } catch {
      // Aborted (left), or the connection dropped.
    }
  })();
  return {
    done,
    send: async (line) => {
      if (!id) return;
      await api.post(`/lms/live/${id}/input`, { data: line }).catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
      });
    },
    stop: async () => {
      if (id) await api.post(`/lms/live/${id}/stop`).catch(() => null);
    },
    abort: () => stop.abort(),
  };
}
