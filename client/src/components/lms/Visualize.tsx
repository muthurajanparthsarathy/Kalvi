'use client';

/**
 * Visualize — a Python program stepped through line by line, as LMS 10-5-2026's editor does it (PythonTutor-style): the
 * program, instrumented with sys.settrace (lib/pythonTracer.ts), runs on the in-browser Python (lib/pyodide.ts) — no
 * server — and each step it reports (the line, the frames and their variables, the objects, what's printed) arrives as it
 * runs, so the student can step while it's still going. When the program reaches input(), the visualizer asks for the
 * value (TraceVisualizer's input box) and carries on. The window: TraceVisualizer.tsx, as LMS has it.
 * One thing LMS does differently: a program that can't start (a syntax error) is said so in the window, not a toast.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui';
import type { Program } from '@/lib/coderun';
import { buildTracedPython, parseStreamLine, type TraceStep } from '@/lib/pythonTracer';
import TraceVisualizer from './TraceVisualizer';

type Handle = { provideInput: (t: string) => void; stop: () => void };

export function useVisualizer() {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [running, setRunning] = useState(false);
  const [complete, setComplete] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [inputs, setInputs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const buf = useRef('');
  const count = useRef(0);
  const gen = useRef(0);
  const handle = useRef<Handle | null>(null);

  // The trace's lines, out of what the program prints, as they come (the last may come without its newline).
  const ingest = useCallback((t: string) => {
    let b = buf.current + t;
    const fresh: TraceStep[] = [];
    const take = (line: string) => {
      const r = parseStreamLine(line);
      if (r?.kind === 'step') fresh.push(r.step);
      else if (r?.kind === 'end') setTruncated(r.truncated);
      return !!r;
    };
    let nl: number;
    while ((nl = b.indexOf('\n')) !== -1) {
      take(b.slice(0, nl));
      b = b.slice(nl + 1);
    }
    if (b && take(b)) b = '';
    buf.current = b;
    if (fresh.length) {
      count.current += fresh.length;
      setSteps((s) => [...s, ...fresh]);
    }
  }, []);

  const close = useCallback(() => {
    gen.current += 1;
    handle.current?.stop();
    handle.current = null;
    setOpen(false);
    setRunning(false);
    setAwaiting(false);
  }, []);

  const start = useCallback(
    async (program: Program) => {
      const files = 'code' in program ? [{ path: 'main.py', content: program.code }] : program.files.map((f) => ({ path: f.name, content: f.content }));
      const entry = 'code' in program ? 'main.py' : program.main;
      const code = files.find((f) => f.path === entry)?.content ?? '';
      handle.current?.stop();
      const my = ++gen.current;
      buf.current = '';
      count.current = 0;
      setSource(code);
      setSteps([]);
      setInputs([]);
      setComplete(false);
      setTruncated(false);
      setAwaiting(false);
      setPrompt('');
      setError(null);
      setRunning(true);
      setOpen(true);
      try {
        const { runInteractivePython, tidyTraceback } = await import('@/lib/pyodide');
        const traced = buildTracedPython(code);
        // The entry file runs instrumented; every other file as it is, so imports work.
        const project = files.map((f) => (f.path === entry ? { ...f, content: traced } : f));
        const h = await runInteractivePython(
          traced,
          {
            onStdout: (t) => gen.current === my && ingest(`${t}\n`),
            onStderr: () => undefined,
            onInputRequest: (p) => {
              if (gen.current !== my) return;
              setPrompt(p);
              setAwaiting(true);
            },
            onDone: (err) => {
              if (gen.current !== my) return;
              setRunning(false);
              setComplete(true);
              setAwaiting(false);
              handle.current = null;
              if (err && err !== 'Execution stopped.' && !count.current) setError(tidyTraceback(err, entry));
            },
          },
          project,
        );
        if (gen.current !== my) return h.stop();
        handle.current = h;
      } catch (e) {
        if (gen.current !== my) return;
        setRunning(false);
        setError((e as Error)?.message ?? 'Python couldn’t start.');
      }
    },
    [ingest],
  );

  const submitInput = useCallback((text: string) => {
    setInputs((s) => [...s, text]);
    setAwaiting(false);
    setPrompt('');
    handle.current?.provideInput(text);
  }, []);

  // Leaving stops it.
  useEffect(() => () => handle.current?.stop(), []);

  return { open, source, steps, running, complete, truncated, awaiting, prompt, inputs, error, start, close, submitInput };
}

/** The visualizer's window, over the page (LMS's: a large panel on a dimmed, blurred page; a click outside closes it). */
export function VisualizerWindow({ v }: { v: ReturnType<typeof useVisualizer> }) {
  useEffect(() => {
    if (!v.open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && v.close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [v]);
  if (!v.open) return null;
  return (
    <div onClick={(e) => e.target === e.currentTarget && v.close()} className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(15,23,42,0.55)] p-4 backdrop-blur-[3px]">
      <div role="dialog" aria-modal="true" aria-label="Python Execution Visualizer" className="flex flex-col overflow-hidden rounded-12 bg-white shadow-[0_24px_60px_rgba(0,0,0,0.3)]" style={{ width: 'min(1280px, 97vw)', height: 'min(860px, 94dvh)' }}>
        {v.error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-14 font-semibold text-ink">The visualization couldn’t be built</p>
            <pre className="max-h-[50vh] max-w-full overflow-auto whitespace-pre-wrap rounded-8 border border-line bg-[#FEF3F2] px-3 py-2 text-left font-mono text-12 text-[#B42318]">{v.error}</pre>
            <button type="button" onClick={v.close} className="text-12 text-ink-3 underline hover:text-ink">
              Close
            </button>
          </div>
        ) : !v.steps.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <Spinner size={26} />
            <p className="text-13 text-ink-2">{v.complete ? 'Nothing ran — write some code, then Visualize.' : 'Starting Python… (the first run downloads it)'}</p>
            {v.awaiting && <p className="text-12 text-ink-3">Your program is asking for input before its first step.</p>}
            <button type="button" onClick={v.close} className="text-12 text-ink-4 underline hover:text-ink-2">
              {v.complete ? 'Close' : 'Cancel'}
            </button>
          </div>
        ) : (
          <TraceVisualizer
            source={v.source}
            steps={v.steps}
            complete={v.complete}
            building={v.running}
            truncated={v.truncated}
            awaitingInput={v.awaiting}
            inputPrompt={v.prompt}
            inputs={v.inputs}
            onSubmitInput={v.submitInput}
            onClose={v.close}
          />
        )}
      </div>
    </div>
  );
}
