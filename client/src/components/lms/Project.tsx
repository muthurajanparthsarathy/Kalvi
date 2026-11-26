'use client';

/**
 * A multi-file program (a project), as SmartCliff LMS's multi-file editor has it — its look ported (FileTree, SearchPanel,
 * MonacoTabs, the activity bar) in Kalvi's colours: the activity bar (Explorer · Search across files; clicking the open
 * one folds its panel away), the Explorer — folders and files, New file / New folder (in the folder picked), each renamed
 * or deleted from its row, names typed in place (Enter keeps it, Esc drops it) — and open files as tabs over the editor.
 * The entry file (the one that runs) has a RUN badge; for a web page it's the starred HTML file, changed by its star. It
 * runs on the server as all its files, from the entry one (Code.tsx → ProgramPane), and is kept as JSON:
 * { files, main, folders }.
 */
import { useMemo, useState } from 'react';
import { useConfirm } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { modeOf, MonacoBox } from './Monaco';

export type ProjectFile = { name: string; content: string };
export type ProjectValue = { files: ProjectFile[]; main: string; folders?: string[] };

/** A file or folder name as the server takes it: a plain relative path, no way out of its folder. */
const NAME = /^(?!\/)(?!.*\.\.)[\w\-. /]+$/;
export const projectText = (p: ProjectValue) => JSON.stringify(p);
/** A project from its answer — or, not one yet (the starter code, untouched), `start`. */
export function projectFrom(text: string | undefined, start: ProjectValue): ProjectValue {
  if (text?.startsWith('{')) {
    try {
      const p = JSON.parse(text) as ProjectValue;
      if (Array.isArray(p.files) && p.files.length) return { files: p.files, main: p.main || p.files[0]!.name, folders: p.folders ?? [] };
    } catch {
      // Not a project: the starting files.
    }
  }
  return start;
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const baseOf = (path: string) => path.split('/').pop() ?? path;
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** Each language's colour, as SmartCliff LMS marks its files (the dot on a tab, the glyph in the Explorer). */
const LANG_COLOR: Record<string, string> = {
  py: '#3776AB',
  js: '#E5B800',
  mjs: '#E5B800',
  ts: '#3178C6',
  java: '#B07219',
  cpp: '#F34B7D',
  cc: '#F34B7D',
  hpp: '#F34B7D',
  c: '#7A8EA6',
  h: '#7A8EA6',
  go: '#00ACD7',
  cs: '#178600',
  rb: '#CC342D',
  php: '#4F5D95',
  html: '#E34C26',
  htm: '#E34C26',
  css: '#563D7C',
  sql: '#E38C00',
};
const colorOf = (name: string) => LANG_COLOR[name.split('.').pop()?.toLowerCase() ?? ''] ?? null;

/** A file's glyph: code in its language's colour, anything else (data, notes) a plain page. */
function FileGlyph({ name }: { name: string }) {
  const c = colorOf(name);
  return c ? <Icon name="code" size={14} className="shrink-0" style={{ color: c }} /> : <Icon name="file" size={14} className="shrink-0 text-ink-3" />;
}

type Naming = { kind: 'file' | 'folder'; dir: string; from: string | null; text: string };

export function ProjectEditor({
  value,
  onChange,
  label,
  height = 420,
  entry = 'fixed',
  newName = 'filename.py',
  fontSize = 13,
  sideStart = 'explorer',
}: {
  value: ProjectValue;
  onChange: (v: ProjectValue) => void;
  label: string;
  height?: number | string;
  /** Kept for callers; the editor follows SmartCliff LMS's light workspace. */
  dark?: boolean;
  /** fixed: the entry file has a RUN badge (programs) · star: a starred HTML file, changed by its star (web pages). */
  entry?: 'fixed' | 'star';
  /** What a new file's name box suggests. */
  newName?: string;
  fontSize?: number;
  /** The side panel it opens with — null: folded away (one file needs no Explorer; its icon still opens it). */
  sideStart?: 'explorer' | 'search' | null;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = useState<string[]>(() => [value.main || value.files[0]?.name].filter(Boolean) as string[]);
  const [cur, setCur] = useState<string>(value.main || value.files[0]?.name || '');
  const [target, setTarget] = useState('');
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState<Naming | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The side panel: Explorer, Search, or folded away (the editor takes the room). */
  const [side, setSide] = useState<'explorer' | 'search' | null>(sideStart);
  const folders = [...new Set([...(value.folders ?? []), ...value.files.map((f) => dirOf(f.name)).filter(Boolean).flatMap((d) => d.split('/').map((_, i, all) => all.slice(0, i + 1).join('/')))])].sort();
  const file = value.files.find((f) => f.name === cur);
  const show = (name: string) => {
    setCur(name);
    setOpen((o) => (o.includes(name) ? o : [...o, name]));
  };
  const closeTab = (name: string) => {
    const left = open.filter((n) => n !== name);
    setOpen(left);
    if (cur === name) setCur(left[left.length - 1] ?? '');
  };
  const commit = () => {
    if (!naming) return;
    const text = naming.text.trim();
    if (!text) return setNaming(null);
    const path = naming.from ? join(dirOf(naming.from), text) : join(naming.dir, text);
    if (!NAME.test(text) || text.includes('/')) return setProblem('Use letters, numbers, - _ and .');
    if (naming.kind === 'file') {
      if (value.files.some((f) => f.name === path && f.name !== naming.from)) return setProblem(`${text} already exists.`);
      if (naming.from === null) {
        onChange({ ...value, files: [...value.files, { name: path, content: '' }] });
        show(path);
      } else {
        const from = naming.from;
        onChange({ ...value, files: value.files.map((f) => (f.name === from ? { ...f, name: path } : f)), main: value.main === from ? path : value.main });
        setOpen((o) => o.map((n) => (n === from ? path : n)));
        if (cur === from) setCur(path);
      }
    } else {
      if (folders.includes(path) && path !== naming.from) return setProblem(`${text} already exists.`);
      if (naming.from === null) onChange({ ...value, folders: [...(value.folders ?? []), path] });
      else {
        // A folder renamed: everything inside moves with it.
        const from = naming.from;
        const moved = (n: string) => (n === from || n.startsWith(`${from}/`) ? path + n.slice(from.length) : n);
        onChange({ files: value.files.map((f) => ({ ...f, name: moved(f.name) })), main: moved(value.main), folders: (value.folders ?? []).map(moved) });
        setOpen((o) => o.map(moved));
        setCur(moved(cur));
      }
    }
    setNaming(null);
    setProblem(null);
  };
  const removeFile = async (name: string) => {
    if (value.files.length <= 1) return;
    if (!(await confirm({ title: `Delete ${baseOf(name)}?`, action: 'Delete' }))) return;
    const files = value.files.filter((f) => f.name !== name);
    onChange({ ...value, files, main: value.main === name ? files[0]!.name : value.main });
    closeTab(name);
  };
  const removeFolder = async (dir: string) => {
    const inside = value.files.filter((f) => f.name.startsWith(`${dir}/`));
    if (inside.length && inside.length === value.files.length) return;
    if (!(await confirm({ title: `Delete folder ${baseOf(dir)} and everything inside?`, action: 'Delete' }))) return;
    const files = value.files.filter((f) => !f.name.startsWith(`${dir}/`));
    onChange({ files, main: files.some((f) => f.name === value.main) ? value.main : files[0]!.name, folders: (value.folders ?? []).filter((x) => x !== dir && !x.startsWith(`${dir}/`)) });
    setOpen((o) => o.filter((n) => !n.startsWith(`${dir}/`)));
    if (cur.startsWith(`${dir}/`)) setCur(files[0]!.name);
  };
  const startNew = (kind: 'file' | 'folder', dir: string) => {
    setNaming({ kind, dir, from: null, text: '' });
    setProblem(null);
    setShut((s) => new Set([...s].filter((x) => x !== dir)));
  };

  // ── The Explorer's rows, as SmartCliff LMS's FileTree ──
  const indent = (depth: number) => 8 + depth * 14;
  const row = 'group mx-1.5 my-px flex cursor-pointer select-none items-center gap-[7px] whitespace-nowrap rounded-6 px-2 py-[5px] text-13 text-ink-2';
  const rowButton = (title: string, icon: 'plus' | 'folderPlus' | 'edit' | 'trash', onClick: () => void, danger = false) => (
    <button type="button" title={title} aria-label={title} onClick={(e) => (e.stopPropagation(), onClick())} className={cx('flex h-5 w-5 items-center justify-center rounded-4 text-ink-4', danger ? 'hover:text-danger' : 'hover:text-accent')}>
      <Icon name={icon} size={12} />
    </button>
  );
  const nameBox = (n: Naming, depth: number) => (
    <div key="naming" className={cx(row, 'cursor-default flex-wrap')} style={{ paddingLeft: indent(depth) + (n.kind === 'file' ? 15 : 0) }}>
      <Icon name={n.kind === 'file' ? 'file' : 'folder'} size={14} className="shrink-0 text-ink-3" />
      <input
        autoFocus
        value={n.text}
        onChange={(e) => setNaming({ ...n, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.preventDefault(), commit());
          if (e.key === 'Escape') (e.preventDefault(), setNaming(null), setProblem(null));
        }}
        onBlur={commit}
        placeholder={n.kind === 'file' ? newName : 'folder name'}
        aria-label={n.kind === 'file' ? 'File name' : 'Folder name'}
        className="h-6 min-w-0 flex-1 rounded-4 border border-accent bg-white px-1 text-13 text-ink outline-none focus-visible:shadow-none"
      />
      {problem && <span className="basis-full pl-5 text-11 text-danger">{problem}</span>}
    </div>
  );
  const tree = (dir: string, depth: number): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    if (naming && naming.from === null && naming.dir === dir) rows.push(nameBox(naming, depth));
    for (const f of folders.filter((x) => dirOf(x) === dir)) {
      const isOpen = !shut.has(f);
      if (naming?.from === f) rows.push(nameBox(naming, depth));
      else
        rows.push(
          <div
            key={`d:${f}`}
            role="button"
            tabIndex={0}
            aria-expanded={isOpen}
            onClick={() => {
              setTarget(f);
              setShut((s) => {
                const n = new Set(s);
                if (!n.delete(f)) n.add(f);
                return n;
              });
            }}
            className={cx(row, target === f ? 'bg-[#F2F1ED]' : 'hover:bg-[#F5F4F0]')}
            style={{ paddingLeft: indent(depth) }}
          >
            <Icon name={isOpen ? 'chevDown' : 'chevRight'} size={13} className="shrink-0 text-ink-4" />
            <Icon name="folder" size={14} className="shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 truncate text-ink">{baseOf(f)}</span>
            <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
              {rowButton('New file', 'plus', () => startNew('file', f))}
              {rowButton('New folder', 'folderPlus', () => startNew('folder', f))}
              {rowButton('Rename', 'edit', () => (setNaming({ kind: 'folder', dir: dirOf(f), from: f, text: baseOf(f) }), setProblem(null)))}
              {rowButton('Delete', 'trash', () => void removeFolder(f), true)}
            </span>
          </div>,
        );
      if (isOpen) rows.push(...tree(f, depth + 1));
    }
    for (const x of value.files.filter((x) => dirOf(x.name) === dir).sort((a, b) => a.name.localeCompare(b.name))) {
      if (naming?.from === x.name) {
        rows.push(nameBox(naming, depth));
        continue;
      }
      const isEntry = x.name === value.main;
      const on = x.name === cur;
      rows.push(
        <div key={`f:${x.name}`} role="button" tabIndex={0} aria-current={on || undefined} title={x.name} onClick={() => (show(x.name), setTarget(dir))} className={cx(row, on ? 'bg-accent-wash' : 'hover:bg-[#F5F4F0]')} style={{ paddingLeft: indent(depth) + 15 }}>
          <FileGlyph name={x.name} />
          <span className={cx('min-w-0 flex-1 truncate text-ink', on && 'font-semibold')}>{baseOf(x.name)}</span>
          {isEntry && entry === 'fixed' && <span className="shrink-0 rounded-4 bg-[#D1FAE5] px-1 text-[10px] font-bold text-[#047857]">RUN</span>}
          {entry === 'star' && /\.html?$/i.test(x.name) && (
            <button
              type="button"
              title="Entry point (click to change)"
              aria-label={isEntry ? `${x.name} is the entry point` : `Make ${x.name} the entry point`}
              onClick={(e) => (e.stopPropagation(), onChange({ ...value, main: x.name }))}
              className={cx('flex h-5 w-5 shrink-0 items-center justify-center', isEntry ? 'text-[#E9A23B]' : 'text-ink-4 opacity-0 group-hover:opacity-100')}
            >
              ★
            </button>
          )}
          <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
            {rowButton('Rename', 'edit', () => (setNaming({ kind: 'file', dir, from: x.name, text: baseOf(x.name) }), setProblem(null)))}
            {value.files.length > 1 && rowButton('Delete', 'trash', () => void removeFile(x.name), true)}
          </span>
        </div>,
      );
    }
    return rows;
  };
  const headerButton = 'inline-flex h-7 w-7 items-center justify-center rounded-6 text-ink-3 hover:bg-[#F2F1ED] hover:text-ink';
  return (
    <div className="flex w-full min-w-0 bg-white" style={{ height }} aria-label={label}>
      {/* Activity bar — Explorer and Search; clicking the open one folds its panel away. */}
      <div className="flex w-12 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-[#FAFAF8] py-2">
        {(
          [
            { key: 'explorer', icon: 'file', label: 'Explorer' },
            { key: 'search', icon: 'search', label: 'Search across files' },
          ] as const
        ).map((b) => (
          <button
            key={b.key}
            type="button"
            aria-label={b.label}
            aria-pressed={side === b.key}
            title={side === b.key ? `Hide ${b.label.toLowerCase()}` : b.label}
            onClick={() => setSide((v) => (v === b.key ? null : b.key))}
            className={cx('flex h-9 w-9 items-center justify-center rounded-8', side === b.key ? 'bg-accent-wash text-accent-ink' : 'text-ink-3 hover:bg-[#F0EFEA]')}
          >
            <Icon name={b.icon} size={18} />
          </button>
        ))}
      </div>
      {side && (
        <nav aria-label={side === 'explorer' ? 'Explorer' : 'Search'} className="flex w-[230px] shrink-0 flex-col border-r border-line bg-white">
          {side === 'explorer' ? (
            <>
              <div className="flex shrink-0 items-center justify-between gap-1 py-1.5 pl-3.5 pr-2">
                <span className="truncate text-12 font-semibold uppercase tracking-[.06em] text-ink-2" title={`New items go in: /${target}`}>
                  Explorer
                  {target && <span className="font-mono font-medium normal-case tracking-normal text-accent"> · /{target}</span>}
                </span>
                <span className="flex items-center gap-0.5">
                  <button type="button" title={`New file in /${target}`} aria-label="New file" onClick={() => startNew('file', target)} className={headerButton}>
                    <Icon name="plus" size={16} />
                  </button>
                  <button type="button" title={`New folder in /${target}`} aria-label="New folder" onClick={() => startNew('folder', target)} className={headerButton}>
                    <Icon name="folderPlus" size={16} />
                  </button>
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-auto pb-1" onClick={(e) => e.target === e.currentTarget && setTarget('')}>
                {value.files.length || naming ? tree('', 0) : <p className="px-3 py-6 text-center text-12 text-ink-4">No files yet. Use the + buttons above.</p>}
              </div>
            </>
          ) : (
            <SearchPanel files={value.files} onOpen={show} />
          )}
        </nav>
      )}
      {/* Tabs over the editor, as SmartCliff LMS's MonacoTabs: the open one runs into the editor below. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div role="tablist" className="flex shrink-0 items-stretch overflow-x-auto bg-[#F9FAFB]">
          {open
            .filter((n) => value.files.some((f) => f.name === n))
            .map((n) => {
              const on = n === cur;
              return (
                <div key={n} title={n} onClick={() => setCur(n)} className={cx('group flex shrink-0 cursor-pointer items-center gap-2 border-b border-r border-line px-3 py-1.5', on && 'border-b-white bg-white')}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(n) ?? '#9CA3AF' }} />
                  <button type="button" role="tab" aria-selected={on} className={cx('text-12', on ? 'font-semibold text-ink' : 'text-ink-3')}>
                    {baseOf(n)}
                  </button>
                  <button type="button" aria-label={`Close ${n}`} title={`Close ${baseOf(n)}`} onClick={(e) => (e.stopPropagation(), closeTab(n))} className={cx('flex h-4 w-4 items-center justify-center rounded-4 text-ink-4 hover:bg-shell hover:text-ink', !on && 'invisible')}>
                    <Icon name="x" size={11} />
                  </button>
                </div>
              );
            })}
          {!open.length && <span className="border-b border-line px-3 py-2 text-12 text-ink-4">Open a file from the Explorer</span>}
          <span className="flex-1 border-b border-line" />
        </div>
        {file ? (
          <MonacoBox
            key={file.name}
            label={`${label}: ${file.name}`}
            language={modeOf(file.name)}
            value={file.content}
            light
            fontSize={fontSize}
            onChange={(v) => onChange({ ...value, files: value.files.map((f) => (f.name === file.name ? { ...f, content: v } : f)) })}
            height="100%"
            className="min-h-0 flex-1 rounded-none border-0"
          />
        ) : (
          <p className="flex flex-1 items-center justify-center text-13 text-ink-4">No file open</p>
        )}
      </div>
    </div>
  );
}

/** Search across files, as SmartCliff LMS's: a plain match (Aa: match case), hits grouped by file — a click opens it. */
function SearchPanel({ files, onOpen }: { files: ProjectFile[]; onOpen: (name: string) => void }) {
  const [q, setQ] = useState('');
  const [exact, setExact] = useState(false);
  const hits = useMemo(() => {
    if (!q.trim()) return [];
    const needle = exact ? q : q.toLowerCase();
    const out: Array<{ file: string; line: number; text: string; at: number }> = [];
    for (const f of files) {
      const lines = f.content.split('\n');
      for (let i = 0; i < lines.length && out.length < 200; i++) {
        const at = (exact ? lines[i]! : lines[i]!.toLowerCase()).indexOf(needle);
        if (at !== -1) out.push({ file: f.name, line: i + 1, text: lines[i]!, at });
      }
      if (out.length >= 200) break;
    }
    return out;
  }, [q, exact, files]);
  const byFile = [...new Set(hits.map((h) => h.file))];
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#FAFAFA]">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-1.5">
        <span className="text-12 font-semibold uppercase tracking-[.06em] text-ink-2">Search</span>
        <button type="button" title="Match case" aria-pressed={exact} onClick={() => setExact((v) => !v)} className={cx('h-6 rounded-4 px-1.5 text-12 font-semibold', exact ? 'bg-accent-wash text-accent-ink' : 'text-ink-3 hover:bg-shell')}>
          Aa
        </button>
      </div>
      <div className="shrink-0 px-2 pb-1 pt-2">
        <label className="flex h-7 items-center gap-1.5 rounded-6 border border-control bg-white px-2 text-ink-4 focus-within:border-accent">
          <Icon name="search" size={12} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search across files" aria-label="Search across files" className="min-w-0 flex-1 bg-transparent text-12 text-ink outline-none focus-visible:shadow-none" />
          {q && (
            <button type="button" title="Clear" onClick={() => setQ('')} className="text-ink-4 hover:text-ink">
              <Icon name="x" size={11} />
            </button>
          )}
        </label>
      </div>
      <p className="shrink-0 px-2 text-11 text-ink-4">{q.trim() ? `${hits.length} result${hits.length === 1 ? '' : 's'}${hits.length >= 200 ? ' (limit)' : ''} in ${byFile.length} file${byFile.length === 1 ? '' : 's'}` : 'Type to search…'}</p>
      <div className="min-h-0 flex-1 overflow-auto py-1">
        {byFile.map((name) => (
          <div key={name}>
            <div className="truncate px-2 py-1 text-11 font-semibold text-ink-2" title={name}>
              {baseOf(name)} <span className="font-normal text-ink-4">{dirOf(name) && `/${dirOf(name)}`}</span>
            </div>
            {hits
              .filter((h) => h.file === name)
              .map((h, i) => (
                <button key={i} type="button" onClick={() => onOpen(h.file)} className="flex w-full items-center gap-2 px-3 py-0.5 text-left font-mono text-12 hover:bg-accent-row">
                  <span className="shrink-0 text-ink-4">{h.line}</span>
                  <span className="truncate text-ink">
                    {h.text.slice(0, h.at)}
                    <mark className="bg-[#FDE68A] p-0">{h.text.slice(h.at, h.at + q.length)}</mark>
                    {h.text.slice(h.at + q.length)}
                  </span>
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
