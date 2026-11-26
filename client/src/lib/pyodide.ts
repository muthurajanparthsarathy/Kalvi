/**
 * Python run in the browser, with Pyodide — LMS 10-5-2026's Run Code for Python (its pyodideRunner.ts, here as it is
 * there). A real console: input() shows its prompt, the program waits, the student types a line, and it carries on —
 * interleaved with print(), which a one-shot sandbox can't do. No server, so it runs whether or not the code runner is up.
 *
 * Two engines, chosen by what the page allows:
 *   worker — Pyodide in a Web Worker (public/pyodide-worker.js) with a SharedArrayBuffer: input() waits on Atomics while
 *            the student types in the console. Needs the page cross-origin isolated — the exam pages send COOP / COEP
 *            (next.config.ts).
 *   prompt — anywhere else: Pyodide on the page itself, each input() asked in the browser's prompt box.
 * Pyodide itself comes from jsDelivr, the first run downloading it (a few seconds).
 */

const PYODIDE_VERSION = 'v0.25.0';
const PYODIDE_JS = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/pyodide.js`;
const PYODIDE_INDEX = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`;
/** The longest line of input, in bytes. */
const DATA_BYTES = 1024 * 1024;

export type RunMode = 'worker' | 'prompt';

export type RunCallbacks = {
  onStdout: (text: string) => void;
  onStderr: (text: string) => void;
  /** The program is waiting for a line (worker engine). */
  onInputRequest: (prompt: string) => void;
  onReady?: (mode: RunMode) => void;
  onDone: (error?: string) => void;
};

/** A project file, written into Pyodide's file system before the run so imports between files work. */
export type PyFile = { path: string; content: string };

export type InteractiveHandle = {
  mode: RunMode;
  /** Worker engine: a typed line, to the program. */
  provideInput: (text: string) => void;
  stop: () => void;
};

/** True when the console itself can take input (the worker engine): the page is cross-origin isolated. */
export const isInteractiveTerminalSupported = (): boolean =>
  typeof window !== 'undefined' && typeof SharedArrayBuffer !== 'undefined' && (window as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;

// ───────────── Worker engine ─────────────

function runWorker(code: string, cb: RunCallbacks, files: PyFile[]): InteractiveHandle {
  const sab = new SharedArrayBuffer(16 + DATA_BYTES);
  const control = new Int32Array(sab, 0, 4);
  const data = new Uint8Array(sab, 16);
  const worker = new Worker('/pyodide-worker.js');
  let finished = false;
  const end = (error?: string) => {
    if (finished) return;
    finished = true;
    cb.onDone(error);
  };

  const provideInput = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    const len = Math.min(bytes.length, data.length);
    data.set(bytes.subarray(0, len), 0);
    Atomics.store(control, 1, len);
    Atomics.store(control, 0, 1); // input ready
    Atomics.notify(control, 0);
  };

  const stop = () => {
    if (finished) return;
    Atomics.store(control, 0, 2); // cancel a pending (and any later) input()
    Atomics.notify(control, 0);
    worker.terminate();
    end('Execution stopped.');
  };

  worker.onmessage = (e: MessageEvent) => {
    const m = (e.data ?? {}) as { type?: string; text?: string; prompt?: string; error?: string };
    switch (m.type) {
      case 'ready':
        if (finished) break;
        cb.onReady?.('worker');
        worker.postMessage({ type: 'run', code, files, options: { preloadFiles: [], collectOutputs: false, autoCreateOnRead: false } });
        break;
      case 'stdout':
        if (!finished) cb.onStdout(m.text ?? '');
        break;
      case 'stderr':
        if (!finished) cb.onStderr(m.text ?? '');
        break;
      case 'input':
        if (!finished) cb.onInputRequest(m.prompt ?? '');
        break;
      case 'done':
      case 'fatal':
        end(m.error);
        worker.terminate();
        break;
    }
  };
  worker.onerror = (err) => {
    end(`Python stopped: ${String(err.message || err)}`);
    worker.terminate();
  };

  worker.postMessage({ type: 'init', sab });
  return { mode: 'worker', provideInput, stop };
}

// ───────────── Prompt engine (on the page) ─────────────

type Pyodide = {
  setStdout: (o: { batched: (s: string) => void }) => void;
  setStderr: (o: { batched: (s: string) => void }) => void;
  globals: { set: (name: string, v: unknown) => void };
  runPythonAsync: (code: string) => Promise<unknown>;
  FS: {
    lstat: (p: string) => { mode: number };
    isDir: (mode: number) => boolean;
    readdir: (p: string) => string[];
    rmdir: (p: string) => void;
    unlink: (p: string) => void;
    mkdirTree: (p: string) => void;
    writeFile: (p: string, data: string) => void;
  };
};
let mainPyodide: Promise<Pyodide> | null = null;

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector('script[data-pyodide]')) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.dataset.pyodide = '1';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Python couldn’t be downloaded — check your connection.'));
    document.head.appendChild(s);
  });
}

/**
 * The code editor (Monaco) leaves an AMD module loader on the page (window.define). Pyodide's scripts would register
 * their parts with it, and that loader then fetches their dependencies (stackframe.js) from this site — getting a page
 * back, "Unexpected token '<'". So while Pyodide loads, the loader is set aside; it's put back after.
 */
