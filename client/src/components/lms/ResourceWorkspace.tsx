'use client';

/**
 * A course's Resources page, laid out like a workspace: on the left its syllabus — the outline as a tree (plus "Whole
 * course"); on the right, for the item picked, a tab per teaching element the course uses (Learn, Practical, Practice,
 * Test your skills …), plus Other for anything filed under none of them.
 *
 * An element's tab holds both halves of that element on this item: its resources as a table (name, type, last changed,
 * size, progress) with search, a filter (kind, folder, tag), sort (latest first; click a heading to sort by it, again to
 * turn it round), folders you open, to any depth, Add resource (only what the course's Resource types allow) and, for
 * several ticked, hide / show / remove — then its exercises (window, status, hand-ins — a student's own state) with Add
 * assignment / Add assessment. Students see what's visible to them, and opening a resource finishes it; the sidebar
 * shows how far they've got. The item, element tab and folder stay in the address (?node=, ?tab=, ?folder=).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState, type HTMLAttributes, type ReactNode } from 'react';
import { Button, Checkbox, EmptyState, Menu, MenuItem, Popover, SearchInput, useConfirm, useToast } from '@/components/ui';
import { ACCENT } from '@/components/ui/charts';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { openExam, takeOf, useHandIns } from '@/lib/exam';
import { CONTENT, courseTypes, elementNames, elementsOf, fileSize, KIND, levelName, nodeHours, RESOURCE, resourceOffers, treeOf, type ActivityItem, type CourseDetail, type OutlineTree, type Resource, type ResourceFolder, useResources } from '@/lib/lms';
import { editorHref, herePage } from '@/lib/studio';
import { ActivityMenu, SettingsFor } from './Activities';
import { ActivityStatusPill, CourseThumb, LmsTabs, StudentStatePill, WindowLabel } from './Bits';
import { ActivityForm } from './ExerciseForm';
import { AddResourceDialog, FolderDialog, ProgressDrawer, ResourceDialog, Tag, UploadDialog, useOpened, type UploadKind } from './Resources';
import { CourseOverview } from './CourseOverview';

// Create animation's window — the studio's own create forms, loaded when it opens.
const NewAnimation = dynamic(() => import('@/components/studio/StudioHome').then((m) => m.NewAnimationDialog), { ssr: false });

type Kind = Resource['kind'];
type SortKey = 'order' | 'name' | 'type' | 'date' | 'size' | 'students';
type Sorting = { key: SortKey; dir: 'asc' | 'desc' };
const SORTS: Array<Sorting & { label: string }> = [
  { key: 'date', dir: 'desc', label: 'Last changed — newest' },
  { key: 'date', dir: 'asc', label: 'Last changed — oldest' },
  { key: 'name', dir: 'asc', label: 'Name (A–Z)' },
  { key: 'size', dir: 'desc', label: 'Size — largest' },
  { key: 'type', dir: 'asc', label: 'Type' },
  { key: 'order', dir: 'asc', label: 'Course order' },
];
/** A heading's first click: words from A, dates and numbers from the largest. */
const FIRST_DIR: Record<SortKey, Sorting['dir']> = { order: 'asc', name: 'asc', type: 'asc', date: 'desc', size: 'desc', students: 'desc' };

/** Ascending; `Sorting.dir` turns it round. Equal rows keep the latest added first. */
function compareBy(key: SortKey, a: Resource, b: Resource) {
  if (key === 'name') return a.title.localeCompare(b.title);
  if (key === 'type') return typeOf(a).localeCompare(typeOf(b));
  if (key === 'date') return a.updatedAt.localeCompare(b.updatedAt);
  if (key === 'size') return (a.fileSize ?? 0) - (b.fileSize ?? 0);
  if (key === 'students') return (a.seen?.opened ?? Number(!!a.mine?.doneAt)) - (b.seen?.opened ?? Number(!!b.mine?.doneAt));
  return 0;
}

/** A table heading that sorts: an arrow shows which way, and a click on it turns it round. */
function SortHead({ id, sort, onSort, className, children }: { id: SortKey; sort: Sorting; onSort: (key: SortKey) => void; className?: string; children: ReactNode }) {
  const active = sort.key === id;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cx('px-3 py-2 font-medium', className)}>
      <button type="button" onClick={() => onSort(id)} className={cx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}>
        {children}
        <Icon name={active ? 'chevDown' : 'chevUpDown'} size={12} className={active ? undefined : 'text-ink-4'} style={active && sort.dir === 'asc' ? { transform: 'rotate(180deg)' } : undefined} />
      </button>
    </th>
  );
}
/** "Other": items with no element (or one the course no longer has). */
const OTHER = '__other';

/** A resource's type as a short badge: its file extension, or what it is. */
export const typeOf = (r: Resource) => (r.kind === 'FILE' ? (r.fileName?.split('.').pop() ?? 'file').toUpperCase().slice(0, 5) : r.kind === 'NOTE' ? 'PAGE' : r.kind);

