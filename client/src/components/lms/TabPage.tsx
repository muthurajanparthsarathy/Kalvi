'use client';

/**
 * A Learning tabs course's tab pages (formats: lib/tabFormats.ts). TabPageView shows one tab's page as its format lays
 * it out — lesson sections, code, tables, a concept flow, flashcards, fill-the-blank tasks and quizzes, the questions
 * answered and checked right there (nothing kept) — its parts in the page's own order (dragged into place). Staff write
 * it in place (TabPageEditor), like a document of blocks: a part edits where it sits, its fields beside a live preview of
 * how students will see it; blocks and the items in a part of several drag into order; Add a block adds a part.
 * The pages come from /lms/courses/:id/tab-pages (server: modules/lms/tabs.ts).
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, forwardRef, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type DragEvent, type ReactNode, type RefObject } from 'react';
import { Button, Dialog, Input, MenuItem, Popover, Select, Textarea, useConfirm, useToast } from '@/components/ui';
import { PlayAnimation } from '@/components/studio/StepPlayer';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { tokenize, type TokenKind } from '@/lib/highlight';
import { openTry, tryLanguage } from '@/lib/tryit';
import { editorHref, herePage } from '@/lib/studio';
import { NewAnimationDialog } from '@/components/studio/StudioHome';
import { useRouter } from 'next/navigation';
import {
  filled,
  formatOf,
  hasPage,
  LEVELS,
  type AnimationRef,
  type Blank,
  type Card,
  type CodeValue,
  type Example,
  type Level,
  type Mcq,
  type PageContent,
  type Pitfall,
  type Qa,
  type Section,
  type Step,
  type TableValue,
  type TryItem,
  type Versus,
} from '@/lib/tabFormats';

export type TabPages = Record<string, { content: PageContent; updatedAt: string }>;
export type FilledTab = { nodeId: string | null; tab: string; updatedAt: string };
const keyOf = (node: string | null) => node ?? 'course';

export const useTabPages = (courseId: string, node: string | null, on: boolean) =>
  useQuery({ queryKey: ['lms', 'tabPages', courseId, keyOf(node)], queryFn: () => api.get<{ pages: TabPages }>(`/lms/courses/${courseId}/tab-pages/${keyOf(node)}`), enabled: on });
export const useFilledTabs = (courseId: string, on: boolean) =>
  useQuery({ queryKey: ['lms', 'tabPages', courseId, '*filled'], queryFn: () => api.get<{ filled: FilledTab[] }>(`/lms/courses/${courseId}/tab-pages`), enabled: on });

export const KIND_ICON: Record<Section['kind'], IconName> = {
  text: 'file',
  line: 'tag',
  points: 'check',
  code: 'columns',
  examples: 'columns',
  tryit: 'code',
  versus: 'swap',
  diagram: 'tree',
  flow: 'tree',
  table: 'density',
  steps: 'arrange',
  qa: 'info',
  pitfalls: 'warn',
  cards: 'history',
  mcq: 'check',
  blanks: 'edit',
  animation: 'play',
};
/** What adding a part of each kind gives, for the Add activity window. */
export const KIND_HINT: Record<Section['kind'], string> = {
  text: 'Paragraphs of text',
  line: 'One line',
  points: 'Points, one a line',
  code: 'A program with a note',
  examples: 'A program and what it does',
  tryit: 'Code students open in an editor and run',
  versus: 'Before and after',
  diagram: 'A drawing in plain text',
  flow: 'Steps from start to end',
  table: 'A table',
  steps: 'A numbered step',
  qa: 'A question and its answer',
  pitfalls: 'Wrong way, right way and why',
  cards: 'A flashcard',
  mcq: 'A question with four choices',
  blanks: 'Code with blanks to fill',
  animation: 'An animation students play',
};
/** Kinds that are a list: adding gives one more. */
export const isList = (k: Section['kind']) => ['examples', 'tryit', 'steps', 'qa', 'pitfalls', 'cards', 'mcq', 'blanks'].includes(k);
const LEVEL_TONE: Record<string, string> = { Beginner: 'bg-[#E7F6EC] text-[#1C7A45]', Intermediate: 'bg-[#FFF4DE] text-[#9A5B00]', Advanced: 'bg-[#FDEBF6] text-[#A33A84]', Expert: 'bg-[#EEE9FF] text-[#5B3FC4]' };
const letter = (i: number) => String.fromCharCode(65 + i);
const paragraphs = (t: string) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/** A page's own key for the animations under its parts: part key → the animation ("View animated video" under it). */
export const ANIM_KEY = '_anim';
/** The animations under a page's parts, as stored (anything odd left out). */
export function animationsOf(content: PageContent | undefined): Record<string, AnimationRef> {
  const m = content?.[ANIM_KEY];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {};
  return Object.fromEntries(Object.entries(m as Record<string, unknown>).filter(([, x]) => !!x && typeof x === 'object' && typeof (x as AnimationRef).id === 'string' && !!(x as AnimationRef).id)) as Record<string, AnimationRef>;
}
/** The page with a part's animation set — or taken off. */
function withAnim(next: PageContent, key: string, a: AnimationRef | null): PageContent {
  const m = { ...animationsOf(next) };
  if (a) m[key] = a;
  else delete m[key];
  if (Object.keys(m).length) next[ANIM_KEY] = m;
  else delete next[ANIM_KEY];
  return next;
}
/** Where a page is — its course, item and tab — to play its animations (none: a page shown with no place, no player). */
const PageAt = createContext<{ courseId: string; node: string | null; tab: string } | null>(null);

function LevelTag({ level }: { level?: string }) {
  if (!level) return null;
  return <span className={cx('rounded-full px-2 py-0.5 text-11 font-semibold uppercase tracking-[.04em]', LEVEL_TONE[level] ?? 'bg-shell text-ink-3')}>{level}</span>;
}

// ─────────────────────────── Reading ───────────────────────────