async function withoutAmd<T>(work: () => Promise<T>): Promise<T> {
  const w = window as unknown as { define?: unknown };
  const amd = w.define;
  if (amd === undefined) return work();
  w.define = undefined;
  try {
    return await work();
  } finally {
    if (w.define === undefined) w.define = amd;
  }
}

function getMainPyodide(): Promise<Pyodide> {
  if (!mainPyodide) {
    mainPyodide = withoutAmd(async () => {
      await loadScriptOnce(PYODIDE_JS);
      const load = (window as unknown as { loadPyodide: (o: { indexURL: string }) => Promise<Pyodide> }).loadPyodide;
      return load({ indexURL: PYODIDE_INDEX });
    });
    mainPyodide.catch(() => (mainPyodide = null));
  }
  return mainPyodide;
}

const PROJECT_ROOT = '/home/pyodide/project';
const relPath = (p: string) => String(p || '').replace(/^\/+/, '');

/** The project, written afresh into Pyodide's file system (as the worker does). */
function syncProjectFiles(py: Pyodide, files: PyFile[]) {
  const rmrf = (path: string) => {
    try {
      const st = py.FS.lstat(path);
      if (py.FS.isDir(st.mode)) {
        py.FS.readdir(path)
          .filter((n) => n !== '.' && n !== '..')
          .forEach((n) => rmrf(`${path}/${n}`));
        py.FS.rmdir(path);
      } else py.FS.unlink(path);
    } catch {
      /* not there */
    }
  };
  rmrf(PROJECT_ROOT);
  try {
    py.FS.mkdirTree(PROJECT_ROOT);
  } catch {
    /* there already */
  }
  for (const f of files) {
    const rel = relPath(f.path);
    if (!rel) continue;
    const full = `${PROJECT_ROOT}/${rel}`;
    try {
      py.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    } catch {
      /* there already */
    }
    try {
      py.FS.writeFile(full, String(f.content ?? ''));
    } catch {
      /* skipped */
    }
  }
}

async function runPrompt(code: string, cb: RunCallbacks, files: PyFile[]): Promise<InteractiveHandle> {
  let stopped = false;
  let cancelled = false;
  try {
    const py = await getMainPyodide();
    cb.onReady?.('prompt');
    py.setStdout({ batched: (s) => cb.onStdout(s) });
    py.setStderr({ batched: (s) => cb.onStderr(s) });
    syncProjectFiles(py, files);
    // null (Stop, or Cancel in the prompt box): Python raises KeyboardInterrupt, as Ctrl+C would.
    py.globals.set('__js_prompt_input', (prompt: string) => {
      if (stopped) return null;
      const v = window.prompt(prompt && prompt.trim() ? prompt : 'Program input:');
      if (v === null) {
        cancelled = true;
        return null;
      }
      cb.onStdout(`${prompt || ''}${v}`);
      return v;
    });
    await py.runPythonAsync(
      [
        'import os, sys, builtins',
        `os.chdir('${PROJECT_ROOT}')`,
        `if '${PROJECT_ROOT}' not in sys.path: sys.path.insert(0, '${PROJECT_ROOT}')`,
        "def __pi(prompt=''):",
        '    res = __js_prompt_input(prompt)',
        '    if res is None:',
        '        raise KeyboardInterrupt',
        '    return res',
        'builtins.input = __pi',
      ].join('\n'),
    );
    py.runPythonAsync(code)
      .then(() => {
        if (!stopped) cb.onDone();
      })
      .catch((e: unknown) => {
        const m = String((e as Error)?.message ?? e);
        cb.onDone((stopped || cancelled) && /KeyboardInterrupt/.test(m) ? 'Execution stopped.' : m);
      });
  } catch (e) {
    cb.onDone(`Python couldn’t start: ${(e as Error)?.message ?? e}`);
  }
  return {
    mode: 'prompt',
    provideInput: () => undefined,
    stop: () => {
      stopped = true;
    },
  };
}

/** Runs `code` (the entry file) with the project's files beside it, by whichever engine the page allows. */
export async function runInteractivePython(code: string, cb: RunCallbacks, files: PyFile[] = []): Promise<InteractiveHandle> {
  if (isInteractiveTerminalSupported()) {
    try {
      return runWorker(code, cb, files);
    } catch {
      /* the worker couldn't start: the prompt engine */
    }
  }
  return runPrompt(code, cb, files);
}

/**
 * A Python traceback as the student needs it: Pyodide's own frames taken out, and their program called main.py (or its
 * file) rather than <exec>.
 */
export function tidyTraceback(tb: string, file = 'main.py'): string {
  const lines = tb.replace(/\s+$/, '').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s+File "\/lib\/python/.test(l)) {
      while (i + 1 < lines.length && /^\s{4,}\S/.test(lines[i + 1]!) && !/^\s+File "/.test(lines[i + 1]!)) i++;
      continue;
    }
    out.push(l.replace(/File "<exec>"/g, `File "${file}"`));
  }
  return out.join('\n');
}
