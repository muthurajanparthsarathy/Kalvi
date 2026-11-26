'use client';

/**
 * Program (code) questions, as SmartCliff LMS has them.
 *   Students: the problem (its description, Examples — every test case that isn't hidden — Constraints and Hints) beside
 *     the editor (Monaco — Monaco.tsx). What runs depends on how it's marked, as in SmartCliff LMS: marked from its test
 *     cases → Run tests (Show test cases: the cases that aren't hidden, then each case's ✓ / ✗); marked by the teacher → Run Code
 *     (the terminal: an input, and what the program printed). Programs run on the server (lib/coderun.ts).
 *     Which editor: a final test's program is one file; an assignment's, a practice's or a mock test's is a project
 *     (Project.tsx — files and folders, as SmartCliff LMS's multi-file editor), started from the starter code in its
 *     entry file. A web page (HTML / CSS / JS) is a project with a live preview beside it, marked by the teacher.
 *   Teachers: the language, starter code, solution and test cases — a web page's starter and solution in HTML, CSS and
 *     JS tabs — and the solution run against the test cases (Run Test Cases) or an input (Custom Input).
 *   A hand-in: its code (a project's files; a web page's preview), and the tests it passed (run on the server).
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Field, Input, Select, Spinner, Textarea } from '@/components/ui';
import { checkProgram, fileOf, LANGUAGES, runProgram, runTests, type CaseResult, type Language, type Program, type RunReply, type TestsReply } from '@/lib/coderun';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { emptyContract as makeContract, FN_TYPE_LABEL, FN_TYPES, fnNameError, signatureOf, starterFor, type FnContract, type FnParam, type FnType } from '@/lib/codefn';
import type { CodeConfig } from '@/lib/lms';
import { LiveConsole, useLive } from './LiveConsole';
import { useVisualizer, VisualizerWindow } from './Visualize';
import { MonacoBox } from './Monaco';
import { projectFrom, ProjectEditor, projectText, type ProjectValue } from './Project';

const MONO = 'font-mono text-13 leading-[1.55]';
export type Marking = 'MANUAL' | 'TESTS';

/** "3 of 4 tests passed" pill. */
export function TestsPill({ passed, total }: { passed: number; total: number }) {
  const all = total > 0 && passed === total;
  return (
    <span className={cx('num inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-12 font-medium', all ? 'bg-accent-row text-accent-ink' : passed ? 'bg-warn-wash text-warn-text' : 'bg-danger-wash text-danger')}>
      <Icon name={all ? 'check' : 'warn'} size={12} />
      {passed} of {total} test{total === 1 ? '' : 's'} passed
    </span>
  );
}

// ───────────── Web pages ─────────────

