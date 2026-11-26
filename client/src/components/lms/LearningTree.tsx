'use client';

/**
 * A course's Resources page. With `tabs`, each outline item opens on the course's tabs — a Learning tabs course's own,
 * or a structure-grid course's teaching elements (Learn, Practical, Practice, Test your skills …) — each tab holding its
 * written page, its files and its work. Without, a Tree course's plain tree: modules and topics, and under each what's
 * on it, folders, files, links, pages, assignments and assessments, in one list. One Add activity button on every item opens a window of all
 * that can go there, only what the course's Resource types allow, and the choice opens the usual upload or form.
 * The outline itself (adding, moving, renaming items) is OutlineEditor's; this is what hangs under each item.
 * Two views, switched by buttons and remembered on this browser: all of it as one tree, or the outline in a sidebar with
 * the picked item's activities on the right (which item is in the address, ?node=). Each row there has the tree's tools:
 * add, edit, move, remove behind ⋯ (always in view), and a grip to drag it.
 * One Edit mode switch serves both views: off, staff read the course with no buttons for changing it; on, they all show.
 * A Learning tabs course (`tabs`) is the sidebar view only, and its right side is the item's ten fixed tabs (Learn, Why,
 * Deep … Practice): each tab's page in that tab's own format (TabPage.tsx), staff writing it in Edit mode; files and
 * exercises added to a tab show under it, and the item's Practice questions and its test under every tab.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, EmptyState, MenuItem, Popover, SearchInput, Segmented, Select, Toggle, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { pageZoom } from '@/lib/zoom';
import { filled, formatOf, hasPage, type PageContent, type Section } from '@/lib/tabFormats';
import type { Content } from '@/lib/lms';
import { useGoBack } from '@/lib/back';
import { openExam, takeOf, useHandIns } from '@/lib/exam';
import { CERTIFICATION, CONTENT, fileSize, withSeq, flatOutline, levelName, contentTabs, WORK_TABS, REFERENCE, RES_KIND, resourceOffers, treeOf, useActivities, useResources, type ActivityItem, type CourseDetail, type OutlineNode, type OutlineTree, type Phase, type ResKind, type Resource, type ResourceFolder, tabTakes, type TabAllow, courseTypes, trailOf, workOfTab, assessmentsOf } from '@/lib/lms';
import { editorHref } from '@/lib/studio';
import { ActivityMenu, SettingsFor } from './Activities';
import { ActivityStatusPill, PageSkeleton, RowsSkeleton, SeqName, StudentStatePill } from './Bits';
import { WorkTable } from './WorkTable';
import { FileTable } from './FileTable';
import { NotesWindow } from './NotesPanel';
import { CourseOverview } from './CourseOverview';
import { ActivityForm } from './ExerciseForm';
import { ExerciseLauncher } from './ExerciseLauncher';
import type { ExerciseSeed } from '@/lib/exerciseTemplates';
import { ActivityWorkspace } from './ActivityWorkspace';
import { CertificationPage } from './Certification';
import { isSkillTab, SkillTab } from './SkillTest';
import { AddNodeDialog } from './AddNode';
import { EditNode, NO_PEDAGOGY, OutlineEditor, useOutlineDrag, useOutlineTools } from './Outline';
import { isList, KIND_HINT, KIND_ICON, TabPageEditor, TabPageView, useFilledTabs, useTabPages } from './TabPage';
import { EXT, FolderDialog, InlineResource, KIND_BADGE, ProgressDrawer, ResourceDialog, SUBS, subOf, UploadDialog, useOpened, type Sub, type UploadKind } from './Resources';
import { ResourceMcqs } from './ResourceMcqs';
import { placeKindOf, viewOf } from './ResourceStage';
import { TreeBranch, TreeRow, type RowExtras } from './ResourceWorkspace';

/** Where something is being added: an outline item (null: the whole course), and a folder on it. */
/** Where something new goes: an item, a folder, and in a Learning tabs course the tab (its element). */
type Place = { nodeId: string | null; folderId: string | null; element?: string | null };
type View = 'tree' | 'side';
const TAB_ICON: Record<string, IconName> = { Learn: 'book', Why: 'help', Deep: 'layers', Visual: 'image', Try: 'code', Challenge: 'trophy', Project: 'folder', Recall: 'brain', Time: 'clock', Practice: 'dumbbell', Practical: 'laptop', 'Test your skill': 'trophy', Assignment: 'edit', Assessment: 'circleCheck', Mock: 'clipboard' };
/**
 * A Learning tabs course opened as its lessons (CourseSectionPage): the page's own row across the top — Back, which the
 * page decides where it goes, and what sits on the right of it (All actions, or a student's course pages).
 */
/**
 * `backHref`: where "Back to courses" goes — My courses for a learner, the course list for staff. `homeHref`: where the
 * course's name in the crumbs goes back to (staff: the course's home; none: its overview here).
 */
export type LessonFrame = { backHref: string; homeHref?: string; actions: ReactNode };

/** "Back to courses": a small text link, the arrow before it. */
const BACK_LINK = 'inline-flex w-fit items-center gap-1.5 rounded-[4px] text-[14px] font-medium leading-5 text-ink-3 transition-colors hover:text-ink hover:underline hover:underline-offset-2 focus-visible:shadow-focus';
/** The lesson page's colours: the learning style picked, the lesson picked in the outline, the outline's side. */
const FOREST = '#063314';
// A student's assessment from the outline: its instructions and Start, as its own window shows them — loaded when one opens.
const ExamIntro = dynamic(() => import('./Answering').then((m) => m.ExamIntro), { ssr: false });
// Add activity → Animation's window — the studio's own create forms, loaded when it opens.
const NewAnimation = dynamic(() => import('@/components/studio/StudioHome').then((m) => m.NewAnimationDialog), { ssr: false });
const SAGE = '#DCE9D3';
const OUTLINE_KEY = 'lms.outlineHidden';
/** How wide the outline was last dragged to, in px — kept per browser. */
const OUTLINE_W_KEY = 'lms.outlineWidth';
const OUTLINE_W = { min: 220, max: 520, start: 300 };
/** Below this the outline is a drawer over the lesson (the same width as the app's own sidebar switch). */
const NARROW = '(max-width: 899.98px)';
/** One tab on an item: its page, and the files and exercises added to it. */
type TabSpec = { key: string; label: string; icon: IconName; page: PageContent | undefined; res: Resource[]; acts: ActivityItem[] };
const VIEW_KEY = 'lms.courseView';
const EDIT_KEY = 'lms.courseEdit';
/** What the Add window offers, in groups: a tab's lesson sections, work students do, and material to read or watch. */
type TileGroup = 'part' | 'activity' | 'resource';
type Tile = { key: string; group: TileGroup; title: string; hint: string; badge: ReactNode; tone: string; go: () => void };
const TILE_GROUPS: Array<{ key: TileGroup; label: string; hint: string }> = [
  { key: 'part', label: 'Notion', hint: 'Parts of this tab’s page' },
  { key: 'activity', label: 'Activities', hint: 'Work students hand in or take' },
  { key: 'resource', label: 'Resources', hint: 'Files, links and pages to read or watch' },
];

const FOLDER_TONE = 'bg-[#FFF6D8] text-[#9A7400]';
/** Work students do, shown like a file: only its badge has colour, the same as in the Add activity window. */
const WORK = {
  ASSIGNMENT: { word: 'Assignment', icon: 'edit', tone: 'bg-[#FDEBF6] text-[#A33A84]' },
  ASSESSMENT: { word: 'Assessment', icon: 'check', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
} as const;

/** A resource's badge and what it is, in words: each kind has the colour it has in the Add activity window. */
function looksOf(r: Resource): { badge: ReactNode; tone: string; what: string } {
  if (r.kind === 'VIDEO') return { badge: <Icon name="play" size={15} />, tone: 'bg-ask-wash text-ask', what: 'Video link' };
  if (r.kind === 'LINK') return { badge: <Icon name="external" size={15} />, tone: 'bg-[#E6F3FF] text-[#1F6CB0]', what: 'Web link' };
  if (r.kind === 'NOTE') return { badge: <Icon name="edit" size={15} />, tone: 'bg-accent-row text-accent-ink', what: 'Page' };
  const ext = r.fileName?.split('.').pop()?.toLowerCase() ?? '';
  if (r.tags.includes(REFERENCE.tag)) return { badge: <Icon name="book" size={15} />, tone: REFERENCE.tone, what: `Reference${ext ? ` · ${ext.toUpperCase()}` : ''} · ${fileSize(r.fileSize)}` };
  const k = (Object.keys(EXT) as ResKind[]).find((x) => EXT[x].includes(ext));
  // Published from the animation studio without a video file: the lesson plays the animation itself.
  if (k === 'video' && r.stepPlayer && !r.fileSize) return { badge: KIND_BADGE.video.text, tone: KIND_BADGE.video.tone, what: 'Animation' };
  const size = r.fileSize ? ` · ${fileSize(r.fileSize)}` : '';
  return k ? { badge: KIND_BADGE[k].text, tone: KIND_BADGE[k].tone, what: `${RES_KIND[k].label}${size}` } : { badge: <Icon name="file" size={15} />, tone: 'bg-shell text-ink-2', what: `File${size}` };
}

function DotsMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  return (
    <Popover
      role="menu"
      label={label}
      align="right"
      width={220}
      trigger={({ toggle, ref }) => (
        <Button ref={ref} size="icon" variant="ghost" aria-label={label} onClick={toggle}>
          <Icon name="dots" size={14} />
        </Button>
      )}
    >
      {(close) => <div className="flex flex-col p-1">{children(close)}</div>}
    </Popover>
  );
}

/** A kind's badge (a tab's kinds: Resources.tsx SUBS), in the colours it has in the Add activity window. */
function subBadge(s: Sub): { badge: ReactNode; tone: string } {
  if (s === 'notion') return { badge: <Icon name="layers" size={14} />, tone: 'bg-[#EAF2FF] text-[#1F6CB0]' };
  if (s === 'link') return { badge: <Icon name="external" size={13} />, tone: 'bg-[#E6F3FF] text-[#1F6CB0]' };
  if (s === 'reference') return { badge: <Icon name="book" size={13} />, tone: REFERENCE.tone };
  if (s === 'file') return { badge: <Icon name="file" size={13} />, tone: 'bg-shell text-ink-2' };
  return { badge: KIND_BADGE[s].text, tone: KIND_BADGE[s].tone };
}
type SubEntry = { key: Sub; label: string; count: number };
/** A file kind shown one file at a time, at full size (a list to change it), or as a list, each opening in the viewer. */
type FileView = 'full' | 'list';
const FILE_VIEW_KEY = 'lms.fileView';

/**
 * A tab's kinds, under it while the mouse is on it (or ↓ on it; a tap on a touch screen): Notion, PDF, PPT … each with
 * how many. Picking one opens the tab on it. In a layer of its own, as the bar scrolls sideways and would clip it.
 */