/** `code` in a teacher's words: shown as code, on a pale green chip. */
export function withCode(text: string): ReactNode {
  const parts = text.split(/`([^`\n]+)`/);
  if (parts.length === 1) return text;
  return parts.map((p, i) =>
    i % 2 ? (
      <code key={i} className="rounded-[4px] bg-[#EAF5E2] px-1.5 py-px font-mono text-[0.92em] text-[#24572A]">
        {p}
      </code>
    ) : (
      p
    ),
  );
}

/**
 * One tab's page, its parts in the page's order (format order for any not placed); empty ones left out. The parts sit
 * straight on the page — a heading and what's in it, no card round each — and the code ones in a dark panel with their
 * output under them.
 */
/**
 * Where a code snippet on a page is (Try it yourself): its section's title, and the page's language — a snippet with
 * none of its own (an example) is in the language the page's other code says it is.
 */
const SnippetAt = createContext<{ lang: string; title: string; key: string; where?: string[] } | null>(null);
/** The language a page's code says it is (its first code part with one). */
const pageLangOf = (tab: string, content: PageContent | undefined) => partsOf(tab, content).map((s) => (s.kind === 'code' ? ((content?.[s.key] as CodeValue | undefined)?.lang ?? '') : '')).find((l) => l.trim()) ?? '';
/** One part's place, in a page whose language an outer SnippetAt (or `lang`) gives. */
function AtPart({ s, lang, where, children }: { s: Section; lang?: string; where?: string[]; children: ReactNode }) {
  const page = useContext(SnippetAt);
  return <SnippetAt.Provider value={{ lang: lang ?? page?.lang ?? '', title: s.title, key: s.key, where: where ?? page?.where }}>{children}</SnippetAt.Provider>;
}

/**
 * `where`: the page's place — Course › Module › Topic › Tab — which a snippet's Try it yourself tab shows. `courseId` and
 * `node`: the page's own place, to play its animations (a part's "View animated video", an Animation part).
 */
export function TabPageView({ tab, content, where, courseId, node = null }: { tab: string; content: PageContent; where?: string[]; courseId?: string; node?: string | null }) {
  const parts = partsOf(tab, content);
  const pageLang = pageLangOf(tab, content);
  const anims = animationsOf(content);
  return (
    <PageAt.Provider value={courseId ? { courseId, node, tab } : null}>
      <div className="flex flex-col gap-8">
        {parts.map((s) => (
          <section key={s.key} aria-label={s.title} className="flex min-w-0 flex-col gap-3">
            <h3 className="text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">{s.title}</h3>
            <AtPart s={s} lang={pageLang} where={where}>
              <SectionView s={s} v={content[s.key]} badge={typeof content.badge === 'string' ? content.badge : ''} />
            </AtPart>
            {anims[s.key] && <AnimationLink anim={anims[s.key]!} />}
          </section>
        ))}
      </div>
    </PageAt.Provider>
  );
}

function SectionView({ s, v, badge }: { s: Section; v: unknown; badge: string }) {
  switch (s.kind) {
    case 'animation':
      return <AnimationCard anim={v as AnimationRef} />;
    case 'text':
      return (
        <div className="flex flex-col gap-3">
          {paragraphs(v as string).map((p, i) => (
            <p key={i} className="whitespace-pre-line text-[15px] leading-7 text-ink-2">
              {withCode(p)}
            </p>
          ))}
        </div>
      );
    case 'line':
      return <span className="inline-flex rounded-10 bg-accent-row px-3 py-1.5 font-mono text-16 font-semibold text-accent-ink">{v as string}</span>;
    case 'points':
      return <Points look={s.look} items={(v as string[]).filter((x) => x.trim())} />;
    case 'code':
      return <CodeBlock value={v as CodeValue} />;
    case 'examples':
      return (
        <div className="flex flex-col gap-4">
          {(v as Example[])
            .filter((e) => e.text.trim() || e.code.trim())
            .map((e, i) => (e.code.trim() ? <W3Example key={i} text={e.text} lang="" code={e.code} /> : <p key={i} className="text-[15px] text-ink-2">{withCode(e.text)}</p>))}
        </div>
      );
    case 'tryit':
      return (
        <div className="flex flex-col gap-4">
          {(v as TryItem[])
            .filter((x) => x.code.trim())
            .map((x, i) => (
              <W3Example key={i} text={x.task} lang={x.lang} code={x.code} />
            ))}
        </div>
      );
    case 'versus': {
      const x = v as Versus;
      return (
        <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
          <div className="flex flex-col gap-2 rounded-10 border border-[#F5C9C9] bg-[#FFF5F5] p-4">
            <span className="text-12 font-semibold text-[#B42318]">✗ Before</span>
            <p className="whitespace-pre-line text-14 text-ink-2">{x.before}</p>
          </div>
          <div className="flex flex-col gap-2 rounded-10 border border-[#BFE5CC] bg-[#F2FBF5] p-4">
            <span className="text-12 font-semibold text-[#1C7A45]">✓ After</span>
            <pre className="overflow-x-auto whitespace-pre font-mono text-13 text-ink">{x.after}</pre>
          </div>
        </div>
      );
    }
    case 'diagram':
      return <pre className="overflow-x-auto rounded-10 bg-subtle p-4 font-mono text-13 leading-5 text-ink">{v as string}</pre>;
    case 'flow':
      return <Flow steps={(v as string[]).filter((x) => x.trim())} />;
    case 'table':
      return <Table rows={v as TableValue} />;
    case 'steps':
      return <Steps steps={(v as Step[]).filter((x) => x.title.trim() || x.text.trim() || x.code.trim())} levels={!!s.levels} />;
    case 'qa':
      return <QaList items={(v as Qa[]).filter((x) => x.q.trim())} reveal={!!s.reveal} ask={s.ask} answer={s.answer} />;
    case 'pitfalls':
      return (
        <div className="flex flex-col gap-3">
          {(v as Pitfall[])
            .filter((x) => x.wrong.trim() || x.right.trim())
            .map((x, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-10 border border-card p-4">
                <span className="text-12 font-semibold text-ink-3">#{i + 1}</span>
                {x.wrong && (
                  <div>
                    <span className="text-12 font-semibold text-[#B42318]">Wrong approach</span>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-8 bg-[#FFF5F5] p-3 font-mono text-13 text-ink">{x.wrong}</pre>
                  </div>
                )}
                {x.right && (
                  <div>
                    <span className="text-12 font-semibold text-[#1C7A45]">Correct approach</span>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-8 bg-[#F2FBF5] p-3 font-mono text-13 text-ink">{x.right}</pre>
                  </div>
                )}
                {x.why && (
                  <p className="text-14 text-ink-2">
                    <b className="font-semibold">Why: </b>
                    {x.why}
                  </p>
                )}
              </div>
            ))}
        </div>
      );
    case 'cards':
      return <Flashcards cards={(v as Card[]).filter((c) => c.front.trim())} />;
    case 'mcq':
      {
        const qs = (v as Mcq[]).filter((q) => q.q.trim() && q.options.filter((o) => o.trim()).length >= 2);
        return <Quiz key={JSON.stringify(qs).length} items={qs} timed={!!s.timed} tries={s.tries ?? 3} badge={s.timed ? badge : ''} />;
      }
    case 'blanks':
      return (
        <div className="flex flex-col gap-4">
          {(v as Blank[])
            .filter((b) => b.code.trim())
            .map((b, i) => (
              <BlankTask key={`${i}:${b.code}`} n={i + 1} task={b} />
            ))}
        </div>
      );
  }
}

/** An animation, large, in a window of its own: the step-through player — Next, Back, Play all. */
function AnimationWindow({ anim, onClose }: { anim: AnimationRef; onClose: () => void }) {
  const at = useContext(PageAt);
  if (!at) return null;
  const src = `/lms/courses/${at.courseId}/tab-pages/${keyOf(at.node)}/${encodeURIComponent(at.tab)}/animations/${anim.id}`;
  return (
    <Dialog open onClose={onClose} title={anim.title || 'Animation'} width={1120} confirmDiscard={false}>
      <div className="flex h-[min(66vh,620px)] w-full items-center justify-center rounded-10 bg-[#16171A] p-3">
        <PlayAnimation src={src} />
      </div>
    </Dialog>
  );
}

/** Under a part: its animation — View animation; a click opens it large. */
function AnimationLink({ anim }: { anim: AnimationRef }) {
  const [open, setOpen] = useState(false);
  if (!useContext(PageAt)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={anim.title}
        className="inline-flex w-fit items-center gap-2 rounded-full border border-[#CFE0C8] bg-[#F3F8EF] py-1 pl-1 pr-3.5 text-13 font-semibold text-[#2E6B31] transition-colors hover:bg-[#E6F0E0]"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2E6B31] text-white">
          <Icon name="play" size={11} />
        </span>
        View animation
      </button>
      {open && <AnimationWindow anim={anim} onClose={() => setOpen(false)} />}
    </>
  );
}

/** An animation block on the page: a wide card with a big play button — a click opens it large. */
function AnimationCard({ anim }: { anim: AnimationRef }) {
  const [open, setOpen] = useState(false);
  const at = useContext(PageAt);
  return (
    <>
      <button
        type="button"
        disabled={!at}
        onClick={() => setOpen(true)}
        className="group flex w-full items-center gap-4 rounded-12 bg-[#16171A] px-5 py-6 text-left text-white transition-colors hover:bg-[#202227] disabled:cursor-default"
      >
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white text-ink transition-transform group-hover:scale-105">
          <Icon name="play" size={22} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-16 font-semibold">{anim.title || 'Animation'}</span>
          <span className="text-13 text-white/70">View animation</span>
        </span>
      </button>
      {open && <AnimationWindow anim={anim} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A part's words (and program), to start its animation from. */
function partText(s: Section, d: unknown): { text: string; code?: string } {
  if (typeof d === 'string') return { text: d };
  if (s.kind === 'code' && d && typeof d === 'object') {
    const c = d as CodeValue;
    return { text: [c.note, c.code].filter((x) => x?.trim()).join('\n\n'), code: c.code };
  }
  const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
  return { text: strings(d).map((t) => t.trim()).filter(Boolean).join('\n') };
}

/** The topic a page is on (its place's last item before the tab), for an animation's title. */
const topicOf = (where?: string[]) => (where && where.length > 2 ? where[where.length - 2]! : '');

function Points({ look, items }: { look: 'callout' | 'check' | 'bullets'; items: string[] }) {
  if (look === 'callout')
    return (
      <div className="flex flex-col gap-2.5">
        {items.map((p, i) => (
          <div key={i} className="flex items-start gap-3 rounded-10 border border-[#CFE3FF] bg-[#F1F7FF] px-4 py-3 text-[15px] font-medium text-[#1F5FA8]">
            <Icon name="chevRight" size={16} className="mt-1 shrink-0" />
            <span>{withCode(p)}</span>
          </div>
        ))}
      </div>
    );
  if (look === 'check')
    return (
      <ul className="flex flex-col gap-2">
        {items.map((p, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[15px] leading-7 text-ink-2">
            <span className="mt-[5px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#DCE9D3] text-[#1F5A2A]">
              <Icon name="check" size={11} strokeWidth={3} />
            </span>
            <span className="min-w-0">{withCode(p)}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-7 text-ink-2 marker:text-ink-4">
      {items.map((p, i) => (
        <li key={i}>{withCode(p)}</li>
      ))}
    </ul>
  );
}

/** Syntax colours on the dark code panel. */
const TOKEN_TONE: Record<TokenKind, string | undefined> = {
  plain: undefined,
  keyword: 'text-[#B48AF7]',
  string: 'text-[#F2C230]',
  number: 'text-[#A6E07E]',
  comment: 'italic text-[#7D8590]',
  meta: 'text-[#B48AF7]',
};

/** W3Schools' code colours, on white: keywords medium blue, strings brown, numbers red, comments green. */
const W3_TONE: Record<TokenKind, string | undefined> = {
  plain: undefined,
  keyword: 'text-[mediumblue]',
  string: 'text-[brown]',
  number: 'text-[red]',
  comment: 'text-[green]',
  meta: 'text-[mediumblue]',
};

/** The green Try it Yourself » button, as W3Schools has it: it opens the snippet in an editor in a new tab (lib/tryit.ts). */
function TryButton({ lang, code, title }: { lang: string; code: string; title: string }) {
  const at = useContext(SnippetAt);
  const tryLang = at && at.key !== 'syntax' ? tryLanguage(lang.trim() || at.lang) : null;
  if (!tryLang) return null;
  return (
    <button
      type="button"
      onClick={() => openTry({ lang: tryLang, code: `${code.replace(/\s+$/, '')}\n`, title: title.trim() || at!.title, where: at!.where })}
      title="Open this code in an editor in a new tab — change it and run it"
      // The lesson's own colour — the picked tab's (Learn …) forest green — so it sits with the page.
      className="inline-flex items-center gap-1.5 self-start rounded-[5px] bg-[#063314] px-5 py-2.5 text-[17px] leading-none text-white transition-shadow hover:bg-[#0B4A21] hover:shadow-[0_4px_10px_rgba(0,0,0,.16)]"
    >
      Try it Yourself <span aria-hidden>»</span>
    </button>
  );
}

/**
 * An example as W3Schools shows one: a light grey box headed Example, what it does, the code on white with a green bar
 * down its left, and Try it Yourself » under it.
 */
function W3Example({ text, lang, code }: { text: string; lang: string; code: string }) {
  const at = useContext(SnippetAt);
  const body = code.replace(/\s+$/, '');
  const tokens = tokenize(body, lang.trim() || at?.lang || '');
  return (
    <div className="flex flex-col gap-3 rounded-[4px] bg-[#E7E9EB] px-4 pb-4 pt-3 max-[600px]:px-3">
      <h4 className="text-[22px] font-normal leading-tight text-black">Example</h4>
      {text.trim() && <p className="text-[15px] leading-6 text-black">{withCode(text)}</p>}
      <div role="region" aria-label="Example code" className="overflow-x-auto border-l-4 border-[#04AA6D] bg-white px-3 py-2 font-mono text-[15px] leading-[1.6] text-black [tab-size:4]">
        <pre className="whitespace-pre">
          <code>{tokens.map((t, i) => (W3_TONE[t.kind] ? <span key={i} className={W3_TONE[t.kind]}>{t.text}</span> : t.text))}</code>
        </pre>
      </div>
      <TryButton lang={lang} code={code} title={text} />
    </div>
  );
}

/**
 * A program on a dark panel: line numbers in a narrow gutter (it stays put when long lines scroll sideways), the code
 * coloured and kept exactly as typed, Copy on hover; then what it prints (Output, on a pale green strip) and its note.
 */
function CodeBlock({ value }: { value: CodeValue }) {
  const toast = useToast();
  const code = value.code.replace(/\s+$/, '');
  const lines = code.split('\n').length;
  const tokens = tokenize(code, value.lang);
  const lang = value.lang.trim();
  const copy = () => void navigator.clipboard?.writeText(value.code).then(() => toast({ message: 'Code copied' }), () => null);
  return (
    <div className="flex flex-col gap-5">
      <div className="group relative overflow-hidden rounded-[6px] bg-[#0E161F]" role="region" aria-label={lang ? `${lang} code` : 'Code'}>
        <div className="flex overflow-x-auto py-2.5 font-mono text-[15px] leading-[1.65] [tab-size:4]">
          <span aria-hidden="true" className="sticky left-0 z-[1] flex shrink-0 select-none flex-col border-r border-[#232C35] bg-[#0E161F] py-0 pl-3 pr-3 text-right text-[#6B7480]">
            {Array.from({ length: lines }, (_, i) => (
              <span key={i} className="num min-w-[2ch]">
                {i + 1}
              </span>
            ))}
          </span>
          <pre className="min-w-0 flex-1 whitespace-pre pl-4 pr-6 text-[#E6EDF3]">
            <code>
              {tokens.map((t, i) => (TOKEN_TONE[t.kind] ? <span key={i} className={TOKEN_TONE[t.kind]}>{t.text}</span> : t.text))}
            </code>
          </pre>
        </div>
        <div className="absolute right-1.5 top-1.5 z-[2] flex items-center gap-1 rounded-[5px] bg-[#0E161F]/90 pl-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {lang && <span className="text-11 font-medium text-white/45">{lang}</span>}
          <button type="button" onClick={copy} className="rounded-[5px] px-2 py-0.5 text-12 text-white/75 hover:bg-white/10 hover:text-white focus-visible:opacity-100">
            Copy
          </button>
        </div>
      </div>
      <TryButton lang={value.lang} code={value.code} title="" />
      {!!value.output?.trim() && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[16.5px] font-semibold leading-tight text-ink">Output</h4>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-[5px] bg-[#F1F5EE] px-4 py-2 font-mono text-[15px] leading-[1.6] text-[#2E6B31]">{value.output.replace(/\s+$/, '')}</pre>
        </div>
      )}
      {value.note && <p className="whitespace-pre-line text-[15px] leading-7 text-ink-2">{withCode(value.note)}</p>}
    </div>
  );
}

function Flow({ steps }: { steps: string[] }) {
  const pill = (t: string) => <span className="rounded-full bg-ink px-4 py-1 text-13 font-semibold text-white">{t}</span>;
  const down = <Icon name="chevDown" size={16} className="text-ink-4" />;
  return (
    <div className="flex flex-col items-center gap-1.5">
      {pill('Start')}
      {steps.map((t, i) => (
        <div key={i} className="flex flex-col items-center gap-1.5">
          {down}
          <span className="max-w-[560px] rounded-10 border border-[#CFE3FF] bg-[#F1F7FF] px-4 py-2 text-center text-14 font-medium text-[#1F5FA8]">{t}</span>
        </div>
      ))}
      {down}
      {pill('End')}
    </div>
  );
}

function Table({ rows }: { rows: TableValue }) {
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return null;
  return (
    <div className="overflow-x-auto rounded-10 border border-card">
      <table className="w-full text-left text-14">
        <thead className="bg-subtle text-12 uppercase tracking-[.04em] text-ink-3">
          <tr>
            {head.map((c, i) => (
              <th key={i} className="px-4 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr key={i} className="border-t border-line-soft">
              {head.map((_, j) => (
                <td key={j} className="px-4 py-2 align-top text-ink-2">
                  {r[j] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Steps({ steps, levels }: { steps: Step[]; levels: boolean }) {
  // A project's steps tick off as you go (on this page only).
  const [done, setDone] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<Set<number>>(new Set());
  const flip = (set: Set<number>, i: number) => (set.has(i) ? new Set([...set].filter((x) => x !== i)) : new Set(set).add(i));
  return (
    <div className="flex flex-col gap-3">
      {!levels && (
        <div className="flex items-center gap-3 text-13 text-ink-3">
          Progress <b className="font-semibold text-ink">{done.size}</b> / {steps.length} steps
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-shell">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${steps.length ? (done.size / steps.length) * 100 : 0}%` }} />
          </span>
        </div>
      )}
      {steps.map((st, i) => (
        <div key={i} className={cx('flex gap-3 rounded-10 border p-4', done.has(i) ? 'border-[#BFE5CC] bg-[#F2FBF5]' : 'border-card')}>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-13 font-semibold text-white">{i + 1}</span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {levels && <LevelTag level={st.level || undefined} />}
              <span className="text-15 font-semibold text-ink">{st.title}</span>
            </div>
            {st.text && <p className="whitespace-pre-line text-14 leading-6 text-ink-2">{st.text}</p>}
            {st.code && (levels || open.has(i) ? <CodeBlock value={{ lang: '', code: st.code, note: '' }} /> : null)}
            {!levels && (
              <div className="flex flex-wrap gap-2">
                {st.code && (
                  <Button size="sm" variant="ghost" onClick={() => setOpen((s) => flip(s, i))}>
                    {open.has(i) ? 'Hide code' : 'Show code'}
                  </Button>
                )}
                <Button size="sm" icon={done.has(i) ? 'check' : undefined} onClick={() => setDone((s) => flip(s, i))}>
                  {done.has(i) ? 'Done' : 'Mark this step done'}
                </Button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function QaList({ items, reveal, ask, answer }: { items: Qa[]; reveal: boolean; ask?: string; answer?: string }) {
  const [shown, setShown] = useState<Set<number>>(new Set());
  return (
    <div className="flex flex-col gap-3">
      {items.map((x, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-10 border border-card p-4">
          {ask && <span className="text-12 font-semibold uppercase tracking-[.04em] text-ink-4">{ask}</span>}
          <p className="text-15 font-medium text-ink">{x.q}</p>
          {!reveal || shown.has(i) ? (
            <div className="flex flex-col gap-1">
              {answer && <span className="text-12 font-semibold uppercase tracking-[.04em] text-accent-ink">{answer}</span>}
              <p className="whitespace-pre-line text-14 leading-6 text-ink-2">{x.a}</p>
            </div>
          ) : (
            <button type="button" onClick={() => setShown((s) => new Set(s).add(i))} className="self-start rounded-8 border border-dashed border-control px-3 py-1.5 text-13 text-ink-3 hover:bg-shell">
              Tap to reveal
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Flashcards({ cards }: { cards: Card[] }) {
  const [shown, setShown] = useState<Set<number>>(new Set());
  return (
    <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
      {cards.map((c, i) => {
        const back = shown.has(i);
        return (
          <button
            key={i}
            type="button"
            aria-pressed={back}
            onClick={() => setShown((s) => (back ? new Set([...s].filter((x) => x !== i)) : new Set(s).add(i)))}
            className={cx('flex min-h-[140px] flex-col gap-2 rounded-12 border p-4 text-left transition-colors', back ? 'border-[#BFE5CC] bg-[#F2FBF5]' : 'border-card bg-white hover:bg-subtle')}
          >
            <LevelTag level={c.level || undefined} />
            <span className="text-15 font-medium text-ink">{c.front}</span>
            {back ? <span className="whitespace-pre-line text-14 leading-6 text-ink-2">{c.back}</span> : <span className="mt-auto text-12 text-ink-4">Click to reveal answer</span>}
          </button>
        );
      })}
    </div>
  );
}

type Try = { chosen: number | null; used: number; state: 'open' | 'right' | 'wrong' | 'out' };

/** Questions one at a time: pick, check; a timed one (Challenge) has its own clock. */
function Quiz({ items, timed, tries, badge }: { items: Mcq[]; timed: boolean; tries: number; badge: string }) {
  const SECONDS = 90;
  const [at, setAt] = useState(0);
  const [log, setLog] = useState<Try[]>(() => items.map(() => ({ chosen: null, used: 0, state: 'open' })));
  const [hint, setHint] = useState(false);
  const [left, setLeft] = useState(SECONDS);
  const q = items[at];
  const t = log[at];
  // A fresh clock for each question; when it runs out the question is over.
  useEffect(() => {
    setHint(false);
    setLeft(SECONDS);
  }, [at]);
  useEffect(() => {
    if (!timed || !t || t.state !== 'open') return;
    if (left <= 0) {
      setLog((l) => l.map((x, i) => (i === at ? { ...x, state: 'out' } : x)));
      return;
    }
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [timed, left, at, t]);
  if (!q || !t) return null;
  const options = q.options.map((o, i) => ({ o, i })).filter((x) => x.o.trim());
  const check = () => {
    if (t.chosen == null) return;
    const right = t.chosen === q.answer;
    const used = t.used + 1;
    setLog((l) => l.map((x, i) => (i === at ? { ...x, used, state: right ? 'right' : used >= tries ? 'out' : 'wrong' } : x)));
  };
  const over = t.state === 'right' || t.state === 'out';
  const allRight = log.every((x) => x.state === 'right');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-13 font-medium text-ink-3">
          ({at + 1}/{items.length})
        </span>
        <div className="flex flex-wrap gap-1.5">
          {items.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Question ${i + 1}`}
              aria-current={i === at || undefined}
              onClick={() => setAt(i)}
              className={cx(
                'h-7 w-7 rounded-full text-12 font-semibold',
                i === at ? 'bg-ink text-white' : log[i]!.state === 'right' ? 'bg-accent-row text-accent-ink' : log[i]!.state === 'out' ? 'bg-[#FFE4E4] text-[#B42318]' : 'bg-shell text-ink-3',
              )}
            >
              {i + 1}
            </button>
          ))}
        </div>
        {timed && t.state === 'open' && (
          <span className={cx('ml-auto num rounded-full px-2.5 py-1 text-12 font-semibold', left <= 15 ? 'bg-[#FFE4E4] text-[#B42318]' : 'bg-shell text-ink-2')}>
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} remaining
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <p className="flex-1 whitespace-pre-line text-15 font-medium text-ink">
          {at + 1}. {q.q}
        </p>
        <LevelTag level={q.level || undefined} />
      </div>
      <div className="flex flex-col gap-2">
        {options.map(({ o, i }) => {
          const picked = t.chosen === i;
          const showRight = over && i === q.answer;
          const showWrong = picked && (t.state === 'wrong' || (t.state === 'out' && i !== q.answer));
          return (
            <button
              key={i}
              type="button"
              disabled={over}
              aria-pressed={picked}
              onClick={() => setLog((l) => l.map((x, k) => (k === at ? { ...x, chosen: i, state: x.state === 'wrong' ? 'open' : x.state } : x)))}
              className={cx(
                'flex items-start gap-3 rounded-10 border px-4 py-2.5 text-left text-14',
                showRight ? 'border-[#1C7A45] bg-[#F2FBF5]' : showWrong ? 'border-[#B42318] bg-[#FFF5F5]' : picked ? 'border-ink bg-subtle' : 'border-card bg-white hover:bg-shell',
              )}
            >
              <span className="font-semibold text-ink-3">{letter(i)}.</span>
              <span className="text-ink">{o}</span>
            </button>
          );
        })}
      </div>
      {t.state === 'wrong' && <p className="text-13 font-medium text-[#B42318]">✗ Not quite — try again. {tries - t.used} {tries - t.used === 1 ? 'try' : 'tries'} left.</p>}
      {t.state === 'right' && <p className="text-13 font-semibold text-[#1C7A45]">✓ Correct</p>}
      {t.state === 'out' && <p className="text-13 font-semibold text-[#B42318]">{timed && left <= 0 ? '⏱ Time’s up.' : '✗ Incorrect.'} The answer is {letter(q.answer)}.</p>}
      {over && q.explain && (
        <div className="rounded-10 bg-subtle p-4">
          <span className="text-12 font-semibold uppercase tracking-[.04em] text-ink-4">Solution</span>
          <p className="mt-1 whitespace-pre-line text-14 leading-6 text-ink-2">{q.explain}</p>
        </div>
      )}
      {hint && q.hint && !over && <p className="rounded-10 bg-[#FFF8E6] px-4 py-2.5 text-14 text-[#7A4D00]">💡 {q.hint}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={at === 0} onClick={() => setAt(at - 1)}>
          Previous
        </Button>
        {!over && (
          <Button size="sm" variant="primary" disabled={t.chosen == null} onClick={check}>
            Verify
          </Button>
        )}
        {q.hint && !over && !hint && (
          <Button size="sm" variant="ghost" onClick={() => setHint(true)}>
            💡 Hint
          </Button>
        )}
        {!over && <span className="text-12 text-ink-4">Tries: {tries - t.used} left</span>}
        <Button size="sm" className="ml-auto" disabled={at === items.length - 1} onClick={() => setAt(at + 1)}>
          Next
        </Button>
      </div>
      {badge && allRight && (
        <p className="rounded-10 border border-[#BFE5CC] bg-[#F2FBF5] px-4 py-3 text-14 font-semibold text-[#1C7A45]">🎖️ All correct — you’ve earned “{badge}”.</p>
      )}
    </div>
  );
}

/** A program with blanks: pick a blank, then a word for it; check when they're all filled. */
function BlankTask({ n, task }: { n: number; task: Blank }) {
  const TRIES = 3;
  const parts = task.code.split(/\[(\d+)\]/);
  const count = Math.floor(parts.length / 2);
  const [fill, setFill] = useState<string[]>(() => Array.from({ length: count }, () => ''));
  const [at, setAt] = useState(0);
  const [used, setUsed] = useState(0);
  const [state, setState] = useState<'open' | 'right' | 'wrong' | 'out'>('open');
  const [hint, setHint] = useState(false);
  const over = state === 'right' || state === 'out';
  const answers = task.answers.map((a) => a.trim());
  const put = (word: string) => {
    if (over) return;
    setFill((f) => f.map((x, i) => (i === at ? word : x)));
    setState('open');
    setAt((i) => Math.min(count - 1, i + 1));
  };
  const check = () => {
    const right = fill.every((x, i) => x.trim() === (answers[i] ?? ''));
    const u = used + 1;
    setUsed(u);
    setState(right ? 'right' : u >= TRIES ? 'out' : 'wrong');
  };
  return (
    <div className="flex flex-col gap-3 rounded-12 border border-card p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-12 font-semibold text-white">{n}</span>
        <span className="text-12 font-semibold uppercase tracking-[.04em] text-ink-4">Fill in the blank</span>
      </div>
      {task.ask && <p className="text-15 font-medium text-ink">{task.ask}</p>}
      <pre className="overflow-x-auto rounded-10 bg-[#1E1F24] p-4 font-mono text-13 leading-7 text-[#E6E6E6]">
        {parts.map((p, i) =>
          i % 2 === 0 ? (
            <span key={i}>{p}</span>
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => setAt((i - 1) / 2)}
              className={cx(
                'mx-0.5 inline-block min-w-[64px] rounded-6 border px-2 text-center align-middle font-mono',
                over && state === 'right' ? 'border-[#3DBB6B] bg-[#163A24] text-[#9BE7B4]' : at === (i - 1) / 2 ? 'border-[#7FB4FF] bg-[#1E3354] text-white' : 'border-white/30 bg-white/5 text-white/80',
              )}
            >
              {fill[(i - 1) / 2] || `[${p}]`}
            </button>
          ),
        )}
      </pre>
      <div className="flex flex-wrap gap-1.5">
        {task.options
          .map((o) => o.trim())
          .filter(Boolean)
          .map((o, i) => (
            <button key={i} type="button" disabled={over} onClick={() => put(o)} className="rounded-8 border border-card bg-white px-3 py-1 font-mono text-13 text-ink hover:bg-shell disabled:opacity-50">
              {letter(i)}. {o}
            </button>
          ))}
      </div>
      {state === 'wrong' && <p className="text-13 font-medium text-[#B42318]">✗ Not quite — {TRIES - used} {TRIES - used === 1 ? 'try' : 'tries'} left.</p>}
      {state === 'right' && <p className="text-13 font-semibold text-[#1C7A45]">✓ Correct</p>}
      {state === 'out' && <p className="text-13 font-semibold text-[#B42318]">✗ The answer: {answers.join(', ')}</p>}
      {hint && task.hint && !over && <p className="rounded-10 bg-[#FFF8E6] px-4 py-2.5 text-14 text-[#7A4D00]">💡 {task.hint}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!over && (
          <Button size="sm" variant="primary" disabled={fill.some((x) => !x)} onClick={check}>
            Verify answer
          </Button>
        )}
        {task.hint && !over && !hint && (
          <Button size="sm" variant="ghost" onClick={() => setHint(true)}>
            💡 Hint
          </Button>
        )}
        {!over && <span className="text-12 text-ink-4">Tries: {TRIES - used} left</span>}
      </div>
    </div>
  );
}

// ─────────────────────────── Writing ───────────────────────────

/** What a section is while being typed: lists as one line each, tables as cells split by | — turned into data on save. */
type Draft = Record<string, unknown>;
type BlankDraft = Omit<Blank, 'options' | 'answers'> & { options: string; answers: string };
const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
function toDraft(s: Section, v: unknown): unknown {
  switch (s.kind) {
    case 'points':
    case 'flow':
      return Array.isArray(v) ? (v as string[]).join('\n') : '';
    case 'table':
      return Array.isArray(v) && v.length ? (v as TableValue).map((r) => r.join(' | ')).join('\n') : s.columns.join(' | ');
    case 'code':
      return { lang: '', code: '', output: '', note: '', ...(v as object) };
    case 'versus':
      return { before: '', after: '', ...(v as object) };
    case 'animation':
      return { id: '', title: '', ...(v && typeof v === 'object' ? (v as object) : {}) };
    case 'text':
    case 'line':
    case 'diagram':
      return typeof v === 'string' ? v : '';
    case 'blanks':
      // The word lists are typed as text, split by commas when saved.
      return Array.isArray(v) ? (v as Blank[]).map((b) => ({ ...b, options: b.options.join(', '), answers: b.answers.join(', ') })) : [];
    default:
      return Array.isArray(v) ? v : [];
  }
}
function toStored(s: Section, d: unknown): unknown {
  switch (s.kind) {
    case 'points':
    case 'flow':
      return lines(String(d ?? ''));
    case 'table': {
      const rows = lines(String(d ?? '')).map((r) => r.split('|').map((c) => c.trim()));
      return rows.length > 1 ? rows : [];
    }
    case 'blanks':
      return (d as BlankDraft[]).map((b) => ({ ...b, options: b.options.split(',').map((o) => o.trim()).filter(Boolean), answers: b.answers.split(',').map((o) => o.trim()) }));
    default:
      return d;
  }
}

const NEW_ITEM: { [K in Section['kind']]?: () => unknown } = {
  examples: () => ({ text: '', code: '' }),
  tryit: () => ({ task: '', lang: '', code: '' }),
  steps: () => ({ title: '', text: '', code: '', level: '' }),
  qa: () => ({ q: '', a: '' }),
  pitfalls: () => ({ wrong: '', right: '', why: '' }),
  cards: () => ({ front: '', back: '', level: '' }),
  mcq: () => ({ q: '', options: ['', '', '', ''], answer: 0, hint: '', explain: '', level: '' }),
  blanks: () => ({ ask: '', code: '', options: '', answers: '', hint: '' }),
};

/** The page as the server has it now: what a part is added to, so nothing added meanwhile is lost. */
export async function latestPage(courseId: string, node: string | null, tab: string) {
  const r = await api.get<{ pages: TabPages }>(`/lms/courses/${courseId}/tab-pages/${keyOf(node)}`);
  return r.pages[tab]?.content;
}

/** Shows a saved page at once (saving takes a moment here), then the list of written tabs is fetched again. */
export function showSaved(qc: QueryClient, courseId: string, node: string | null, tab: string, content: PageContent) {
  qc.setQueryData<{ pages: TabPages }>(['lms', 'tabPages', courseId, keyOf(node)], (old) => {
    const pages = { ...(old?.pages ?? {}) };
    if (hasPage(tab, content)) pages[tab] = { content, updatedAt: new Date().toISOString() };
    else delete pages[tab];
    return { pages };
  });
  void qc.invalidateQueries({ queryKey: ['lms', 'tabPages', courseId, '*filled'] });
}

/** Saves a tab's page — or removes it when nothing is left in it. */
export async function savePage(courseId: string, node: string | null, tab: string, content: PageContent, existed: boolean) {
  const path = `/lms/courses/${courseId}/tab-pages/${keyOf(node)}/${encodeURIComponent(tab)}`;
  if (hasPage(tab, content)) await api.put(path, { content });
  else if (existed) await api.del(path);
}

// ─────────────────────────── Writing in place ───────────────────────────

/** A page's own order of its parts (dragged into place), kept with the page; parts not in it follow, in format order. */
export const ORDER_KEY = '_order';

/** The keys of a page's animation blocks: "animation", "animation2" … (the studio's Publish to page; server: lms/tabs.ts). */
export const isAnimBlock = (key: string) => /^animation\d*$/.test(key);

/** A page's parts with something in them, in the page's order — its format's, and its animation blocks. */
export function partsOf(tab: string, content: PageContent | undefined): Section[] {
  if (!content) return [];
  const f = formatOf(tab);
  const asked = Array.isArray(content[ORDER_KEY]) ? (content[ORDER_KEY] as unknown[]).filter((k): k is string => typeof k === 'string') : [];
  const rank = new Map(asked.map((k, i) => [k, i] as const));
  const blocks: Section[] = Object.keys(content)
    .filter(isAnimBlock)
    .map((key) => ({ key, title: (content[key] as AnimationRef | undefined)?.title || 'Animation', kind: 'animation' as const }));
  const all = [...f.sections, ...blocks];
  const at = (s: Section) => rank.get(s.key) ?? asked.length + all.indexOf(s);
  return all.filter((s) => filled(s, content[s.key])).sort((a, b) => at(a) - at(b));
}

/** A part being written: its key, what's typed so far (and as it was, to tell a change), where a new one goes. */
type Writing = { key: string; draft: unknown; was: string; at: number | null; isNew: boolean };

/**
 * A tab's page as staff write it, like a document of blocks: each part shows as students will see it — hover it for its
 * handle (drag it up or down), + (add a block under it), Edit and ⋯ (move, remove); double-click it to edit too. Editing
 * opens the part right where it is: its fields beside a live preview of how it reads. A part of several (examples,
 * questions …) gets one more to fill with “Add one”, and its items drag into order too. Add a block (at the foot, or +)
 * lists the parts the page doesn't have yet; files, assignments and tests stay in the Add activity window (`onMore`).
 * `insert`: a part asked for from that window — its editor opens at the end.
 */
export function TabPageEditor({
  courseId,
  node,
  tab,
  content,
  insert,
  onInsertDone,
  onMore,
  where,
}: {
  courseId: string;
  node: string | null;
  tab: string;
  content: PageContent | undefined;
  insert: string | null;
  onInsertDone: () => void;
  onMore: () => void;
  /** The page's place, for its snippets' Try it yourself tab. */
  where?: string[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const f = formatOf(tab);
  const parts = partsOf(tab, content);
  const keys = parts.map((s) => s.key);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ key: string; where: 'before' | 'after' } | null>(null);
  const sectionOf = (key: string) => (f.sections.find((x) => x.key === key) ?? parts.find((x) => x.key === key))!;
  const router = useRouter();
  /** Animate: the studio's own Create an animation window (manually, or automatically) — its Publish to page puts it here. */
  const [animating, setAnimating] = useState<{ notion: string; seed: { title?: string; topic?: string; code?: string } } | null>(null);
  const topic = topicOf(where);
  const animate = (to: { part: string } | { after: string | null }) => {
    if ('part' in to) {
      const s = sectionOf(to.part);
      const words = partText(s, content?.[to.part]);
      setAnimating({ notion: `part:${to.part}`, seed: { title: [topic, s.title].filter(Boolean).join(' — '), topic: words.text, code: words.code } });
    } else setAnimating({ notion: to.after ? `block:after:${to.after}` : 'block', seed: { title: topic } });
  };
  /** An animation on the page, changed in the studio — and published back to the same place. */
  const editAnimation = (a: AnimationRef, notion: string) => router.push(editorHref(courseId, a.id, herePage(), notion));
  const badge = typeof content?.badge === 'string' ? content.badge : '';
  const anims = animationsOf(content);

  const changed = !!writing && JSON.stringify(writing.draft) !== writing.was;
  /** Leaving a part being written: fine when nothing was typed; else asked. */
  const leave = async () => !changed || (await confirm({ title: 'Discard your changes?', body: 'What you typed in this block isn’t saved yet.', action: 'Discard' }));

  /** A part's editor: as it is — or new (`at`: where it goes; null, the end). A part of several gets one more, empty. */
  const open = async (key: string, o: { at?: number | null; more?: boolean } = {}) => {
    // An animation block: changed in the studio, not here.
    if (isAnimBlock(key)) {
      const a = content?.[key] as AnimationRef | undefined;
      if (a?.id && (await leave())) editAnimation(a, 'block');
      return;
    }
    if (writing?.key === key && !o.more) return;
    if (!(await leave())) return;
    const s = sectionOf(key);
    const there = !!content && filled(s, content[key]);
    let draft = toDraft(s, there ? content![key] : undefined);
    if (isList(s.kind) && (!there || o.more)) draft = [...(draft as unknown[]), NEW_ITEM[s.kind]!()];
    setWriting({ key, draft, was: JSON.stringify(draft), at: there ? null : (o.at ?? null), isNew: !there });
  };
  // Asked for from the Add activity window.
  useEffect(() => {
    if (!insert) return;
    onInsertDone();
    void open(insert, { more: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insert]);

  /** Saves the page: `change` makes it from the latest one the server has (nothing added meanwhile is lost). */
  const commit = async (change: (base: PageContent) => PageContent, said: string) => {
    const base = await latestPage(courseId, node, tab);
    const next = change({ ...(base ?? {}) });
    await savePage(courseId, node, tab, next, !!base);
    showSaved(qc, courseId, node, tab, next);
    toast({ message: said });
  };
  const fail = (e: unknown) => {
    toast({ message: (e as Error).message, tone: 'error' });
    void qc.invalidateQueries({ queryKey: ['lms', 'tabPages', courseId] });
  };

  const done = async () => {
    if (!writing) return;
    const s = sectionOf(writing.key);
    const value = toStored(s, writing.draft);
    const keep = filled(s, value);
    // A new block left empty: nothing to add. A part emptied: it goes (asked first).
    if (writing.isNew && !keep) return setWriting(null);
    if (!keep && !(await confirm({ title: `Remove “${s.title}”?`, body: 'It’s empty now — it goes from the page.', action: 'Remove' }))) return;
    const at = writing.at ?? keys.length;
    const order = writing.isNew ? [...keys.slice(0, at), s.key, ...keys.slice(at)] : keys;
    setSaving(true);
    try {
      await commit((next) => {
        if (keep) next[s.key] = value;
        else delete next[s.key];
        next[ORDER_KEY] = keep ? order : order.filter((k) => k !== s.key);
        // A part removed takes its animation with it.
        if (!keep) withAnim(next, s.key, null);
        return next;
      }, keep ? `${s.title} ${writing.isNew ? 'added' : 'saved'}` : `${s.title} removed`);
      setWriting(null);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  const cancel = async () => {
    if (await leave()) setWriting(null);
  };
  const remove = async (s: Section) => {
    if (!(await confirm({ title: `Remove “${s.title}”?`, body: 'It goes from this page — students won’t see it any more.', action: 'Remove' }))) return;
    try {
      await commit((next) => {
        delete next[s.key];
        next[ORDER_KEY] = keys.filter((k) => k !== s.key);
        return withAnim(next, s.key, null);
      }, `${s.title} removed`);
    } catch (e) {
      fail(e);
    }
  };
  /** A part's animation taken off it (the animation stays in the studio). */
  const removeAnim = async (key: string) => {
    if (!(await confirm({ title: 'Remove its animation?', body: 'View animation goes from under this part. The animation stays in the studio.', action: 'Remove' }))) return;
    try {
      await commit((next) => withAnim(next, key, null), 'Animation removed');
    } catch (e) {
      fail(e);
    }
  };
  /** A new order: shown at once, then saved. */
  const reorder = async (order: string[]) => {
    if (order.join() === keys.join()) return;
    showSaved(qc, courseId, node, tab, { ...(content ?? {}), [ORDER_KEY]: order });
    try {
      await commit((next) => ({ ...next, [ORDER_KEY]: order }), 'Moved');
    } catch (e) {
      fail(e);
    }
  };
  const move = (key: string, by: -1 | 1) => {
    const i = keys.indexOf(key);
    const j = i + by;
    if (i < 0 || j < 0 || j >= keys.length) return;
    const next = [...keys];
    [next[i], next[j]] = [next[j]!, next[i]!];
    void reorder(next);
  };

  // Dragging a block by its handle: a line shows where it lands — above or below the block under the pointer.
  const target = (key: string) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!drag || drag === key) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const box = e.currentTarget.getBoundingClientRect();
      const where = e.clientY - box.top < box.height / 2 ? 'before' : 'after';
      if (drop?.key !== key || drop.where !== where) setDrop({ key, where });
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop((d) => (d?.key === key ? null : d));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!drag || !drop) return;
      e.preventDefault();
      const rest = keys.filter((k) => k !== drag);
      const i = rest.indexOf(drop.key) + (drop.where === 'after' ? 1 : 0);
      void reorder([...rest.slice(0, i), drag, ...rest.slice(i)]);
      setDrag(null);
      setDrop(null);
    },
  });
  const handle = (key: string) => ({
    draggable: !writing,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', key);
      const block = e.currentTarget.closest<HTMLElement>('[data-block]');
      if (block) {
        const r = block.getBoundingClientRect();
        e.dataTransfer.setDragImage(block, e.clientX - r.left, e.clientY - r.top);
      }
      setDrag(key);
    },
    onDragEnd: () => (setDrag(null), setDrop(null)),
  });

  /** Add a block (at `at`): the parts not on the page yet — a part of several, one more of it — and the rest of Add activity. */
  const addMenu = (at: number, trigger: (p: { open: boolean; toggle: () => void; ref: RefObject<HTMLButtonElement | null> }) => ReactNode) => (
    <Popover role="menu" label="Add a block" width={320} trigger={trigger}>
      {(close) => (
        <div className="flex max-h-[380px] flex-col overflow-y-auto p-1">
          <span className="px-2.5 pb-1 pt-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Add to this page</span>
          {f.sections.map((s) => {
            const there = keys.includes(s.key);
            if (there && !isList(s.kind)) return null;
            return (
              <button key={s.key} type="button" role="menuitem" onClick={() => (close(), void open(s.key, there ? { more: true } : { at }))} className="flex items-center gap-2.5 rounded-7 px-2.5 py-1.5 text-left hover:bg-shell">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-6 bg-[#EAF2FF] text-[#1F6CB0]">
                  <Icon name={KIND_ICON[s.kind]} size={14} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-13 font-medium text-ink">{there ? `${s.title} — one more` : s.title}</span>
                  <span className="truncate text-12 text-ink-3">{KIND_HINT[s.kind]}</span>
                </span>
              </button>
            );
          })}
          <button type="button" role="menuitem" onClick={() => (close(), animate({ after: keys[at - 1] ?? null }))} className="flex items-center gap-2.5 rounded-7 px-2.5 py-1.5 text-left hover:bg-shell">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-6 bg-[#EAF2FF] text-[#1F6CB0]">
              <Icon name="play" size={14} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-13 font-medium text-ink">Animation</span>
              <span className="truncate text-12 text-ink-3">{KIND_HINT.animation}</span>
            </span>
          </button>
          <span aria-hidden="true" className="my-1 h-px bg-line" />
          <button type="button" role="menuitem" onClick={() => (close(), onMore())} className="flex items-center gap-2.5 rounded-7 px-2.5 py-1.5 text-left text-13 text-ink-2 hover:bg-shell">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-6 bg-shell text-ink-3">
              <Icon name="folder" size={14} />
            </span>
            Files, assignments and tests…
          </button>
        </div>
      )}
    </Popover>
  );

  const editor = (key: string) => {
    const s = sectionOf(key);
    return (
      <BlockEditor
        key={key}
        s={s}
        draft={writing!.draft}
        onChange={(draft) => setWriting((w) => (w ? { ...w, draft } : w))}
        badge={key === 'badge' ? String(writing!.draft ?? '') : badge}
        isNew={writing!.isNew}
        saving={saving}
        onDone={() => void done()}
        onCancel={() => void cancel()}
      />
    );
  };
  // A new block opens where it was asked for.
  const newAt = (i: number) => (writing?.isNew && (writing.at ?? keys.length) === i ? editor(writing.key) : null);
  const reveal = '[@media(hover:hover)]:opacity-0 group-hover/block:opacity-100 focus-within:opacity-100';

  // The page's language, for its snippets' Try it Yourself (the blocks below, and the preview while one is edited).
  return (
    <PageAt.Provider value={{ courseId, node, tab }}>
    <SnippetAt.Provider value={{ lang: pageLangOf(tab, content), title: '', key: '', where }}>
    <div className="flex flex-col gap-2" onDragEnd={() => (setDrag(null), setDrop(null))}>
      {!parts.length && !writing && (
        <div className="flex flex-col items-center gap-3 rounded-12 border border-dashed border-card px-6 py-10 text-center">
          <span className="text-15 font-semibold text-ink">This page is empty</span>
          <span className="max-w-[460px] text-13 text-ink-3">
            Add its first block — {f.blurb.charAt(0).toLowerCase()}
            {f.blurb.slice(1)}. You see it as students will while you write.
          </span>
          {addMenu(0, ({ toggle, ref }) => (
            <Button ref={ref} variant="primary" icon="plus" onClick={toggle}>
              Add a block
            </Button>
          ))}
        </div>
      )}
      {parts.map((s, i) => (
        <Fragment key={s.key}>
          {newAt(i)}
          {writing && !writing.isNew && writing.key === s.key ? (
            editor(s.key)
          ) : (
            <section
              data-block
              aria-label={s.title}
              {...target(s.key)}
              className={cx('group/block relative -mx-3 flex min-w-0 flex-col gap-3 rounded-10 px-3 py-3 transition-colors', drag === s.key ? 'opacity-40' : 'hover:bg-[#FAFAF8]')}
            >
              {drop?.key === s.key && <span aria-hidden="true" className={cx('pointer-events-none absolute inset-x-2 z-[1] h-[3px] rounded-full bg-[#2a78d6]', drop.where === 'before' ? '-top-[2px]' : '-bottom-[2px]')} />}
              {/* The handle sits in the margin, so the heading lines up with what's under it. */}
              <span {...handle(s.key)} title="Drag to move" aria-hidden="true" className={cx('absolute -left-2 top-[15px] inline-flex h-6 w-4 cursor-grab items-center justify-center rounded-[4px] text-ink-4 hover:bg-shell hover:text-ink active:cursor-grabbing', reveal)}>
                <Icon name="grip" size={13} strokeWidth={3} />
              </span>
              <header className="flex min-h-7 items-center gap-1">
                <h3 className="min-w-0 flex-1 text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">{s.title}</h3>
                <span className={cx('flex items-center gap-0.5', reveal)}>
                  {addMenu(i + 1, ({ toggle, ref, open: shown }) => (
                    <Button ref={ref} size="icon" variant="ghost" onClick={toggle} aria-expanded={shown} aria-label={`Add a block under ${s.title}`} title="Add a block under it">
                      <Icon name="plus" size={15} />
                    </Button>
                  ))}
                  {isList(s.kind) && (
                    <Button size="sm" variant="ghost" icon="plus" onClick={() => void open(s.key, { more: true })}>
                      Add one
                    </Button>
                  )}
                  {s.kind !== 'animation' && !anims[s.key] && (
                    <Button size="sm" variant="ghost" icon="play" onClick={() => animate({ part: s.key })}>
                      Animate
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon="edit" onClick={() => void open(s.key)}>
                    Edit
                  </Button>
                  <Popover
                    role="menu"
                    label={`More for ${s.title}`}
                    align="right"
                    width={200}
                    trigger={({ toggle, ref }) => (
                      <Button ref={ref} size="icon" variant="ghost" aria-label={`More for ${s.title}`} onClick={toggle}>
                        <Icon name="dots" size={14} />
                      </Button>
                    )}
                  >
                    {(close) => (
                      <div className="flex flex-col p-1">
                        <MenuItem icon="chevUp" disabled={i === 0} onClick={() => (close(), move(s.key, -1))}>
                          Move up
                        </MenuItem>
                        <MenuItem icon="chevDown" disabled={i === keys.length - 1} onClick={() => (close(), move(s.key, 1))}>
                          Move down
                        </MenuItem>
                        {anims[s.key] && (
                          <>
                            <MenuItem icon="edit" onClick={() => (close(), editAnimation(anims[s.key]!, `part:${s.key}`))}>
                              Edit its animation
                            </MenuItem>
                            <MenuItem icon="x" onClick={() => (close(), void removeAnim(s.key))}>
                              Remove its animation
                            </MenuItem>
                          </>
                        )}
                        <MenuItem icon="trash" danger onClick={() => (close(), void remove(s))}>
                          Remove
                        </MenuItem>
                      </div>
                    )}
                  </Popover>
                </span>
              </header>
              <div onDoubleClick={() => void open(s.key)} title="Double-click to edit">
                <AtPart s={s}>
                  <SectionView s={s} v={content![s.key]} badge={badge} />
                </AtPart>
              </div>
              {anims[s.key] && <AnimationLink anim={anims[s.key]!} />}
            </section>
          )}
        </Fragment>
      ))}
      {newAt(parts.length)}
      {parts.length > 0 &&
        !writing &&
        addMenu(parts.length, ({ toggle, ref, open: shown }) => (
          <button ref={ref} type="button" onClick={toggle} aria-expanded={shown} className="-mx-3 flex h-10 items-center gap-2 rounded-8 px-3 text-13 text-ink-3 transition-colors hover:bg-[#FAFAF8] hover:text-ink">
            <Icon name="plus" size={15} />
            Add a block
          </button>
        ))}
    </div>
    {animating && (
      <NewAnimationDialog courseId={courseId} place={{ nodeId: node, element: tab, folderId: null }} from={herePage()} notion={animating.notion} seed={animating.seed} onClose={() => setAnimating(null)} />
    )}
    </SnippetAt.Provider>
    </PageAt.Provider>
  );
}

/**
 * A block being written, right where it sits on the page: its fields on the left, and on the right the block as students
 * will see it — kept up to date as it's typed. Esc cancels (asks if something was typed); Ctrl + Enter saves.
 */
function BlockEditor({
  s,
  draft,
  onChange,
  badge,
  isNew,
  saving,
  onDone,
  onCancel,
}: {
  s: Section;
  draft: unknown;
  onChange: (v: unknown) => void;
  badge: string;
  isNew: boolean;
  saving: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  // Opened: in view, and the first field ready to type in.
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    box.current?.querySelector<HTMLElement>('input:not([type=radio]), textarea, select')?.focus({ preventScroll: true });
  }, []);
  const value = toStored(s, draft);
  const shows = filled(s, value);
  return (
    <section
      ref={box}
      aria-label={`${isNew ? 'New' : 'Editing'}: ${s.title}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onDone();
        }
      }}
      className="-mx-3 my-1 overflow-hidden rounded-12 border border-[#CFE0C8] bg-white shadow-[0_2px_14px_rgba(23,24,27,.07)]"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-line-soft bg-[#F8FBF6] px-4 py-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-7 bg-[#EAF2FF] text-[#1F6CB0]">
          <Icon name={KIND_ICON[s.kind]} size={15} />
        </span>
        <h3 className="text-15 font-semibold text-ink">{s.title}</h3>
        <span className="rounded-full bg-[#E3EFDD] px-2 py-0.5 text-11 font-semibold text-[#2E6B31]">{isNew ? 'New block' : 'Editing'}</span>
        <span className="ml-auto text-12 text-ink-4 max-[700px]:hidden">Esc to cancel · Ctrl + Enter to save</span>
      </header>
      <div className="grid grid-cols-2 max-[1100px]:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-2 border-r border-line-soft p-4 max-[1100px]:border-b max-[1100px]:border-r-0">
          {s.hint && <span className="text-12 text-ink-3">{s.hint}</span>}
          <SectionEditor s={s} v={draft} onChange={onChange} />
        </div>
        <div className="flex min-w-0 flex-col gap-3 bg-[#FCFCFB] p-4" aria-live="polite">
          <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Preview — as students see it</span>
          {shows ? (
            <div className="flex min-w-0 flex-col gap-3">
              <h4 className="text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">{s.title}</h4>
              <AtPart s={s}>
                <SectionView s={s} v={value} badge={badge} />
              </AtPart>
            </div>
          ) : (
            <p className="rounded-8 border border-dashed border-card px-3 py-6 text-center text-13 text-ink-4">Start typing — it shows here as students will see it.</p>
          )}
        </div>
      </div>
      <footer className="flex items-center justify-end gap-2 border-t border-line-soft px-4 py-2.5">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" loading={saving} onClick={onDone}>
          {isNew ? 'Add block' : 'Done'}
        </Button>
      </footer>
    </section>
  );
}

/**
 * A text box as tall as its text — no scrollbar inside it, growing as it's typed. Given `grow` in a column that's taller
 * (the block editor, beside its preview), it also reaches down to the column's end.
 */
const GrowArea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<typeof Textarea>>(function GrowArea({ className, value, ...rest }, ref) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const fit = useCallback(() => {
    const el = own.current;
    if (!el) return;
    // Measured at its own height (not stretched by the column), then set: it fits the text and can still fill the column.
    const grow = el.style.flexGrow;
    el.style.flexGrow = '0';
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
    el.style.flexGrow = grow;
  }, []);
  useLayoutEffect(fit, [value, fit]);
  // Wider or narrower, the text wraps differently: fit again.
  useEffect(() => {
    const el = own.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [fit]);
  return (
    <Textarea
      ref={(el) => {
        own.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      value={value}
      className={cx('resize-none overflow-hidden', className)}
      {...rest}
    />
  );
});

function SectionEditor({ s, v, onChange }: { s: Section; v: unknown; onChange: (v: unknown) => void }) {
  const mono = 'font-mono text-13';
  switch (s.kind) {
    case 'text':
      return <GrowArea aria-label={s.title} rows={4} className="grow" value={v as string} onChange={(e) => onChange(e.target.value)} placeholder="Write it here. A blank line starts a new paragraph." />;
    case 'line':
      return <Input aria-label={s.title} value={v as string} onChange={(e) => onChange(e.target.value)} />;
    case 'diagram':
      return <GrowArea aria-label={s.title} rows={7} className={cx(mono, 'grow')} value={v as string} onChange={(e) => onChange(e.target.value)} placeholder="Boxes and arrows in plain text — kept as typed" />;
    case 'points':
    case 'flow':
      return <GrowArea aria-label={s.title} rows={4} className="grow" value={v as string} onChange={(e) => onChange(e.target.value)} placeholder={s.kind === 'flow' ? 'One step a line, from start to end' : 'One point a line'} />;
    case 'table':
      return (
        <>
          <span className="text-12 text-ink-3">One row a line, cells split by | — the first row names the columns.</span>
          <GrowArea aria-label={s.title} rows={5} className={cx(mono, 'grow')} value={v as string} onChange={(e) => onChange(e.target.value)} />
        </>
      );
    case 'code': {
      const c = v as CodeValue;
      return (
        <div className="flex flex-col gap-2">
          <Input aria-label={`${s.title} language`} value={c.lang} onChange={(e) => onChange({ ...c, lang: e.target.value })} placeholder="Language, e.g. C, Python, Java" />
          <GrowArea aria-label={`${s.title} code`} rows={6} className={mono} value={c.code} onChange={(e) => onChange({ ...c, code: e.target.value })} placeholder="The code" />
          <GrowArea aria-label={`${s.title} output`} rows={2} className={mono} value={c.output ?? ''} onChange={(e) => onChange({ ...c, output: e.target.value })} placeholder="What it prints when run (optional) — shown as Output under the code" />
          <Input aria-label={`${s.title} note`} value={c.note} onChange={(e) => onChange({ ...c, note: e.target.value })} placeholder="A note under it (optional)" />
        </div>
      );
    }
    case 'versus': {
      const x = v as Versus;
      return (
        <div className="grid grid-cols-2 gap-2 max-[760px]:grid-cols-1">
          <GrowArea aria-label="Before" rows={4} value={x.before} onChange={(e) => onChange({ ...x, before: e.target.value })} placeholder="Before — the hard way, in words" />
          <GrowArea aria-label="After" rows={4} className={mono} value={x.after} onChange={(e) => onChange({ ...x, after: e.target.value })} placeholder="After — with it, as code" />
        </div>
      );
    }
    default:
      return <ListEditor s={s} items={v as unknown[]} onChange={onChange} />;
  }
}

/**
 * A section of several (examples, steps, questions …): each one's fields, with add and remove — and moved by dragging
 * its handle, or with ↑ ↓.
 */
function ListEditor({ s, items, onChange }: { s: Section; items: unknown[]; onChange: (v: unknown[]) => void }) {
  const make = NEW_ITEM[s.kind]!;
  const [dragI, setDragI] = useState<number | null>(null);
  const [overI, setOverI] = useState<number | null>(null);
  const shift = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    onChange(next);
  };
  const at = (i: number, v: unknown) => onChange(items.map((x, j) => (j === i ? v : x)));
  const word = s.kind === 'mcq' ? 'question' : s.kind === 'cards' ? 'card' : s.kind === 'steps' ? 'step' : s.kind === 'blanks' ? 'task' : s.kind === 'pitfalls' ? 'pitfall' : s.kind === 'examples' ? 'example' : s.kind === 'tryit' ? 'snippet' : 'one';
  const mono = 'font-mono text-13';
  const level = (value: string, on: (v: string) => void) => (
    <Select aria-label="Level" value={value} onChange={(e) => on(e.target.value)} className="w-40">
      <option value="">No level</option>
      {LEVELS.map((l) => (
        <option key={l} value={l}>
          {l}
        </option>
      ))}
    </Select>
  );
  const one = (x: unknown, i: number): ReactNode => {
    switch (s.kind) {
      case 'examples': {
        const e = x as Example;
        return (
          <>
            <Input aria-label="What it does" value={e.text} onChange={(ev) => at(i, { ...e, text: ev.target.value })} placeholder="What this example does" />
            <Textarea aria-label="Code" rows={4} className={mono} value={e.code} onChange={(ev) => at(i, { ...e, code: ev.target.value })} placeholder="The code" />
          </>
        );
      }
      case 'tryit': {
        const t = x as TryItem;
        return (
          <>
            <Input aria-label="What to try" value={t.task} onChange={(ev) => at(i, { ...t, task: ev.target.value })} placeholder="What to try, e.g. Change the name and run it again" />
            <Input aria-label="Language" value={t.lang} onChange={(ev) => at(i, { ...t, lang: ev.target.value })} placeholder="Language — Python, C, C++, Java, JavaScript, HTML (empty: the page's)" />
            <Textarea aria-label="Code" rows={5} className={mono} value={t.code} onChange={(ev) => at(i, { ...t, code: ev.target.value })} placeholder="The code students open and run" />
          </>
        );
      }
      case 'steps': {
        const st = x as Step;
        return (
          <>
            <div className="flex gap-2">
              <Input aria-label="Step title" value={st.title} onChange={(ev) => at(i, { ...st, title: ev.target.value })} placeholder="Step title" />
              {s.levels && level(st.level ?? '', (lv) => at(i, { ...st, level: lv as Level | '' }))}
            </div>
            <Textarea aria-label="What to do" rows={3} value={st.text} onChange={(ev) => at(i, { ...st, text: ev.target.value })} placeholder="What it explains or what to do" />
            <Textarea aria-label="Step code" rows={3} className={mono} value={st.code} onChange={(ev) => at(i, { ...st, code: ev.target.value })} placeholder="Code (optional)" />
          </>
        );
      }
      case 'qa': {
        const q = x as Qa;
        return (
          <>
            <Input aria-label={s.ask ?? 'Question'} value={q.q} onChange={(ev) => at(i, { ...q, q: ev.target.value })} placeholder={s.ask ?? 'Question'} />
            <Textarea aria-label={s.answer ?? 'Answer'} rows={3} value={q.a} onChange={(ev) => at(i, { ...q, a: ev.target.value })} placeholder={s.answer ?? 'Answer'} />
          </>
        );
      }
      case 'pitfalls': {
        const p = x as Pitfall;
        return (
          <>
            <Textarea aria-label="Wrong approach" rows={2} className={mono} value={p.wrong} onChange={(ev) => at(i, { ...p, wrong: ev.target.value })} placeholder="Wrong approach" />
            <Textarea aria-label="Correct approach" rows={2} className={mono} value={p.right} onChange={(ev) => at(i, { ...p, right: ev.target.value })} placeholder="Correct approach" />
            <Input aria-label="Why" value={p.why} onChange={(ev) => at(i, { ...p, why: ev.target.value })} placeholder="Why — the root cause" />
          </>
        );
      }
      case 'cards': {
        const c = x as Card;
        return (
          <>
            <div className="flex gap-2">
              <Input aria-label="Front" value={c.front} onChange={(ev) => at(i, { ...c, front: ev.target.value })} placeholder="Front — the question" />
              {level(c.level, (lv) => at(i, { ...c, level: lv as Level | '' }))}
            </div>
            <Textarea aria-label="Back" rows={2} value={c.back} onChange={(ev) => at(i, { ...c, back: ev.target.value })} placeholder="Back — the answer" />
          </>
        );
      }
      case 'mcq': {
        const q = x as Mcq;
        return (
          <>
            <div className="flex gap-2">
              <Textarea aria-label="Question" rows={2} value={q.q} onChange={(ev) => at(i, { ...q, q: ev.target.value })} placeholder="The question" />
              {level(q.level, (lv) => at(i, { ...q, level: lv as Level | '' }))}
            </div>
            <div className="grid grid-cols-2 gap-2 max-[760px]:grid-cols-1">
              {q.options.map((o, k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="radio" name={`${s.key}-${i}-answer`} checked={q.answer === k} onChange={() => at(i, { ...q, answer: k })} aria-label={`Choice ${letter(k)} is right`} />
                  <span className="text-12 font-semibold text-ink-3">{letter(k)}</span>
                  <Input aria-label={`Choice ${letter(k)}`} value={o} onChange={(ev) => at(i, { ...q, options: q.options.map((y, j) => (j === k ? ev.target.value : y)) })} placeholder={`Choice ${letter(k)}`} />
                </label>
              ))}
            </div>
            <span className="text-12 text-ink-4">The ticked choice is the right one.</span>
            <Input aria-label="Hint" value={q.hint} onChange={(ev) => at(i, { ...q, hint: ev.target.value })} placeholder="Hint (optional)" />
            <Textarea aria-label="Solution" rows={2} value={q.explain} onChange={(ev) => at(i, { ...q, explain: ev.target.value })} placeholder="The answer explained — shown after they answer" />
          </>
        );
      }
      case 'blanks': {
        const b = x as BlankDraft;
        return (
          <>
            <Input aria-label="Task" value={b.ask} onChange={(ev) => at(i, { ...b, ask: ev.target.value })} placeholder="The task, e.g. Complete the code to print “Hello, World!”" />
            <Textarea aria-label="Code with blanks" rows={4} className={mono} value={b.code} onChange={(ev) => at(i, { ...b, code: ev.target.value })} placeholder="Code with [1], [2] … where the blanks go" />
            <Input aria-label="Words to choose from" value={b.options} onChange={(ev) => at(i, { ...b, options: ev.target.value })} placeholder="Words to choose from, split by commas: echo, print, printf, cout" />
            <Input aria-label="Right words" value={b.answers} onChange={(ev) => at(i, { ...b, answers: ev.target.value })} placeholder="The right word for each blank, in order, split by commas: printf" />
            <Input aria-label="Hint" value={b.hint} onChange={(ev) => at(i, { ...b, hint: ev.target.value })} placeholder="Hint (optional)" />
          </>
        );
      }
      default:
        return null;
    }
  };
  const Word = word[0]!.toUpperCase() + word.slice(1);
  return (
    <div className="flex flex-col gap-2" onDragEnd={() => (setDragI(null), setOverI(null))}>
      {items.map((x, i) => (
        <div
          key={i}
          data-item
          onDragOver={(e) => {
            if (dragI == null || dragI === i) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (overI !== i) setOverI(i);
          }}
          onDrop={(e) => {
            if (dragI == null) return;
            e.preventDefault();
            shift(dragI, i);
            setDragI(null);
            setOverI(null);
          }}
          className={cx('flex flex-col gap-2 rounded-8 bg-subtle p-3 transition-shadow', dragI === i && 'opacity-50', overI === i && dragI !== i && 'shadow-[inset_0_0_0_2px_#2a78d6]')}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-12 font-semibold text-ink-3">
              {items.length > 1 && (
                <span
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(i));
                    const row = e.currentTarget.closest<HTMLElement>('[data-item]');
                    if (row) {
                      const r = row.getBoundingClientRect();
                      e.dataTransfer.setDragImage(row, e.clientX - r.left, e.clientY - r.top);
                    }
                    setDragI(i);
                  }}
                  title="Drag to move"
                  aria-hidden="true"
                  className="inline-flex h-6 w-4 cursor-grab items-center justify-center text-ink-4 hover:text-ink active:cursor-grabbing"
                >
                  <Icon name="grip" size={13} strokeWidth={3} />
                </span>
              )}
              {Word} {i + 1}
            </span>
            <span className="flex items-center gap-0.5">
              {items.length > 1 && (
                <>
                  <Button size="icon" variant="ghost" aria-label={`Move ${word} ${i + 1} up`} disabled={i === 0} onClick={() => shift(i, i - 1)}>
                    <Icon name="chevUp" size={14} />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Move ${word} ${i + 1} down`} disabled={i === items.length - 1} onClick={() => shift(i, i + 1)}>
                    <Icon name="chevDown" size={14} />
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange(items.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </span>
          </div>
          {one(x, i)}
        </div>
      ))}
      <Button size="sm" icon="plus" className="self-start" onClick={() => onChange([...items, make()])}>
        Add {word === 'one' ? 'another' : `a ${word}`}
      </Button>
    </div>
  );
}
