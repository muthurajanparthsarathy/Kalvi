'use client';

/**
 * The live console, as SmartCliff LMS's (RunTerminal, live): a program's output as it prints, and what the student types
 * — right where the output stopped, with a block cursor — going to it while it runs (lib/live.ts). As in VS Code's
 * terminal: Enter sends the line, ↑ / ↓ walk through earlier inputs, Ctrl+C stops the program, Ctrl+L clears the screen;
 * clicking the console puts the cursor back in it (unless output is being selected to copy).
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Program } from '@/lib/coderun';
import { startLive, startPython, startTry, type LiveEvent, type LiveRun } from '@/lib/live';

type Kind = 'out' | 'err' | 'in' | 'sys';
type Seg = { kind: Kind; text: string };
const COLOR: Record<Kind, string> = { out: '#172033', err: '#B42318', in: '#175CD3', sys: '#667085' };

/**
 * A live run's state: what's on the console, whether it's running, and Run / type / Stop / Clear. Python runs in the
 * browser, as LMS 10-5-2026 runs it (lib/pyodide.ts) — it needs no runner; any other language on the server's runner.
 */
/** `activityId` and `questionId` empty: Try it yourself — a snippet run in `language` with no exercise behind it. */
export function useLive(activityId: string, questionId: string, language?: string) {
  const [segs, setSegs] = useState<Seg[]>([]);
  const [running, setRunning] = useState(false);
  const run = useRef<LiveRun | null>(null);
  const last = useRef('\n');
  const add = useCallback((kind: Kind, text: string) => {
    if (!text) return;
    last.current = text[text.length - 1]!;
    setSegs((s) => {
      const end = s[s.length - 1];
      return end && end.kind === kind ? [...s.slice(0, -1), { kind, text: end.text + text }] : [...s, { kind, text }];
    });
  }, []);
  /** A line of its own, after whatever's on the console. */
  const say = useCallback((kind: Kind, text: string) => add(kind, `${last.current === '\n' ? '' : '\n'}${text}\n`), [add]);
  const start = (program: Program, label: string) => {
    if (running) return;
    run.current?.abort();
    last.current = '\n';
    setSegs([]);
    say('sys', `$ Run ${label}`);
    setRunning(true);
    const on = (e: LiveEvent) => {
      if (e.type === 'stage' && e.stage === 'compile') say('sys', 'Compiling…');
      else if (e.type === 'stage' && e.stage === 'load') say('sys', 'Starting Python…');
      else if (e.type === 'out') add(e.stream === 'stderr' ? 'err' : 'out', e.data);
      else if (e.type === 'error') say('err', e.message);
      else if (e.type === 'exit') {
        if (e.stage === 'compile') say('sys', 'Compilation failed.');
        else if (e.stopped) say('sys', 'Stopped.');
        else if (e.signal === 'SIGKILL') say('sys', `Time limit reached — stopped after ${Math.round(e.limit / 1000)} seconds.`);
        else say('sys', `Process exited with code ${e.code ?? 0}`);
      }
    };
    const r = language === 'python' ? startPython(program, on) : !activityId && language ? startTry(language, program, on) : startLive(activityId, questionId, program, on);
    run.current = r;
    void r.done.finally(() => {
      if (run.current === r) setRunning(false);
    });
  };
  const send = (line: string) => {
    add('in', `${line}\n`);
    void run.current?.send(`${line}\n`).catch((e: unknown) => say('err', (e as Error).message));
  };
  const stop = () => void run.current?.stop();
  const clear = () => {
    last.current = '\n';
    setSegs([]);
  };
  // Leaving stops the program.
  useEffect(() => () => run.current?.abort(), []);
  return { segs, running, start, send, stop, clear };
}

export function LiveConsole({ segs, running, onSend, onStop, onClear }: { segs: Seg[]; running: boolean; onSend: (line: string) => void; onStop: () => void; onClear: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const history = useRef<string[]>([]);
  const pos = useRef(-1);
  // New output: the console follows it down.
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [segs, typed]);
  // A run starting: the cursor goes to the console.
  useEffect(() => {
    if (running) input.current?.focus();
  }, [running]);
  const put = (v: string) => {
    setTyped(v);
    setCaret(v.length);
    requestAnimationFrame(() => input.current?.setSelectionRange(v.length, v.length));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!running) return;
      onSend(typed);
      const h = history.current;
      if (typed.trim() && h[h.length - 1] !== typed) h.push(typed);
      pos.current = -1;
      put('');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
      e.preventDefault();
      put('');
      onStop();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      onClear();
      return;
    }
    const h = history.current;
    if (e.key === 'ArrowUp' && h.length) {
      e.preventDefault();
      pos.current = pos.current === -1 ? h.length - 1 : Math.max(0, pos.current - 1);
      put(h[pos.current]!);
      return;
    }
    if (e.key === 'ArrowDown' && pos.current !== -1) {
      e.preventDefault();
      const next = pos.current + 1;
      pos.current = next >= h.length ? -1 : next;
      put(next >= h.length ? '' : h[next]!);
    }
  };
  const sync = (el: HTMLInputElement) => setCaret(el.selectionStart ?? el.value.length);
  return (
    <div
      ref={box}
      role="log"
      aria-label="Console"
      onMouseUp={() => {
        if (!window.getSelection()?.toString()) input.current?.focus();
      }}
      className="h-full min-h-[150px] overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-12 leading-relaxed"
      style={{ background: '#F3F6FA', color: '#172033', cursor: running ? 'text' : 'default' }}
    >
      {!segs.length && !running ? (
        <span className="font-sans text-[#667085]">Ready — press Run. When your program asks for input, type it right here and press Enter.</span>
      ) : (
        segs.map((s, i) => (
          <span key={i} style={{ color: COLOR[s.kind] }}>
            {s.text}
          </span>
        ))
      )}
      {running && (
        <span style={{ color: COLOR.in }}>
          {typed.slice(0, caret)}
          <span className={focused ? 'live-cursor' : 'live-cursor-idle'}>{typed[caret] ?? ' '}</span>
          {typed.slice(caret + 1)}
        </span>
      )}
      {/* Takes the keys; what's typed is drawn above. */}
      <input
        ref={input}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          sync(e.target);
        }}
        onSelect={(e) => sync(e.currentTarget)}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        disabled={!running}
        aria-label="Program input"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="pointer-events-none inline-block h-0 w-0 border-0 p-0 opacity-0"
      />
      <style>{'@keyframes live-blink{0%,49%{background:#172033;color:#F3F6FA}50%,100%{background:transparent;color:inherit}}.live-cursor{animation:live-blink 1.06s step-end infinite}.live-cursor-idle{outline:1px solid #94A3B8;outline-offset:-1px}'}</style>
    </div>
  );
}