function KindMenu({ at, entries, picked, onPick, onKeep, onLeave, onClose, menuRef }: { at: { left: number; top: number; width: number }; entries: SubEntry[]; picked: Sub | null; onPick: (s: Sub) => void; onKeep: () => void; onLeave: () => void; onClose: (refocus: boolean) => void; menuRef: RefObject<HTMLDivElement | null> }) {
  // Under the middle of its tab, however wide the tab is (one tab alone fills the bar).
  const width = Math.min(260, Math.max(200, at.width));
  const left = Math.max(8, Math.min(at.left + (at.width - width) / 2, window.innerWidth / pageZoom() - width - 8));
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose(true);
      return;
    }
    if (e.key === 'Tab') return onClose(false);
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  };
  return createPortal(
    <div ref={menuRef} role="menu" aria-label="What to show" onMouseEnter={onKeep} onMouseLeave={onLeave} onKeyDown={move} className="fixed z-[70] flex flex-col rounded-10 border border-card bg-white p-1 shadow-pop" style={{ left, top: at.top, width }}>
      {entries.map((s) => {
        const look = subBadge(s.key);
        const on = s.key === picked;
        return (
          <button
            key={s.key}
            type="button"
            role="menuitem"
            onClick={() => onPick(s.key)}
            className={cx('flex items-center gap-2.5 rounded-7 px-2 py-1.5 text-left text-13 focus-visible:shadow-focus', on ? 'font-medium text-ink' : 'text-ink-2 hover:bg-shell')}
            style={on ? { background: SAGE } : undefined}
          >
            <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-6 text-[9px] font-bold', look.tone)}>{look.badge}</span>
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            {s.key !== 'notion' && <span className="num shrink-0 text-12 text-ink-4">{s.count}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

/**
 * The open style's kinds — Notion, PDF, PPT, Video … — as tabs under the cards, each with how many; click one to show
 * it. `right`: Full / List and the Add button, on the same row (above the tabs on a phone).
 */
function KindTabs({ entries, picked, onPick, right }: { entries: SubEntry[]; picked: Sub; onPick: (s: Sub) => void; right?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-2 border-b border-[#E6E6E3] min-[641px]:flex-row min-[641px]:items-stretch min-[641px]:gap-3">
      {/* Too many to fit: the row slides sideways, with no scroll bar showing. */}
      <div role="tablist" aria-label="What to show" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {entries.map((s) => {
          const look = subBadge(s.key);
          const on = s.key === picked;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="lesson-panel"
              onClick={() => onPick(s.key)}
              className={cx('group relative flex min-h-10 shrink-0 items-center gap-2 px-3 text-13 transition-colors focus-visible:shadow-focus', on ? 'font-semibold text-ink' : 'font-medium text-ink-3 hover:text-ink')}
            >
              <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[8px] font-bold', look.tone)}>{look.badge}</span>
              {s.label}
              {s.key !== 'notion' && <span className={cx('num rounded-full px-1.5 text-11', on ? 'bg-[#E3EEE5] text-[#063314]' : 'bg-shell text-ink-4')}>{s.count}</span>}
              {/* The picked one's underline: on the row's line, rounded at its ends; a faint one on hover. */}
              <span aria-hidden className={cx('absolute inset-x-2 bottom-0 h-[2.5px] rounded-full transition-colors', on ? 'bg-[#1F6B3A]' : 'bg-transparent group-hover:bg-[#D9DED9]')} />
            </button>
          );
        })}
      </div>
      {right && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 min-[641px]:pb-2">{right}</div>}
    </div>
  );
}

/**
 * The learning styles as cards — Learn, Practical, Practice, Test your skill (or Why, Deep … Mock, the whole course: its
 * Overview first) — each bordered, its icon beside its name; the one picked solid dark green. Up to four share the
 * row (two to a row on a phone); more slide sideways on a wide screen. Arrow keys, Home and End move along them. Staff see
 * a dot on a style with something in it.
 * A style with more than its Notion shows its kinds under it on hover (KindMenu); ↓ opens them from the keyboard.
 */
/** Up to four styles share the row, each card the same width. */
const COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

function ModeBar({ items, current, onPick, dot, kindsOf, sub, onSub }: { items: Array<{ key: string; label: string; icon: IconName }>; current: string; onPick: (key: string) => void; dot: (key: string) => boolean; kindsOf?: (key: string) => SubEntry[]; sub?: Sub; onSub?: (key: string, s: Sub) => void }) {
  const [menu, setMenu] = useState<{ key: string; at: { left: number; top: number; width: number } } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | null>(null);
  const keep = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const leave = () => {
    keep();
    timer.current = window.setTimeout(() => setMenu(null), 160);
  };
  // A menu only where there's a choice: Notion and a kind of file, or files of two kinds.
  const menuFor = (key: string) => {
    const e = kindsOf?.(key) ?? [];
    return e.length > 1 || (e.length === 1 && e[0]!.key !== 'notion') ? e : null;
  };
  const openMenu = (key: string, el: HTMLElement) => {
    keep();
    if (!menuFor(key)) return setMenu(null);
    const z = pageZoom();
    const r = el.getBoundingClientRect();
    setMenu({ key, at: { left: r.left / z, top: r.bottom / z + 4, width: r.width / z } });
  };
  const close = (refocus: boolean) => {
    const key = menu?.key;
    setMenu(null);
    if (refocus && key) document.getElementById(`mode-${key}`)?.focus();
  };
  // Gone when the page or the bar scrolls (it would be left behind), the window changes size, or a click lands elsewhere.
  useEffect(() => {
    if (!menu) return;
    const off = () => setMenu(null);
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !document.getElementById(`mode-${menu.key}`)?.contains(t)) setMenu(null);
    };
    window.addEventListener('scroll', off, true);
    window.addEventListener('resize', off);
    document.addEventListener('pointerdown', down);
    return () => {
      window.removeEventListener('scroll', off, true);
      window.removeEventListener('resize', off);
      document.removeEventListener('pointerdown', down);
    };
  }, [menu]);
  useEffect(() => keep, []);
  const entries = menu ? menuFor(menu.key) : null;
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' && e.target instanceof HTMLElement && e.target.id.startsWith('mode-')) {
      const key = e.target.id.slice(5);
      if (!menuFor(key)) return;
      e.preventDefault();
      openMenu(key, e.target);
      requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus());
      return;
    }
    const at = items.findIndex((x) => x.key === current);
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = items[(to + items.length) % items.length];
    if (!next) return;
    setMenu(null);
    onPick(next.key);
    requestAnimationFrame(() => document.getElementById(`mode-${next.key}`)?.focus());
  };
  const few = items.length <= 4;
  return (
    <div
      role="tablist"
      aria-label="Learning style"
      onKeyDown={move}
      className={cx(
        'min-w-0 gap-3 max-[640px]:grid max-[640px]:gap-2',
        items.length === 1 ? 'max-[640px]:grid-cols-1' : 'max-[640px]:grid-cols-2',
        few ? cx('grid', COLS[items.length]) : 'flex overflow-x-auto p-0.5 [scrollbar-width:thin] max-[640px]:overflow-visible',
      )}
    >
      {entries && menu && (
        <KindMenu
          at={menu.at}
          entries={entries}
          picked={menu.key === current ? (sub ?? null) : null}
          menuRef={menuRef}
          onKeep={keep}
          onLeave={leave}
          onClose={close}
          onPick={(s) => {
            const key = menu.key;
            setMenu(null);
            onSub?.(key, s);
            requestAnimationFrame(() => document.getElementById(`mode-${key}`)?.focus());
          }}
        />
      )}
      {items.map((t) => {
        const here = t.key === current;
        const kinds = !!menuFor(t.key);
        return (
          <button
            key={t.key}
            id={`mode-${t.key}`}
            type="button"
            role="tab"
            aria-selected={here}
            aria-controls="lesson-panel"
            aria-haspopup={kinds ? 'menu' : undefined}
            aria-expanded={kinds ? menu?.key === t.key : undefined}
            tabIndex={here ? 0 : -1}
            title={kinds ? undefined : formatOf(t.key).blurb}
            onMouseEnter={(e) => openMenu(t.key, e.currentTarget)}
            onMouseLeave={leave}
            onClick={(e) => (onPick(t.key), kinds && openMenu(t.key, e.currentTarget))}
            className={cx(
              'relative flex h-[60px] min-w-0 items-center gap-3 rounded-[8px] border px-4 text-left text-[15px] leading-none transition-colors focus-visible:z-[1] focus-visible:shadow-focus max-[640px]:h-[52px] max-[640px]:gap-2.5 max-[640px]:px-3 max-[640px]:text-14',
              !few && 'min-w-[170px] flex-1 shrink-0 max-[640px]:min-w-0',
              here ? 'border-transparent font-semibold text-white' : 'border-[#DCDFDA] bg-white font-medium text-ink hover:border-[#C3CBC2] hover:bg-[#F7F9F5]',
            )}
            style={here ? { background: FOREST } : undefined}
          >
            <Icon name={t.icon} size={20} strokeWidth={1.6} className="shrink-0" />
            {/* Two lines rather than cut short, where four share a narrow row. */}
            <span className="line-clamp-2 min-w-0 flex-1 leading-[1.2]">{t.label}</span>
            {!here && dot(t.key) && (
              <>
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3E8E5A]" />
                <span className="sr-only">(has content)</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The window behind Add activity: everything that can go here, to search or narrow down. */
function AddAnything({ tiles, where, onClose }: { tiles: Tile[]; where: string; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | TileGroup>('all');
  const t = search.trim().toLowerCase();
  const matches = (x: Tile) => !t || `${x.title} ${x.hint}`.toLowerCase().includes(t);
  // The groups it has, each under its own heading — Assignment and Assessment are Activities, never Resources.
  const present = TILE_GROUPS.filter((g) => tiles.some((x) => x.group === g.key));
  const sections = present
    .filter((g) => tab === 'all' || g.key === tab)
    .map((g) => ({ ...g, items: tiles.filter((x) => x.group === g.key && matches(x)) }))
    .filter((g) => g.items.length > 0);
  const only = present.length === 1 ? present[0]!.key : null;
  const title = only === 'resource' ? 'Add a resource' : only === 'activity' ? 'Add an activity' : only === 'part' ? 'Add to its page' : 'Add an activity or resource';
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={860} title={title} description={`Adds to ${where}`}>
      <div className="flex flex-col gap-4">
        <SearchInput value={search} onChange={setSearch} label="Search" placeholder="Search" className="h-9" />
        {present.length > 1 && (
          <Segmented<'all' | TileGroup>
            label="What to show"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[{ value: 'all', label: 'All' }, ...present.map((g) => ({ value: g.key, label: `${g.label} · ${tiles.filter((x) => x.group === g.key).length}` }))]}
          />
        )}
        {sections.length ? (
          sections.map((g) => (
            <section key={g.key} aria-label={g.label} className="flex flex-col gap-2">
              {present.length > 1 && (
                <header className="flex flex-wrap items-baseline gap-x-2 border-b border-line-soft pb-1.5">
                  <h3 className="text-13 font-semibold text-ink">{g.label}</h3>
                  <span className="text-12 text-ink-4">{g.hint}</span>
                </header>
              )}
              <div className="grid grid-cols-4 gap-2.5 max-[760px]:grid-cols-3 max-[520px]:grid-cols-2">
                {g.items.map((x) => (
                  <button key={x.key} type="button" onClick={x.go} title={x.hint} className="flex min-w-0 flex-col items-center gap-2 rounded-10 border border-card bg-white px-2 py-3.5 text-center hover:border-ink hover:bg-subtle">
                    <span className={cx('flex h-11 w-11 items-center justify-center rounded-10 text-11 font-bold', x.tone)}>{x.badge}</span>
                    <span className="text-13 font-medium text-ink">{x.title}</span>
                  </button>
                ))}
              </div>
            </section>
          ))
        ) : (
          <p className="py-6 text-center text-13 text-ink-3">Nothing matches.</p>
        )}
      </div>
    </Dialog>
  );
}

export function LearningTree({ detail, resources, activities, onOpen, tabs = false, frame }: { detail: CourseDetail; resources: Resource[]; activities: ActivityItem[]; onOpen: (r: Resource, mcqEdit?: boolean) => void; tabs?: boolean; frame?: LessonFrame }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { course, can, outline } = detail;
  // Work is answered in its own window (Answering.tsx): what's handed in there shows here at once.
  useHandIns();
  const resQ = useResources(course.id);
  const folders = resQ.data?.folders ?? [];
  // The course's work, asked for here too (the page's own request): to know when it's all in.
  const actsQ = useActivities(course.id);
  // A Learning tabs course's tabs: the ones it keeps (course form), in order.
  const courseTabs = contentTabs(course);
  const opened = useOpened(course.id);
  // A Learning tabs course: which tabs are written, course-wide.
  const filledQ = useFilledTabs(course.id, tabs);
  /** A part of a tab's page asked for from Add activity: its block opens on the page to write. */
  const [insert, setInsert] = useState<{ tab: string; key: string } | null>(null);
  // What each tab takes — a grid course's elements start from their name, so Practical and Practice are tabs of work.
  const types = courseTypes(course);
  const offers = resourceOffers(types);
  const canAdd = can.addResources || can.addActivities;
  const menu = can.staff && (can.editActivities || can.deleteActivities);
  const canEdit = can.staff && (canAdd || can.outline || can.editResources || can.deleteResources || menu);

  // `noParts`: the window opened from a page's Add a block — files and work only (the page's parts are in that menu).
  const [adding, setAdding] = useState<(Place & { only?: 'resource'; noParts?: boolean }) | null>(null);
  // Add activity → Animation: Create manually / Generate automatically, in a window here (not the studio's page).
  const [animating, setAnimating] = useState<{ nodeId: string | null; element: string | null; folderId: string | null } | null>(null);
  /** A Tabs course: the I Do resource on show. */
  const [shownId, setShownId] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ kind: UploadKind; at: Place } | null>(null);
  const [writing, setWriting] = useState<{ kind: Resource['kind']; at: Place } | null>(null);
  const [folderForm, setFolderForm] = useState<{ folder?: ResourceFolder; at: Place } | null>(null);
  // `outline`: added from an outline item's ⋯ (Add assessment) — in no tab, listed under the item, opened there.
  // `chosen`: how, from the launcher (ExerciseLauncher) — no seed: from scratch; a template's or a sentence's seed, made
  // at once and opened on its questions when `create`. Until then the launcher is what shows.
  const [exercise, setExercise] = useState<{ phase: Phase; at: Place; content?: Content; outline?: boolean; chosen?: { seed?: ExerciseSeed; create: boolean } } | null>(null);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [watching, setWatching] = useState<Resource | null>(null);
  // A resource's MCQs, all of them (its ⋯ menu): the window over the lesson.
  const [mcqsOf, setMcqsOf] = useState<Resource | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());
  // "Back to courses": the page before this one, as the browser's own back arrow would — the course list only when the
  // lesson was opened cold, straight from a link. A button, not a link: a link would show an address Back won't go to.
  const back = useGoBack();

  // The view, kept on this browser: it's a way of reading, not part of the course.
  const [view, setView] = useState<View>('tree');
  const [editOn, setEditOn] = useState(false);
  // Notes from the top row (NotesWindow): open or not, and whether the note in it has changes not saved. Notes are for
  // the course's own people — students and its teachers (editors, assistants); an admin who runs it from outside (no
  // role in it) doesn't get the button.
  const notesOn = detail.role !== null;
  const [notesWin, setNotesWin] = useState(false);
  const notesDirty = useRef(false);
  const onNotesDirty = useCallback((d: boolean) => void (notesDirty.current = d), []);
  const toggleNotes = async () => {
    if (!notesWin) return setNotesWin(true);
    if (!notesDirty.current || (await confirm({ title: 'Leave without saving your note?', body: 'Its changes aren’t saved.', action: 'Leave' }))) setNotesWin(false);
  };
  const [fileView, setFileView] = useState<FileView>('full');
  const [newItem, setNewItem] = useState<{ parentId: string | null; after: string | null } | null>(null);
  const [editItem, setEditItem] = useState<OutlineNode | null>(null);
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'side') setView('side');
      if (localStorage.getItem(EDIT_KEY) === 'on') setEditOn(true);
      if (localStorage.getItem(FILE_VIEW_KEY) === 'list') setFileView('list');
    } catch {
      /* no storage: the tree it is */
    }
  }, []);
  const pickFileView = (v: FileView) => {
    setFileView(v);
    try {
      localStorage.setItem(FILE_VIEW_KEY, v);
    } catch {
      /* no storage: it just isn't remembered */
    }
  };
  const pickView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* no storage: it just isn't remembered */
    }
  };
  const pickEdit = (v: boolean) => {
    setEditOn(v);
    try {
      localStorage.setItem(EDIT_KEY, v ? 'on' : 'off');
    } catch {
      /* no storage: it just isn't remembered */
    }
  };
  // With no outline yet there's nothing to read, only to add.
  const on = canEdit && (editOn || !outline.length);
  const adds = canAdd && on;
  // A file opened in the viewer (List, the tree, its ⋯ menu): + Add MCQ there too for staff who change resources, in Edit mode.
  const openFile = (r: Resource) => onOpen(r, on && can.editResources);
  // The sidebar view's item.
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  /** This page as it is — topic, tab and all — for the animation studio's Back to return to. */
  const hereHref = () => `${pathname}${params.toString() ? `?${params.toString()}` : ''}`;
  // The exercise open in the panel (?ex=…) — the page around it doesn't change.
  const openEx = params.get('ex');
  const pickExercise = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set('ex', id);
    else next.delete('ex');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  // An assessment of the outline open on the right (?test=…), on its item.
  const openTestId = params.get('test');
  const openTest = (nodeId: string | null, id: string | null) => {
    const next = new URLSearchParams(params.toString());
    next.set('node', nodeId ?? 'course');
    if (id) next.set('test', id);
    else next.delete('test');
    next.delete('ex');
    next.delete('common');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  // The course's own pages at the foot of the outline, on the right (?common=…): its Assessments, its Certification.
  const openCommon = params.get('common');
  const goCommon = (to: 'assessments' | 'certification') => {
    const next = new URLSearchParams(params.toString());
    next.set('node', 'course');
    next.set('common', to);
    for (const k of ['test', 'ex', 'tab', 'show']) next.delete(k);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  // On a Learning tabs course, an assessment in no tab is one of the outline's: listed under its item, not in a tab.
  const outlineTest = (a: ActivityItem) => tabs && a.kind === 'ASSESSMENT' && !a.element;
  /**
   * Staff open an exercise to manage it on this page, where it lives — the certification test on its page, one of the
   * outline's in its place, any other in its tab's panel — so the syllabus and the tabs stay as they are (its own page,
   * ActivityPage, sends staff here too).
   */
  const manage = (a: ActivityItem) => {
    if (a.nodeId === null && a.element === CERTIFICATION) return goCommon('certification');
    if (outlineTest(a)) return openTest(a.nodeId, a.id);
    const next = new URLSearchParams(params.toString());
    next.set('node', a.nodeId ?? 'course');
    const tab = homeOf(a.element, a.kind);
    if (tab) next.set('tab', tab);
    else next.delete('tab');
    next.set('ex', a.id);
    for (const k of ['test', 'common', 'show']) next.delete(k);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const testsOn = (nodeId: string | null) => activities.filter((a) => a.nodeId === nodeId && outlineTest(a));
  // Where the course takes them (course details → Assessments): inside items of these levels, and common ones.
  const places = assessmentsOf(course.resourceTypes, course.levelNames.length);
  // Its certification test: a common one marked Certification — one (the first, were there ever more); a draft staff's only.
  const certTest = tabs ? (activities.find((a) => a.nodeId === null && a.kind === 'ASSESSMENT' && a.element === CERTIFICATION) ?? null) : null;
  const certShown = certTest && (can.staff || certTest.status !== 'DRAFT') ? certTest : null;
  const addCert = () => setExercise({ phase: 'YOU_DO', at: { nodeId: null, folderId: null, element: CERTIFICATION }, outline: true });
  // The common ones' list in the outline: open, unless put away.
  const [commonOpen, setCommonOpen] = useState(true);
  const tree = useMemo(() => treeOf(outline), [outline]);
  /**
   * Going to an item (null: the course overview) — on one of its tabs, if asked. Reading (not in Edit mode), an item with
   * nothing of its own opens the first item inside it that has something (landOn).
   */
  const go = (id: string | null, tab?: string) => {
    const next = new URLSearchParams(params.toString());
    const to = id === null ? null : landOn(id);
    next.set('node', to ?? 'course');
    next.delete('test');
    next.delete('common');
    // The overview has no tabs; another item keeps the tab picked.
    if (tab) next.set('tab', tab);
    else if (to === null) next.delete('tab');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  // Moved into another item: that one opens, showing it.
  const tools = useOutlineTools(detail, go);
  const drag = useOutlineDrag(tools);

  const refresh = () => (void qc.invalidateQueries({ queryKey: ['lms', 'resources', course.id] }), void qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] }));
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const del = useMutation({ mutationFn: (r: Resource) => api.del(`/lms/courses/${course.id}/resources/${r.id}`), onSuccess: () => (toast({ message: 'Removed' }), refresh()), onError: fail });
  const delFolder = useMutation({ mutationFn: (f: ResourceFolder) => api.del(`/lms/courses/${course.id}/resources/folders/${f.id}`), onSuccess: () => (toast({ message: 'Folder removed' }), refresh()), onError: fail });
  const show = useMutation({
    mutationFn: (r: Resource) => api.put(`/lms/courses/${course.id}/resources/${r.id}`, { title: r.title, description: r.description, url: r.url, body: r.body, nodeId: r.nodeId, visible: !r.visible, download: r.download, folderId: r.folderId, tags: r.tags, element: r.element }),
    onSuccess: (_x, r) => (toast({ message: r.visible ? 'Hidden from students' : 'Students see it now' }), refresh()),
    onError: fail,
  });

  /** A folder's path, for saying where something goes. */
  const pathOf = (id: string | null): string[] => {
    const f = folders.find((x) => x.id === id);
    return f ? [...pathOf(f.parentId), f.name] : [];
  };
  const whereOf = (at: Place) => [at.nodeId ? (outline.find((n) => n.id === at.nodeId)?.title ?? 'this item') : 'the whole course', ...pathOf(at.folderId)].join(' / ') + (at.element ? ` — ${at.element}` : '');
  /** Everything inside a folder, however deep. */
  const insideOf = (id: string) => {
    const ids = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const f of folders) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          grew = true;
        }
      }
    }
    return { files: resources.filter((r) => r.folderId && ids.has(r.folderId)).length, folders: ids.size - 1 };
  };

  const onItem = (nodeId: string | null) => ({
    tops: folders.filter((f) => f.nodeId === nodeId && !f.parentId),
    files: resources.filter((r) => r.nodeId === nodeId && !r.folderId),
    work: activities.filter((a) => a.nodeId === nodeId),
  });
  /** What shows on an item's own line: the folders, files and work on it. */
  const countOf = (nodeId: string | null) => {
    if (tabs) return resources.filter((r) => r.nodeId === nodeId).length + activities.filter((a) => a.nodeId === nodeId).length + (filledQ.data?.filled ?? []).filter((f) => f.nodeId === nodeId && courseTabs.includes(f.tab)).length;
    const { tops, files, work } = onItem(nodeId);
    return tops.length + files.length + work.length;
  };
  // The sidebar view's item: asked for in the address; else a Learning tabs course opens on its overview, any other on
  // the first item with something on it — nobody should land on an empty page.
  const firstFilled = (list: OutlineTree[]): string | null => {
    for (const n of list) {
      const found = countOf(n.id) > 0 ? n.id : firstFilled(n.children);
      if (found) return found;
    }
    return null;
  };
  /** An item of the outline, with what's under it. */
  const nodeOf = (id: string, list: OutlineTree[] = tree): OutlineTree | null => {
    for (const n of list) {
      if (n.id === id) return n;
      const found = nodeOf(id, n.children);
      if (found) return found;
    }
    return null;
  };
  /**
   * Where reading an item lands: itself, if it has something of its own; else the first item inside it that has
   * something; else (nothing anywhere inside) its first item at the last level. In Edit mode, the item itself — that's
   * where things are added to it.
   */
  const landOn = (id: string): string => {
    const n = on ? null : nodeOf(id);
    if (!n || !n.children.length || countOf(id) > 0) return id;
    const inside = firstFilled(n.children);
    if (inside) return inside;
    let last = n;
    while (last.children.length) last = last.children[0]!;
    return last.id;
  };
  const askedNode = params.get('node');
  const picked = askedNode === 'course' ? null : askedNode && outline.some((n) => n.id === askedNode) ? askedNode : tabs ? null : (firstFilled(tree) ?? (countOf(null) > 0 ? null : (tree[0]?.id ?? null)));
  const pagesQ = useTabPages(course.id, picked, tabs && outline.length > 0);
  // An item with nothing of its own, reached by its address (an old link): on to where reading it lands — once its files,
  // work and lessons are all in, so nothing on it is missed.
  useEffect(() => {
    if (!picked || openTestId || on || resQ.isLoading || actsQ.isLoading || (tabs && filledQ.isLoading)) return;
    const to = landOn(picked);
    if (to === picked) return;
    const next = new URLSearchParams(params.toString());
    next.set('node', to);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, openTestId, on, resQ.isLoading, actsQ.isLoading, filledQ.isLoading, filledQ.data, resources, activities, outline]);

  // The lesson page (`frame`): the outline beside the lesson can be put away — remembered on this browser — and on a
  // narrow screen it's a drawer over the lesson instead.
  const [outlineHidden, setOutlineHidden] = useState(false);
  const [drawer, setDrawer] = useState(false);
  // How wide the outline is, dragged by the edge between it and the lesson and remembered for next time.
  const [outlineW, setOutlineW] = useState(OUTLINE_W.start);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(OUTLINE_KEY) === '1') setOutlineHidden(true);
      const w = Number(localStorage.getItem(OUTLINE_W_KEY));
      if (Number.isFinite(w) && w > 0) setOutlineW(Math.min(OUTLINE_W.max, Math.max(OUTLINE_W.min, w)));
    } catch {
      /* no storage: it shows, at its usual width */
    }
  }, []);
  const keepWidth = (w: number) => {
    const next = Math.min(OUTLINE_W.max, Math.max(OUTLINE_W.min, Math.round(w)));
    setOutlineW(next);
    try {
      localStorage.setItem(OUTLINE_W_KEY, String(next));
    } catch {
      /* no storage: it just isn't remembered */
    }
    return next;
  };
  /** Dragging the edge: the outline follows the pointer, within its limits. */
  const dragWidth = (e: React.PointerEvent) => {
    e.preventDefault();
    const left = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    setDragging(true);
    const move = (ev: PointerEvent) => keepWidth(ev.clientX - left);
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** ← → on the edge move it 16px at a time; Home / End take it to its limits. */
  const nudgeWidth = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') keepWidth(outlineW - step);
    else if (e.key === 'ArrowRight') keepWidth(outlineW + step);
    else if (e.key === 'Home') keepWidth(OUTLINE_W.min);
    else if (e.key === 'End') keepWidth(OUTLINE_W.max);
    else return;
    e.preventDefault();
  };
  /** The edge between the outline and the lesson: drag it, or move it with the arrow keys. */
  const outlineGrip = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Course outline width"
      aria-valuenow={outlineW}
      aria-valuemin={OUTLINE_W.min}
      aria-valuemax={OUTLINE_W.max}
      tabIndex={0}
      onPointerDown={dragWidth}
      onKeyDown={nudgeWidth}
      title="Drag to resize the outline"
      className={cx('group z-[1] -ml-1 flex w-2 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none max-[900px]:hidden focus-visible:bg-black/5', dragging && 'bg-black/5')}
    >
      <span className={cx('h-10 w-0.5 rounded-full bg-black/10 transition-all group-hover:h-16 group-hover:w-[3px] group-hover:bg-[#3E8E5A]', dragging && 'h-16 w-[3px] bg-[#3E8E5A]')} />
    </div>
  );
  const narrow = () => typeof window !== 'undefined' && window.matchMedia(NARROW).matches;
  const showOutline = (show: boolean) => {
    if (narrow()) return setDrawer(show);
    setOutlineHidden(!show);
    try {
      localStorage.setItem(OUTLINE_KEY, show ? '0' : '1');
    } catch {
      /* no storage: it just isn't remembered */
    }
  };
  useEffect(() => {
    if (!drawer) return;
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [drawer]);
  // Which modules are open in the outline: the picked lesson's (and a picked module itself) open as it's picked; the
  // rest stay as they were left.
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!picked) return;
    const up: string[] = [];
    if (outline.some((n) => n.parentId === picked)) up.push(picked);
    for (let n = outline.find((x) => x.id === picked); n?.parentId; n = outline.find((x) => x.id === n!.parentId)) up.push(n.parentId);
    setOpenIds((s) => (up.every((id) => s.has(id)) ? s : new Set([...s, ...up])));
  }, [picked, outline]);
  // Another lesson starts at its top, and its row is brought into view in the outline.
  const paneRef = useRef<HTMLDivElement | null>(null);
  const pickedRow = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    paneRef.current?.scrollTo({ top: 0 });
    pickedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  const tilesFor = (at: Place): Tile[] => {
    const pick = (go: () => void) => () => (setAdding(null), go());
    const tiles: Tile[] = [];
    // A Learning tabs course's tab offers only what it takes (its course details → Course hierarchy).
    const takes = tabs && at.element ? tabTakes(types, at.element, courseTabs) : null;
    const ok = (k: TabAllow) => !takes || takes.includes(k);
    // The Mock tab's assessments are mock tests, MCQ or programming — the exercise form sets marks, time, dates, security.
    const mock = tabs && at.element === 'Mock';
    // A Learning tabs course: the tab's own parts first — a part of several gets one more, a single one is written or changed.
    if (tabs && at.element && can.addResources && ok('parts')) {
      const page = pagesQ.data?.pages[at.element]?.content;
      for (const s of formatOf(at.element).sections) {
        const there = !!page && filled(s, page[s.key]);
        tiles.push({ key: `part-${s.key}`, group: 'part', title: s.title, hint: there && !isList(s.kind) ? 'Added — click to change' : KIND_HINT[s.kind], badge: <Icon name={KIND_ICON[s.kind]} size={20} />, tone: there ? 'bg-accent-row text-accent-ink' : 'bg-[#EAF2FF] text-[#1F6CB0]', go: pick(() => setInsert({ tab: at.element!, key: s.key })) });
      }
    }
    if (can.addActivities) {
      if (ok('assignment')) tiles.push({ key: 'assignment', group: 'activity', title: 'Assignment', hint: 'Work students hand in', badge: <Icon name="edit" size={20} />, tone: 'bg-[#FDEBF6] text-[#A33A84]', go: pick(() => setExercise({ phase: 'WE_DO', at })) });
      if (ok('assessment') && mock) {
        tiles.push({ key: 'mock-quiz', group: 'activity', title: 'MCQ mock', hint: 'Multiple-choice questions, marked for you', badge: <Icon name="check" size={20} />, tone: 'bg-[#E7F6EC] text-[#1C7A45]', go: pick(() => setExercise({ phase: 'YOU_DO', at, content: 'QUIZ' })) });
        tiles.push({ key: 'mock-program', group: 'activity', title: 'Programming mock', hint: 'Programs to write, run against test cases', badge: <Icon name="columns" size={20} />, tone: 'bg-[#EEE9FF] text-[#5B3FC4]', go: pick(() => setExercise({ phase: 'YOU_DO', at, content: 'PROGRAM' })) });
      } else if (ok('assessment')) tiles.push({ key: 'assessment', group: 'activity', title: 'Assessment', hint: 'A test with marks and a time limit', badge: <Icon name="check" size={20} />, tone: 'bg-[#E7F6EC] text-[#1C7A45]', go: pick(() => setExercise({ phase: 'YOU_DO', at })) });
    }
    if (can.addResources) {
      tiles.push({ key: 'folder', group: 'resource', title: 'Folder', hint: 'A folder to keep things in', badge: <Icon name="folderPlus" size={20} />, tone: FOLDER_TONE, go: pick(() => setFolderForm({ at })) });
      if (offers.upload) tiles.push({ key: 'upload-folder', group: 'resource', title: 'Upload folder', hint: 'A folder from your computer, sub-folders too', badge: <Icon name="folderUp" size={20} />, tone: FOLDER_TONE, go: pick(() => setUploading({ kind: 'FOLDER', at })) });
      for (const k of offers.files) if (ok(k)) tiles.push({ key: k, group: 'resource', title: RES_KIND[k].label, hint: `Up to ${course.resourceTypes[k].maxMB} MB · ${EXT[k].join(', ')}`, badge: KIND_BADGE[k].text, tone: KIND_BADGE[k].tone, go: pick(() => setUploading({ kind: k, at })) });
      // Any file, whatever the course's Resource types, as in SmartCliff LMS.
      if (ok('reference')) tiles.push({ key: 'reference', group: 'resource', title: 'Reference', hint: REFERENCE.hint, badge: <Icon name="book" size={18} />, tone: REFERENCE.tone, go: pick(() => setUploading({ kind: 'reference', at })) });
      if (offers.links) {
        if (ok('videoLink')) tiles.push({ key: 'video-link', group: 'resource', title: 'Video link', hint: 'YouTube, Vimeo or Drive', badge: <Icon name="play" size={18} />, tone: 'bg-ask-wash text-ask', go: pick(() => setWriting({ kind: 'VIDEO', at })) });
        if (ok('webLink')) tiles.push({ key: 'web-link', group: 'resource', title: 'Web link', hint: 'Any web page', badge: <Icon name="external" size={18} />, tone: 'bg-[#E6F3FF] text-[#1F6CB0]', go: pick(() => setWriting({ kind: 'LINK', at })) });
      }
      if (offers.pages && ok('page')) tiles.push({ key: 'page', group: 'resource', title: 'Page', hint: 'Write it here', badge: <Icon name="edit" size={18} />, tone: 'bg-accent-row text-accent-ink', go: pick(() => setWriting({ kind: 'NOTE', at })) });
      // Animation studio: an animated video made here (by hand or generated), published to this place.
      if (ok('video')) tiles.push({ key: 'animation', group: 'resource', title: 'Animation', hint: 'Create or generate an animated video', badge: <Icon name="play" size={18} />, tone: 'bg-[#EEE9FF] text-[#5B3FC4]', go: pick(() => setAnimating({ nodeId: at?.nodeId ?? null, element: at?.element ?? null, folderId: at?.folderId ?? null })) });
    }
    return tiles;
  };

  /** A file's ⋯: open, download, edit, who has opened it, hide, remove. */
  const fileMenu = (r: Resource) => (
        <DotsMenu label={`Actions for ${r.title}`}>
          {(close) => (
            <>
              <MenuItem icon="eye" onClick={() => (close(), openFile(r))}>
                Open
              </MenuItem>
              {r.kind === 'FILE' && r.downloadUrl && (
                <MenuItem icon="download" onClick={() => (close(), opened(r), window.location.assign(r.downloadUrl!))}>
                  Download
                </MenuItem>
              )}
              {can.editResources && (
                <MenuItem icon="edit" onClick={() => (close(), setEditing(r))}>
                  Edit
                </MenuItem>
              )}
              {r.animationId && (can.editResources || can.addResources) && (
                <MenuItem icon="play" onClick={() => (close(), router.push(editorHref(course.id, r.animationId!, hereHref())))}>
                  Edit animation
                </MenuItem>
              )}
              {can.editResources && r.mcqOn && (
                <MenuItem icon="check" onClick={() => (close(), setMcqsOf(r))}>
                  {r.mcqs ? `MCQs (${r.mcqs})` : 'MCQs'}
                </MenuItem>
              )}
              {r.seen && (
                <MenuItem icon="chart" onClick={() => (close(), setWatching(r))}>
                  Who has opened it
                </MenuItem>
              )}
              {can.editResources && (
                <MenuItem icon={r.visible ? 'lock' : 'eye'} onClick={() => (close(), show.mutate(r))}>
                  {r.visible ? 'Hide from students' : 'Show to students'}
                </MenuItem>
              )}
              {can.deleteResources && (
                <MenuItem icon="trash" danger onClick={async () => (close(), (await confirm({ title: `Remove “${r.title}”?`, body: r.kind === 'FILE' ? 'The file is deleted too, with students’ progress on it.' : 'Students’ progress on it goes too.', action: 'Remove' })) && del.mutate(r))}>
                  Remove
                </MenuItem>
              )}
            </>
          )}
        </DotsMenu>
  );

  const fileRow = (r: Resource) => {
    const look = looksOf(r);
    return (
      <li key={r.id} className="flex items-center gap-2 rounded-8 px-2 py-1 hover:bg-shell">
        <button type="button" onClick={() => openFile(r)} className="group flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8 text-[10px] font-bold', look.tone)}>{look.badge}</span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-13 font-medium text-ink group-hover:underline">{r.title}</span>
            <span className="truncate text-11 text-ink-4">{[look.what, !r.visible ? 'Hidden' : null, r.kind === 'FILE' && !r.download ? 'View only' : null].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
        {(!canEdit || on) && fileMenu(r)}
      </li>
    );
  };

  const workRow = (a: ActivityItem) => {
    const href = `/lms/courses/${course.id}/activities/${a.id}`;
    const look = WORK[a.kind];
    // Staff on a course with tabs manage it on this page (manage); a Tree course's opens on its own page.
    const here = can.staff && tabs;
    const inside = (
      <>
        <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8', look.tone)}>
          <Icon name={look.icon} size={16} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-baseline gap-1">
            <span className="truncate text-13 font-medium text-ink group-hover:underline">{a.title}</span>
            <SeqName n={a.seq} className="text-12" />
          </span>
          <span className="truncate text-11 text-ink-4">{[look.word, CONTENT[a.content].label, a.questions ? fmt.plural(a.questions, 'question') : 'no questions', a.graded ? `${Math.round(a.total * 100) / 100} marks` : 'practice', a.timeLimit ? `${a.timeLimit} min` : null].filter(Boolean).join(' · ')}</span>
        </span>
      </>
    );
    return (
      <li key={a.id} className="flex items-center gap-2 rounded-8 px-2 py-1 hover:bg-shell">
        {here ? (
          <button type="button" onClick={() => manage(a)} className="group flex min-w-0 flex-1 items-center gap-2.5 text-left">
            {inside}
          </button>
        ) : (
          <Link href={href} className="group flex min-w-0 flex-1 items-center gap-2.5">
            {inside}
          </Link>
        )}
        {can.staff ? <ActivityStatusPill a={a} simple /> : <StudentStatePill a={a} mine={a.mine} answering={a.answering} />}
        {!can.staff && takeOf(a) && (
          <Button size="sm" variant={a.answering ? 'primary' : undefined} title={takeOf(a)!.hint} onClick={() => openExam(a.id)}>
            {takeOf(a)!.label}
          </Button>
        )}
        {menu && on && <ActivityMenu a={a} can={can} handedIn={a.handedIn ?? 0} editHref={here ? undefined : href} onManage={here ? () => manage(a) : undefined} onSettings={() => setSettingsFor(a.id)} />}
      </li>
    );
  };

  /** An assignment's way in, in the Assignment tab's list: a student's Start / Continue (else View); staff Open, and its ⋯ in Edit mode. */
  const workActions = (a: ActivityItem, take?: string) => {
    const href = `/lms/courses/${course.id}/activities/${a.id}`;
    const go = can.staff ? null : takeOf(a, take);
    return (
      <>
        {go ? (
          <Button size="sm" variant={a.answering ? 'primary' : undefined} title={go.hint} onClick={() => openExam(a.id)}>
            {go.label}
          </Button>
        ) : can.staff ? (
          // Staff stay on this page: the syllabus and the tabs don't move, only the panel below them. Preview sits it
          // as a student would, in its own window — offered only once every planned question is in, since there is
          // nothing to check before that.
          <>
            {a.questions > 0 && !a.short && (
              <Button size="sm" title="Sit it as a student would — nothing is saved or marked" onClick={() => openExam(a.id, true)}>
                Preview
              </Button>
            )}
            <Button size="sm" onClick={() => pickExercise(a.id)}>
              Open
            </Button>
          </>
        ) : (
          <Link href={href} className="inline-flex h-7 items-center rounded-7 border border-control px-2.5 text-12 font-medium text-ink hover:bg-shell">
            View
          </Link>
        )}
        {menu && on && <ActivityMenu a={a} can={can} handedIn={a.handedIn ?? 0} editHref={href} onSettings={() => setSettingsFor(a.id)} onManage={() => pickExercise(a.id)} />}
      </>
    );
  };



  const folderRow = (f: ResourceFolder): ReactNode => {
    const open = openFolders.has(f.id);
    const inside = insideOf(f.id);
    const toggle = () => setOpenFolders((s) => (open ? new Set([...s].filter((x) => x !== f.id)) : new Set(s).add(f.id)));
    const subs = folders.filter((x) => x.parentId === f.id);
    const files = resources.filter((r) => r.folderId === f.id);
    return (
      <li key={f.id} className="flex flex-col">
        <div onClick={toggle} className="flex cursor-pointer items-center gap-2 rounded-8 px-2 py-1 hover:bg-shell">
          <button type="button" aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${f.name}`} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <Icon name={open ? 'chevDown' : 'chevRight'} size={12} className="shrink-0 text-ink-4" />
            <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8', FOLDER_TONE)}>
              <Icon name="folder" size={16} />
            </span>
            <span className="min-w-0 truncate text-13 font-medium text-ink">{f.name}</span>
            <span className="shrink-0 text-115 text-ink-4">
              {fmt.plural(inside.files, 'file')}
              {inside.folders ? ` · ${fmt.plural(inside.folders, 'folder')}` : ''}
            </span>
          </button>
          <span onClick={(e) => e.stopPropagation()} className="flex shrink-0 cursor-default items-center gap-0.5">
            {adds && (
              <Button size="sm" icon="plus" onClick={() => setAdding({ nodeId: f.nodeId, folderId: f.id })}>
                Add activity
              </Button>
            )}
            {on && (can.editResources || can.deleteResources) && (
              <DotsMenu label={`Actions for ${f.name}`}>
                {(close) => (
                  <>
                    {can.editResources && (
                      <MenuItem icon="edit" onClick={() => (close(), setFolderForm({ folder: f, at: { nodeId: f.nodeId, folderId: f.parentId } }))}>
                        Rename
                      </MenuItem>
                    )}
                    {can.deleteResources && (
                      <MenuItem
                        icon="trash"
                        danger
                        onClick={async () => (
                          close(),
                          (await confirm({ title: `Remove the folder “${f.name}”?`, body: inside.files || inside.folders ? `Everything in it goes too: ${fmt.plural(inside.files, 'file')}${inside.folders ? ` and ${fmt.plural(inside.folders, 'folder')}` : ''}, with students’ progress on them.` : 'It’s empty.', action: 'Remove' })) && delFolder.mutate(f)
                        )}
                      >
                        Remove
                      </MenuItem>
                    )}
                  </>
                )}
              </DotsMenu>
            )}
          </span>
        </div>
        {open && (subs.length > 0 || files.length > 0 ? (
          <ul className="flex flex-col gap-0.5 pl-6">
            {subs.map(folderRow)}
            {files.map(fileRow)}
          </ul>
        ) : (
          <p className="py-1 pl-8 text-12 text-ink-4">Empty</p>
        ))}
      </li>
    );
  };

  const item = (nodeId: string | null, indent: number) => {
    const { tops, files, work } = onItem(nodeId);
    return (
      <ul className="flex flex-col gap-0.5 pb-1" style={{ paddingLeft: indent }}>
        {tops.map(folderRow)}
        {files.map(fileRow)}
        {work.map(workRow)}
      </ul>
    );
  };

  const switcher = (
    <Segmented<View>
      label="Course view"
      size="sm"
      value={view}
      onChange={pickView}
      options={[
        {
          value: 'tree',
          label: (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="tree" size={13} /> Tree
            </span>
          ),
        },
        {
          value: 'side',
          label: (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="sidebar" size={13} /> Sidebar
            </span>
          ),
        },
      ]}
    />
  );

  // Tree / Sidebar on the left, Edit mode on the right of the row it's in.
  const controls = (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
      {!tabs && switcher}
      {canEdit && (
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <Toggle checked={editOn} onChange={pickEdit} label="Edit mode" />
          <span className="text-13 font-medium text-ink">Edit mode</span>
        </label>
      )}
    </div>
  );

  /** A sidebar row's tools, the same as the tree's. */
  const rowTools = (n: OutlineTree, siblings: OutlineTree[]): RowExtras => {
    if (!can.outline || !on) return {};
    const names = course.levelNames;
    const busy = tools.order.isPending || tools.drop.isPending;
    return {
      ...drag.row(n),
      tools: (
        <>
          <span title="Drag to move" aria-hidden="true" {...drag.grip(n)} className="inline-flex h-6 w-4 shrink-0 cursor-grab items-center justify-center text-ink-4 opacity-0 hover:text-ink active:cursor-grabbing group-hover:opacity-100 max-[900px]:hidden">
            <Icon name="grip" size={13} strokeWidth={3} />
          </span>
          <DotsMenu label={`Actions for ${n.title}`}>
            {(close) => (
              <>
                {n.level < names.length && (
                  <MenuItem icon="plus" onClick={() => (close(), setNewItem({ parentId: n.id, after: null }))}>
                    Add {levelName(names, n.level + 1)}
                  </MenuItem>
                )}
                <MenuItem icon="plus" onClick={() => (close(), setNewItem({ parentId: n.parentId, after: n.id }))}>
                  Add <span className="text-[#B4610F]">(New {levelName(names, n.level)})</span>
                </MenuItem>
                {tabs && can.addActivities && places.levels.includes(n.level) && (
                  <MenuItem icon="trophy" onClick={() => (close(), setExercise({ phase: 'YOU_DO', at: { nodeId: n.id, folderId: null, element: null }, outline: true }))}>
                    Add assessment
                  </MenuItem>
                )}
                <MenuItem icon="edit" onClick={() => (close(), setEditItem(n))}>
                  Edit details
                </MenuItem>
                <MenuItem icon="chevUp" disabled={siblings[0]?.id === n.id || busy} onClick={() => (close(), tools.move(n, siblings, -1))}>
                  Move up
                </MenuItem>
                <MenuItem icon="chevDown" disabled={siblings.at(-1)?.id === n.id || busy} onClick={() => (close(), tools.move(n, siblings, 1))}>
                  Move down
                </MenuItem>
                <MenuItem icon="trash" danger onClick={() => (close(), void tools.del(n))}>
                  Remove
                </MenuItem>
              </>
            )}
          </DotsMenu>
        </>
      ),
    };
  };

  /** What's under an item, to go to. */
  const kidsList = (node: OutlineNode, kids: OutlineNode[]) => (
                <div className="flex flex-col gap-1">
                  <span className="px-2 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">In this {levelName(course.levelNames, node.level).toLowerCase()}</span>
                  {kids.map((k) => (
                    <button key={k.id} type="button" onClick={() => go(k.id)} className="flex items-center gap-2 rounded-8 px-2 py-1.5 text-left text-13 text-ink hover:bg-shell">
                      <Icon name="file" size={14} className="shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1 truncate">{k.title}</span>
                      {countOf(k.id) > 0 && <span className="num shrink-0 rounded-full bg-shell px-1.5 text-11 text-ink-3">{countOf(k.id)}</span>}
                      <Icon name="chevRight" size={12} className="shrink-0 text-ink-4" />
                    </button>
                  ))}
                </div>
  );

  /**
   * A Learning tabs course: the tab a file or exercise is in. One whose tab the course doesn't keep (a tab since removed —
   * Assignment, say) isn't lost: an assignment goes in the first tab of assignments (Assignment, Practical …), an
   * assessment in the first of assessments (Assessment, Test your skill, Mock …) — else the first tab that takes it —
   * anything else in the first.
   */
  const homeOf = (el: string | null, kind?: ActivityItem['kind']) => {
    if (el && courseTabs.includes(el)) return el;
    const want = kind === 'ASSIGNMENT' ? 'assignment' : kind === 'ASSESSMENT' ? 'assessment' : null;
    if (want) {
      const t = courseTabs.find((x) => workOfTab(types, x, courseTabs) === want) ?? courseTabs.find((x) => tabTakes(types, x, courseTabs).includes(want));
      if (t) return t;
    }
    return courseTabs[0];
  };

  /**
   * The course overview (CourseOverview) — a page of its own, no tabs. Picked in it: an item — a file or lesson on its own
   * tab, work in its tab (an assessment of the outline opens on its own). The whole course's own: a file in the viewer,
   * work on its own page. From the outline editor (`pick`): the item only.
   */
  const courseOverview = (pick?: (id: string) => void) => (
    <CourseOverview
      detail={detail}
      resources={resources}
      activities={activities}
      written={filledQ.data?.filled}
      writtenLoading={filledQ.isLoading}
      page={!pick && tabs}
      onPick={pick ?? ((id, tab) => go(id, tab))}
      onWork={
        pick
          ? (a) => void (a.nodeId && pick(a.nodeId))
          : (a) => (a.nodeId === null && a.element === CERTIFICATION ? goCommon('certification') : outlineTest(a) ? openTest(a.nodeId, a.id) : a.nodeId ? go(a.nodeId, homeOf(a.element, a.kind)) : router.push(`/lms/courses/${course.id}/activities/${a.id}`))
      }
      onFile={pick ? undefined : openFile}
      tabOf={(r) => homeOf(r.element)}
    />
  );

  /**
   * A Learning tabs course: the picked item's lesson — its title, then its learning styles in one bar (Learn … Mock), and
   * the style picked: its page in its own format, then any files (on the page, InlineResource) and exercises added to it
   * — a file or exercise is in the style its element names, one with another element in the first. Under every style:
   * the item's Practice questions and its test. No item picked: the course overview, a page of its own — no tabs.
   */
  const phases = (picked: string | null, node: OutlineNode | undefined, kids: OutlineNode[]) => {
    if (picked === null) return courseOverview();
    const onRes = resources.filter((r) => r.nodeId === picked);
    const onActs = activities.filter((a) => a.nodeId === picked);
    const pages = pagesQ.data?.pages ?? {};
    const all: TabSpec[] = courseTabs.map((t) => {
      const page = pages[t]?.content;
      return { key: t, label: t, icon: TAB_ICON[t] ?? 'tag', page: page && hasPage(t, page) ? page : undefined, res: onRes.filter((r) => homeOf(r.element) === t), acts: onActs.filter((a) => !outlineTest(a) && homeOf(a.element, a.kind) === t) };
    });
    const has = (x: TabSpec) => !!x.page || x.res.length + x.acts.length > 0;
    // Every tab the course has (added in its Edit), empty or not — students see the same tabs as staff; an empty one
    // says nothing's there yet. It opens on the first with something in it.
    const specs = all;
    const modes = specs.length;
    // An exercise sent here to manage (?ex=…, from its own page) opens on its tab when no tab is asked for.
    const exAct = openEx && !params.get('tab') ? activities.find((x) => x.id === openEx) : undefined;
    const asked = params.get('tab') ?? (exAct ? homeOf(exAct.element, exAct.kind) : null);
    const cur = specs.find((x) => x.key === asked) ?? specs.find(has) ?? specs[0];
    /** The lesson's title (the whole course: the course's), with what goes beside it, and its summary under it. */
    const head = (beside?: ReactNode) => (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <h1 className="min-w-0 flex-1 text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink [overflow-wrap:anywhere] max-[700px]:text-[24px]">{node?.title ?? course.title}</h1>
          {beside}
        </div>
        {node?.summary && <p className="max-w-[860px] text-14 text-ink-3">{node.summary}</p>}
      </div>
    );
    // A student waits for the written pages before seeing which styles there are; on an item with nothing in any style
    // they get its topics, if any, or a word that nothing's here yet.
    if (!cur || (!can.staff && pagesQ.isLoading))
      return (
        <div className="flex flex-col gap-5">
          {head()}
          {pagesQ.isLoading ? (
            <PageSkeleton />
          ) : node && kids.length > 0 ? (
            kidsList(node, kids)
          ) : (
            <EmptyState compact title="Nothing here yet">
              The teacher hasn’t added anything here yet.
            </EmptyState>
          )}
        </div>
      );
    /** Staff writing a tab's page here: Edit mode on, and the tab takes Notion. */
    const writing = (key: string) => adds && can.addResources && formatOf(key).sections.length > 0 && tabTakes(types, key, courseTabs).includes('parts');
    /**
     * A tab's kinds (hover it — ModeBar): Notion, then each kind of file on it, with how many. Notion is the tab's page,
     * the pages written for it and the work added to it — there while any of those is, while staff write the page, or
     * when there are no files at all. A tab of work (Assignment, Assessment, Mock) has none.
     */
    const kindsOf = (key: string): SubEntry[] => {
      const t = specs.find((x) => x.key === key);
      if (!t || workOfTab(types, t.key, courseTabs)) return [];
      const counts = new Map<Sub, number>();
      for (const r of t.res) counts.set(subOf(r), (counts.get(subOf(r)) ?? 0) + 1);
      const files = [...counts.keys()].some((k) => k !== 'notion');
      const notion = !!t.page || counts.has('notion') || t.acts.length > 0 || writing(t.key) || !files;
      return SUBS.filter((s) => (s.key === 'notion' ? notion : counts.has(s.key))).map((s) => ({ ...s, count: counts.get(s.key) ?? 0 }));
    };
    // Which kind is open is in the address (?show=pdf); another tab opens on its first.
    const pickTab = (key: string, show?: Sub) => {
      const next = new URLSearchParams(params.toString());
      next.set('node', picked ?? 'course');
      next.set('tab', key);
      if (show) next.set('show', show);
      else if (key !== cur.key) next.delete('show');
      // Moving tab closes whatever exercise was open in the panel.
      next.delete('ex');
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    };
    // A module with nothing of its own is a way to its topics: the tabs show once there's something, or while editing.
    const showTabs = specs.some(has) || !kids.length || adds;
    // The styles' bar, while there's one to show.
    const bar = showTabs && modes > 0;
    const kinds = kindsOf(cur.key);
    const sub: Sub = kinds.find((k) => k.key === params.get('show'))?.key ?? kinds[0]?.key ?? 'notion';
    const subLabel = SUBS.find((s) => s.key === sub)?.label ?? '';
    const notes = cur.res.filter((r) => subOf(r) === 'notion');
    const files = sub === 'notion' ? [] : cur.res.filter((r) => subOf(r) === sub);
    // Full view: the file picked in its list (else the first), at full size.
    const shown = files.find((r) => r.id === shownId) ?? files[0];
    const mock = cur.key === 'Mock';
    // A tab of work — mock tests, assignments, assessments, or one of the course's own that takes only work (Practical,
    // Practice, Test your skill): the work is its page (no Practice or test under it).
    const work = workOfTab(types, cur.key, courseTabs);
    const workTab = mock || !!work;
    // What its work is called: mock tests; tests on a tab of assessments of its own (Test your skill); else as it is.
    // A course's own tab of assignments is named after itself — Practical, Practice — so its list and empty state say so.
    const ownTab = workTab && !mock && !WORK_TABS[cur.key];
    const workNoun = mock
      ? { one: 'Mock test', many: 'mock tests' }
      : ownTab
        ? { one: cur.label, many: `${cur.label.toLowerCase()}s` }
        : work === 'assessment'
          ? { one: 'Assessment', many: 'assessments' }
          : { one: 'Assignment', many: 'assignments' };
    const practice = cur.key !== 'Practice' && !workTab ? all.find((x) => x.key === 'Practice')?.page : undefined;
    // "Ready to prove it?": the item's mock test, or else its first assessment — not on a tab of work itself.
    const live = (a: ActivityItem) => a.kind === 'ASSESSMENT' && (can.staff || a.status !== 'DRAFT');
    const test = workTab ? undefined : (onActs.find((a) => live(a) && a.element === 'Mock') ?? onActs.find(live));
    const f = formatOf(cur.key);
    // The open tab: what it takes (course details). One thing — its button says it and opens its form straight away
    // (+ Assignment, + Assessment); mock tests — + Mock test; more — Add activity, the window of all it takes.
    const offer = tilesFor({ nodeId: picked, folderId: null, element: cur.key }).filter((t) => t.key !== 'folder' && t.key !== 'upload-folder');
    const single = offer.length === 1 ? offer[0]! : null;
    // A tab that holds nothing but work is named on its button, so + Practical reads as the tab it adds to.
    const addLabel = single ? (workTab && !mock ? cur.label : single.title) : offer.length > 0 && offer.every((t) => t.key.startsWith('mock-')) ? 'Mock test' : 'Add activity';
    const add = () => (single ? single.go() : setAdding({ nodeId: picked, folderId: null, element: cur.key }));
    const noun = workNoun.many;
    // Test your skill (SkillTest.tsx): the item's own questions, added on the tab itself — its Add question is there.
    const skill = picked !== null && isSkillTab(cur.key);
    const addBtn = !skill && adds && offer.length > 0 && !openEx && (
      <Button variant="primary" icon="plus" onClick={add} title={single ? `Add ${single.title.toLowerCase()} to ${cur.label}` : `Add to ${cur.label}: what this tab takes`}>
        {addLabel}
      </Button>
    );
    // An empty tab of work (no Practical, Practice … yet): its add button is under its message, in the middle — not in
    // the corner as well.
    const workEmpty = workTab && !skill && !(openEx && can.staff) && !cur.acts.length && !cur.res.length;
    // The kinds as tabs: when there's a choice, or one kind of file.
    const kindRow = kinds.length > 1 || (kinds.length === 1 && kinds[0]!.key !== 'notion');
    const viewSwitch = sub !== 'notion' && (
      <Segmented<FileView>
        label="View"
        size="sm"
        value={fileView}
        onChange={pickFileView}
        options={[
          {
            value: 'full',
            label: (
              <span className="inline-flex items-center gap-1.5" title="One at a time, in full">
                <Icon name="file" size={13} /> Full
              </span>
            ),
          },
          {
            value: 'list',
            label: (
              <span className="inline-flex items-center gap-1.5" title="A list — each opens in the viewer">
                <Icon name="density" size={13} /> List
              </span>
            ),
          },
        ]}
      />
    );
    // Full: the file on show, picked from the others of its kind in the viewer's toolbar.
    const deckPicker = files.length > 1 && shown && (
      <Select aria-label={`Which ${subLabel}`} value={shown.id} onChange={(e) => setShownId(e.target.value)} className="h-9 w-full font-medium">
        {files.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
          </option>
        ))}
      </Select>
    );
    return (
      <div className="flex flex-col gap-[18px]">
        {head()}
        {showTabs && (
          <>
            {bar && <ModeBar items={specs} current={cur.key} onPick={pickTab} dot={(key) => can.staff && specs.some((x) => x.key === key && has(x))} />}
            {kindRow ? (
              <KindTabs
                entries={kinds}
                picked={sub}
                onPick={(s) => pickTab(cur.key, s)}
                right={
                  (viewSwitch || addBtn) && (
                    <>
                      {viewSwitch}
                      {viewSwitch && addBtn && <span aria-hidden="true" className="h-6 w-px bg-[#E2E4E0]" />}
                      {addBtn}
                    </>
                  )
                }
              />
            ) : (
              addBtn && !workEmpty && <div className="-mt-2 flex justify-end">{addBtn}</div>
            )}
            {/* Test your skill's card sits 20px under the tabs; the other tabs keep their 24px. */}
            <div role={bar ? 'tabpanel' : undefined} id="lesson-panel" aria-labelledby={bar ? `mode-${cur.key}` : undefined} className={cx('flex min-w-0 flex-col gap-8', skill ? 'pt-0.5' : 'pt-1.5')}>
                <>
                  {openEx && can.staff ? (
                    // An exercise opened to manage — from this tab's list, or sent here from its own page: only this
                    // panel changes; the syllabus and the tabs stay as they are.
                    <ActivityWorkspace key={openEx} id={openEx} backLabel={`Back to ${cur.label}`} onBack={() => pickExercise(null)} />
                  ) : skill ? (
                    // Test your skill: the item's questions (staff) or the test (students), as LMS 10-5-2026 has it — and
                    // any tests added here before, still listed under it until they're removed.
                    <>
                      <SkillTab key={picked} courseId={course.id} nodeId={picked!} title={node?.title ?? course.title} staff={can.staff} editing={on} can={{ add: can.addActivities, edit: can.editActivities, remove: can.deleteActivities }} />
                      {cur.acts.length > 0 && (
                        <section aria-label="Tests" className="flex flex-col gap-2.5">
                          <h3 className="text-15 font-semibold text-ink">Tests</h3>
                          <WorkTable key={`${cur.key}-tests`} items={cur.acts} staff={can.staff} courseId={course.id} noun={workNoun} actions={(a) => workActions(a, a.kind === 'ASSESSMENT' ? 'Take the test' : undefined)} onOpen={manage} />
                        </section>
                      )}
                    </>
                  ) : workTab ? (
                    // A tab of work: its assignments, assessments or mock tests (one opened from the list: the panel above).
                    cur.acts.length > 0 ? (
                      (
                        <WorkTable
                          key={cur.key}
                          items={cur.acts}
                          staff={can.staff}
                          courseId={course.id}
                          noun={workNoun}
                          actions={(a) => workActions(a, mock ? 'Take the mock' : a.kind === 'ASSESSMENT' ? 'Take the test' : undefined)}
                          onOpen={manage}
                        />
                      )
                    ) : pagesQ.isLoading ? (
                      <RowsSkeleton />
                    ) : (
                      !cur.res.length && (
                        <EmptyState compact title={`No ${noun} yet`} actions={addBtn || undefined}>
                          {addBtn ? `Add your first ${workNoun.one.toLowerCase()}${mock ? ' — MCQ or programming' : ''}, then add its questions.` : canAdd ? `Turn on Edit mode to add ${noun}.` : `The teacher hasn’t added ${noun} here yet.`}
                        </EmptyState>
                      )
                    )
                  ) : sub === 'notion' ? (
                    // Notion: the tab's page (staff write it here in Edit mode), the pages written for it, the work on it.
                    <>
                      {pagesQ.isLoading ? (
                        <PageSkeleton />
                      ) : writing(cur.key) ? (
                        <TabPageEditor
                          key={`${picked ?? 'course'}:${cur.key}`}
                          courseId={course.id}
                          node={picked}
                          tab={cur.key}
                          content={pages[cur.key]?.content}
                          insert={insert?.tab === cur.key ? insert.key : null}
                          onInsertDone={() => setInsert(null)}
                          onMore={() => setAdding({ nodeId: picked, folderId: null, element: cur.key, noParts: true })}
                          where={[course.title, ...trailOf(detail.outline, picked), cur.key]}
                        />
                      ) : cur.page ? (
                        <TabPageView tab={cur.key} content={cur.page} where={[course.title, ...trailOf(detail.outline, picked), cur.key]} courseId={course.id} node={picked} />
                      ) : (
                        !notes.length &&
                        !cur.acts.length && (
                          <EmptyState compact title={`Nothing in ${cur.label} yet`}>
                            {adds && offer.length ? `Click “+ ${addLabel}” to add to ${cur.label}: ${f.blurb.charAt(0).toLowerCase()}${f.blurb.slice(1)}.` : canAdd ? 'Turn on Edit mode to add something here.' : 'The teacher hasn’t added anything here yet.'}
                          </EmptyState>
                        )
                      )}
                      {notes.map((r) => (
                        <InlineResource key={r.id} r={r} detail={detail} actions={canEdit && on ? fileMenu(r) : null} mcqEdit={on && can.editResources} />
                      ))}
                      {cur.acts.length > 0 && <ul className="flex flex-col gap-1 rounded-10 border border-card bg-white p-2">{cur.acts.map(workRow)}</ul>}
                    </>
                  ) : (
                    // One kind of file — PDF, PPT, Word, Video …: Full, one file at full size with a list to change it, or
                    // List, the table LMS 10-5-2026 lists a student's resources in (FileTable: # · Name · Type · Added on ·
                    // Size …, search and filters over it), each opening in the viewer (ResourceViewer, as LMS opens a PDF).
                    <div className="flex flex-col gap-3">
                      {fileView === 'full' ? (
                        shown && <InlineResource key={shown.id} r={shown} detail={detail} picker={deckPicker || undefined} actions={canEdit && on ? fileMenu(shown) : null} mcqEdit={on && can.editResources} />
                      ) : (
                        <FileTable key={`${picked ?? 'course'}:${cur.key}:${sub}`} items={files} courseId={course.id} staff={can.staff} look={looksOf} onOpen={openFile} onWatch={setWatching} menu={canEdit && on ? fileMenu : undefined} />
                      )}
                    </div>
                  )}
                  {/* A file on a tab of work (one put there before it was one): still in reach. */}
                  {workTab && cur.res.length > 0 && <ul className="flex flex-col gap-1 rounded-10 border border-card bg-white p-2">{cur.res.map(fileRow)}</ul>}
                  {practice && <TabPageView tab="Practice" content={practice} courseId={course.id} node={picked} />}
                  {test && (
                    <div className="flex flex-wrap items-center gap-3 rounded-10 border border-[#D5E6CC] bg-[#F4F8F1] p-4">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="text-11 font-semibold uppercase tracking-[.05em] text-[#2E6B31]">Recommended</span>
                        <span className="text-15 font-semibold text-ink">Ready to prove it?</span>
                        <span className="text-13 text-ink-3">
                          {withSeq(test)}
                          {test.questions ? ` · ${fmt.plural(test.questions, 'question')}` : ''}
                          {test.timeLimit ? ` · ${test.timeLimit} min` : ''}
                        </span>
                      </div>
                      {!can.staff && takeOf(test, 'Take the test') ? (
                        <button type="button" title={takeOf(test, 'Take the test')!.hint} onClick={() => openExam(test.id)} className="inline-flex h-9 items-center rounded-8 px-4 text-13 font-medium text-white hover:opacity-90" style={{ background: FOREST }}>
                          {takeOf(test, 'Take the test')!.label}
                        </button>
                      ) : can.staff && tabs ? (
                        <button type="button" onClick={() => manage(test)} className="inline-flex h-9 items-center rounded-8 px-4 text-13 font-medium text-white hover:opacity-90" style={{ background: FOREST }}>
                          Open the test
                        </button>
                      ) : (
                        <Link href={`/lms/courses/${course.id}/activities/${test.id}`} className="inline-flex h-9 items-center rounded-8 px-4 text-13 font-medium text-white hover:opacity-90" style={{ background: FOREST }}>
                          {can.staff ? 'Open the test' : 'View the test'}
                        </Link>
                      )}
                    </div>
                  )}
                </>
            </div>
          </>
        )}
      </div>
    );
  };

  /** "4 topics": how many items a module has, in the course's own name for the level under it. */
  const kidsWord = (level: number, n: number) => fmt.plural(n, levelName(course.levelNames, level + 1).toLowerCase());

  /**
   * The lesson page's course outline, a row each: a module is a heading that opens and closes (its chevron, how many
   * lessons it has), its lessons under it as plain text, the one picked on sage. In Edit mode each row has the tree's
   * tools — ⋯ (add, edit, move, remove) and a grip to drag it. A course of one level is lessons only.
   */
  /**
   * An assessment of the outline, as a row inside its item (`pad`: where its icon starts, a step in from the item's name):
   * its name, opened on the right; staff's ⋯ in Edit mode.
   */
  const testRow = (a: ActivityItem, pad: number, pick: (id: string, test?: string) => void) => {
    const here = openTestId === a.id;
    return (
      <li key={a.id} className="flex flex-col">
        <div className={cx('group relative flex items-center rounded-[5px] pr-1 transition-colors', !here && 'hover:bg-[#EFF1EB]')} style={here ? { background: SAGE } : undefined}>
          <button
            type="button"
            aria-current={here ? 'page' : undefined}
            onClick={() => pick(a.nodeId ?? '', a.id)}
            title={withSeq(a)}
            className={cx('flex min-w-0 flex-1 items-center gap-2 rounded-[5px] py-[4px] pr-1.5 text-left text-[13px] leading-[18px] focus-visible:shadow-focus', here ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink')}
            style={{ paddingLeft: pad }}
          >
            <Icon name="trophy" size={13} className="shrink-0 text-[#B4610F]" />
            <span className="min-w-0 truncate">{a.title}</span>
            <SeqName n={a.seq} className="-ml-1 text-12" />
          </button>
          {menu && on && <ActivityMenu a={a} can={can} handedIn={a.handedIn ?? 0} onSettings={() => setSettingsFor(a.id)} onManage={() => openTest(a.nodeId, a.id)} onRemoved={() => here && openTest(a.nodeId, null)} />}
        </div>
      </li>
    );
  };

  const outlineRows = (list: OutlineTree[], depth: number, pick: (id: string, test?: string) => void): ReactNode =>
    list.map((n) => {
      const kids = n.children;
      const tests = testsOn(n.id);
      // Inside it: its items and its assessments — either makes it one that opens and closes.
      const inside = kids.length > 0 || tests.length > 0;
      // Open while one of its assessments is open on the right, so that one shows where it is.
      const open = openIds.has(n.id) || (!!openTestId && tests.some((a) => a.id === openTestId));
      // With one of its assessments open, that one is the page (highlighted), not the item.
      const here = picked === n.id && !openTestId;
      const x = rowTools(n, list);
      const heading = depth === 0 && course.levelNames.length > 1;
      const toggle = () =>
        setOpenIds((s) => {
          const t = new Set(s);
          if (open) t.delete(n.id);
          else t.add(n.id);
          return t;
        });
      // Lessons line up under their module's name; each level deeper, a step further in.
      const pad = depth === 0 ? 12 : 46 + (depth - 1) * 16;
      return (
        <li key={n.id} className="flex flex-col">
          <div
            data-side-row
            {...x.props}
            ref={here ? pickedRow : undefined}
            className={cx(
              'group relative flex items-center rounded-[5px] pr-1 transition-colors',
              !here && 'hover:bg-[#EFF1EB]',
              x.lifted && 'opacity-50',
              x.hint === 'inside' && 'bg-[#EAF2FF] shadow-[inset_0_0_0_2px_#2a78d6]',
            )}
            style={here ? { background: SAGE } : undefined}
          >
            {(x.hint === 'before' || x.hint === 'after') && <span aria-hidden="true" className={cx('pointer-events-none absolute inset-x-1 z-[1] h-[3px] rounded-full bg-[#2a78d6]', x.hint === 'before' ? '-top-px' : '-bottom-px')} />}
            {heading ? (
              <>
                {/* Its chevron opens and closes it; its name opens it — or, with nothing of its own, what's inside (landOn). */}
                <button
                  type="button"
                  aria-expanded={inside ? open : undefined}
                  aria-label={`${inside && open ? 'Close' : 'Open'} ${n.title}`}
                  onClick={() => (inside ? toggle() : pick(n.id))}
                  className="flex shrink-0 items-center self-stretch rounded-[5px] px-2.5 focus-visible:shadow-focus"
                >
                  <Icon name="chevRight" size={14} strokeWidth={2} className={cx('text-ink-2 transition-transform duration-150', inside && open && 'rotate-90', !inside && 'opacity-30')} />
                </button>
                <button
                  type="button"
                  aria-current={here ? 'page' : undefined}
                  onClick={() => (pick(n.id), inside && !open && toggle())}
                  className="flex min-w-0 flex-1 items-center rounded-[5px] py-[7px] pr-1.5 text-left focus-visible:shadow-focus"
                >
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-[18px] text-ink" title={n.title}>
                    {n.title}
                  </span>
                  {kids.length > 0 && <span className="shrink-0 pl-2 text-12 leading-[18px] text-ink-4">{kidsWord(n.level, kids.length)}</span>}
                </button>
              </>
            ) : (
              <>
                {inside && (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? 'Close' : 'Open'} ${n.title}`}
                    onClick={toggle}
                    className="absolute top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-4 text-ink-3 hover:text-ink"
                    style={{ left: pad - 21 }}
                  >
                    <Icon name="chevRight" size={12} strokeWidth={2} className={cx('transition-transform duration-150', open && 'rotate-90')} />
                  </button>
                )}
                <button
                  type="button"
                  aria-current={here ? 'page' : undefined}
                  onClick={() => (pick(n.id), inside && !open && toggle())}
                  className={cx('min-w-0 flex-1 truncate rounded-[5px] py-[4.5px] pr-1.5 text-left text-[14px] leading-[18px] focus-visible:shadow-focus', here ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink')}
                  style={{ paddingLeft: pad }}
                  title={n.title}
                >
                  {n.title}
                </button>
              </>
            )}
            {x.tools}
          </div>
          {kids.length > 0 && open && <ul className={cx('flex flex-col', depth === 0 && 'pb-2')}>{outlineRows(kids, depth + 1, pick)}</ul>}
          {/* Its assessments, inside it while it's open (a module's after its topics): a step in from its name, on a
              guide line down from it. */}
          {tests.length > 0 && open && (
            <ul
              className={cx('relative flex flex-col before:pointer-events-none before:absolute before:inset-y-1 before:left-[var(--guide)] before:w-px before:bg-[#D9DDD5]', depth === 0 && 'pb-2')}
              style={{ ['--guide' as string]: `${pad + 4}px` }}
            >
              {tests.map((a) => testRow(a, pad + 20, pick))}
            </ul>
          )}
        </li>
      );
    });

  /**
   * The course's own, at the foot of its outline (course details → Assessments → Common assessments): Assessments — its
   * list (Assessment list), Assessment 1, 2 … under it, each opened on the right, and the list itself on the right with
   * Add assessment — then Certification (certRow).
   */
  const commonTests = tabs ? testsOn(null) : [];
  const canAddCommon = tabs && places.common && can.addActivities;
  const addCommon = () => setExercise({ phase: 'YOU_DO', at: { nodeId: null, folderId: null, element: null }, outline: true });
  const commonList = (pick: (id: string, test?: string) => void, inDrawer: boolean): ReactNode => {
    const shownTests = commonTests.filter((a) => can.staff || a.status !== 'DRAFT');
    // Shown while the course keeps its list — to students too, before there's one out (its page says so) — or while there are any.
    if (!shownTests.length && !(tabs && places.common && places.list)) return null;
    const open = commonOpen || shownTests.some((a) => a.id === openTestId);
    const here = openCommon === 'assessments' && !openTestId;
    return (
      <li className="flex flex-col">
        <div className={cx('group relative flex items-center rounded-[5px] pr-1 transition-colors', !here && 'hover:bg-[#EFF1EB]')} style={here ? { background: SAGE } : undefined}>
          {/* Its chevron opens and closes the list here; its name opens the list on the right. */}
          <button
            type="button"
            aria-expanded={shownTests.length ? open : undefined}
            aria-label={`${open ? 'Close' : 'Open'} Assessments`}
            onClick={() => setCommonOpen(!open)}
            className="flex shrink-0 items-center self-stretch rounded-[5px] px-2.5 focus-visible:shadow-focus"
          >
            <Icon name="chevRight" size={14} strokeWidth={2} className={cx('text-ink-2 transition-transform duration-150', open && shownTests.length > 0 && 'rotate-90', !shownTests.length && 'opacity-30')} />
          </button>
          <button
            type="button"
            aria-current={here ? 'page' : undefined}
            onClick={() => {
              goCommon('assessments');
              if (!open) setCommonOpen(true);
              if (inDrawer) setDrawer(false);
            }}
            className="flex min-w-0 flex-1 items-center rounded-[5px] py-[7px] pr-1.5 text-left focus-visible:shadow-focus"
          >
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-[18px] text-ink">Assessments</span>
            <span className="num shrink-0 pl-2 text-12 leading-[18px] text-ink-4">{shownTests.length}</span>
          </button>
        </div>
        {open && shownTests.length > 0 && (
          <ul className="relative flex flex-col pb-1 before:pointer-events-none before:absolute before:inset-y-1 before:left-[16px] before:w-px before:bg-[#D9DDD5]">
            {shownTests.map((a) => testRow(a, 32, (_id, test) => pick('', test)))}
          </ul>
        )}
      </li>
    );
  };
  /** Certification, under Assessments: the course's certification test and certificate, on the right (students too — till the test is out, its page says it isn't open yet). */
  const certRow = (inDrawer: boolean): ReactNode => {
    if (!tabs || !places.common || !places.certification) return null;
    const here = (openCommon === 'certification' && !openTestId) || (!!certTest && openTestId === certTest.id);
    return (
      <li className="flex flex-col">
        <button
          type="button"
          aria-current={here ? 'page' : undefined}
          onClick={() => {
            goCommon('certification');
            if (inDrawer) setDrawer(false);
          }}
          className={cx('flex min-w-0 items-center gap-2.5 rounded-[5px] py-[7px] pl-2.5 pr-1.5 text-left transition-colors focus-visible:shadow-focus', !here && 'hover:bg-[#EFF1EB]')}
          style={here ? { background: SAGE } : undefined}
        >
          <Icon name="cap" size={14} strokeWidth={2} className="shrink-0 text-ink-2" />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-[18px] text-ink">Certification</span>
        </button>
      </li>
    );
  };

  /** The outline's own small square button: put it away (|<) or bring it back (>|). */
  const OUTLINE_BTN = 'inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[5px] border border-[#6E7F77] text-ink transition-colors hover:bg-white focus-visible:shadow-focus';

  /** The outline's side: "Course outline" and its button, the modules and lessons (scrolling on their own), a student's progress. */
  const outlinePanel = (inDrawer: boolean) => {
    const pick = (id: string, test?: string) => {
      if (test) openTest(id || null, test);
      else go(id);
      if (inDrawer) setDrawer(false);
    };
    const finished = resources.filter((r) => r.mine?.doneAt).length;
    const overviewHere = picked === null && !openTestId && !openCommon;
    // The course's own at the foot of the outline: Assessments, then Certification.
    const footList = commonList(pick, inDrawer);
    const footCert = certRow(inDrawer);
    return (
      <>
        <div className="flex shrink-0 flex-col gap-2 pb-2 pl-5 pr-3.5 pt-3.5">
          {/* Out of the course: My courses (staff: the course list) — never "back" a page, which may be another lesson. */}
          {frame && (
            <button type="button" onClick={() => back(frame.backHref)} className={BACK_LINK}>
              <Icon name="arrowLeft" size={14} strokeWidth={1.8} />
              Back to courses
            </button>
          )}
          <div className="flex items-center gap-2">
          {/* The course by name — only its name: its overview is the first row under it. */}
          <h2 title={course.title} className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.01em] text-ink">
            {course.title}
          </h2>
          <button
            type="button"
            autoFocus={inDrawer}
            onClick={() => (inDrawer ? setDrawer(false) : showOutline(false))}
            aria-label={inDrawer ? 'Close the course outline' : 'Hide the course outline'}
            title={inDrawer ? 'Close the course outline' : 'Hide the course outline'}
            aria-controls={inDrawer ? 'lesson-outline-drawer' : 'lesson-outline'}
            aria-expanded
            className={OUTLINE_BTN}
          >
            <Icon name="collapseLeft" size={14} strokeWidth={1.8} />
          </button>
          </div>
        </div>
        <nav id={inDrawer ? 'lesson-outline-drawer' : 'lesson-outline'} aria-label="Course outline" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2.5 pb-5 pt-1.5 [scrollbar-width:thin]">
          <ul className="flex shrink-0 flex-col gap-px">
            {/* The course overview: first, and where the course opens. */}
            <li className="mb-1.5 flex flex-col border-b border-[#ECECE7] pb-1.5">
              <button
                type="button"
                aria-current={overviewHere ? 'page' : undefined}
                onClick={() => {
                  go(null);
                  if (inDrawer) setDrawer(false);
                }}
                className={cx('flex min-w-0 items-center gap-2.5 rounded-[5px] py-[7px] pl-2.5 pr-1.5 text-left transition-colors focus-visible:shadow-focus', !overviewHere && 'hover:bg-[#EFF1EB]')}
                style={overviewHere ? { background: SAGE } : undefined}
              >
                <Icon name="globe" size={14} strokeWidth={2} className="shrink-0 text-ink-2" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-[18px] text-ink">Course overview</span>
              </button>
            </li>
            {outlineRows(tree, 0, pick)}
          </ul>
          {on && can.outline && (
            <div className="flex shrink-0 flex-wrap gap-2 px-1 pt-3">
              <Button size="sm" icon="plus" onClick={() => setNewItem({ parentId: null, after: null })}>
                Add {levelName(course.levelNames, 1)}
              </Button>
            </div>
          )}
          {/* At the foot — pushed to the bottom while there's room: Assessments (Add assessment is on its page), then Certification. */}
          {(footList || footCert) && (
            <>
              <div aria-hidden="true" className="min-h-4 flex-1" />
              <ul aria-label="Course assessments" className="flex shrink-0 flex-col gap-px border-t border-[#ECECE7] pt-2">
                {footList}
                {footCert}
              </ul>
            </>
          )}
        </nav>
      </>
    );
  };

  /**
   * The lesson page's one row across the top, beside "Course outline": the lesson's crumbs — Course ›
   * Module › Lesson, each a way to that level — and on the right All actions (or a student's pages), Edit mode and, in
   * the corner, Notes (as LMS 10-5-2026's: a window of the reader's notes over the page).
   * With the outline put away (or on a narrow screen), the button that brings it back comes first.
   */
  /** The course by name, first in the lesson's crumbs: staff back to its home (the cards it was opened from); from My courses, its overview here. */
  const courseCrumb = (f: LessonFrame) =>
    f.homeHref ? (
      <Link href={f.homeHref} title={`Back to ${course.title}`} className="min-w-[4ch] max-w-[34%] shrink truncate rounded-[4px] hover:text-ink hover:underline hover:underline-offset-2 focus-visible:shadow-focus">
        {course.title}
      </Link>
    ) : (
      <button type="button" onClick={() => go(null)} title={course.title} className="min-w-[4ch] max-w-[34%] shrink truncate rounded-[4px] text-left hover:text-ink hover:underline hover:underline-offset-2 focus-visible:shadow-focus">
        {course.title}
      </button>
    );

  const toolbar = (f: LessonFrame, chain: OutlineNode[], withOutline: boolean) => (
    <header className="flex h-[50px] shrink-0 items-center gap-3 border-b border-[#F1F0EC] pl-6 pr-5 max-[900px]:gap-2.5 max-[900px]:px-3">
      {withOutline && (
        <button type="button" onClick={() => showOutline(true)} aria-label="Show the course outline" title="Show the course outline" aria-expanded={false} className={cx(OUTLINE_BTN, !outlineHidden && 'min-[900px]:hidden')}>
          <Icon name="expandRight" size={14} strokeWidth={1.8} />
        </button>
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-2 text-[14px] text-ink-2">
        {/* The course by name (only its name — its overview is in the outline), then where this page is. */}
        {chain.length ? (
          <>
            {courseCrumb(f)}
            {chain.map((n, i) => (
              <Fragment key={n.id}>
                <Icon name="chevRight" size={13} strokeWidth={2} className="shrink-0 text-ink-4" />
                {i === chain.length - 1 ? (
                  <span aria-current="page" title={n.title} className="min-w-0 truncate font-semibold text-ink">
                    {n.title}
                  </span>
                ) : (
                  <button type="button" onClick={() => go(n.id)} title={n.title} className="min-w-[4ch] max-w-[30%] shrink truncate rounded-[4px] text-left hover:text-ink hover:underline hover:underline-offset-2">
                    {n.title}
                  </button>
                )}
              </Fragment>
            ))}
          </>
        ) : withOutline && !openTestId ? (
          <>
            {courseCrumb(f)}
            <Icon name="chevRight" size={13} strokeWidth={2} className="shrink-0 text-ink-4" />
            <span aria-current="page" className="min-w-0 truncate font-semibold text-ink">
              {openCommon === 'certification' ? 'Certification' : openCommon === 'assessments' ? 'Assessments' : 'Course overview'}
            </span>
          </>
        ) : (
          <span aria-current="page" className="min-w-0 truncate font-semibold text-ink">
            {course.title}
          </span>
        )}
      </nav>
      <div className="flex shrink-0 items-center gap-3 self-stretch max-[900px]:gap-2">
        {f.actions}
        {canEdit && (
          <>
            <span aria-hidden="true" className="h-5 w-px bg-[#E6E5E1] max-[700px]:hidden" />
            <label className="inline-flex cursor-pointer items-center gap-2.5">
              <span className="text-[13.5px] font-medium text-ink max-[700px]:sr-only">Edit mode</span>
              <Toggle checked={editOn} onChange={pickEdit} label="Edit mode" />
            </label>
          </>
        )}
        {notesOn && (
          <>
            {(f.actions || canEdit) && <span aria-hidden="true" className="h-5 w-px bg-[#E6E5E1] max-[700px]:hidden" />}
            <button
              type="button"
              onClick={() => void toggleNotes()}
              aria-pressed={notesWin}
              title={notesWin ? 'Close your notes' : 'Open your notes'}
              className={cx(
                'inline-flex h-8 shrink-0 items-center gap-1.5 self-center rounded-8 border px-3 text-[13px] font-semibold transition-colors focus-visible:shadow-focus max-[480px]:px-2',
                notesWin ? 'border-transparent text-white' : 'border-[#D5E6CC] bg-[#F4F8F1] text-[#2E6B31] hover:border-[#B9D6AC] hover:bg-[#E8F1E2]',
              )}
              style={notesWin ? { background: FOREST } : undefined}
            >
              <Icon name="book" size={14} />
              <span className="max-[480px]:sr-only">Notes</span>
            </button>
          </>
        )}
      </div>
      {notesWin && <NotesWindow onClose={() => setNotesWin(false)} onDirty={onNotesDirty} />}
    </header>
  );

  /**
   * A Learning tabs course as its lessons: the course outline down the left (put away with its button, a drawer on a
   * narrow screen), and the lesson filling the rest — the top row, then the lesson, scrolling on its own.
   */
  /**
   * An assessment of the outline, open on the right: staff its workspace — what it is (name, description, level, marks
   * and dates), Add Question and its questions; a student its instructions and Start assessment (ExamIntro, as its own
   * window shows them), which opens the questions in a new tab.
   */
  const testView = (node: OutlineNode | undefined): ReactNode => {
    if (!openTestId) return null;
    // The certification test is on its own page; a common one goes back to the Assessments list.
    if (certTest && openTestId === certTest.id) return certificationView();
    const common = !node && places.list && commonTests.some((a) => a.id === openTestId);
    if (can.staff)
      return (
        <ActivityWorkspace
          key={openTestId}
          id={openTestId}
          backLabel={common ? 'Back to assessments' : `Back to ${node?.title ?? course.title}`}
          onBack={() => (common ? goCommon('assessments') : openTest(node?.id ?? null, null))}
        />
      );
    return <ExamIntro key={openTestId} activityId={openTestId} inline />;
  };

  /**
   * A common assessment's buttons in the Assessments list: staff Preview (its questions open from ⋯ → Manage questions, or
   * its name); a student the test.
   */
  const commonActions = (a: ActivityItem) => {
    const take = can.staff ? null : takeOf(a, 'Take the test');
    return (
      <>
        {can.staff ? (
          a.questions > 0 &&
          !a.short && (
            <Button size="sm" title="Sit it as a student would — nothing is saved or marked" onClick={() => openExam(a.id, true)}>
              Preview
            </Button>
          )
        ) : (
          <Button size="sm" variant={take && a.answering ? 'primary' : undefined} title={take?.hint} onClick={() => openTest(null, a.id)}>
            {take?.label ?? 'View'}
          </Button>
        )}
        {menu && on && <ActivityMenu a={a} can={can} handedIn={a.handedIn ?? 0} onSettings={() => setSettingsFor(a.id)} onManage={() => openTest(null, a.id)} />}
      </>
    );
  };

  /** The outline's Assessments, on the right: the course's common assessments as a list (the tabs' table), and Add assessment. */
  const assessmentsView = () => {
    const list = commonTests.filter((a) => can.staff || a.status !== 'DRAFT');
    const addable = canAddCommon && on;
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <h1 className="min-w-0 flex-1 text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink max-[700px]:text-[24px]">Assessments</h1>
          {addable && (
            <Button variant="primary" icon="plus" onClick={addCommon}>
              Add assessment
            </Button>
          )}
        </div>
        {list.length ? (
          <WorkTable items={list} staff={can.staff} courseId={course.id} noun={{ one: 'Assessment', many: 'assessments' }} actions={commonActions} onOpen={manage} />
        ) : (
          <EmptyState compact title="No assessments yet">
            {addable ? 'Click “+ Add assessment” to add one. Set its marks, time limit and dates, then add its questions.' : canAddCommon ? 'Turn on Edit mode to add assessments.' : 'The teacher hasn’t added assessments yet.'}
          </EmptyState>
        )}
      </div>
    );
  };

  /** The outline's Certification, on the right: the certification test (staff its workspace, a student the test) and the certificate. */
  const certificationView = () => (
    <CertificationPage course={{ title: course.title, code: course.code }} test={certShown} staff={can.staff} canCreate={!certTest && tabs && can.addActivities && on} couldCreate={!certTest && tabs && can.addActivities} certificate={places.certificate} onCreate={addCert}>
      {certShown && (can.staff ? <ActivityWorkspace key={certShown.id} id={certShown.id} backLabel={`Back to ${course.title}`} onBack={() => go(null)} /> : <ExamIntro key={certShown.id} activityId={certShown.id} inline />)}
    </CertificationPage>
  );

  /** One of the course's own pages at the foot of the outline, when it's the one asked for (?common=…). */
  const commonView = (): ReactNode => {
    if (!tabs || picked !== null || openTestId) return null;
    if (openCommon === 'assessments') return assessmentsView();
    if (openCommon === 'certification') return certificationView();
    return null;
  };

  const lessonView = (f: LessonFrame) => {
    const node = picked ? outline.find((n) => n.id === picked) : undefined;
    const chain: OutlineNode[] = [];
    for (let n = node; n; n = n.parentId ? outline.find((x) => x.id === n!.parentId) : undefined) chain.unshift(n);
    const kids = outline.filter((n) => n.parentId === (node?.id ?? '')).sort((a, b) => a.sortOrder - b.sortOrder);
    return (
      <div className="flex h-[var(--app-h)] min-h-0 w-full overflow-hidden bg-white">
        {!outlineHidden && (
          <>
            <aside style={{ width: outlineW }} className="flex shrink-0 flex-col bg-[#FAFAF8] max-[900px]:hidden max-[900px]:w-full!">
              {outlinePanel(false)}
            </aside>
            {outlineGrip}
          </>
        )}
        {drawer && (
          <div className="fixed inset-0 z-[60] min-[900px]:hidden">
            <div className="absolute inset-0 bg-[rgba(23,24,27,.28)]" onClick={() => setDrawer(false)} aria-hidden="true" />
            <aside role="dialog" aria-modal="true" aria-label="Course outline" className="absolute inset-y-0 left-0 flex w-[min(320px,86vw)] flex-col bg-[#FAFAF8] shadow-drawer">
              {outlinePanel(true)}
            </aside>
          </div>
        )}
        <section aria-label="Lesson" className="flex min-w-0 flex-1 flex-col">
          {toolbar(f, chain, true)}
          <div ref={paneRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="px-6 pb-16 pt-[18px] max-[900px]:px-4">{testView(node) ?? commonView() ?? phases(picked, node, kids)}</div>
          </div>
        </section>
      </div>
    );
  };

  /** The lesson page of a course with no outline yet: the top row, then the outline to start. */
  const emptyFrame = (f: LessonFrame) => (
    <div className="flex min-h-[var(--app-h)] w-full flex-col bg-white">
      {toolbar(f, [], false)}
      <div className="flex flex-col gap-4 px-6 pb-16 pt-5 max-[900px]:px-4">
        <button type="button" onClick={() => back(f.backHref)} className={BACK_LINK}>
          <Icon name="arrowLeft" size={14} strokeWidth={1.8} />
          Back to courses
        </button>
        <OutlineEditor detail={detail} resources={resources} activities={activities} onOpenResource={openFile} tree={{ count: countOf, item, canAdd: adds, edit: on, onAdd: (nodeId) => setAdding({ nodeId, folderId: null }), switcher: undefined, overview: courseOverview, openWhole: askedNode === 'course' }} />
      </div>
    </div>
  );

  /** The outline on the left, the picked item's activities on the right. */
  const sideView = () => {
    const node = picked ? outline.find((n) => n.id === picked) : undefined;
    const chain: typeof outline = [];
    for (let n = node; n; n = n.parentId ? outline.find((x) => x.id === n!.parentId) : undefined) chain.unshift(n);
    const kids = outline.filter((n) => n.parentId === (node?.id ?? '')).sort((a, b) => a.sortOrder - b.sortOrder);
    const held = countOf(picked);
    const addTop = (
      <Button size="sm" variant="primary" icon="plus" onClick={() => setNewItem({ parentId: null, after: null })}>
        Add {levelName(course.levelNames, 1)}
      </Button>
    );
    const onNode = (id: string | null) => ({ res: resources.filter((r) => r.nodeId === id), acts: activities.filter((a) => a.nodeId === id) });
    return (
      <div className="flex flex-col gap-3">
        {/* Tree / Sidebar and Edit mode — a student on a Learning tabs course has neither. */}
        {(!tabs || canEdit) && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
        <div data-course-panel className="grid min-h-[480px] grid-cols-[320px_minmax(0,1fr)] overflow-hidden rounded-12 border border-card bg-white max-[900px]:min-h-0 max-[900px]:grid-cols-1">
          <aside className="min-w-0 border-r border-line bg-[#FAFAF8] max-[900px]:border-b max-[900px]:border-r-0">
            <nav aria-label="Course outline" className="flex flex-col gap-0.5 p-2">
              <TreeRow label="Whole course" icon="globe" level={0} active={picked === null} count={countOf(null)} onClick={() => go(null)} />
              {tree.map((n, i) => (
                <TreeBranch key={n.id} n={n} path={String(i + 1)} node={picked} onNode={onNode} onPick={go} siblings={tree} extras={rowTools} count={tabs ? countOf : undefined} />
              ))}
            </nav>
            {can.outline && on && <div className="px-3 pb-3 pt-1">{addTop}</div>}
          </aside>
          <section className="flex min-w-0 flex-col">
            <header className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-13 text-ink-3">
                {chain.length ? (
                  chain.map((n, i) => (
                    <Fragment key={n.id}>
                      {i > 0 && <Icon name="chevRight" size={12} className="text-ink-4" />}
                      <button type="button" onClick={() => go(n.id)} className={cx('hover:underline', i === chain.length - 1 && 'font-semibold text-ink')}>
                        {n.title}
                      </button>
                    </Fragment>
                  ))
                ) : (
                  <span className="font-semibold text-ink">Whole course</span>
                )}
                {node && <span className="ml-1 rounded-full bg-shell px-2 text-115 text-ink-3">{levelName(course.levelNames, node.level)}</span>}
              </div>
              {adds && !tabs && (
                <Button size="sm" icon="plus" onClick={() => setAdding({ nodeId: picked, folderId: null })}>
                  Add activity
                </Button>
              )}
            </header>
            {tabs ? (
              phases(picked, node, kids)
            ) : picked === null ? (
              <div className="flex flex-col gap-4 p-4">
                {courseOverview()}
                {held > 0 && (
                  <section className="flex flex-col gap-1 rounded-12 border border-card bg-white p-3">
                    <span className="px-2 pb-1 text-15 font-semibold text-ink">For the whole course</span>
                    {item(null, 0)}
                  </section>
                )}
              </div>
            ) : (
            <div className="flex flex-col gap-3 p-3">
              {node?.summary && <p className="px-2 text-13 text-ink-3">{node.summary}</p>}
              {held > 0 && item(picked, 0)}
              {node && kids.length > 0 && kidsList(node, kids)}
              {!held && !(node && kids.length > 0) && (
                <EmptyState
                  compact
                  title="Nothing here yet"
                  actions={
                    adds ? (
                      <Button variant="primary" icon="plus" onClick={() => setAdding({ nodeId: picked, folderId: null })}>
                        Add activity
                      </Button>
                    ) : undefined
                  }
                >
                  {adds ? 'Add files, a folder, an assignment or an assessment here.' : canAdd ? 'Turn on Edit mode to add something here.' : 'The teacher hasn’t added anything here yet.'}
                </EmptyState>
              )}
            </div>
            )}
          </section>
        </div>
      </div>
    );
  };

  const finished = resources.filter((r) => r.mine?.doneAt).length;
  const place = (at?: Place) => ({ nodeId: at?.nodeId ?? '', element: at?.element ?? '', folderId: at?.folderId ?? '' });
  // What a new exercise is called when its place says so.
  const exerciseWhat = exercise?.at.element === CERTIFICATION ? 'certification test' : exercise?.content ? (exercise.content === 'PROGRAM' ? 'programming mock test' : 'MCQ mock test') : undefined;
  const dialogs = (
    <>
      {newItem && (
        <AddNodeDialog
          course={course}
          at={{ ...newItem, level: newItem.parentId ? (outline.find((n) => n.id === newItem.parentId)?.level ?? 0) + 1 : 1 }}
          parentTitle={outline.find((n) => n.id === newItem.parentId)?.title}
          afterTitle={outline.find((n) => n.id === newItem.after)?.title}
          siblings={flatOutline(outline)
            .filter((n) => n.parentId === newItem.parentId)
            .map((n) => n.id)}
          onClose={() => setNewItem(null)}
        />
      )}
      {editItem && <EditNode courseId={course.id} node={editItem} outline={outline} names={course.levelNames} pedagogy={NO_PEDAGOGY} languages={course.languages} onClose={() => setEditItem(null)} />}
      {adding && <AddAnything tiles={tilesFor(adding).filter((t) => (!tabs || (t.key !== 'folder' && t.key !== 'upload-folder')) && (!adding.only || t.group === adding.only) && (!adding.noParts || !t.key.startsWith('part-')))} where={whereOf(adding)} onClose={() => setAdding(null)} />}
      {animating && <NewAnimation courseId={course.id} place={animating} from={hereHref()} onClose={() => setAnimating(null)} />}
      {uploading && <UploadDialog detail={detail} resources={resources} folders={folders} preset={place(uploading.at)} kind={uploading.kind} onClose={() => setUploading(null)} />}
      {(writing || editing) && <ResourceDialog detail={detail} resources={resources} folders={folders} kind={editing?.kind ?? writing!.kind} resource={editing} preset={place(writing?.at)} onClose={() => (setWriting(null), setEditing(null))} />}
      {folderForm && <FolderDialog courseId={course.id} folder={folderForm.folder} at={{ parentId: folderForm.at.folderId, nodeId: folderForm.at.nodeId, element: null, path: pathOf(folderForm.at.folderId).join(' / ') || null }} onClose={() => setFolderForm(null)} />}
      {/* A new exercise asks how first, as LMS 10-5-2026 does: a template, from scratch, or one line. */}
      {exercise && !exercise.chosen && (
        <ExerciseLauncher
          course={course}
          phase={exercise.phase}
          element={exercise.at.element ?? ''}
          content={exercise.content}
          what={exerciseWhat}
          onProceed={(seed, create) => setExercise({ ...exercise, chosen: { seed, create } })}
          onClose={() => setExercise(null)}
        />
      )}
      {exercise?.chosen && (
        <ActivityForm
          detail={detail}
          phase={exercise.phase}
          preset={{
            nodeId: exercise.at.nodeId ?? '',
            element: exercise.at.element ?? '',
            content: exercise.content,
            what: exerciseWhat,
          }}
          seed={exercise.chosen.seed}
          createNow={exercise.chosen.create}
          // The certification test opens on its page; another of the outline's in its place; the rest in the panel.
          onOpened={(id) => (exercise.at.element === CERTIFICATION ? goCommon('certification') : exercise.outline ? openTest(exercise.at.nodeId, id) : pickExercise(id))}
          onClose={() => setExercise(null)}
        />
      )}
      {watching && <ProgressDrawer courseId={course.id} r={watching} onClose={() => setWatching(null)} />}
      {mcqsOf && <ResourceMcqs courseId={course.id} resourceId={mcqsOf.id} title={mcqsOf.title} kind={placeKindOf(mcqsOf, viewOf(mcqsOf))} position={null} onClose={() => setMcqsOf(null)} />}
      {settingsFor && <SettingsFor id={settingsFor} detail={detail} onClose={() => setSettingsFor(null)} />}
    </>
  );
  // The lesson page: edge to edge, its own top row; the student's progress sits at the foot of the outline.
  if (tabs && frame)
    return (
      <>
        {outline.length > 0 ? lessonView(frame) : emptyFrame(frame)}
        {dialogs}
      </>
    );
  return (
    <div className="flex flex-col gap-3">
      {detail.role === 'STUDENT' && resources.length > 0 && (
        <div className="flex items-center gap-3 rounded-10 border border-card bg-white px-3 py-2 text-13 text-ink-2">
          <span className="shrink-0">
            Finished <b className="font-semibold text-ink">{finished}</b> of {fmt.plural(resources.length, 'resource')}
          </span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-shell">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((finished / resources.length) * 100)}%` }} />
          </span>
        </div>
      )}
      {(tabs || view === 'side') && outline.length > 0 ? sideView() : <OutlineEditor detail={detail} resources={resources} activities={activities} onOpenResource={openFile} tree={{ count: countOf, item, canAdd: adds, edit: on, onAdd: (nodeId) => setAdding({ nodeId, folderId: null }), switcher: outline.length > 0 ? controls : undefined, overview: courseOverview, openWhole: askedNode === 'course' }} />}
      {dialogs}
    </div>
  );
}
