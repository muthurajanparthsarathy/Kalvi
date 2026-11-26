'use client';

/**
 * The resource viewer's Notes panel, as SmartCliff LMS has it beside a deck or a PDF (ppt-viewer → notes-panel): your own
 * notes, kept on the server (server: modules/lms/notes.ts), seen by nobody else.
 *   A note: a title and rich text. The editor's bar is LMS's — font, B I U S, P H1 H2 H3, lists, alignment, colour, a
 *   picture (up to 5 MB, kept in the note) and Clear. Nothing is saved until Save: a new note asks for its title first
 *   (Save as), and leaving a note with changes asks whether to keep them.
 *   One taken here is tied to this file and the slide or page on show, which the viewer marks ("2 notes" by the slide
 *   number) — and a note's own "Slide 4" goes back to it.
 *   The list (≡): this file's notes or all of them, pinned first, then the latest; search; each with Pin, TXT, MD, Copy
 *   and Delete.
 * A note's HTML is kept to the editor's own tags and styles before it's shown (cleanHtml) — nothing else gets in, pasted
 * or loaded.
 * Its windows (Save as, Save changes, Delete) open inside the panel, so they show in full view too.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button, CloseButton, Skeleton, Spinner, useToast } from '@/components/ui';
import { openPanels } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { cleanHtml } from '@/lib/richText';
import { pageZoom } from '@/lib/zoom';

export type Note = { id: string; title: string; content: string; pinned: boolean; resourceId: string | null; resourceType: 'ppt' | 'pdf' | 'doc' | null; page: number | null; createdAt: string; updatedAt: string };
/**
 * Where notes taken now go: this file, and the slide or page on show (`word`: Slide or Page). A file with no slides or
 * pages (a video, a picture …): the file alone — no type, no page.
 */
export type NoteAnchor = { resourceId: string; resourceType: 'ppt' | 'pdf' | 'doc' | null; page: number | null; word: string };

export const NOTES_KEY = ['lms', 'notes'] as const;
export const useNotes = (on = true) => useQuery({ queryKey: NOTES_KEY, queryFn: () => api.get<{ items: Note[] }>('/lms/notes'), enabled: on, staleTime: 60_000 });

export { cleanHtml };

const noop = () => undefined;

/**
 * Notes from the lesson page's top row, as LMS 10-5-2026 opens them: a window of its own over the page — 20px from the
 * right, under the top row, up to 760 × 600 — moved by its title bar and sized from its corner; the whole screen on a
 * phone. All the reader's notes are in it; one written here belongs to no file.
 */