/** A web page's starting files when the teacher gave none: a page, its styles and its script. */
export const WEB_START: ProjectValue = {
  files: [
    { name: 'index.html', content: '<!DOCTYPE html>\n<html>\n  <head>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1>Hello</h1>\n    <script src="script.js"></script>\n  </body>\n</html>\n' },
    { name: 'styles.css', content: 'body {\n  font-family: sans-serif;\n}\n' },
    { name: 'script.js', content: '' },
  ],
  main: 'index.html',
};

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
/** A path from a file's folder: ./x, ../x and x. */
function resolve(from: string, href: string) {
  const parts = from ? from.split('/') : [];
  for (const p of href.replace(/^\.\//, '').split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}
const scriptSafe = (js: string) => js.replace(/<\/script/gi, '<\\/script');

/**
 * A web page as its preview shows it: the entry HTML file with the CSS and JS files it links put in place — and, as in
 * SmartCliff LMS, the CSS and JS files in its folder that it doesn't link added too (styles in the head, scripts at the end).
 */
export function pageOf(p: ProjectValue) {
  const page = p.files.find((f) => f.name === p.main && /\.html?$/i.test(f.name)) ?? p.files.find((f) => /\.html?$/i.test(f.name));
  if (!page) return '<p style="font-family:sans-serif;color:#888">Add an HTML file to see the page.</p>';
  const dir = dirOf(page.name);
  const used = new Set<string>();
  const find = (href: string) => {
    if (/^(https?:)?\/\//i.test(href)) return null;
    const f = p.files.find((x) => x.name === resolve(dir, href));
    if (f) used.add(f.name);
    return f ?? null;
  };
  let html = page.content
    .replace(/<link\b[^>]*?href=["']([^"']+\.css)["'][^>]*>/gi, (m, href: string) => {
      const f = find(href);
      return f ? `<style>\n${f.content}\n</style>` : m;
    })
    .replace(/<script\b([^>]*?)\ssrc=["']([^"']+\.js)["']([^>]*)>\s*<\/script>/gi, (m, a: string, src: string, b: string) => {
      const f = find(src);
      return f ? `<script${a}${b}>\n${scriptSafe(f.content)}\n</script>` : m;
    });
  const near = p.files.filter((f) => dirOf(f.name) === dir && !used.has(f.name));
  const css = near.filter((f) => /\.css$/i.test(f.name)).map((f) => `<style>\n${f.content}\n</style>`).join('\n');
  const js = near.filter((f) => /\.js$/i.test(f.name) && f.content.trim()).map((f) => `<script>\n${scriptSafe(f.content)}\n</script>`).join('\n');
  if (css) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${css}\n</head>`) : `${css}\n${html}`;
  if (js) html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${js}\n</body>`) : `${html}\n${js}`;
  return html;
}

/**
 * The page, in a sandbox with no origin of its own: its scripts run, but can't reach this app, its sign-in or its
 * storage (SmartCliff LMS's preview could — not here).
 */
export function WebPreview({ doc, height = '100%', label }: { doc: string; height?: number | string; label: string }) {
  return <iframe title={label} sandbox="allow-scripts allow-forms allow-modals" srcDoc={doc} className="h-full w-full border-0 bg-white" style={{ height }} />;
}
/** Opens the page in a window of its own — still in its sandbox. */
function openPage(doc: string, title: string) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.title = title;
  const frame = w.document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
  frame.srcdoc = doc;
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff';
  w.document.body.style.margin = '0';
  w.document.body.appendChild(frame);
}

function useSettled<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The preview pane: Refresh Preview, Open in New Window, Toggle Fullscreen — rebuilt half a second after a change. */
function PreviewPane({ value, title, refresh }: { value: ProjectValue; title: string; refresh: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [nonce, setNonce] = useState(0);
  const doc = useSettled(pageOf(value), 500);
  const btn = (label: string, icon: 'history' | 'external' | 'expand', onClick: () => void) => (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="flex h-7 w-7 items-center justify-center rounded-6 text-ink-3 hover:bg-shell hover:text-ink">
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <div ref={box} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-10 border border-card bg-white">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line-soft px-3">
        <span className="mr-auto text-12 font-semibold text-ink">Preview</span>
        {btn('Refresh Preview', 'history', () => setNonce((n) => n + 1))}
        {btn('Open in New Window', 'external', () => openPage(pageOf(value), title))}
        {btn('Toggle Fullscreen', 'expand', () => void (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => null))}
      </div>
      <div className="min-h-0 flex-1">
        <WebPreview key={`${nonce}-${refresh}`} doc={doc} label={`Preview of ${title}`} />
      </div>
    </div>
  );
}

// ───────────── A student's program ─────────────

function Block({ title, text, tone, dark = false }: { title: string; text: string; tone?: 'danger'; dark?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className={cx('text-115', dark ? 'text-[#9DA3AE]' : 'text-ink-4')}>{title}</span>
      <pre className={cx('max-h-40 overflow-auto whitespace-pre-wrap rounded-6 px-2 py-1.5 text-12 leading-snug', dark ? 'bg-[#15171C] text-[#E6E8EC]' : 'border border-line bg-subtle text-ink', tone === 'danger' && (dark ? 'text-[#FF8A80]' : 'text-danger'))}>{text || <span className="opacity-50">(empty)</span>}</pre>
    </div>
  );
}

/** The problem, as SmartCliff LMS's description panel: the statement, Examples (every test case that isn't hidden), Constraints, Hints. */
function Problem({ config, statement }: { config: CodeConfig; statement?: ReactNode }) {
  const examples = config.tests.filter((t) => !t.hidden);
  const hints = config.hints ?? [];
  return (
    <div className="flex flex-col gap-4">
      {config.title && <h2 className="text-[17px] font-semibold leading-snug text-ink">{config.title}</h2>}
      {statement}
      {config.link && (
        <a href={config.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-start text-13 font-medium text-link hover:underline">
          Open in new tab ↗
        </a>
      )}
      {examples.map((t, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <span className="text-13 font-semibold text-ink">Example {i + 1}</span>
          <div className="flex flex-col gap-1 border-l-2 border-[#E2E5EA] pl-3 font-mono text-12 leading-relaxed">
            <div className="flex gap-2">
              <span className="shrink-0 font-sans font-semibold text-ink-2">Input:</span>
              <pre className="min-w-0 whitespace-pre-wrap text-ink-2">{t.input || <span className="text-ink-4">(empty)</span>}</pre>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 font-sans font-semibold text-ink-2">Output:</span>
              <pre className="min-w-0 whitespace-pre-wrap text-ink-2">{t.output || <span className="text-ink-4">(empty)</span>}</pre>
            </div>
          </div>
        </div>
      ))}
      {(config.constraints ?? []).length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-13 font-semibold text-ink">Constraints</span>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-13 text-ink-2 marker:text-ink-4">
            {config.constraints!.map((c, i) => (
              <li key={i}>
                <code className="rounded-[4px] bg-[#F2F3F5] px-1.5 py-0.5 font-mono text-12 text-ink">{c}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hints.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-13 font-semibold text-ink">Hints</span>
          <ul className="flex flex-col gap-1 text-13 text-ink-2">
            {hints.map((h, i) => (
              <li key={i}>💡 {h.text}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The confetti round a passed tick: each triangle's angle, how far it flies (px), its spin and colour. */
const CONFETTI: Array<{ a: number; r: number; spin: number; c: string }> = [
  { a: 0, r: 17, spin: 200, c: '#F59E0B' },
  { a: 45, r: 15, spin: -160, c: '#EC4899' },
  { a: 90, r: 18, spin: 240, c: '#3B82F6' },
  { a: 135, r: 14, spin: -220, c: '#8B5CF6' },
  { a: 180, r: 17, spin: 180, c: '#10B981' },
  { a: 225, r: 15, spin: -200, c: '#F43F5E' },
  { a: 270, r: 18, spin: 260, c: '#06B6D4' },
  { a: 315, r: 14, spin: -180, c: '#EAB308' },
];
/** The sparkles that twinkle round it: where, how big, their colour, and when each starts (ms). */
const SPARKLES: Array<{ pos: CSSProperties; size: number; c: string; s: number }> = [
  { pos: { top: -8, right: -9 }, size: 9, c: '#F5B13D', s: 0 },
  { pos: { bottom: -7, left: -9 }, size: 7, c: '#60A5FA', s: 220 },
  { pos: { top: -9, left: -5 }, size: 6, c: '#F472B6', s: 440 },
];

/**
 * Passed or failed: a green tick or a red cross (its word for screen readers and on hover). `celebrate`: a passed one
 * pops in with a burst of confetti and twinkling sparkles round it (globals.css .pass-fx), `delay` ms after the results
 * arrive — so each case in the table has its own moment.
 */
function Mark({ ok, celebrate = false, delay = 0 }: { ok: boolean; celebrate?: boolean; delay?: number }) {
  const tick = (
    <span role="img" aria-label={ok ? 'Passed' : 'Failed'} title={ok ? 'Passed' : 'Failed'} className={cx('inline-flex h-5 w-5 items-center justify-center rounded-full text-white', ok ? 'bg-[#12A765]' : 'bg-danger', ok && celebrate && 'pass-tick')}>
      <Icon name={ok ? 'check' : 'x'} size={12} strokeWidth={3} />
    </span>
  );
  if (!ok || !celebrate) return tick;
  return (
    <span className="pass-fx" style={{ '--d': `${delay}ms` } as CSSProperties}>
      {tick}
      {CONFETTI.map((b) => (
        <span key={b.a} aria-hidden="true" className="pass-bit" style={{ '--a': `${b.a}deg`, '--r': `${b.r}px`, '--spin': `${b.spin}deg`, background: b.c } as CSSProperties} />
      ))}
      {SPARKLES.map((s) => (
        <span key={s.s} aria-hidden="true" className="pass-star" style={{ ...s.pos, width: s.size, height: s.size, background: s.c, '--s': `${s.s}ms` } as CSSProperties} />
      ))}
    </span>
  );
}

/** Show test cases, before a run: the problem's test cases that aren't hidden — what goes in, and what must come out. */
function Cases({ tests }: { tests: CodeConfig['tests'] }) {
  const shown = tests.filter((t) => !t.hidden);
  const hidden = tests.length - shown.length;
  if (!shown.length) return <p className="text-ink-3">{hidden ? 'This problem’s test cases are hidden.' : 'This problem has no test cases.'}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-8 border border-line">
        <table className="w-full min-w-[420px] text-12">
          <thead>
            <tr className="border-b border-line text-left text-ink-3">
              {['Test case', 'Input', 'Expected output'].map((h) => (
                <th key={h} className="px-2.5 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((t, i) => (
              <tr key={i} className="border-b border-line align-top last:border-0">
                <td className="whitespace-nowrap px-2.5 py-1.5 font-medium text-ink">Case {i + 1}</td>
                <td className="px-2.5 py-1.5">
                  <pre className="whitespace-pre-wrap font-mono text-ink">{t.input || <span className="text-ink-4">(empty)</span>}</pre>
                </td>
                <td className="px-2.5 py-1.5">
                  <pre className="whitespace-pre-wrap font-mono text-ink">{t.output || <span className="text-ink-4">(empty)</span>}</pre>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && <span className="text-ink-4">+ {hidden} hidden</span>}
    </div>
  );
}

/**
 * Test results, as LMS 10-5-2026's multi-file editor shows them: the cases in three columns, Test case · Status ·
 * Actions — the main thing, as wide as what's in it — and beside it (below it, when there's no room) how it went: passed
 * or not, then Passed / Failed / Total and its runtime. View details opens a case under its row: its input, the expected
 * output, your output (an error, its time); a hidden case keeps its input and output hidden.
 */
function Results({ reply }: { reply: TestsReply }) {
  const [open, setOpen] = useState<number | null>(null);
  const failed = reply.total - reply.passed;
  const runtime = reply.cases.reduce((n, c) => n + c.ms, 0);
  const compile = reply.cases.find((c) => c.error?.startsWith('It didn’t compile'))?.error ?? null;
  const summary: Array<[string, string]> = [
    ['Passed', String(reply.passed)],
    ['Failed', String(failed)],
    ['Total', String(reply.total)],
    ['Runtime', `${runtime} ms`],
  ];
  return (
    <div className="flex flex-col gap-2">
      {compile && <Block title="Compile error" text={compile.replace(/^It didn’t compile:\n?/, '')} tone="danger" />}
      <div className="flex flex-wrap items-start gap-3">
      {/* As wide as what's in it, not the panel's width (wider than the panel: it scrolls sideways). */}
      <div className="w-fit max-w-full overflow-x-auto rounded-10 border border-line">
        <table className="text-13" aria-label="Test case results">
          <thead>
            <tr className="bg-subtle text-left text-12 text-ink-3">
              <th scope="col" className="whitespace-nowrap border-b border-line px-3.5 py-2.5 font-semibold">
                Test case
              </th>
              <th scope="col" className="whitespace-nowrap border-b border-line px-3.5 py-2.5 font-semibold">
                Status
              </th>
              <th scope="col" className="whitespace-nowrap border-b border-line px-3.5 py-2.5 font-semibold">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {reply.cases.map((x, i) => {
              const isOpen = open === i;
              const label = `${x.hidden ? 'Hidden case' : 'Case'} ${i + 1}`;
              const tint = isOpen ? (x.ok ? 'bg-[#F6FEF9]' : 'bg-[#FFFBFA]') : undefined;
              return (
                <Fragment key={i}>
                  <tr className={cx(i > 0 && 'border-t border-line', tint)}>
                    <th scope="row" className="whitespace-nowrap px-3.5 py-2.5 text-left font-semibold text-ink">
                      {label}
                    </th>
                    <td className="px-3.5 py-2.5">
                      <Mark ok={x.ok} celebrate delay={i * 160} />
                    </td>
                    <td className="px-3.5 py-2">
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? null : i)}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'View'} details of ${label}`}
                        className={cx('inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-7 border px-2.5 text-12 font-semibold transition-colors', isOpen ? 'border-control-hover bg-shell text-ink hover:bg-navhover' : 'border-control bg-white text-ink-2 hover:bg-hover hover:text-ink')}
                      >
                        <Icon name={isOpen ? 'chevUp' : 'eye'} size={13} />
                        {isOpen ? 'Hide details' : 'View details'}
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className={tint}>
                      <td colSpan={3} className="px-3.5 pb-3.5 pt-0.5">
                        <div className="flex flex-col gap-2.5">
                          {x.hidden ? (
                            <p className="text-12 leading-relaxed text-ink-3">This is a hidden case. Its input and expected output stay hidden.</p>
                          ) : (
                            <>
                              <CaseRow label="Input" value={x.input ?? ''} />
                              <CaseRow label="Expected output" value={x.expected ?? ''} />
                              <CaseRow label="Your output" value={x.got ?? ''} tone={x.ok ? 'ok' : 'bad'} />
                            </>
                          )}
                          {x.error && <CaseRow label="Error" value={x.error} tone="bad" />}
                          <span className="num text-12 text-ink-3">Time: {x.ms} ms</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {/* How it went, beside the cases: passed or not, then the counts and its runtime. */}
      <section aria-label="How it went" className={cx('flex w-[230px] max-w-full shrink-0 flex-col gap-2.5 rounded-10 border px-4 py-3', failed ? 'border-[#FBD3CE] bg-[#FEF6F5]' : 'border-[#BBF7D0] bg-[#F5FEF9]')}>
        <span className={cx('flex items-center gap-1.5 text-15 font-semibold', failed ? 'text-danger' : 'text-[#046C4E]')}>
          <Icon name={failed ? 'x' : 'check'} size={15} strokeWidth={3} className="shrink-0" />
          {failed ? `${failed} of ${reply.total} tests failed` : `All ${reply.total} tests passed`}
        </span>
        <dl className="num grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-13">
          {summary.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-ink-3">{k}</dt>
              <dd className="font-semibold text-ink">{v}</dd>
            </Fragment>
          ))}
        </dl>
      </section>
      </div>
    </div>
  );
}

/** One part of a case's details: its label, then the text as it is (empty: said so); green or red for your output. */
function CaseRow({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-115 font-semibold uppercase tracking-[.04em] text-ink-3">{label}</span>
      <pre
        className={cx(
          'max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-7 border px-2.5 py-2 font-mono text-[12.5px] text-ink',
          tone === 'ok' ? 'border-[#BBF7D0] bg-[#F5FEF9]' : tone === 'bad' ? 'border-[#FBD3CE] bg-[#FEF6F5]' : 'border-line bg-subtle',
        )}
      >
        {value === '' ? <span className="text-ink-4">(empty)</span> : value}
      </pre>
    </div>
  );
}

/** Run Code's terminal: the input piped to the program, and what it printed. */
function Terminal({ stdin, onStdin, out, busy }: { stdin: string; onStdin: (v: string) => void; out: RunReply | null; busy: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
      <label className="flex flex-col gap-1">
        <span className="text-115 text-ink-3">Test case input (stdin)</span>
        <textarea value={stdin} onChange={(e) => onStdin(e.target.value)} spellCheck={false} rows={5} placeholder="Paste the input for this run — it is piped straight to your program." className={cx(MONO, 'resize-y rounded-6 border border-control bg-white px-2 py-1.5 text-12 text-ink outline-none placeholder:text-ink-4 focus:border-accent focus-visible:shadow-none')} />
      </label>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2 text-115 text-ink-3">
          Output
          {out && <span className="num ml-auto">{out.ms} ms</span>}
        </span>
        <pre className={cx(MONO, 'min-h-[110px] overflow-auto whitespace-pre-wrap rounded-6 border border-line bg-white px-2 py-1.5 text-12 text-ink')}>
          {busy ? (
            <span className="text-ink-3">running…</span>
          ) : out ? (
            <>
              {out.output}
              {out.stderr && !out.error && <span className="text-[#B45309]">{out.stderr}</span>}
              {out.error && (
                <span className="text-danger">
                  {out.output ? '\n' : ''}
                  {out.error}
                </span>
              )}
            </>
          ) : (
            <span className="text-ink-3">Ready — run your code to see output.</span>
          )}
        </pre>
      </div>
    </div>
  );
}

/** Drag to resize: a size in px, changed by dragging a grip (`axis` x: widths, y: heights; `invert`: dragging up grows it). */
function useDragSize(start: number, min: number, max: () => number, axis: 'x' | 'y', invert = false) {
  const [size, setSize] = useState(start);
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = axis === 'x' ? e.clientX : e.clientY;
    const begin = size;
    const move = (ev: PointerEvent) => {
      const d = (axis === 'x' ? ev.clientX : ev.clientY) - from;
      setSize(Math.round(Math.min(Math.max(min, begin + (invert ? -d : d)), Math.max(min, max()))));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return { size, onPointerDown };
}

/** The grip between two panes, as SmartCliff LMS's: a thin strip with a small handle in its middle. */
function Grip({ axis, label, onPointerDown, dark = false }: { axis: 'x' | 'y'; label: string; onPointerDown: (e: React.PointerEvent) => void; dark?: boolean }) {
  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={label}
      onPointerDown={onPointerDown}
      className={cx(
        'group flex shrink-0 touch-none items-center justify-center max-[900px]:hidden',
        axis === 'x' ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize',
        dark ? 'bg-[#15171C] hover:bg-[#2A2D35]' : 'bg-transparent',
      )}
    >
      <span className={cx('rounded-full transition-colors', axis === 'x' ? 'h-8 w-[3px]' : 'h-[3px] w-8', dark ? 'bg-[#3C3F47] group-hover:bg-[#4FA3FF]' : 'bg-[#D3D7DD] group-hover:bg-accent')} />
    </div>
  );
}

/**
 * How a program's workspace is laid out (the Layout menu on the answering window): the description on the left, on the
 * right or on top of the code; or three columns — description, code, and the console beside the code.
 */
export type WorkLayout = 'left' | 'right' | 'top' | 'columns';

/** One panel of the workspace: a rounded card with a slim header strip (as coding-test sites lay them out). */
export function Panel({ title, icon, right, children, className, style }: { title: ReactNode; icon?: IconName; right?: ReactNode; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <section className={cx('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-8 border border-[#E3E5E8] bg-white', className)} style={style}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-[#EDEEF0] bg-[#FAFAFB] pl-3 pr-1.5">
        <span className="flex min-w-0 items-center gap-1.5 text-12 font-semibold text-ink">
          {icon && <Icon name={icon} size={13} className="text-ink-3" />}
          {title}
        </span>
        {right && <span className="ml-auto flex min-w-0 items-center gap-1.5">{right}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * A program's workspace, as SmartCliff LMS's: the problem down the left (resizable; `problemOpen` false folds it away),
 * and the rest of the room for the work. It fills its parent's height.
 */
function ProblemSplit({ config, statement, problemOpen, layout = 'left', children }: { config: CodeConfig; statement?: ReactNode; problemOpen: boolean; layout?: WorkLayout; children: ReactNode }) {
  const right = layout === 'right';
  const top = layout === 'top';
  const w = useDragSize(440, 280, () => window.innerWidth * 0.6, 'x', right);
  const ht = useDragSize(240, 120, () => window.innerHeight * 0.6, 'y');
  // The description has no X of its own: the window's Layout menu (Show description) hides and shows it.
  const desc = problemOpen && (
    <Panel
      title="Description"
      icon="file"
      className="shrink-0 max-[900px]:max-h-[40%] max-[900px]:w-full!"
      style={top ? { height: ht.size } : { width: w.size }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
        <Problem config={config} statement={statement} />
      </div>
    </Panel>
  );
  const grip = problemOpen && (top ? <Grip axis="y" label="Drag to resize the description" onPointerDown={ht.onPointerDown} /> : <Grip axis="x" label="Drag to resize the description" onPointerDown={w.onPointerDown} />);
  const work = <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>;
  return (
    <div className={cx('flex h-full min-h-0 w-full bg-[#F0F1F3] p-1.5 max-[900px]:flex-col max-[900px]:gap-1.5', top && 'flex-col')}>
      {right ? (
        <>
          {work}
          {grip}
          {desc}
        </>
      ) : (
        <>
          {desc}
          {grip}
          {work}
        </>
      )}
    </div>
  );
}

/**
 * A student's program, as SmartCliff LMS lays it out: the problem beside the work — the bar with what runs it, the
 * editor (one file, or a project's Explorer and tabs) taking the height, and the output panel under it (drag its top
 * edge; the chevron folds it to its tabs). `marking`: what it's marked by — that decides the buttons (Run tests, or
 * Run Code) and the panel (Test results, or the terminal).
 */
export function ProgramPane({
  activityId,
  questionId,
  config,
  statement,
  program,
  editor,
  header,
  onResult,
  empty,
  marking,
  live,
  problemOpen = true,
  layout = 'left',
}: {
  activityId: string;
  questionId: string;
  config: CodeConfig;
  statement?: ReactNode;
  program: Program;
  editor: ReactNode;
  header: ReactNode;
  onResult: (r: { passed: number; total: number }) => void;
  empty: boolean;
  marking: Marking;
  /** The multi-file editor's: Run Code runs live in a console (typing goes to it), with Stop — and Run tests too when it's marked from them. `label`: what the console says it runs. */
  live?: { label: string };
  problemOpen?: boolean;
  layout?: WorkLayout;
}) {
  const tests = marking === 'TESTS';
  const [reply, setReply] = useState<TestsReply | null>(null);
  // Each run of the tests: the results draw afresh, so a passed case celebrates every time.
  const [runs, setRuns] = useState(0);
  const [stdin, setStdin] = useState(() => config.tests.find((t) => !t.hidden)?.input ?? '');
  const [out, setOut] = useState<RunReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const con = useLive(activityId, questionId, config.language);
  const viz = useVisualizer();
  // Show test cases: whenever the problem has some (marked from them or not) — the panel opens on it.
  const hasCases = tests || config.tests.length > 0;
  const [tab, setTab] = useState<'console' | 'tests'>(hasCases ? 'tests' : 'console');
  const [panelOpen, setPanelOpen] = useState(true);
  const work = useRef<HTMLDivElement>(null);
  const h = useDragSize(260, 120, () => (work.current?.clientHeight ?? 600) - 120, 'y', true);
  // Three columns: the console beside the code (drag its left edge), always open.
  const cols = layout === 'columns';
  const cw = useDragSize(420, 260, () => (work.current?.clientWidth ?? 900) - 320, 'x', true);
  const open = cols || panelOpen;
  const test = async () => {
    setBusy(true);
    setError(null);
    setTab('tests');
    setPanelOpen(true);
    try {
      if (!config.tests.length) throw new Error('No test cases are configured for this question.');
      const r = await runTests(activityId, questionId, program);
      setReply(r);
      setRuns((n) => n + 1);
      onResult({ passed: r.passed, total: r.total });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    setTab('console');
    setPanelOpen(true);
    try {
      setOut(await runProgram(activityId, questionId, program, stdin));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const btn = 'inline-flex h-7 items-center gap-1.5 rounded-6 px-2.5 text-12 font-semibold disabled:opacity-50';
  // The output panel's tabs: Show test cases (the problem's cases, then a run's results), and the console / terminal
  // (whenever there's a Run Code).
  const tabs: Array<{ key: 'console' | 'tests'; label: string }> = [
    ...(hasCases ? [{ key: 'tests' as const, label: 'Show test cases' }] : []),
    ...(live || !tests ? [{ key: 'console' as const, label: live ? 'Console' : 'Output' }] : []),
  ];
  const shown = tabs.some((t) => t.key === tab) ? tab : tabs[0]!.key;
  return (
    <ProblemSplit config={config} statement={statement} problemOpen={problemOpen} layout={cols ? 'left' : layout}>
      <VisualizerWindow v={viz} />
      <div ref={work} className={cx('flex min-h-0 flex-1', cols ? 'flex-row max-[900px]:flex-col' : 'flex-col')}>
        <Panel
          title={
            <>
              Code <span className="mx-1 h-3.5 w-px bg-[#E3E5E8]" aria-hidden />
              <span className="flex min-w-0 items-center gap-1.5 font-normal">{header}</span>
            </>
          }
          icon="code"
          right={<>
            {live ? (
              <button type="button" disabled={con.running || empty} title="Run your code in the Console: type input while it runs" onClick={() => (setTab('console'), setPanelOpen(true), con.start(program, live.label))} className={cx(btn, 'border border-accent bg-accent text-white hover:bg-accent-ink')}>
                <Icon name="play" size={12} /> Run Code
              </button>
            ) : (
              !tests && (
                <button type="button" disabled={busy || empty} title="Run your code against the input below" onClick={() => void run()} className={cx(btn, 'border border-accent bg-accent text-white hover:bg-accent-ink')}>
                  <Icon name="play" size={12} /> {busy ? 'Running…' : 'Run Code'}
                </button>
              )
            )}
            {live && con.running && (
              <button type="button" title="Stop the program (Ctrl+C)" onClick={con.stop} className={cx(btn, 'border border-[#FCA5A5] bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA]')}>
                <Icon name="x" size={12} /> Stop
              </button>
            )}
            {/* Visualize: step through the program (Python, in the browser — Visualize.tsx), as LMS 10-5-2026's editor. */}
            {config.language === 'python' && (
              <button type="button" disabled={viz.running || empty || con.running} title="Step through your Python code" onClick={() => void viz.start(program)} className={cx(btn, 'border border-transparent bg-[#6200EE] text-white hover:bg-[#5000C8]')}>
                {viz.running && !viz.steps.length ? <Spinner size={12} /> : <Icon name="eye" size={12} />} Visualize
              </button>
            )}
            {tests && (
              <button type="button" disabled={busy || empty} title="Run your code against the test cases (does not submit)" onClick={() => void test()} className={cx(btn, live || !tests ? 'border border-accent bg-white text-accent-ink hover:bg-accent-row' : 'border border-accent bg-accent text-white hover:bg-accent-ink')}>
                <Icon name="check" size={12} /> {busy ? 'Running tests…' : 'Run tests'}
              </button>
            )}
</>}
          className="flex-1"
        >
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0 flex">{editor}</div>
          </div>
        </Panel>
        {cols ? <Grip axis="x" label="Drag to resize the output" onPointerDown={cw.onPointerDown} /> : panelOpen ? <Grip axis="y" label="Drag to resize the output" onPointerDown={h.onPointerDown} /> : <div className="h-1.5 shrink-0" />}
        <section className="flex shrink-0 flex-col overflow-hidden rounded-8 border border-[#E3E5E8] bg-white max-[900px]:max-h-[45%] max-[900px]:w-full!" style={cols ? { width: cw.size } : panelOpen ? { height: h.size } : undefined}>
          <div className={cx('flex h-9 shrink-0 items-stretch gap-1 bg-[#FAFAFB] px-1.5', open && 'border-b border-[#EDEEF0]')}>
            <span role="tablist" aria-label="Output" className="flex items-stretch">
              {tabs.map((t) => {
                const on = open && shown === t.key;
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => (setTab(t.key), setPanelOpen(true))} className={cx('relative flex items-center gap-1.5 px-2.5 text-12', on ? 'font-semibold text-ink' : 'font-medium text-ink-3 hover:text-ink')}>
                    <Icon name={t.key === 'tests' ? 'circleCheck' : 'squareCode'} size={12} className={on ? 'text-accent' : undefined} />
                    {t.label}
                    {t.key === 'tests' && reply && <span className={cx('num rounded-full px-1.5 text-11', reply.passed === reply.total ? 'bg-[#E7F6EE] text-[#047857]' : 'bg-danger-wash text-danger')}>{reply.passed}/{reply.total}</span>}
                    <span aria-hidden className={cx('absolute inset-x-2 bottom-0 h-[2px] rounded-full', on ? 'bg-accent' : 'bg-transparent')} />
                  </button>
                );
              })}
            </span>
            <span className="ml-auto flex items-center gap-1">
              {live && open && shown === 'console' && (
                <button type="button" title="Clear (Ctrl+L)" onClick={con.clear} className="h-7 rounded-6 px-2 text-12 text-ink-3 hover:bg-shell hover:text-ink">
                  Clear
                </button>
              )}
              {!cols && <button type="button" aria-label={panelOpen ? 'Hide the output' : 'Show the output'} title={panelOpen ? 'Hide' : 'Show'} onClick={() => setPanelOpen((v) => !v)} className="flex h-7 w-7 items-center justify-center rounded-6 text-ink-3 hover:bg-shell hover:text-ink">
                <Icon name={panelOpen ? 'chevDown' : 'chevUp'} size={14} />
              </button>}
            </span>
          </div>
          {open &&
            (shown === 'console' && live ? (
              <div className="min-h-0 flex-1 bg-white">
                <LiveConsole segs={con.segs} running={con.running} onSend={con.send} onStop={con.stop} onClear={con.clear} />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto p-3 text-12 text-ink">
                {error && <p className="mb-2 rounded-6 bg-danger-wash px-2.5 py-2 text-danger">{error}</p>}
                {shown === 'console' ? (
                  <Terminal stdin={stdin} onStdin={setStdin} out={out} busy={busy} />
                ) : reply ? (
                  <Results key={runs} reply={reply} />
                ) : busy && tab === 'tests' ? (
                  <p className="text-ink-3">Running tests…</p>
                ) : (
                  <Cases tests={config.tests} />
                )}
              </div>
            ))}
        </section>
      </div>
    </ProblemSplit>
  );
}

/** The editor's header: the file's tab, Reset to the starter code. */
function FileHeader({ name, onReset }: { name: string; onReset: (() => void) | null }) {
  return (
    <>
      <span className="rounded-6 bg-shell px-2 py-0.5 font-mono text-12 font-medium text-ink">{name}</span>
      {onReset && (
        <button type="button" title="Reset to the starter code" onClick={onReset} className="text-12 text-ink-3 hover:text-ink hover:underline">
          Reset
        </button>
      )}
    </>
  );
}

type Answer = { activityId: string; questionId: string; config: CodeConfig; code: string; onCode: (v: string) => void; onResult: (r: { passed: number; total: number }) => void; index: number; statement?: ReactNode; marking: Marking; problemOpen?: boolean; layout?: WorkLayout };

/** What a program question starts from, as kept: its starter code — a web page's, its starting files (JSON). */
export const starterOf = (config: CodeConfig) => (config.language === 'web' ? (config.starter?.startsWith('{') ? config.starter : projectText(WEB_START)) : config.starter);

/** A final test's program: one file. */
export function CodeQuestion({ activityId, questionId, config, code, onCode, onResult, index, statement, marking, problemOpen, layout }: Answer) {
  const lang = config.language as Language;
  return (
    <ProgramPane
      activityId={activityId}
      questionId={questionId}
      config={config}
      statement={statement}
      problemOpen={problemOpen}
      layout={layout}
      program={{ code }}
      empty={!code.trim()}
      marking={marking}
      onResult={onResult}
      header={<FileHeader name={fileOf(lang, code)} onReset={config.starter && code !== config.starter ? () => onCode(config.starter) : null} />}
      editor={<MonacoBox label={`Your program for question ${index + 1}`} language={lang} value={code} onChange={onCode} height="100%" light className="min-w-0 flex-1 rounded-none border-0" />}
    />
  );
}

/** An assignment's, a practice's or a mock test's program: a project, started from the starter code in its entry file. */
export function ProjectQuestion({ activityId, questionId, config, code, onCode, onResult, index, statement, marking, problemOpen, layout }: Answer) {
  const lang = config.language as Language;
  const entry = fileOf(lang, config.starter);
  const value = projectFrom(code, { files: [{ name: entry, content: code.startsWith('{') ? config.starter : code }], main: entry, folders: [] });
  const ext = entry.split('.').pop();
  return (
    <ProgramPane
      activityId={activityId}
      questionId={questionId}
      config={config}
      statement={statement}
      problemOpen={problemOpen}
      layout={layout}
      program={{ files: value.files, main: value.main }}
      empty={!value.files.some((f) => f.content.trim())}
      marking={marking}
      live={{ label: `${value.main} (${LANGUAGES[lang]?.label} · live console)` }}
      onResult={onResult}
      header={
        <>
          <span className="text-12 font-medium text-ink-2">{LANGUAGES[lang]?.label}</span>
          {code !== config.starter && (
            <button type="button" title="Reset to the starter code" aria-label="Reset to the starter code" onClick={() => onCode(config.starter)} className="flex h-6 w-6 items-center justify-center rounded-6 text-ink-3 hover:bg-shell hover:text-ink">
              <Icon name="rotate" size={12} />
            </button>
          )}
        </>
      }
      editor={<ProjectEditor label={`Your project for question ${index + 1}`} value={value} onChange={(v) => onCode(projectText(v))} height="100%" newName={`filename.${ext}`} sideStart={value.files.length > 1 ? 'explorer' : null} />}
    />
  );
}

/** A web page: its files, and the page itself beside them, as SmartCliff LMS's frontend editor. Marked by the teacher. */
export function WebQuestion({ config, code, onCode, index, statement, problemOpen = true, layout }: Answer) {
  const start = projectFrom(starterOf(config), WEB_START);
  const value = projectFrom(code, start);
  const [refresh, setRefresh] = useState(0);
  return (
    <ProblemSplit config={config} statement={statement} problemOpen={problemOpen} layout={layout === 'columns' ? 'left' : layout}>
      <div className="grid min-h-0 flex-1 grid-cols-2 overflow-hidden rounded-8 border border-[#E3E5E8] bg-white max-[1100px]:grid-cols-1">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-line bg-white">
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-soft px-3">
            <span className="text-12 font-semibold text-ink">HTML / CSS / JS</span>
            {code && code !== starterOf(config) && (
              <button type="button" title="Reset to the starter code" onClick={() => onCode(starterOf(config))} className="text-12 text-ink-3 hover:text-ink hover:underline">
                Reset
              </button>
            )}
            <Button size="sm" variant="primary" icon="play" className="ml-auto" title="Run" onClick={() => setRefresh((n) => n + 1)}>
              Run
            </Button>
          </div>
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0 flex">
              <ProjectEditor label={`Your page for question ${index + 1}`} value={value} onChange={(v) => onCode(projectText(v))} height="100%" dark={false} entry="star" newName="page.html" fontSize={14} />
            </div>
          </div>
        </div>
        <div className="min-h-0 min-w-0 p-2">
          <PreviewPane value={value} title={config.title || `Question ${index + 1}`} refresh={refresh} />
        </div>
      </div>
    </ProblemSplit>
  );
}

// ───────────── A hand-in ─────────────

/** A project answer's files (JSON: { files, main }) — null: a single program. */
export function projectFiles(code: string): Array<{ name: string; content: string }> | null {
  if (!code.startsWith('{')) return null;
  try {
    const p = JSON.parse(code) as { files?: Array<{ name: string; content: string }> };
    return Array.isArray(p.files) ? p.files : null;
  } catch {
    return null;
  }
}

/** A handed-in program: its code (a project's files; a web page's preview too), and the tests it passed (run on the server). */
export function CodeView({ code, config, result }: { code: string | null | undefined; config: CodeConfig | null; result?: { passed: number; total: number } | null }) {
  const files = code ? projectFiles(code) : null;
  const web = config?.language === 'web';
  const [preview, setPreview] = useState(web);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2 text-12 text-ink-3">
        {config && <span className="rounded-full bg-shell px-2 py-0.5 font-medium text-ink-2">{LANGUAGES[config.language as Language]?.label ?? config.language}</span>}
        {result ? <TestsPill passed={result.passed} total={result.total} /> : config && !web && config.tests.length > 0 ? <span>Tests not run — the code runner was off when it was handed in</span> : null}
        {web && files && (
          <button type="button" className="ml-auto text-link hover:underline" onClick={() => setPreview((x) => !x)}>
            {preview ? 'Show the code' : 'Show the page'}
          </button>
        )}
      </div>
      {!code ? (
        <p className="text-13 text-ink-4">No code handed in</p>
      ) : web && files && preview ? (
        <div className="h-[420px] overflow-hidden rounded-8 border border-card">
          <WebPreview doc={pageOf(projectFrom(code, WEB_START))} label="The page handed in" />
        </div>
      ) : files ? (
        files.map((f) => (
          <div key={f.name} className="flex flex-col gap-1">
            <span className="font-mono text-12 font-medium text-ink-2">{f.name}</span>
            <pre className={cx(MONO, 'max-h-[360px] overflow-auto whitespace-pre rounded-8 border border-card bg-[#FBFBFA] p-3 text-ink')}>{f.content}</pre>
          </div>
        ))
      ) : (
        <pre className={cx(MONO, 'max-h-[420px] overflow-auto whitespace-pre rounded-8 border border-card bg-[#FBFBFA] p-3 text-ink')}>{code}</pre>
      )}
    </div>
  );
}

// ───────────── The teacher's form ─────────────

/** A web page's starter or solution: HTML, CSS and JS tabs (index.html, styles.css, script.js). */
function WebParts({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const p = projectFrom(value, WEB_START);
  const [tab, setTab] = useState<'index.html' | 'styles.css' | 'script.js'>('index.html');
  const part = (name: string) => p.files.find((f) => f.name === name)?.content ?? '';
  const set = (name: string, content: string) => {
    const files = p.files.some((f) => f.name === name) ? p.files.map((f) => (f.name === name ? { ...f, content } : f)) : [...p.files, { name, content }];
    onChange(projectText({ ...p, files }));
  };
  const TABS = [
    { name: 'index.html' as const, label: 'HTML', lang: 'html' },
    { name: 'styles.css' as const, label: 'CSS', lang: 'css' },
    { name: 'script.js' as const, label: 'JS', lang: 'javascript' },
  ];
  const cur = TABS.find((t) => t.name === tab)!;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1" role="tablist">
        {TABS.map((t) => (
          <button key={t.name} type="button" role="tab" aria-selected={tab === t.name} onClick={() => setTab(t.name)} className={cx('h-7 rounded-6 px-3 text-12 font-medium', tab === t.name ? 'bg-ink text-white' : 'text-ink-2 hover:bg-shell')}>
            {t.label}
          </button>
        ))}
      </div>
      <MonacoBox light label={`${label} — ${cur.label}`} language={cur.lang} value={part(tab)} onChange={(v) => set(tab, v)} height={200} fontSize={13} />
    </div>
  );
}

/** The teacher's side of a program question: its language, starter code, solution and test cases — and the solution run against them. */
export function CodeSetup({
  activityId,
  value,
  onChange,
  error,
  allowed = [],
  show = 'all',
}: {
  /** null: a LMS → Question bank question, which belongs to no exercise — Run goes to the bank's own runner route. */
  activityId: string | null;
  value: CodeConfig;
  onChange: (v: CodeConfig) => void;
  error?: string | null;
  allowed?: string[];
  /** 'setup' is the language and the code; 'tests' is the test cases and running them. */
  show?: 'all' | 'setup' | 'tests';
}) {
  const set = <K extends keyof CodeConfig>(k: K, v: CodeConfig[K]) => onChange({ ...value, [k]: v });
  const setTest = (i: number, patch: Partial<CodeConfig['tests'][number]>) => set('tests', value.tests.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const web = value.language === 'web';
  const [check, setCheck] = useState<{ busy: boolean; reply: TestsReply | RunReply | null; error: string | null; input: string; custom: boolean }>({ busy: false, reply: null, error: null, input: '', custom: false });
  const runSolution = async (tests: boolean) => {
    setCheck((c) => ({ ...c, busy: true, error: null, reply: null }));
    try {
      const reply = await checkProgram(
        activityId,
        value.language as Language,
        { code: value.solution ?? '' },
        tests
          ? { testCases: value.tests.map((t) => ({ input: t.input, output: t.output })), mode: value.mode, fn: value.fn }
          : { stdin: check.input, mode: value.mode, fn: value.fn },
      );
      setCheck((c) => ({ ...c, busy: false, reply }));
    } catch (e) {
      setCheck((c) => ({ ...c, busy: false, error: (e as Error).message }));
    }
  };
  const changeLanguage = (l: Language) => onChange({ ...value, language: l, ...(l === 'web' ? { starter: projectText(WEB_START), solution: '', tests: [] } : value.language === 'web' ? { starter: '', solution: '' } : {}) });
  const setup = show !== 'tests';
  const tests = show !== 'setup';
  const chip = <span className="num rounded-full bg-shell px-2 py-0.5 text-11 text-ink-2">language: {LANGUAGES[value.language]?.label ?? value.language}</span>;
  // Function based: what the student opens, written from the contract rather than typed.
  const contract = value.fn ?? EMPTY_FN;
  const generated = value.mode === 'function' ? starterFor(value.language, contract) : '';
  const copy = (text: string) => void navigator.clipboard?.writeText(text);
  return (
    <div className="flex flex-col gap-4">
      {setup && (
        <>
          <Field label="Execution mode" optional help="Function based: students fill in a function. Custom starter: they get the whole file as you wrote it.">
            {(id) => (
              <Select id={id} value={value.mode ?? ''} onChange={(e) => set('mode', (e.target.value || null) as CodeConfig['mode'])} className="max-w-[320px]">
                <option value="">Select…</option>
                <option value="function">Function based</option>
                <option value="starter">Custom Starter</option>
              </Select>
            )}
          </Field>
          {value.mode === 'function' && <FnContractEditor value={contract} language={value.language} onChange={(fn) => set('fn', fn)} />}
          <Field label="Language" required>
            {(id) => (
              <Select id={id} value={value.language} onChange={(e) => changeLanguage(e.target.value as Language)} className="max-w-[320px]">
                {(Object.keys(LANGUAGES) as Language[]).filter((l) => !allowed.length || allowed.includes(l) || l === value.language).map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGES[l].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </>
      )}

      {web ? (
        setup ? (
          <>
            <SetupBlock title="Starter Code" tag="Optional" right={chip}>
              <WebParts label="Starter code" value={value.starter} onChange={(v) => set('starter', v)} />
            </SetupBlock>
            <SetupBlock title="Solution Code" tag="Optional" hint="Reference solution used for validation — only you see it" right={chip}>
              <WebParts label="Solution code" value={value.solution || projectText(WEB_START)} onChange={(v) => set('solution', v)} />
            </SetupBlock>
            <p className="text-12 text-ink-3">Students’ pages show in a preview; you mark them.</p>
          </>
        ) : (
          <p className="text-12 text-ink-3">A web page has no test cases — you mark what students build.</p>
        )
      ) : (
        <>
          {setup && (
            <div className="grid grid-cols-2 gap-4 max-[1000px]:grid-cols-1">
              {/* The starter is the teacher's to write under Custom Starter; until a mode is picked there is nothing to write yet. */}
              <SetupBlock
                title="Starter Code"
                tag={value.mode === 'function' ? 'Generated · read-only' : value.mode === 'starter' ? 'Optional' : 'Locked'}
                hint={value.mode === 'function' ? 'Comes from the function contract above — it changes as you edit it' : undefined}
                right={chip}
              >
                {/* Locked means locked: with nothing to show there is no editor at all, not an empty box that ignores typing. */}
                {!value.mode ? (
                  <p className="flex items-center gap-2 rounded-8 bg-subtle px-3 py-6 text-12 italic text-ink-4">
                    <Icon name="lock" size={14} className="shrink-0 text-ink-5" />
                    Pick an execution mode above — Custom Starter lets you write what students begin with.
                  </p>
                ) : value.mode === 'function' && !generated ? (
                  <p className="flex items-center gap-2 rounded-8 bg-subtle px-3 py-6 text-12 italic text-ink-4">
                    <Icon name="lock" size={14} className="shrink-0 text-ink-5" />
                    Name the function above and its starter appears here.
                  </p>
                ) : (
                  <>
                    {value.mode === 'starter' && !value.starter.trim() && <p className="rounded-8 bg-subtle px-3 py-2 text-12 italic text-ink-4">Students begin with an empty editor.</p>}
                    <MonacoBox
                      light
                      label="Starter code"
                      language={value.language}
                      value={value.mode === 'function' ? generated : value.starter}
                      onChange={value.mode === 'starter' ? (v) => set('starter', v) : undefined}
                      readOnly={value.mode !== 'starter'}
                      className={value.mode === 'starter' ? undefined : 'bg-subtle opacity-90'}
                      height={200}
                      fontSize={13}
                    />
                  </>
                )}
              </SetupBlock>
              <SetupBlock
                title="Solution Code"
                tag="Optional"
                hint="Reference solution used for validation"
                right={
                  <span className="flex items-center gap-1.5">
                    {chip}
                    <Button size="icon" variant="ghost" aria-label="Copy the solution" title="Copy" onClick={() => copy(value.solution ?? '')}>
                      <Icon name="file" size={13} />
                    </Button>
                  </span>
                }
              >
                <MonacoBox light label="Solution" language={value.language} value={value.solution ?? ''} onChange={(v) => set('solution', v)} height={200} fontSize={13} />
              </SetupBlock>
            </div>
          )}

          {tests && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-14 font-semibold text-ink">
                  Test Cases <span className="font-normal text-ink-3">(optional — manual evaluation without them)</span>
                </span>
                <span className="text-12 text-ink-3">Test Case 1 is the sample and can’t be removed. Add hidden cases for marking.</span>
              </div>
              <p className="rounded-8 bg-accent-row px-3 py-2 text-12 text-accent-ink">Stored Input is sent to stdin automatically. The program’s stdout is compared with Expected Output.</p>

              {value.tests.map((t, i) => (
                <div key={i} className="flex flex-col gap-3 rounded-10 border border-card bg-white p-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cx('rounded-5 px-2 py-0.5 text-11 font-semibold', i === 0 || t.sample ? 'bg-accent-row text-accent-ink' : t.hidden ? 'bg-shell text-ink-2' : 'bg-subtle text-ink-3')}>
                      Test Case {i + 1}
                      {i === 0 || t.sample ? ' · Sample' : t.hidden ? ' · Hidden' : ''}
                    </span>
                    <label className="ml-auto flex items-center gap-1.5 text-12 text-ink-2">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[#1d5d52]"
                        disabled={i === 0}
                        checked={!!t.hidden}
                        onChange={(e) => setTest(i, { hidden: e.target.checked, ...(e.target.checked ? { sample: false } : {}) })}
                      />
                      Hidden
                    </label>
                    {i > 0 && (
                      <Button size="icon" variant="ghost" aria-label={`Remove test case ${i + 1}`} onClick={() => set('tests', value.tests.filter((_, j) => j !== i))}>
                        <Icon name="trash" size={13} />
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
                    <Field label="Input" help="Press Enter for more than one line">
                      {(id) => <Textarea id={id} value={t.input} onChange={(e) => setTest(i, { input: e.target.value })} rows={3} placeholder="stdin…" className={cx(MONO, 'min-h-0')} />}
                    </Field>
                    <Field label="Expected Output">
                      {(id) => <Textarea id={id} value={t.output} onChange={(e) => setTest(i, { output: e.target.value })} rows={3} placeholder="expected stdout…" className={cx(MONO, 'min-h-0')} />}
                    </Field>
                  </div>
                  <Field label="Explanation" optional help={t.hidden ? 'Your own note — students never see a hidden case' : 'Shown to students with this sample'}>
                    {(id) => <Input id={id} value={t.note ?? ''} onChange={(e) => setTest(i, { note: e.target.value })} placeholder={`Test Case ${i + 1}`} />}
                  </Field>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-2">
                {value.tests.length < 20 && (
                  <Button icon="plus" onClick={() => set('tests', [...value.tests, { input: '', output: '', sample: value.tests.length === 0, hidden: false, note: '' }])}>
                    Add Test Case
                  </Button>
                )}
                <span className="ml-auto flex items-center gap-2">
                  <Button size="sm" onClick={() => setCheck((c) => ({ ...c, custom: !c.custom, reply: null, error: null }))}>
                    Custom Input
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon="check"
                    loading={check.busy && !check.custom}
                    disabled={!value.solution?.trim() || !value.tests.length}
                    title={value.solution?.trim() ? 'Run the solution against these test cases' : 'Write the solution code first'}
                    onClick={() => void runSolution(true)}
                  >
                    Run Test Cases
                  </Button>
                </span>
              </div>
              {check.custom && (
                <div className="flex items-start gap-2">
                  <Textarea aria-label="Custom input" value={check.input} onChange={(e) => setCheck((c) => ({ ...c, input: e.target.value }))} rows={2} placeholder="Input for the solution" className={cx(MONO, 'min-h-0 flex-1')} />
                  <Button size="sm" icon="play" loading={check.busy} disabled={!value.solution?.trim()} onClick={() => void runSolution(false)}>
                    Run
                  </Button>
                </div>
              )}
              {check.error && <p className="rounded-8 bg-danger-wash px-3 py-2 text-12 text-danger">{check.error}</p>}
              {check.reply && 'cases' in check.reply && (
                <ul className="flex flex-col gap-1 rounded-8 border border-card bg-white p-2 text-12">
                  <li className="pb-1">
                    <TestsPill passed={check.reply.passed} total={check.reply.total} />
                  </li>
                  {check.reply.cases.map((c: CaseResult, i) => (
                    <li key={i} className="flex flex-col gap-1 border-t border-line-soft pt-1">
                      <span className={cx('font-medium', c.ok ? 'text-accent-ink' : 'text-danger')}>
                        Test {i + 1} · {c.ok ? 'Passed' : 'Failed'} <span className="num font-normal text-ink-4">· {c.ms} ms</span>
                      </span>
                      {!c.ok && <span className="whitespace-pre-wrap font-mono text-ink-2">{c.error ?? `Got: ${c.got ?? ''}`}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {check.reply && !('cases' in check.reply) && (
                <pre className={cx(MONO, 'max-h-48 overflow-auto whitespace-pre-wrap rounded-8 border border-card bg-white p-2 text-12')}>
                  {check.reply.output}
                  {check.reply.error && <span className="text-danger">{check.reply.error}</span>}
                </pre>
              )}
              {error && <span className="text-12 text-danger">{error}</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A titled block of the setup — "Starter Code · Optional", with the language chip on the right. */
const EMPTY_FN = makeContract();

/**
 * The function contract: what the student has to write. The starter below is generated from it, so the two can never
 * disagree — a name, what it gives back, and the parameters in the order the test driver will pass them.
 */
function FnContractEditor({ value, language, onChange }: { value: FnContract; language: Language; onChange: (v: FnContract) => void }) {
  const set = (patch: Partial<FnContract>) => onChange({ ...value, ...patch });
  const setParam = (i: number, patch: Partial<FnParam>) => set({ params: value.params.map((p, n) => (n === i ? { ...p, ...patch } : p)) });
  const nameErr = value.name.trim() ? fnNameError(value.name) : null;
  const sig = signatureOf(language, value);
  return (
    <section className="flex flex-col gap-3 rounded-10 border border-card bg-white p-3.5">
      <div className="grid grid-cols-[minmax(0,1fr)_200px] items-start gap-3 max-[760px]:grid-cols-1">
        <Field label="Function name" required error={nameErr ?? undefined} help={sig ? `Students write ${sig}` : 'The name students’ function must have'}>
          {(id) => <Input id={id} value={value.name} onChange={(e) => set({ name: e.target.value })} placeholder="twoSum" invalid={!!nameErr} />}
        </Field>
        <Field label="Return type" required>
          {(id) => (
            <Select id={id} value={value.returns} onChange={(e) => set({ returns: e.target.value as FnType })}>
              {FN_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FN_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-125 font-medium text-[#2B2D31]">Parameters</span>
          <Button size="sm" icon="plus" disabled={value.params.length >= 8} onClick={() => set({ params: [...value.params, { name: `arg${value.params.length + 1}`, type: 'int' }] })}>
            Add parameter
          </Button>
        </div>
        {value.params.length === 0 ? (
          <p className="rounded-8 bg-subtle px-3 py-2 text-12 italic text-ink-4">No parameters — the driver calls the function with no arguments.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {value.params.map((p, i) => (
              <li key={i} className="grid grid-cols-[28px_minmax(0,1fr)_170px_32px] items-center gap-2 max-[640px]:grid-cols-[28px_minmax(0,1fr)_32px]">
                <span className="num text-12 font-semibold text-ink-4">{i + 1}</span>
                <Input aria-label={`Parameter ${i + 1} name`} value={p.name} onChange={(e) => setParam(i, { name: e.target.value })} placeholder="nums" invalid={!!fnNameError(p.name)} />
                <Select aria-label={`Parameter ${i + 1} type`} value={p.type} onChange={(e) => setParam(i, { type: e.target.value as FnType })} className="max-[640px]:col-span-2">
                  {FN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {FN_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
                <Button size="icon" variant="ghost" aria-label={`Remove parameter ${i + 1}`} onClick={() => set({ params: value.params.filter((_, n) => n !== i) })}>
                  <Icon name="trash" size={14} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* Test cases are stdin / stdout, so the teacher has to know what the driver feeds the function. */}
      <div className="flex flex-col gap-1 rounded-8 bg-subtle px-3 py-2.5 text-12 text-ink-3">
        <span className="font-medium text-ink-2">How its test cases are written</span>
        <span>
          One parameter per line, in the order above
          {value.params.length ? ` — ${value.params.map((p) => p.name || '…').join(', then ')}` : ''}. An array goes on one line, its values separated by spaces.
        </span>
        <span>What it must print: the value returned — an array on one line separated by spaces, and true / false for a boolean.</span>
        {UNPROVEN.includes(language) && (
          <span className="text-warn-text">The {LANGUAGES[language]?.label ?? language} driver hasn’t been run against the code runner yet — try one test case here before you publish this.</span>
        )}
      </div>
    </section>
  );
}

/** Drivers written but not yet run end to end — the form says so rather than letting a teacher find out. */
const UNPROVEN: Language[] = ['java', 'c', 'cpp'];

function SetupBlock({ title, tag, hint, right, children }: { title: string; tag?: string; hint?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5 rounded-10 border border-card bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-125 font-semibold text-ink">{title}</span>
        {tag && <span className="rounded-5 bg-shell px-1.5 py-0.5 text-105 font-medium text-ink-3">{tag}</span>}
        {right && <span className="ml-auto flex items-center gap-1.5">{right}</span>}
      </div>
      {hint && <span className="text-11 text-ink-4">{hint}</span>}
      {children}
    </section>
  );
}