export function ResourceWorkspace({ detail, resources, expected, activities, students, onOpen }: { detail: CourseDetail; resources: Resource[]; expected: number; activities: ActivityItem[]; students: number; onOpen: (r: Resource) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { course, outline, can } = detail;
  const tree = useMemo(() => treeOf(outline), [outline]);
  const learner = detail.role === 'STUDENT';
  // Work is answered in its own window (Answering.tsx): what's handed in there shows here at once.
  useHandIns();
  // Where things sit.
  const onNode = (id: string | null) => ({ res: resources.filter((r) => r.nodeId === id), acts: activities.filter((a) => a.nodeId === id) });
  const firstLeaf = (list: OutlineTree[]): string | null => (list[0] ? (list[0].children.length ? firstLeaf(list[0].children) : list[0].id) : null);
  const asked = params.get('node');
  const node = asked === 'course' ? null : asked && outline.some((n) => n.id === asked) ? asked : (firstLeaf(tree) ?? null);
  // A tab per teaching element, Other for what's filed under none; the whole course opens on its overview.
  const elements = elementNames(course.pedagogy);
  const askedTab = params.get('tab');
  const go = (patch: { node?: string | null; tab?: string; el?: string; folder?: string | null }) => {
    const next = new URLSearchParams(params.toString());
    if ('node' in patch) {
      next.set('node', patch.node ?? 'course');
      // Whole course always opens on its overview; an item keeps the tab picked — but not the overview, which it hasn't.
      if (patch.node === null) next.delete('tab');
      else if (next.get('tab') === 'overview') next.delete('tab');
    }
    if (patch.tab) next.set('tab', patch.tab);
    if ('node' in patch || patch.tab) {
      next.delete('el');
      next.delete('folder');
    }
    if ('folder' in patch) patch.folder ? next.set('folder', patch.folder) : next.delete('folder');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const [shut, setShut] = useState(false);
  const here = onNode(node);
  const picked = node ? outline.find((n) => n.id === node) : null;
  const chain = (() => {
    const out: typeof outline = [];
    for (let n = picked; n; n = n.parentId ? outline.find((x) => x.id === n!.parentId) : undefined) out.unshift(n);
    return out;
  })();
  // Each element's tab, with how much of this item sits under it, then Other when anything is filed under no element.
  const under = (name: string) => here.res.filter(inElement(name, elements)).length + here.acts.filter(inElement(name, elements)).length;
  const tabs = [...elements.map((name) => ({ value: name, label: name, count: under(name) })), ...(under(OTHER) || !elements.length ? [{ value: OTHER, label: elements.length ? 'Other' : 'Everything', count: under(OTHER) }] : [])];
  const tab = node === null && (!askedTab || askedTab === 'overview') ? 'overview' : askedTab && tabs.some((t) => t.value === askedTab) ? askedTab : (tabs[0]?.value ?? OTHER);
  const modules = outline.filter((n) => n.level === 1).length;
  const done = resources.filter((r) => r.mine?.doneAt).length;

  return (
    <div data-course-panel className={cx('grid min-h-[620px] overflow-hidden rounded-12 border border-card bg-white', shut ? 'grid-cols-[52px_minmax(0,1fr)]' : 'grid-cols-[300px_minmax(0,1fr)] max-[900px]:grid-cols-1')}>
      <aside className={cx('flex min-w-0 flex-col border-r border-line bg-[#FAFAF8]', !shut && 'max-[900px]:border-b max-[900px]:border-r-0')}>
        {shut ? (
          <button type="button" aria-label="Show the syllabus" title="Show the syllabus" onClick={() => setShut(false)} className="m-2 flex h-9 w-9 items-center justify-center rounded-8 border border-card bg-white text-ink-2 hover:text-ink">
            <Icon name="sidebar" size={16} />
          </button>
        ) : (
          <>
            <div className="m-3 flex items-center gap-3 rounded-12 border border-card bg-white p-3">
              <CourseThumb course={course} className="h-10 w-10 rounded-10" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-14 font-semibold text-ink">{course.title}</span>
                <span className="flex items-center gap-1 text-12 text-ink-3">
                  <Icon name="tree" size={12} /> {modules} {levelName(course.levelNames, 1).toLowerCase()}
                  {modules === 1 ? '' : 's'}
                </span>
              </span>
              <button type="button" aria-label="Hide the syllabus" title="Hide the syllabus" onClick={() => setShut(true)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-8 border border-card text-ink-3 hover:text-ink">
                <Icon name="sidebar" size={15} />
              </button>
            </div>
            {learner && resources.length > 0 && (
              <div className="mx-3 mb-2 flex flex-col gap-1 rounded-10 bg-white px-3 py-2 text-12 text-ink-2">
                <span>
                  Finished <b className="font-semibold text-ink">{done}</b> of {resources.length} resources
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-shell">
                  <span className="block h-full rounded-full" style={{ width: `${(done / resources.length) * 100}%`, background: ACCENT }} />
                </span>
              </div>
            )}
            <span className="px-4 pb-1.5 pt-1 text-11 font-semibold uppercase tracking-[.06em] text-ink-4">Syllabus</span>
            <nav aria-label="Syllabus" className="flex flex-col gap-0.5 overflow-y-auto px-2 pb-3">
              <TreeRow label="Whole course" icon="globe" level={0} active={node === null} count={onNode(null).res.length + onNode(null).acts.length} onClick={() => go({ node: null })} />
              {tree.map((n, i) => (
                <TreeBranch key={n.id} n={n} path={String(i + 1)} node={node} onNode={onNode} onPick={(id) => go({ node: id })} />
              ))}
              {!tree.length && <span className="px-3 py-2 text-12 text-ink-3">No outline yet — build it in Course structure.</span>}
            </nav>
          </>
        )}
      </aside>
      <section className="flex min-w-0 flex-col">
        <header className="flex flex-col gap-1 border-b border-line px-5 pb-0 pt-4">
          <div className="flex flex-wrap items-center gap-1.5 text-13 text-ink-3">
            {chain.length ? (
              chain.map((n, i) => (
                <Fragment key={n.id}>
                  {i > 0 && <Icon name="chevRight" size={12} className="text-ink-4" />}
                  <button type="button" onClick={() => go({ node: n.id })} className={cx('hover:underline', i === chain.length - 1 ? 'font-semibold text-ink' : '')}>
                    {n.title}
                  </button>
                </Fragment>
              ))
            ) : (
              <span className="font-semibold text-ink">Whole course</span>
            )}
            {picked && <span className="ml-1 rounded-full bg-shell px-2 text-11 font-medium text-ink-3">{levelName(course.levelNames, picked.level)}</span>}
            {picked && nodeHours(picked.hours) > 0 && (
              <span className="num ml-auto text-12 text-ink-3">
                Planned: {elementsOf(course.pedagogy).map((e) => ({ name: e.name, hours: picked.hours[e.stage]?.[e.name] ?? 0 })).filter((e) => e.hours).map((e) => `${e.name} ${e.hours} h`).join(' · ')}
              </span>
            )}
          </div>
          {picked?.summary && <p className="text-12 text-ink-3">{picked.summary}</p>}
          <LmsTabs<string> value={tab} onChange={(t) => go({ tab: t })} items={[...(node === null ? [{ value: 'overview', label: 'Overview' }] : []), ...tabs]} />
        </header>
        <div className="flex flex-col gap-3 px-5 py-4">
          {tab === 'overview' ? (
            <CourseOverview detail={detail} resources={resources} activities={activities} onPick={(id) => go({ node: id, tab: tabs[0]?.value ?? OTHER })} />
          ) : (
            <>
              <IDoPanel detail={detail} all={resources} items={here.res} nodeId={node} el={tab} folder={params.get('folder')} onFolder={(folder) => go({ folder })} expected={expected} onOpen={onOpen} />
              <ExercisePanel detail={detail} items={here.acts} nodeId={node} el={tab} students={students} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/** What a sidebar row can carry beyond its name: buttons at its end, and being dragged or dropped on. */
export type RowExtras = { tools?: ReactNode; props?: HTMLAttributes<HTMLDivElement>; hint?: 'before' | 'after' | 'inside' | null; lifted?: boolean };

export function TreeRow({ label, icon, level, active, count, onClick, toggle, path, extras }: { extras?: RowExtras; label: string; icon: Parameters<typeof Icon>[0]['name']; level: number; active: boolean; count: number; onClick: () => void; toggle?: ReactNode; path?: string }) {
  return (
    <div
      data-side-row
      {...extras?.props}
      className={cx('group relative flex items-center gap-1.5 rounded-8', extras?.tools ? 'pr-1' : 'pr-2', active ? 'bg-white shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'hover:bg-white/70', extras?.lifted && 'opacity-50', extras?.hint === 'inside' && 'bg-[#EAF2FF] shadow-[inset_0_0_0_2px_#2a78d6]')}
      style={{ paddingLeft: 6 + Math.max(0, level - 1) * 16 }}
    >
      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full" style={{ background: ACCENT }} aria-hidden="true" />}
      {(extras?.hint === 'before' || extras?.hint === 'after') && <span aria-hidden="true" className={cx('pointer-events-none absolute inset-x-1 z-[1] h-[3px] rounded-full bg-[#2a78d6]', extras.hint === 'before' ? '-top-px' : '-bottom-px')} />}
      {toggle ?? <span className="w-5 shrink-0" />}
      <button type="button" aria-current={active || undefined} onClick={onClick} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
        <Icon name={icon} size={14} className={cx('shrink-0', active ? '' : 'text-ink-3')} style={active ? { color: ACCENT } : undefined} />
        <span className={cx('truncate text-13', active ? 'font-semibold' : level <= 1 ? 'font-medium text-ink' : 'text-ink-2')} style={active ? { color: ACCENT } : undefined} title={path ? `${path} ${label}` : label}>
          {label}
        </span>
      </button>
      {count > 0 && <span className="num shrink-0 rounded-full bg-shell px-1.5 text-11 text-ink-3">{count}</span>}
      {extras?.tools}
    </div>
  );
}

export function TreeBranch({ n, path, node, onNode, onPick, siblings, extras, count }: { count?: (id: string) => number; siblings?: OutlineTree[]; extras?: (n: OutlineTree, siblings: OutlineTree[]) => RowExtras; n: OutlineTree; path: string; node: string | null; onNode: (id: string | null) => { res: Resource[]; acts: ActivityItem[] }; onPick: (id: string) => void }) {
  const holds = (t: OutlineTree): boolean => t.id === node || t.children.some(holds);
  const [open, setOpen] = useState(() => holds(n));
  // Something inside it was picked (from the overview, say), or the picked item just got its first child: show it.
  useEffect(() => {
    if ((node === n.id && n.children.length) || n.children.some(holds)) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, n.id, n.children.length]);
  const here = onNode(n.id);
  return (
    <>
      <TreeRow
        label={n.title}
        path={path}
        icon={n.children.length ? 'tree' : 'file'}
        level={n.level}
        active={node === n.id}
        count={count ? count(n.id) : here.res.length + here.acts.length}
        onClick={() => (onPick(n.id), n.children.length && setOpen(true))}
        extras={extras?.(n, siblings ?? [n])}
        toggle={
          n.children.length ? (
            <button type="button" aria-label={open ? `Close ${n.title}` : `Open ${n.title}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-4 text-ink-4 hover:bg-shell hover:text-ink">
              <Icon name="chevRight" size={12} className={cx('transition-transform', open && 'rotate-90')} />
            </button>
          ) : undefined
        }
      />
      {open && n.children.map((k, i) => <TreeBranch key={k.id} n={k} path={`${path}.${i + 1}`} node={node} onNode={onNode} onPick={onPick} siblings={n.children} extras={extras} count={count} />)}
    </>
  );
}

/** Whether something on this item belongs under the element tab open ("Other": no element, or one the course dropped). */
const inElement = (el: string, elements: string[]) => (x: { element: string | null }) => !el || (el === OTHER ? !x.element || !elements.includes(x.element) : x.element === el);

function IDoPanel({
  detail,
  all,
  items,
  nodeId,
  el,
  folder: folderParam,
  onFolder,
  expected,
  onOpen,
}: {
  detail: CourseDetail;
  all: Resource[];
  items: Resource[];
  nodeId: string | null;
  /** The element tab open — its name, or OTHER. */
  el: string;
  folder: string | null;
  onFolder: (id: string | null) => void;
  expected: number;
  onOpen: (r: Resource) => void;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const { course, can } = detail;
  const opened = useOpened(course.id);
  const elements = elementNames(course.pedagogy);
  const [search, setSearch] = useState('');
  // Create animation: Create manually / Generate automatically, in a window here (not the studio's page).
  const [animating, setAnimating] = useState(false);
  const [kind, setKind] = useState<Kind | 'ALL'>('ALL');
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<Sorting>({ key: 'date', dir: 'desc' });
  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: FIRST_DIR[key] }));
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // Add resource: a window of what this course's Resource types allow, then the upload or form for the one picked.
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState<UploadKind | null>(null);
  const [adding, setAdding] = useState<Kind | null>(null);
  const offers = resourceOffers(courseTypes(detail.course));
  const anything = offers.upload || offers.links || offers.pages;
  // Folders on this item and tab, and the one open (kept in the address).
  const allFolders = useResources(course.id).data?.folders ?? [];
  const folders = allFolders.filter((f) => f.nodeId === nodeId).filter(inElement(el, elements));
  const cur = folders.find((f) => f.id === folderParam) ?? null;
  const trail: ResourceFolder[] = [];
  for (let f: ResourceFolder | undefined = cur ?? undefined; f; f = folders.find((x) => x.id === f!.parentId)) trail.unshift(f);
  const place = trail.map((f) => f.name).join(' / ') || null;
  // A kind that's off stays in the filter while the course still has some.
  const offered = (k: Kind) => all.some((r) => r.kind === k) || (k === 'FILE' ? offers.upload : k === 'NOTE' ? offers.pages : offers.links);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [watching, setWatching] = useState<Resource | null>(null);
  const [folderForm, setFolderForm] = useState<{ folder?: ResourceFolder } | null>(null);
  const refresh = () => (void qc.invalidateQueries({ queryKey: ['lms', 'resources', course.id] }), void qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] }));
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const del = useMutation({ mutationFn: async (ids: string[]) => { for (const id of ids) await api.del(`/lms/courses/${course.id}/resources/${id}`); }, onSuccess: () => (toast({ message: 'Removed' }), setTicked(new Set()), refresh()), onError: (e) => (fail(e), refresh()) });
  const show = useMutation({
    mutationFn: async (v: { list: Resource[]; visible: boolean }) => {
      for (const r of v.list) await api.put(`/lms/courses/${course.id}/resources/${r.id}`, { title: r.title, description: r.description, url: r.url, body: r.body, nodeId: r.nodeId, visible: v.visible, download: r.download, folderId: r.folderId, tags: r.tags, element: r.element });
    },
    onSuccess: (_x, v) => (toast({ message: v.visible ? 'Students see them now' : 'Hidden from students' }), setTicked(new Set()), refresh()),
    onError: (e) => (fail(e), refresh()),
  });
  const delFolder = useMutation({ mutationFn: (f: ResourceFolder) => api.del(`/lms/courses/${course.id}/resources/folders/${f.id}`), onSuccess: () => (toast({ message: 'Folder removed' }), refresh()), onError: fail });

  const inEl = items.filter(inElement(el, elements));
  const tags = [...new Set(inEl.flatMap((r) => r.tags))].sort();
  const t = search.trim().toLowerCase();
  const filtered = kind !== 'ALL' || !!tag;
  // Searching or filtering looks through every folder here; otherwise the list is what's in the one open.
  const flat = !!t || filtered;
  const rows = inEl
    .filter((r) => (flat || r.folderId === (cur?.id ?? null)) && (kind === 'ALL' || r.kind === kind) && (!tag || r.tags.includes(tag)) && (!t || `${r.title} ${r.fileName ?? ''} ${r.description ?? ''} ${r.tags.join(' ')}`.toLowerCase().includes(t)))
    .sort((a, b) => (sort.dir === 'asc' ? 1 : -1) * compareBy(sort.key, a, b) || (sort.key === 'order' ? 0 : b.createdAt.localeCompare(a.createdAt)));
  const turn = sort.dir === 'asc' ? 1 : -1;
  const subs = flat ? [] : folders.filter((f) => f.parentId === (cur?.id ?? null)).sort((a, b) => (sort.key === 'date' ? turn * a.updatedAt.localeCompare(b.updatedAt) : sort.key === 'name' ? turn * a.name.localeCompare(b.name) : a.name.localeCompare(b.name)));
  /** What's in a folder, however deep. */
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
    const list = inEl.filter((r) => r.folderId && ids.has(r.folderId));
    return { files: list.length, folders: ids.size - 1, size: list.reduce((n, r) => n + (r.fileSize ?? 0), 0) };
  };
  const edit = can.editResources || can.deleteResources;
  const tickedRows = rows.filter((r) => ticked.has(r.id));
  const preset = { nodeId: nodeId ?? '', element: el && el !== OTHER ? el : '', folderId: cur?.id ?? '' };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} label="Search files" placeholder="Search files" className="h-9 min-w-[200px] flex-1" />
        <Menu
          align="right"
          trigger={({ toggle }) => (
            <Button size="sm" icon="filter" onClick={toggle}>
              Filter{filtered ? ' · on' : ''}
            </Button>
          )}
        >
          {(close) => (
            <div className="flex max-h-[360px] min-w-[220px] flex-col overflow-y-auto">
              <span className="px-3 pb-1 pt-2 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Kind</span>
              {(['ALL', 'FILE', 'VIDEO', 'LINK', 'NOTE'] as Array<Kind | 'ALL'>).filter((k) => k === 'ALL' || offered(k)).map((k) => (
                <MenuItem key={k} icon={kind === k ? 'check' : undefined} onClick={() => (setKind(k), close())}>
                  {k === 'ALL' ? 'Every kind' : `${RESOURCE[k].label}s`}
                </MenuItem>
              ))}
              {tags.length > 0 && <span className="px-3 pb-1 pt-2 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Tag</span>}
              {tags.map((x) => (
                <MenuItem key={x} icon={tag === x ? 'check' : undefined} onClick={() => (setTag(tag === x ? null : x), close())}>
                  #{x}
                </MenuItem>
              ))}
              {filtered && (
                <MenuItem icon="x" onClick={() => (setKind('ALL'), setTag(null), close())}>
                  Clear the filter
                </MenuItem>
              )}
            </div>
          )}
        </Menu>
        <Menu
          align="right"
          trigger={({ toggle }) => (
            <Button size="sm" icon="chevUpDown" onClick={toggle}>
              Sort
            </Button>
          )}
        >
          {(close) => (
            <>
              {SORTS.map((o) => (
                <MenuItem key={o.label} icon={sort.key === o.key && sort.dir === o.dir ? 'check' : undefined} onClick={() => (setSort({ key: o.key, dir: o.dir }), close())}>
                  {o.label}
                </MenuItem>
              ))}
            </>
          )}
        </Menu>
        {can.addResources && (
          <Button size="sm" icon="play" onClick={() => setAnimating(true)} title="Make an animated video — by hand or generated from a topic">
            Create animation
          </Button>
        )}
        {can.addResources && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setPicking(true)}>
            Add resource
          </Button>
        )}
      </div>
      {cur && !flat && (
        <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-13">
          <button type="button" onClick={() => onFolder(null)} className="flex items-center gap-1.5 rounded-6 px-1.5 py-0.5 text-ink-3 hover:bg-shell hover:text-ink">
            <Icon name="folder" size={14} /> All files
          </button>
          {trail.map((f, i) => (
            <Fragment key={f.id}>
              <Icon name="chevRight" size={12} className="text-ink-4" />
              {i === trail.length - 1 ? (
                <span aria-current="page" className="px-1.5 font-semibold text-ink">
                  {f.name}
                </span>
              ) : (
                <button type="button" onClick={() => onFolder(f.id)} className="rounded-6 px-1.5 py-0.5 text-ink-3 hover:bg-shell hover:text-ink">
                  {f.name}
                </button>
              )}
            </Fragment>
          ))}
        </nav>
      )}
      {edit && tickedRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-10 bg-ink px-3 py-2 text-13 text-white">
          <b className="font-medium">{tickedRows.length} selected</b>
          {can.editResources && (
            <>
              <button type="button" disabled={show.isPending} onClick={() => show.mutate({ list: tickedRows, visible: false })} className="rounded-7 px-2.5 py-1 text-[#E9EAEC] hover:bg-ink-hover hover:text-white">
                Hide from students
              </button>
              <button type="button" disabled={show.isPending} onClick={() => show.mutate({ list: tickedRows, visible: true })} className="rounded-7 px-2.5 py-1 text-[#E9EAEC] hover:bg-ink-hover hover:text-white">
                Show to students
              </button>
            </>
          )}
          {can.deleteResources && (
            <button
              type="button"
              disabled={del.isPending}
              onClick={async () => (await confirm({ title: `Remove ${tickedRows.length} resource${tickedRows.length === 1 ? '' : 's'}?`, body: 'Their files are deleted too, with students’ progress on them.', action: 'Remove' })) && del.mutate(tickedRows.map((r) => r.id))}
              className="rounded-7 px-2.5 py-1 font-medium text-[#ff9d92] hover:bg-[#3b201d]"
            >
              Remove
            </button>
          )}
          <button type="button" onClick={() => setTicked(new Set())} className="ml-auto rounded-7 px-2.5 py-1 text-platform-text hover:bg-ink-hover hover:text-white">
            Clear
          </button>
        </div>
      )}
      {!rows.length && !subs.length ? (
        <EmptyState
          compact
          title={flat ? 'Nothing matches' : cur ? 'This folder is empty' : el && el !== OTHER ? `No ${el.toLowerCase()} resources here yet` : 'No resources here yet'}
          actions={
            can.addResources && !flat ? (
              <Button variant="primary" icon="plus" onClick={() => setPicking(true)}>
                Add resource
              </Button>
            ) : undefined
          }
        >
          {flat ? 'Change the search or the filter.' : !can.addResources ? 'The teacher hasn’t added material here yet.' : cur ? 'Add files to it, or a folder inside it.' : anything ? `This course takes ${offers.words}.` : 'This course takes no resources yet. Turn some on in Resource types, in its details.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-10 border border-card">
          <table className="w-full min-w-[760px] text-13">
            <thead>
              <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                {edit && (
                  <th className="w-10 px-3 py-2">
                    <Checkbox label="Select every resource shown" checked={rows.length > 0 && rows.every((r) => ticked.has(r.id))} indeterminate={!rows.every((r) => ticked.has(r.id)) && rows.some((r) => ticked.has(r.id))} onChange={(on) => setTicked(on ? new Set(rows.map((r) => r.id)) : new Set())} />
                  </th>
                )}
                <SortHead id="name" sort={sort} onSort={sortBy}>
                  Name
                </SortHead>
                <SortHead id="type" sort={sort} onSort={sortBy} className="w-[90px]">
                  Type
                </SortHead>
                <SortHead id="date" sort={sort} onSort={sortBy} className="w-[150px]">
                  Date modified
                </SortHead>
                <SortHead id="size" sort={sort} onSort={sortBy} className="w-[84px] text-right">
                  Size
                </SortHead>
                {detail.role !== 'STUDENT' && (
                  <SortHead id="students" sort={sort} onSort={sortBy} className="w-[150px]">
                    Students
                  </SortHead>
                )}
                <th className="w-[56px] px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {subs.map((f) => {
                const inside = insideOf(f.id);
                return (
                  <tr key={f.id} onClick={() => onFolder(f.id)} className="group cursor-pointer border-b border-line-soft last:border-0 hover:bg-subtle">
                    {edit && <td />}
                    <td className="px-3 py-2">
                      {/* The whole row opens it; the name is its button for the keyboard. */}
                      <button type="button" className="flex min-w-0 items-center gap-2.5 text-left">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-8 bg-[#FFF6D8] text-[#9A7400]">
                          <Icon name="folder" size={16} />
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-medium text-ink group-hover:underline">{f.name}</span>
                          <span className="text-11 text-ink-4">
                            {fmt.plural(inside.files, 'file')}
                            {inside.folders ? ` · ${fmt.plural(inside.folders, 'folder')}` : ''}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-6 border border-card px-1.5 py-0.5 text-11 font-semibold tracking-[.03em] text-ink-2">FOLDER</span>
                    </td>
                    <td className="num px-3 py-2 text-12 text-ink-2">{fmt.dayTime(f.updatedAt)}</td>
                    <td className="num px-3 py-2 text-right text-12 font-medium text-ink-2">{inside.size ? fileSize(inside.size) : '—'}</td>
                    {detail.role !== 'STUDENT' && <td className="px-3 py-2" />}
                    <td className="cursor-default px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <Popover
                        role="menu"
                        label={`Actions for ${f.name}`}
                        align="right"
                        width={220}
                        trigger={({ toggle, ref }) => (
                          <Button ref={ref} size="icon" variant="ghost" aria-label={`Actions for ${f.name}`} onClick={toggle}>
                            <Icon name="dots" size={14} />
                          </Button>
                        )}
                      >
                        {(close) => (
                          <div className="flex flex-col p-1">
                            <MenuItem icon="folder" onClick={() => (close(), onFolder(f.id))}>
                              Open
                            </MenuItem>
                            {can.editResources && (
                              <MenuItem icon="edit" onClick={() => (close(), setFolderForm({ folder: f }))}>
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
                          </div>
                        )}
                      </Popover>
                    </td>
                  </tr>
                );
              })}
              {rows.map((r) => {
                return (
                  <tr key={r.id} className={cx('border-b border-line-soft last:border-0 hover:bg-subtle', ticked.has(r.id) && 'bg-[#EEF3FF]')}>
                    {edit && (
                      <td className="px-3 py-2">
                        <Checkbox label={`Select ${r.title}`} checked={ticked.has(r.id)} onChange={(on) => setTicked((s) => (on ? new Set(s).add(r.id) : new Set([...s].filter((x) => x !== r.id))))} />
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <div className="relative flex w-fit max-w-full min-w-0 items-center gap-2.5 text-left">
                        <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8', r.kind === 'VIDEO' ? 'bg-ask-wash text-ask' : r.kind === 'NOTE' ? 'bg-accent-row text-accent-ink' : r.kind === 'LINK' ? 'bg-[#E6F3FF] text-[#1F6CB0]' : 'bg-[#FFF1E2] text-[#B4610F]')}>
                          <Icon name={RESOURCE[r.kind].icon} size={15} />
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <button type="button" onClick={() => onOpen(r)} className="group min-w-0 text-left after:absolute after:inset-0">
                            <span className="block truncate font-medium text-ink group-hover:underline">{r.title}</span>
                          </button>
                          <span className="flex flex-wrap items-center gap-1 text-11 text-ink-4">
                            {r.fileName && r.fileName !== r.title && <span className="truncate">{r.fileName}</span>}
                            {r.url && r.kind !== 'FILE' && <span className="truncate">{r.url.replace(/^https?:\/\//, '').slice(0, 50)}</span>}
                            {flat && r.folder && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-shell px-1.5 text-ink-3">
                                <Icon name="folder" size={11} /> {r.folder}
                              </span>
                            )}
                            {!el && r.element && <span className="rounded-full bg-shell px-1.5 text-ink-3">{r.element}</span>}
                            {!r.visible && <span className="rounded-full bg-shell px-1.5 font-medium text-ink-3">Hidden</span>}
                            {r.kind === 'FILE' && !r.download && <span className="rounded-full bg-shell px-1.5 font-medium text-ink-3">View only</span>}
                            {r.tags.map((x) => (
                              <Tag key={x} onClick={() => setTag(x)}>
                                {x}
                              </Tag>
                            ))}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-6 border border-card px-1.5 py-0.5 text-11 font-semibold tracking-[.03em] text-ink-2">{typeOf(r)}</span>
                    </td>
                    <td className="num px-3 py-2 text-12 text-ink-2">{fmt.dayTime(r.updatedAt)}</td>
                    <td className="num px-3 py-2 text-right text-12 font-medium text-ink-2">{r.kind === 'FILE' ? fileSize(r.fileSize) : '—'}</td>
                    {detail.role !== 'STUDENT' && (
                    <td className="px-3 py-2">
                      {r.seen ? (
                        <button type="button" onClick={() => setWatching(r)} title="Who has opened and finished it" className="num rounded-6 px-1 text-12 text-ink-3 hover:bg-shell hover:text-ink">
                          {r.seen.opened}/{expected} opened · {r.seen.done} done
                        </button>
                      ) : null}
                    </td>
                    )}
                    <td className="px-3 py-2 text-right">
                      <Popover
                        role="menu"
                        label={`Actions for ${r.title}`}
                        align="right"
                        width={220}
                        trigger={({ toggle, ref }) => (
                          <Button ref={ref} size="icon" variant="ghost" aria-label={`Actions for ${r.title}`} onClick={toggle}>
                            <Icon name="dots" size={14} />
                          </Button>
                        )}
                      >
                        {(close) => (
                          <div className="flex flex-col p-1">
                            <MenuItem icon="eye" onClick={() => (close(), onOpen(r))}>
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
                              <MenuItem icon="play" onClick={() => (close(), router.push(editorHref(course.id, r.animationId!, herePage())))}>
                                Edit animation
                              </MenuItem>
                            )}
                            {r.seen && (
                              <MenuItem icon="chart" onClick={() => (close(), setWatching(r))}>
                                Who has opened it
                              </MenuItem>
                            )}
                            {can.editResources && (
                              <MenuItem icon={r.visible ? 'lock' : 'eye'} onClick={() => (close(), show.mutate({ list: [r], visible: !r.visible }))}>
                                {r.visible ? 'Hide from students' : 'Show to students'}
                              </MenuItem>
                            )}
                            {can.deleteResources && (
                              <MenuItem icon="trash" danger onClick={async () => (close(), (await confirm({ title: `Remove “${r.title}”?`, body: r.kind === 'FILE' ? 'The file is deleted too, with students’ progress on it.' : 'Students won’t see it any more.', action: 'Remove' })) && del.mutate([r.id]))}>
                                Remove
                              </MenuItem>
                            )}
                          </div>
                        )}
                      </Popover>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {picking && (
        <AddResourceDialog
          types={courseTypes(detail.course)}
          place={place}
          onUpload={(k) => (setPicking(false), setUploading(k))}
          onAdd={(k) => (setPicking(false), setAdding(k))}
          onNewFolder={() => (setPicking(false), setFolderForm({}))}
          onUploadFolder={() => (setPicking(false), setUploading('FOLDER'))}
          onAnimate={() => (setPicking(false), setAnimating(true))}
          onClose={() => setPicking(false)}
        />
      )}
      {uploading && <UploadDialog detail={detail} resources={all} folders={allFolders} preset={preset} kind={uploading} onClose={() => setUploading(null)} />}
      {(adding || editing) && <ResourceDialog detail={detail} resources={all} folders={allFolders} kind={editing?.kind ?? (adding as Kind)} resource={editing} preset={preset} onClose={() => (setAdding(null), setEditing(null))} />}
      {watching && <ProgressDrawer courseId={course.id} r={watching} onClose={() => setWatching(null)} />}
      {folderForm && <FolderDialog courseId={course.id} folder={folderForm.folder} at={{ parentId: cur?.id ?? null, nodeId, element: preset.element || null, path: place }} onClose={() => setFolderForm(null)} />}
      {animating && <NewAnimation courseId={course.id} place={{ nodeId, element: preset.element || null, folderId: cur?.id ?? null }} from={herePage()} onClose={() => setAnimating(false)} />}
    </>
  );
}

/** The exercises filed under the element tab open — assignments and assessments together, with Add for each. */
function ExercisePanel({ detail, items: all, nodeId, el, students }: { detail: CourseDetail; items: ActivityItem[]; nodeId: string | null; el: string; students: number }) {
  const { course, can } = detail;
  const elements = elementNames(course.pedagogy);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState<ActivityItem['phase'] | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const t = search.trim().toLowerCase();
  const items = all.filter(inElement(el, elements));
  const rows = items.filter((a) => !t || `${a.title} ${a.code ?? ''}`.toLowerCase().includes(t));
  const menu = can.staff && (can.editActivities || can.deleteActivities);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
        <span className="text-13 font-semibold text-ink">Exercises</span>
        <SearchInput value={search} onChange={setSearch} label="Search exercises" placeholder="Search exercises" className="h-9 min-w-[200px] flex-1" />
        {can.addActivities && (
          <>
            <Button size="sm" icon="plus" onClick={() => setAdding('WE_DO')}>
              Add assignment
            </Button>
            <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding('YOU_DO')}>
              Add assessment
            </Button>
          </>
        )}
      </div>
      {!rows.length ? (
        <EmptyState compact title={items.length ? 'Nothing matches' : 'No exercises here yet'}>
          {items.length ? 'Change the search or pick another element.' : can.addActivities ? 'An assignment or assessment on this item — questions, a program, or both.' : 'Nothing here yet.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-10 border border-card">
          <table className="w-full min-w-[760px] text-13">
            <thead>
              <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="w-[130px] px-3 py-2 font-medium">Element</th>
                <th className="w-[170px] px-3 py-2 font-medium">When</th>
                <th className="w-[170px] px-3 py-2 font-medium">{can.staff ? 'Hand-ins' : 'Yours'}</th>
                {can.staff && <th className="w-[100px] px-3 py-2 font-medium">Status</th>}
                {menu && <th className="w-[56px] px-3 py-2 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const href = `/lms/courses/${course.id}/activities/${a.id}`;
                return (
                  <tr key={a.id} className="border-b border-line-soft last:border-0 hover:bg-subtle">
                    <td className="px-3 py-2">
                      <Link href={href} className="flex min-w-0 flex-col">
                        <span className="truncate font-medium text-ink hover:underline">{a.title}</span>
                        <span className="truncate text-11 text-ink-4">
                          {[a.code, KIND[a.kind].label, CONTENT[a.content].label, a.questions ? fmt.plural(a.questions, 'question') : 'no questions', a.graded ? `${a.total} marks` : 'practice', a.timeLimit ? `${a.timeLimit} min` : null].filter(Boolean).join(' · ')}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-12 text-ink-2">{a.element ?? <span className="text-ink-4">—</span>}</td>
                    <td className="px-3 py-2">
                      <WindowLabel a={a} />
                    </td>
                    <td className="px-3 py-2 text-12 text-ink-2">
                      {can.staff ? (
                        <span className="num">
                          {a.handedIn ?? 0} of {students}
                          {a.toMark ? <b className="ml-1 font-medium text-warn-text">· {a.toMark} to mark</b> : null}
                        </span>
                      ) : a.mine?.status === 'GRADED' && a.mine.score !== null ? (
                        <span className="num font-medium text-ink">
                          {a.mine.score} / {a.total}
                        </span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-2">
                          <StudentStatePill a={a} mine={a.mine} answering={a.answering} />
                          {takeOf(a) && (
                            <Button size="sm" variant={a.answering ? 'primary' : undefined} title={takeOf(a)!.hint} onClick={() => openExam(a.id)}>
                              {takeOf(a)!.label}
                            </Button>
                          )}
                        </span>
                      )}
                    </td>
                    {can.staff && (
                      <td className="px-3 py-2">
                        <ActivityStatusPill a={a} simple />
                      </td>
                    )}
                    {menu && (
                      <td className="px-3 py-2 text-right">
                        <ActivityMenu a={a} can={can} handedIn={a.handedIn ?? 0} editHref={href} onSettings={() => setSettingsFor(a.id)} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <ActivityForm detail={detail} phase={adding} preset={{ nodeId: nodeId ?? '', element: el && el !== OTHER ? el : '' }} onClose={() => setAdding(null)} />}
      {settingsFor && <SettingsFor id={settingsFor} detail={detail} onClose={() => setSettingsFor(null)} />}
    </>
  );
}