export function NotesWindow({ onClose, onDirty }: { onClose: () => void; onDirty: (dirty: boolean) => void }) {
  const [box, setBox] = useState(() => {
    const z = pageZoom();
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const w = Math.max(360, Math.min(760, vw - 40));
    const h = Math.max(400, Math.min(600, vh - 90));
    return { x: Math.max(0, vw - w - 20), y: 65, w, h };
  });
  /** Follows the pointer from where it went down: moving the window, or sizing it from its corner. */
  const follow = (e: ReactPointerEvent, to: (dx: number, dy: number, b: typeof box) => Partial<typeof box>) => {
    e.preventDefault();
    const z = pageZoom();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const b0 = box;
    const move = (m: PointerEvent) => setBox((b) => ({ ...b, ...to((m.clientX - x0) / z, (m.clientY - y0) / z, b0) }));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const moveFrom = (e: ReactPointerEvent) => {
    const t = e.target as HTMLElement;
    if (e.button !== 0 || !t.closest('[data-notes-drag]') || t.closest('button, input, a, select')) return;
    const z = pageZoom();
    follow(e, (dx, dy, b0) => ({ x: Math.min(Math.max(0, b0.x + dx), window.innerWidth / z - b0.w), y: Math.min(Math.max(0, b0.y + dy), window.innerHeight / z - 44) }));
  };
  const sizeFrom = (e: ReactPointerEvent) => {
    e.stopPropagation();
    follow(e, (dx, dy, b0) => ({ w: Math.max(360, b0.w + dx), h: Math.max(320, b0.h + dy) }));
  };
  return createPortal(
    <div
      role="dialog"
      aria-label="Your notes"
      onPointerDown={moveFrom}
      className="fixed z-[70] flex flex-col rounded-12 shadow-pop max-[640px]:!inset-0 max-[640px]:!h-[100dvh] max-[640px]:!w-full max-[640px]:rounded-none"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    >
      <NotesPanel anchor={null} pick={null} onPicked={noop} onGo={noop} onDirty={onDirty} onClose={onClose} draggable />
      <span aria-hidden="true" onPointerDown={sizeFrom} title="Drag to resize" className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize touch-none max-[640px]:hidden" />
    </div>,
    document.body,
  );
}

/** A note's words as plain text: paragraphs and list items on lines of their own. */
function textOf(html: string) {
  if (typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(`<body>${cleanHtml(html)}</body>`, 'text/html');
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p, div, h1, h2, h3, li, blockquote, pre').forEach((b) => b.append('\n'));
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

/** A note as Markdown: headings, lists, bold, italic and struck text kept. */
function markdownOf(title: string, html: string) {
  const doc = new DOMParser().parseFromString(`<body>${cleanHtml(html)}</body>`, 'text/html');
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? '';
    if (!(n instanceof Element)) return '';
    const inner = [...n.childNodes].map(inline).join('');
    const t = n.tagName;
    if (t === 'B' || t === 'STRONG') return inner.trim() ? `**${inner}**` : inner;
    if (t === 'I' || t === 'EM') return inner.trim() ? `*${inner}*` : inner;
    if (t === 'S' || t === 'STRIKE' || t === 'DEL') return inner.trim() ? `~~${inner}~~` : inner;
    if (t === 'BR') return '\n';
    if (t === 'A') return `[${inner}](${n.getAttribute('href') ?? ''})`;
    if (t === 'IMG') return '![picture]()';
    return inner;
  };
  const block = (n: Node): string => {
    if (!(n instanceof Element)) return inline(n);
    const t = n.tagName;
    if (t === 'H1' || t === 'H2' || t === 'H3') return `${'#'.repeat(Number(t[1]))} ${inline(n)}\n\n`;
    if (t === 'UL' || t === 'OL') return `${[...n.children].map((li, i) => `${t === 'OL' ? `${i + 1}.` : '-'} ${inline(li)}`).join('\n')}\n\n`;
    if (t === 'P' || t === 'DIV' || t === 'BLOCKQUOTE' || t === 'PRE') return `${inline(n)}\n\n`;
    return inline(n);
  };
  return `# ${title}\n\n${[...doc.body.childNodes].map(block).join('').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

function save(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'note';
const stamp = (iso: string) => `${fmt.date(iso)} • ${fmt.time12(iso)}`;

// ───────────── The panel ─────────────

const FONTS = ['Default', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New', 'Comic Sans MS', 'Trebuchet MS', 'Impact'];
const MAX_PICTURE = 5 * 1024 * 1024;
type Marks = { bold: boolean; italic: boolean; underline: boolean; strike: boolean; ul: boolean; ol: boolean; block: string; align: 'left' | 'center' | 'right' };
const NO_MARKS: Marks = { bold: false, italic: false, underline: false, strike: false, ul: false, ol: false, block: 'p', align: 'left' };
/** A window inside the panel. */
type Ask = { kind: 'saveAs' } | { kind: 'unsaved'; then: () => void } | { kind: 'delete'; note: Note };

/**
 * `anchor`: the file (and slide or page) notes go with — null (the lesson page's Notes window): all the reader's notes, a
 * new one belonging to no file. `draggable`: its header moves the window it's in (NotesWindow).
 */
export function NotesPanel({
  anchor,
  pick,
  onPicked,
  onGo,
  onDirty,
  onClose,
  draggable = false,
}: {
  anchor: NoteAnchor | null;
  pick: string | null;
  onPicked: () => void;
  onGo: (page: number) => void;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  draggable?: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useNotes();
  const all = useMemo(() => q.data?.items ?? [], [q.data]);
  // The note open: one saved (its id), or a new one (null) until Save as.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (all.find((n) => n.id === openId) ?? null) : null;
  const [dirty, setDirty] = useState(false);
  const [counts, setCounts] = useState({ words: 0, chars: 0 });
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  const [listOpen, setListOpen] = useState(false);
  const [scope, setScope] = useState<'file' | 'all'>(anchor ? 'file' : 'all');
  const [search, setSearch] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLInputElement>(null);

  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  /** Puts a note (or a blank one) in the editor. */
  const load = (n: Note | null) => {
    setOpenId(n?.id ?? null);
    if (editor.current) editor.current.innerHTML = n ? cleanHtml(n.content) : '';
    setDirty(false);
    measure();
  };
  /** Leaves the note open for another, asking first when it has changes. */
  const leave = (then: () => void) => (dirty ? setAsk({ kind: 'unsaved', then }) : then());

  // A note asked for from the viewer (its slide's "2 notes"): opened, once the list has it.
  useEffect(() => {
    if (!pick) return;
    const n = all.find((x) => x.id === pick);
    if (!n) return;
    onPicked();
    leave(() => load(n));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, all]);

  const measure = () => {
    const text = editor.current?.innerText ?? '';
    setCounts({ words: text.trim() ? text.trim().split(/\s+/).length : 0, chars: text.replace(/\n/g, '').length });
  };
  const changed = () => {
    setDirty(true);
    measure();
  };
  // What the bar shows as on: the marks where the cursor is.
  useEffect(() => {
    const read = () => {
      const el = editor.current;
      const sel = document.getSelection();
      if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) return;
      const state = (c: string) => {
        try {
          return document.queryCommandState(c);
        } catch {
          return false;
        }
      };
      let block = 'p';
      try {
        block = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
      } catch {
        /* not known here */
      }
      setMarks({ bold: state('bold'), italic: state('italic'), underline: state('underline'), strike: state('strikeThrough'), ul: state('insertUnorderedList'), ol: state('insertOrderedList'), block, align: state('justifyCenter') ? 'center' : state('justifyRight') ? 'right' : 'left' });
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, []);

  const exec = (cmd: string, value?: string) => {
    editor.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(cmd, false, value);
    changed();
  };
  const addPicture = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast({ message: 'Only pictures can go in a note', tone: 'error' });
    if (f.size > MAX_PICTURE) return toast({ message: 'Pictures up to 5 MB', tone: 'error' });
    const read = new FileReader();
    read.onload = () => typeof read.result === 'string' && exec('insertImage', read.result);
    read.readAsDataURL(f);
  };

  const refresh = (n?: Note) => {
    if (n) qc.setQueryData<{ items: Note[] }>(NOTES_KEY, (d) => ({ items: [n, ...(d?.items ?? []).filter((x) => x.id !== n.id)] }));
    void qc.invalidateQueries({ queryKey: NOTES_KEY });
  };
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const create = useMutation({
    mutationFn: (title: string) => api.post<Note>('/lms/notes', { title, content: editor.current?.innerHTML ?? '', resourceId: anchor?.resourceId ?? null, resourceType: anchor?.resourceType ?? null, page: anchor?.page ?? null }),
    onSuccess: (n) => (refresh(n), setOpenId(n.id), setDirty(false), setAsk(null), toast({ message: 'Note saved' })),
    onError: fail,
  });
  const update = useMutation({
    mutationFn: (v: { id: string; content?: string; pinned?: boolean }) => api.put<Note>(`/lms/notes/${v.id}`, { content: v.content, pinned: v.pinned }),
    onSuccess: (n, v) => (refresh(n), v.content !== undefined && (setDirty(false), toast({ message: 'Note saved' }))),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (n: Note) => api.post('/lms/notes/delete', { ids: [n.id] }),
    onSuccess: (_x, n) => {
      qc.setQueryData<{ items: Note[] }>(NOTES_KEY, (d) => ({ items: (d?.items ?? []).filter((x) => x.id !== n.id) }));
      void qc.invalidateQueries({ queryKey: NOTES_KEY });
      if (n.id === openId) load(null);
      setAsk(null);
      toast({ message: `“${n.title}” deleted` });
    },
    onError: fail,
  });
  /** Save: a saved note's changes; a new one asks for its title (Save as). */
  const saveNow = (then?: () => void) => {
    if (!open) return setAsk({ kind: 'saveAs' });
    update.mutate({ id: open.id, content: editor.current?.innerHTML ?? '' }, { onSuccess: () => then?.() });
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: 'Copied' });
    } catch {
      toast({ message: 'The browser didn’t allow copying', tone: 'error' });
    }
  };
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) exec('insertText', text);
    } catch {
      toast({ message: 'The browser didn’t allow pasting — use Ctrl+V', tone: 'error' });
    }
  };

  // This file's notes, or all; pinned first, then the latest; narrowed by the search.
  const t = search.trim().toLowerCase();
  const shown = all
    .filter((n) => scope === 'all' || n.resourceId === anchor?.resourceId)
    .filter((n) => !t || `${n.title} ${textOf(n.content)}`.toLowerCase().includes(t))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  const title = open?.title ?? 'Untitled note';
  const busy = create.isPending || update.isPending;

  const tool = (label: string, on: boolean, run: () => void, hint?: string, cls?: string) => (
    <button key={label} type="button" title={hint ?? label} aria-label={hint ?? label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run} className={cx('h-7 min-w-7 rounded-6 px-1.5 text-12 font-semibold transition-colors', on ? 'bg-ink text-white' : 'text-ink-2 hover:bg-shell', cls)}>
      {label}
    </button>
  );
  const sep = (k: string) => <span key={k} aria-hidden="true" className="mx-0.5 h-5 w-px bg-line-soft" />;

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-12 border border-card bg-white">
      {/* The panel's own header: its name, and Close. */}
      <header data-notes-drag={draggable ? '' : undefined} className={cx('flex h-11 shrink-0 items-center gap-2 border-b border-line-soft bg-[#F4F8F1] px-3', draggable && 'cursor-move select-none')}>
        <span className="flex h-6 w-6 items-center justify-center rounded-6 bg-[#063314] text-white">
          <Icon name="book" size={13} />
        </span>
        <span className="flex-1 text-13 font-semibold text-ink">Notes</span>
        <CloseButton label="Close notes" onClick={() => leave(onClose)} />
      </header>

      {/* The note's row: the list, its title, Save and the rest. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-line-soft px-2 py-1.5">
        <Button size="icon" variant="ghost" icon="density" aria-label="Notes list" title="Notes list" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-13 font-semibold text-ink" title={title}>
            {title}
          </p>
          {open?.page && (
            <button type="button" onClick={() => onGo(open.page!)} className="text-11 font-medium text-link hover:underline" disabled={!anchor || open.resourceId !== anchor.resourceId}>
              {anchor && open.resourceId === anchor.resourceId ? `${anchor.word} ${open.page}` : `${anchor ? 'Another file · ' : ''}${open.resourceType === 'pdf' ? 'Page' : open.resourceType === 'ppt' ? 'Slide' : 'Page'} ${open.page}`}
            </button>
          )}
        </div>
        <Button size="sm" variant="primary" disabled={busy || (!dirty && !!open)} onClick={() => saveNow()}>
          {busy ? <Spinner size={12} /> : open ? 'Save' : 'Save as'}
        </Button>
        <div className="relative">
          <Button size="icon" variant="ghost" icon="dots" aria-label="More" title="More" aria-expanded={menu === 'note'} onClick={() => setMenu(menu === 'note' ? null : 'note')} />
          {menu === 'note' && (
            <PanelMenu onClose={() => setMenu(null)}>
              <MenuRow onClick={() => (setMenu(null), void paste())}>Paste</MenuRow>
              <MenuRow onClick={() => (setMenu(null), void copy(textOf(editor.current?.innerHTML ?? '')))}>Copy text</MenuRow>
              <MenuRow onClick={() => (setMenu(null), save(`${fileName(title)}.txt`, `${title}\n\n${textOf(editor.current?.innerHTML ?? '')}\n`, 'text/plain'))}>Download TXT</MenuRow>
              <MenuRow onClick={() => (setMenu(null), save(`${fileName(title)}.md`, markdownOf(title, editor.current?.innerHTML ?? ''), 'text/markdown'))}>Download MD</MenuRow>
              <MenuRow onClick={() => (setMenu(null), leave(() => load(null)))}>New note</MenuRow>
              {open && (
                <MenuRow danger onClick={() => (setMenu(null), setAsk({ kind: 'delete', note: open }))}>
                  Delete
                </MenuRow>
              )}
            </PanelMenu>
          )}
        </div>
      </div>

      {/* LMS's editor bar. */}
      <div role="toolbar" aria-label="Formatting" className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line-soft bg-[#F9FAFB] px-2 py-1">
        <select aria-label="Font" defaultValue="Default" onMouseDown={(e) => e.stopPropagation()} onChange={(e) => exec('fontName', e.target.value === 'Default' ? 'inherit' : e.target.value)} className="h-7 max-w-[118px] rounded-6 border border-control bg-white px-1.5 text-12 text-ink">
          {FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        {sep('s1')}
        {tool('B', marks.bold, () => exec('bold'), 'Bold', 'font-bold')}
        {tool('I', marks.italic, () => exec('italic'), 'Italic', 'italic')}
        {tool('U', marks.underline, () => exec('underline'), 'Underline', 'underline')}
        {tool('S', marks.strike, () => exec('strikeThrough'), 'Strikethrough', 'line-through')}
        {sep('s2')}
        {(['p', 'h1', 'h2', 'h3'] as const).map((b) => tool(b === 'p' ? 'P' : b.toUpperCase(), marks.block === b || (b === 'p' && !['h1', 'h2', 'h3'].includes(marks.block)), () => exec('formatBlock', `<${b}>`), b === 'p' ? 'Paragraph' : `Heading ${b[1]}`))}
        {sep('s3')}
        {tool('• List', marks.ul, () => exec('insertUnorderedList'), 'Bulleted list')}
        {tool('1. List', marks.ol, () => exec('insertOrderedList'), 'Numbered list')}
        {sep('s4')}
        {tool('←', marks.align === 'left', () => exec('justifyLeft'), 'Align left')}
        {tool('↔', marks.align === 'center', () => exec('justifyCenter'), 'Centre')}
        {tool('→', marks.align === 'right', () => exec('justifyRight'), 'Align right')}
        {sep('s5')}
        <label title="Text colour" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-6 hover:bg-shell" onMouseDown={(e) => e.preventDefault()}>
          <span className="sr-only">Text colour</span>
          <input type="color" defaultValue="#1f2937" onChange={(e) => exec('foreColor', e.target.value)} className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0" />
        </label>
        <Button size="icon" variant="ghost" icon="image" aria-label="Add a picture" title="Add a picture (up to 5 MB)" onMouseDown={(e) => e.preventDefault()} onClick={() => picture.current?.click()} />
        <input ref={picture} type="file" accept="image/*" hidden onChange={(e) => (addPicture(e.target.files?.[0]), (e.target.value = ''))} />
        {tool('Clear', false, () => (exec('removeFormat'), exec('formatBlock', '<p>')), 'Clear formatting')}
      </div>

      {/* The note. */}
      <div className="relative min-h-0 flex-1 overflow-auto">
        {q.isError ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center">
            <p className="text-13 text-ink-3">Your notes couldn’t load.</p>
            <Button size="sm" onClick={() => void q.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <div
            ref={editor}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={title}
            data-placeholder="Write your notes here…"
            onInput={changed}
            onPaste={(e) => {
              e.preventDefault();
              const html = e.clipboardData.getData('text/html');
              if (html) exec('insertHTML', cleanHtml(html));
              else exec('insertText', e.clipboardData.getData('text/plain'));
            }}
            onDrop={(e) => {
              const f = e.dataTransfer.files?.[0];
              if (f) {
                e.preventDefault();
                addPicture(f);
              }
            }}
            className="note-body min-h-full px-4 py-3 text-14 leading-relaxed text-ink outline-none [overflow-wrap:anywhere] empty:before:pointer-events-none empty:before:text-ink-4 empty:before:content-[attr(data-placeholder)] [&_h1]:mb-2 [&_h1]:text-[22px] [&_h1]:font-bold [&_h2]:mb-1.5 [&_h2]:text-[18px] [&_h2]:font-bold [&_h3]:mb-1 [&_h3]:text-[15px] [&_h3]:font-semibold [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-6 [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6 [&_a]:text-link [&_a]:underline"
          />
        )}
      </div>

      {/* Words and characters; whether it has changes; when it was made. */}
      <footer className="flex h-8 shrink-0 items-center gap-3 border-t border-line-soft px-3 text-11 text-ink-4">
        <span className="num">{fmt.plural(counts.words, 'word')}</span>
        <span className="num">{fmt.plural(counts.chars, 'char')}</span>
        {dirty && <span className="font-medium text-[#B4610F]">Unsaved</span>}
        <span className="ml-auto">{open ? `Created ${fmt.date(open.createdAt)}` : 'New note'}</span>
      </footer>

      {/* The list, over the note. */}
      {listOpen && (
        <div className="absolute inset-y-0 left-0 z-10 flex w-[min(100%,272px)] flex-col border-r border-line-soft bg-[#F9FAFB] shadow-pop">
          <div className="flex items-center gap-1 px-2 pb-1 pt-2">
            <CloseButton label="Close the list" onClick={() => setListOpen(false)} />
            <span className="flex-1 text-13 font-semibold text-ink">
              Notes <span className="num font-normal text-ink-4">({shown.length})</span>
            </span>
            <Button size="icon" variant="primary" icon="plus" aria-label="New note" title="New note" onClick={() => leave(() => (load(null), setListOpen(false)))} />
          </div>
          <div className="flex flex-col gap-1.5 px-2 pb-2">
            {anchor && (
              <div role="radiogroup" aria-label="Which notes" className="flex rounded-7 bg-shell p-0.5">
                {(['file', 'all'] as const).map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={scope === s} onClick={() => setScope(s)} className={cx('h-6 flex-1 rounded-6 text-12', scope === s ? 'bg-white font-medium text-ink shadow-seg' : 'text-ink-3 hover:text-ink')}>
                    {s === 'file' ? 'This file' : 'All notes'}
                  </button>
                ))}
              </div>
            )}
            <label className="flex h-7 items-center gap-1.5 rounded-7 border border-control bg-white px-2 text-ink-4">
              <Icon name="search" size={13} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes…" aria-label="Search notes" className="min-w-0 flex-1 bg-transparent text-12 text-ink outline-none" />
            </label>
          </div>
          <ul className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
            {q.isLoading ? (
              // The notes on their way: three of their shape, so the list doesn't jump when they land.
              <li aria-busy="true" aria-label="Loading" className="flex flex-col gap-2 p-2">
                {Array.from({ length: 3 }, (_, i) => (
                  <span key={i} className="flex flex-col gap-1.5 rounded-8 border border-card bg-white px-2.5 py-2">
                    <Skeleton w={`${72 - i * 12}%`} h={10} />
                    <Skeleton w={`${46 - i * 8}%`} h={8} />
                  </span>
                ))}
              </li>
            ) : !shown.length ? (
              <li className="p-3 text-center text-12 text-ink-3">{t ? 'No results' : 'No notes yet'}</li>
            ) : (
              shown.map((n) => {
                const here = n.id === openId;
                return (
                  <li key={n.id} className="relative">
                    <div className={cx('group flex items-start gap-1.5 rounded-7 px-2 py-1.5', here ? 'bg-[#DCE9D3]' : 'hover:bg-white')}>
                      <button type="button" onClick={() => leave(() => (load(n), setListOpen(false)))} className="flex min-w-0 flex-1 flex-col text-left">
                        <span className="flex items-center gap-1 truncate text-12 font-medium text-ink">
                          {n.pinned && <Icon name="pin" size={11} className="shrink-0 text-[#B4610F]" />}
                          <span className="truncate">{n.title}</span>
                        </span>
                        <span className="truncate text-11 text-ink-4">
                          {stamp(n.updatedAt)}
                          {n.page && anchor && n.resourceId === anchor.resourceId ? ` · ${anchor.word} ${n.page}` : ''}
                        </span>
                      </button>
                      <button type="button" aria-label={`Actions for ${n.title}`} onClick={() => setMenu(menu === n.id ? null : n.id)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-6 text-ink-3 hover:bg-shell">
                        <Icon name="dots" size={13} />
                      </button>
                    </div>
                    {menu === n.id && (
                      <PanelMenu onClose={() => setMenu(null)}>
                        <MenuRow onClick={() => (setMenu(null), update.mutate({ id: n.id, pinned: !n.pinned }))}>{n.pinned ? 'Unpin' : 'Pin'}</MenuRow>
                        <MenuRow onClick={() => (setMenu(null), save(`${fileName(n.title)}.txt`, `${n.title}\n\n${textOf(n.content)}\n`, 'text/plain'))}>TXT</MenuRow>
                        <MenuRow onClick={() => (setMenu(null), save(`${fileName(n.title)}.md`, markdownOf(n.title, n.content), 'text/markdown'))}>MD</MenuRow>
                        <MenuRow onClick={() => (setMenu(null), void copy(textOf(n.content)))}>Copy</MenuRow>
                        <MenuRow danger onClick={() => (setMenu(null), setAsk({ kind: 'delete', note: n }))}>
                          Delete
                        </MenuRow>
                      </PanelMenu>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}

      {/* Its windows, inside the panel. */}
      {ask?.kind === 'saveAs' && <SaveAs busy={create.isPending} onCancel={() => setAsk(null)} onSave={(name) => create.mutate(name)} />}
      {ask?.kind === 'unsaved' && (
        <PanelWindow title="Save changes?" onCancel={() => setAsk(null)}>
          <p className="text-13 text-ink-2">“{title}” has changes that aren’t saved.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => (setAsk(null), setDirty(false), ask.then())}>
              Don’t save
            </Button>
            <Button size="sm" onClick={() => setAsk(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => (open ? saveNow(() => (setAsk(null), ask.then())) : setAsk({ kind: 'saveAs' }))}>
              Save
            </Button>
          </div>
        </PanelWindow>
      )}
      {ask?.kind === 'delete' && (
        <PanelWindow title="Delete note" onCancel={() => setAsk(null)}>
          <p className="text-13 text-ink-2">Delete “{ask.note.title}”? This can’t be undone.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setAsk(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(ask.note)}>
              Delete
            </Button>
          </div>
        </PanelWindow>
      )}
    </div>
  );
}

function SaveAs({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (title: string) => void }) {
  const [name, setName] = useState('');
  const ok = name.trim().length > 0 && name.trim().length <= 200;
  return (
    <PanelWindow title="Save note as" onCancel={onCancel}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSave(name.trim());
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-12 font-medium text-ink-2">Note title</span>
          <input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Untitled note" className="h-8 rounded-7 border border-control px-2.5 text-13 text-ink outline-none focus:border-accent focus:shadow-focus-soft" />
        </label>
        <div className="flex justify-end gap-2">
          <Button size="sm" type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={!ok || busy}>
            {busy ? <Spinner size={12} /> : 'Save note'}
          </Button>
        </div>
      </form>
    </PanelWindow>
  );
}

/**
 * Esc is this window's or menu's while it's open — not the viewer's, which would close (overlay.ts openPanels, as a
 * Popover does). The innermost one answers.
 */
function useEscape(box: RefObject<HTMLElement | null>, onEscape: () => void) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    openPanels.push(el);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || openPanels[openPanels.length - 1] !== el) return;
      e.stopPropagation();
      latest.current();
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      const i = openPanels.indexOf(el);
      if (i >= 0) openPanels.splice(i, 1);
    };
  }, [box]);
}

/** A small window over the panel (not the page: it shows in full view as well). Esc or a click outside it cancels. */
function PanelWindow({ title, onCancel, children }: { title: string; onCancel: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEscape(box, onCancel);
  return (
    <div ref={box} className="absolute inset-0 z-20 flex items-center justify-center bg-black/25 p-3" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex w-full max-w-[340px] flex-col gap-3 rounded-12 bg-white p-4 shadow-pop">
        <h3 className="text-14 font-semibold text-ink">{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** A menu under its ⋯, inside the panel. */
function PanelMenu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEscape(box, onClose);
  useEffect(() => {
    const down = (e: PointerEvent) => !box.current?.parentElement?.contains(e.target as Node) && onClose();
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [onClose]);
  return (
    <div ref={box} role="menu" className="absolute right-0 top-full z-30 mt-1 flex min-w-[150px] flex-col rounded-8 border border-card bg-white p-1 shadow-pop">
      {children}
    </div>
  );
}

function MenuRow({ danger, onClick, children }: { danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cx('rounded-6 px-2.5 py-1.5 text-left text-13', danger ? 'text-danger hover:bg-[#FDECEC]' : 'text-ink hover:bg-shell')}>
      {children}
    </button>
  );
}
