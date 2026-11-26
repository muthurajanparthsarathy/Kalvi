'use client';

/**
 * Try it yourself (W3Schools' way): a Notion page's code snippet in its own window — the code on the left in the same
 * editor students answer assignments in, the result on the right. A program (Python, C, C++, Java, JavaScript) runs in
 * the live console, where it can be typed to (Python in the browser, the rest on the code runner); a web page (HTML,
 * CSS) shows in the front-end preview. Change it, run it again; Reset brings back the snippet as it was.
 *   Top        where it's from (Course › … › Tab), then "Try it yourself" and what to try, the language and Reset
 *   Below      the code, and the console (or the page) with Run on its own row — right above what it runs into
 */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { fileOf, LANGUAGES } from '@/lib/coderun';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { readTry, type TrySnippet } from '@/lib/tryit';
import { Trail } from './Bits';
import { WebPreview } from './Code';
import { LiveConsole, useLive } from './LiveConsole';
import { MonacoBox } from './Monaco';

/** A web snippet as a page: whole HTML as it is; CSS alone gets a page to style. */
const pageOf = (code: string) => (/<[a-z!]/i.test(code) ? code : `<style>\n${code}\n</style>\n<h1>A heading</h1>\n<p>A paragraph with <a href="#">a link</a>.</p>\n<button>A button</button>`);

export function TryIt({ id }: { id: string }) {
  // The snippet is in this browser's storage: read once the page is in the browser (the server can't see it — reading it
  // while the page is first drawn would draw "not here" there and the snippet here).
  const [snippet, setSnippet] = useState<TrySnippet | null | undefined>(undefined);
  const [code, setCode] = useState('');
  const [doc, setDoc] = useState('');
  const lang = snippet?.lang ?? 'python';
  const web = lang === 'web';
  const con = useLive('', '', lang);
  useEffect(() => {
    const s = readTry(id);
    setSnippet(s);
    setCode(s?.code ?? '');
    if (s?.lang === 'web') setDoc(pageOf(s.code));
  }, [id]);
  useEffect(() => {
    document.title = `Try it yourself${snippet ? ` · ${snippet.title}` : ''} · Kalvi`;
  }, [snippet]);
  if (snippet === undefined) return <div className="h-[var(--app-h)] bg-[#F0F1F3]" />;
  if (!snippet)
    return (
      <div className="flex h-[var(--app-h)] items-center justify-center bg-[#F0F1F3] p-6">
        <div className="flex max-w-[420px] flex-col items-center gap-2 rounded-12 border border-card bg-white p-8 text-center">
          <Icon name="code" size={22} className="text-ink-3" />
          <h1 className="text-16 font-semibold text-ink">This snippet isn’t here any more</h1>
          <p className="text-13 text-ink-3">Go back to the lesson and click Try it yourself again.</p>
        </div>
      </div>
    );
  const name = web ? 'index.html' : fileOf(lang, code);
  const run = () => (web ? setDoc(pageOf(code)) : con.start({ code }, `${name} (${LANGUAGES[lang].label})`));
  const changed = code !== snippet.code;
  const panel = 'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-8 border border-[#E3E5E8] bg-white';
  const strip = 'flex h-10 shrink-0 items-center gap-2 border-b border-[#EDEEF0] bg-[#FAFAFB] pl-3 pr-1.5 text-12 font-semibold text-ink';
  return (
    <div className="flex h-[var(--app-h)] flex-col bg-[#F0F1F3]">
      <header className="flex shrink-0 flex-col gap-2.5 border-b border-line bg-white px-5 pb-3.5 pt-3 max-[600px]:px-3">
        {/* Where it's from, then — a step down — what it is and what to try. */}
        {!!snippet.where?.length && <Trail items={snippet.where} className="text-13!" />}
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-7 bg-[#E8F3EA] px-2.5 py-1 text-13 font-semibold text-[#1F6B33]">
            <Icon name="code" size={14} /> Try it yourself
          </span>
          <h1 className="min-w-0 flex-1 text-[17px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{snippet.title}</h1>
          <span className="shrink-0 text-13 font-medium text-ink-3 max-[600px]:hidden">{LANGUAGES[lang].label}</span>
          {changed && (
            <Button size="sm" icon="rotate" onClick={() => setCode(snippet.code)} title="Bring back the snippet as it was">
              Reset
            </Button>
          )}
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 p-1.5 max-[800px]:grid-cols-1 max-[800px]:grid-rows-2">
        <section className={panel}>
          <div className={strip}>
            <Icon name="code" size={13} className="text-ink-3" /> {name}
          </div>
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0 flex">
              <MonacoBox label="Your code" language={web ? 'html' : lang} value={code} onChange={setCode} height="100%" light className="min-w-0 flex-1 rounded-none border-0" />
            </div>
          </div>
        </section>
        <section className={panel}>
          {/* Run (or Stop) on the console's own row, right above what it runs into. */}
          <div className={strip}>
            {con.running ? (
              <Button size="sm" icon="x" onClick={con.stop} title="Stop the program">
                Stop
              </Button>
            ) : (
              <button type="button" onClick={run} disabled={!code.trim()} title={web ? 'Show the page' : 'Run the code — type in the console if it asks'} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-6 bg-[#04AA6D] px-3.5 text-13 font-semibold text-white hover:bg-[#059862] disabled:opacity-50">
                <Icon name="play" size={12} /> Run
              </button>
            )}
            <span className="flex items-center gap-1.5 pl-1">
              <Icon name={web ? 'globe' : 'squareCode'} size={13} className="text-ink-3" /> {web ? 'Result' : 'Console'}
            </span>
            {!web && (
              <button type="button" onClick={con.clear} title="Clear the console" className="ml-auto h-7 rounded-6 px-2 text-12 font-normal text-ink-3 hover:bg-shell hover:text-ink">
                Clear
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1">
            {web ? (
              <WebPreview doc={doc} label="The page" />
            ) : con.segs.length || con.running ? (
              <LiveConsole segs={con.segs} running={con.running} onSend={con.send} onStop={con.stop} onClear={con.clear} />
            ) : (
              <p className="p-4 text-13 text-ink-3">
                Click <b className="text-ink">Run</b> to see what it prints. If the program asks for input, type it here.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
