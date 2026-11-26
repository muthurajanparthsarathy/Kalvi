'use client';

/**
 * A course's outline — one to four levels, as many and named as the course sets (Module → Submodule → Topic → Subtopic,
 * Unit → Topic …). Whoever may edit the outline adds items at any level (one, or several pasted one per line), renames them, moves them up / down or under another item, and
 * removes them (with what's under them; resources and activities on them stay in the course). It can start from the
 * subject's syllabus, or be copied from another course. Each item can carry its planning — description, difficulty, skills
 * and planned hours for each of the course's I Do / We Do / You Do elements — shown in the tree and, all together, in the
 * structure grid (cells merged as the outline nests, edited in place, rows merged into groups; StructureEditor). Under
 * each item in the tree: its I Do resources and We Do / You Do activities — the course's learning path. A Tree course
 * (`tree`, from LearningTree.tsx) has only the tree: no grid and no hours, and each item shows what `tree` gives it, with
 * one Add button.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Dialog, EmptyState, Field, FormStamp, Input, Menu, MenuItem, Segmented, Textarea, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { elementsOf, flatOutline, levelName, moveOutlineItem, NODE_DIFFICULTY, placeOutlineItem, nodeHours, RESOURCE, STAGES, treeOf, type ActivityItem, type CourseDetail, type NodeDifficulty, type OutlineNode, type OutlineTree, type Pedagogy, type Resource, type Stage } from '@/lib/lms';
import { AddNodeDialog, ChipField, NO_SKILLS, skillOptions } from './AddNode';
import { CopyOutline } from './StructureGrid';
import { StructureEditor } from './StructureEditor';
import { PhaseTag } from './Bits';
import { OutlinePicker } from './OutlinePicker';
import { ACADEMIC_LINKS } from '@/lib/features';

/**
 * A Tree course: what hangs under each item (null: the whole course), and the Add button that puts more there. The tree
 * starts with a Whole course row: `overview` is the course at a glance (an item picked in it opens in the tree);
 * `openWhole` opens that row (the address asked for the whole course).
 */
export type TreeItems = {
  count: (nodeId: string | null) => number;
  item: (nodeId: string | null, indent: number) => ReactNode;
  canAdd: boolean;
  onAdd: (nodeId: string | null) => void;
  edit: boolean;
  switcher?: ReactNode;
  overview?: (pick: (id: string) => void) => ReactNode;
  openWhole?: boolean;
};
export const NO_PEDAGOGY = { iDo: [], weDo: [], youDo: [] };
type DropHint = 'before' | 'after' | 'inside';

/** Changing the outline, from the tree or the Sidebar view: moving items up and down or by mouse, and removing them. `onInside`: something was moved into this item. */
export function useOutlineTools(detail: CourseDetail, onInside: (id: string) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { course, outline } = detail;
  const flat = useMemo(() => flatOutline(outline), [outline]);
  const idsUnder = (parentId: string | null) => flat.filter((x) => x.parentId === parentId).map((x) => x.id);
  const refresh = () => qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] });
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });

  // A move shows at once: saving takes a moment, and a row that doesn't move looks like a click that failed. A failed save puts it back.
  const show = async (parentId: string | null, ids: string[]) => {
    await qc.cancelQueries({ queryKey: ['lms', 'course', course.id] });
    qc.setQueryData<CourseDetail>(['lms', 'course', course.id], (d) => d && { ...d, outline: d.outline.map((n) => (ids.includes(n.id) ? { ...n, parentId, sortOrder: ids.indexOf(n.id) } : n)) });
  };
  const order = useMutation({
    mutationFn: (v: { parentId: string | null; ids: string[] }) => api.put(`/lms/courses/${course.id}/outline/order`, v),
    onMutate: (v) => show(v.parentId, v.ids),
    onSuccess: refresh,
    onError: (e) => (fail(e), void refresh()),
  });
  // `under` is the order from before the drop: by the time it saves, the page already shows the new one.
  const drop = useMutation({
    mutationFn: ({ node, target, where, under }: { node: OutlineNode; target: OutlineNode; where: DropHint; under: (parentId: string | null) => string[] }) => moveOutlineItem(course.id, under, node, target, where),
    onMutate: (v) => {
      const { parentId, ids } = placeOutlineItem(v.under, v.node, v.target, v.where);
      return show(parentId, ids);
    },
    onSuccess: (moved, v) => {
      if (!moved) return;
      toast({ message: v.where === 'inside' ? `Moved “${v.node.title}” into “${v.target.title}”` : `Moved “${v.node.title}”` });
      // Into a closed one: it opens, to show where it went.
      if (v.where === 'inside') onInside(v.target.id);
      void refresh();
    },
    onError: (e) => (fail(e), void refresh()),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del<{ removed: number }>(`/lms/courses/${course.id}/outline/${id}`),
    onSuccess: (r) => {
      toast({ message: r.removed > 1 ? `Removed, with the ${r.removed - 1} item${r.removed === 2 ? '' : 's'} under it` : 'Removed' });
      void refresh();
      void qc.invalidateQueries({ queryKey: ['lms', 'resources', course.id] });
      void qc.invalidateQueries({ queryKey: ['lms', 'activities', course.id] });
    },
    onError: fail,
  });
  const move = (n: OutlineTree, siblings: OutlineTree[], by: -1 | 1) => {
    const i = siblings.findIndex((s) => s.id === n.id);
    const j = i + by;
    if (j < 0 || j >= siblings.length) return;
    const ids = siblings.map((s) => s.id);
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    order.mutate({ parentId: n.parentId, ids });
  };
  const del = async (n: Pick<OutlineNode, 'id' | 'title'>) => {
    const below = flatOutline(outline).filter((x) => isUnder(outline, x.id, n.id)).length;
    if (!(await confirm({ title: `Remove “${n.title}”?`, body: below ? `The ${below} item${below === 1 ? '' : 's'} under it go too. Resources and activities on them stay in the course, unattached.` : 'Resources and activities on it stay in the course, unattached.', action: 'Remove' }))) return;
    remove.mutate(n.id);
  };
  return { idsUnder, refresh, fail, order, drop, move, del };
}

/** Moving with the mouse: the item picked up by its grip, and where a drop would put it. `row` goes on an item, `grip` on its handle. */
export function useOutlineDrag({ drop, order, idsUnder }: Pick<ReturnType<typeof useOutlineTools>, 'drop' | 'order' | 'idsUnder'>) {
  const [dragging, setDragging] = useState<OutlineNode | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; where: DropHint } | null>(null);
  /** Where the item being dragged may land on this one: beside one of its level, or into one of the level above. */
  const dropKind = (t: OutlineNode) => (!dragging || t.id === dragging.id ? null : t.level === dragging.level ? ('beside' as const) : t.level === dragging.level - 1 ? ('inside' as const) : null);
  const row = (n: OutlineNode) => {
    const lifted = dragging?.id === n.id;
    const kind = dropKind(n);
    const hint = dropAt?.id === n.id ? dropAt.where : null;
    const whereAt = (e: DragEvent<HTMLElement>) => {
      if (kind === 'inside') return 'inside' as const;
      const box = e.currentTarget.getBoundingClientRect();
      return e.clientY - box.top < box.height / 2 ? ('before' as const) : ('after' as const);
    };
    // Over itself (and what's under it) it stays put; over one it can't land on, the item around that one may take it.
    const dragOver = (e: DragEvent<HTMLElement>) => {
      if (lifted) {
        e.stopPropagation();
        if (dropAt) setDropAt(null);
        return;
      }
      if (!kind) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      const where = whereAt(e);
      if (hint !== where) setDropAt({ id: n.id, where });
    };
    return {
      lifted,
      hint,
      props: {
        onDragEnter: dragOver,
        onDragOver: dragOver,
        onDragLeave: (e: DragEvent<HTMLElement>) => {
          if (hint && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
        },
        onDrop: (e: DragEvent<HTMLElement>) => {
          if (!kind || !dragging) return;
          e.preventDefault();
          e.stopPropagation();
          drop.mutate({ node: dragging, target: n, where: whereAt(e), under: idsUnder });
          setDragging(null);
          setDropAt(null);
        },
      },
    };
  };
  const grip = (n: OutlineNode) => ({
    draggable: (!drop.isPending && !order.isPending) || undefined,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', n.id);
      // What follows the mouse is the row, not just the grip.
      const row = e.currentTarget.closest<HTMLElement>('[data-tree-row],[data-side-row]');
      if (row) {
        const box = row.getBoundingClientRect();
        e.dataTransfer.setDragImage(row, e.clientX - box.left, e.clientY - box.top);
      }
      setDragging(n);
    },
    onDragEnd: () => (setDragging(null), setDropAt(null)),
  });
  return { row, grip };
}

export function OutlineEditor({ detail, resources, activities, onOpenResource, initialView = 'tree', tree: items }: { detail: CourseDetail; resources: Resource[]; activities: ActivityItem[]; onOpenResource: (r: Resource) => void; initialView?: 'tree' | 'grid'; tree?: TreeItems }) {
  const toast = useToast();
  const { course, outline } = detail;
  // A Tree course's Edit mode: off, the outline is only read.
  const can = items && !items.edit ? { ...detail.can, outline: false } : detail.can;
  const names = course.levelNames;
  const max = names.length;
  const tree = useMemo(() => treeOf(outline), [outline]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  // A Tree course's Whole course row: open when the address asks for the whole course (the course code in the crumbs).
  const [wholeOpen, setWholeOpen] = useState(!!items?.openWhole);
  useEffect(() => {
    if (items?.openWhole) setWholeOpen(true);
  }, [items?.openWhole]);
  /** An item picked in the whole course's overview: it and the items above it open, and it comes into view. */
  const reveal = (id: string) => {
    setClosed((s) => {
      const next = new Set(s);
      for (let n = outline.find((x) => x.id === id); n; n = n.parentId ? outline.find((x) => x.id === n!.parentId) : undefined) next.delete(n.id);
      return next;
    });
    window.setTimeout(() => document.querySelector(`[data-node="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  };
  /** `after`: from an item's ⋮, right after it. `atEnd`: from the + under the tree. */
  const [adding, setAdding] = useState<{ parentId: string | null; many: boolean; atEnd?: boolean; after?: string } | null>(null);
  const [editing, setEditing] = useState<OutlineNode | null>(null);
  const [view, setView] = useState<'tree' | 'grid'>(items ? 'tree' : initialView);
  const [copying, setCopying] = useState(false);
  const { idsUnder, refresh, fail, order, drop, move, del } = useOutlineTools(detail, (id) => setClosed((s) => (s.delete(id), new Set(s))));
  const drag = useOutlineDrag({ drop, order, idsUnder });
  // The + under the tree: what it adds lands right above it, so the page follows — it stays in view for the next one.
  const treeEnd = useRef<HTMLDivElement>(null);
  const follow = useRef(false);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    // Only a nudge: if they've scrolled away while it was saving, the page stays with them.
    const el = treeEnd.current;
    if (el && el.getBoundingClientRect().top < window.innerHeight + 160) el.scrollIntoView({ block: 'nearest' });
  }, [outline]);
  const syllabus = useMutation({
    mutationFn: () => api.post<{ units: number; topics: number }>(`/lms/courses/${course.id}/outline/from-syllabus`),
    onSuccess: (r) => {
      toast({ message: `Added ${r.units} ${names[0]?.toLowerCase() ?? 'unit'}s and ${r.topics} items from the syllabus` });
      void refresh();
    },
    onError: fail,
  });

  const onItem = (nodeId: string | null) => ({ res: resources.filter((r) => r.nodeId === nodeId), acts: activities.filter((a) => a.nodeId === nodeId) });
  const loose = onItem(null);

  const renderNode = (n: OutlineTree, siblings: OutlineTree[], path: string) => {
    const kids = n.children;
    const { res, acts } = onItem(n.id);
    const open = !closed.has(n.id);
    const held = items ? items.count(n.id) : res.length + acts.length;
    const hasBody = kids.length > 0 || held > 0 || adding?.parentId === n.id;
    const { lifted, hint, props: dropZone } = drag.row(n);
    const toggleOpen = () =>
      setClosed((s) => {
        const next = new Set(s);
        if (!next.delete(n.id)) next.add(n.id);
        return next;
      });
    return (
      <li
        key={n.id}
        data-node={n.id}
        className={cx('relative flex flex-col', lifted && 'opacity-50')}
        {...dropZone}
      >
        {(hint === 'before' || hint === 'after') && <span aria-hidden="true" className={cx('pointer-events-none absolute right-1 z-[1] h-[3px] rounded-full bg-[#2a78d6]', hint === 'before' ? '-top-px' : '-bottom-px')} style={{ left: 4 + (n.level - 1) * 22 }} />}
        <div
          data-tree-row
          // A click anywhere on the row opens or closes it — not a drag that was selecting its text (a quick second click selects a word, and still counts).
          onClick={hasBody ? (e) => (e.detail > 1 || !window.getSelection()?.toString()) && toggleOpen() : undefined}
          className={cx('group flex items-start gap-2 rounded-8 py-1.5 pr-2 hover:bg-subtle', n.level === 1 && 'py-2', hasBody && 'cursor-pointer', hint === 'inside' && 'bg-[#EAF2FF] shadow-[inset_0_0_0_2px_#2a78d6]')}
          style={{ paddingLeft: 4 + (n.level - 1) * 22 }}
        >
          <button
            type="button"
            aria-label={open ? 'Collapse' : 'Expand'}
            onClick={(e) => (e.stopPropagation(), toggleOpen())}
            className={cx('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-4 text-ink-4 hover:bg-shell hover:text-ink', !hasBody && 'invisible')}
          >
            <Icon name={open ? 'chevDown' : 'chevRight'} size={13} />
          </button>
          <span className={cx('num mt-0.5 shrink-0 text-12 text-ink-4', n.level > 2 ? 'w-14' : 'w-8')}>{path}</span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className={cx('text-ink', n.level === 1 ? 'text-14 font-semibold' : n.level === 2 ? 'text-13 font-medium' : 'text-13')}>
              {n.title} <span className="ml-1 text-115 font-normal text-ink-4">{levelName(names, n.level)}</span>
            </span>
            {n.summary && <span className="text-12 text-ink-3">{n.summary}</span>}
            {(n.difficulty.length > 0 || (!items && nodeHours(n.hours) > 0)) && (
              <span className="num flex flex-wrap gap-x-2 text-115 text-ink-4">
                {n.difficulty.length > 0 && <span>{n.difficulty.map((d) => NODE_DIFFICULTY[d]).join(' & ')}</span>}
                {!items && nodeHours(n.hours) > 0 && <span>{elementsOf(course.pedagogy).map((e) => ({ name: e.name, hours: n.hours[e.stage]?.[e.name] ?? 0 })).filter((e) => e.hours).map((e) => `${e.name} ${e.hours} h`).join(' · ')}</span>}
              </span>
            )}
          </div>
          {!items && (res.length > 0 || acts.length > 0) && (
            <span className="num mt-0.5 shrink-0 text-115 text-ink-4">
              {[res.length ? `${res.length} resources` : null, acts.filter((a) => a.phase === 'WE_DO').length ? `${acts.filter((a) => a.phase === 'WE_DO').length} assignments` : null, acts.filter((a) => a.phase === 'YOU_DO').length ? `${acts.filter((a) => a.phase === 'YOU_DO').length} assessments` : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
          {can.outline && (
            <div onClick={(e) => e.stopPropagation()} className="flex shrink-0 cursor-default items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 max-[900px]:opacity-100">
              {!items && n.level < max && (
                <Button size="sm" variant="ghost" icon="plus" onClick={() => (setAdding({ parentId: n.id, many: false }), setClosed((s) => (s.delete(n.id), new Set(s))))}>
                  {levelName(names, n.level + 1)}
                </Button>
              )}
              <span
                title="Drag to move"
                aria-hidden="true"
                {...drag.grip(n)}
                className="inline-flex h-7 w-7 cursor-grab items-center justify-center rounded-7 text-ink-3 hover:bg-shell hover:text-ink active:cursor-grabbing"
              >
                <Icon name="grip" size={15} strokeWidth={3} />
              </span>
              <Button size="icon" variant="ghost" aria-label="Move up" disabled={siblings[0]?.id === n.id || order.isPending} onClick={() => move(n, siblings, -1)}>
                <Icon d="m6 15 6-6 6 6" size={14} />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Move down" disabled={siblings.at(-1)?.id === n.id || order.isPending} onClick={() => move(n, siblings, 1)}>
                <Icon name="chevDown" size={14} />
              </Button>
              <Menu
                align="right"
                trigger={({ toggle }) => (
                  <Button size="icon" variant="ghost" aria-label="More" onClick={toggle}>
                    <Icon name="dots" size={14} />
                  </Button>
                )}
              >
                {(close) => (
                  <>
                    <MenuItem icon="plus" onClick={() => (close(), setAdding({ parentId: n.parentId, many: false, after: n.id }))}>
                      Add <span className="text-[#B4610F]">(New {levelName(names, n.level)})</span>
                    </MenuItem>
                    <MenuItem icon="edit" onClick={() => (close(), setEditing(n))}>
                      {items ? 'Edit details' : 'Edit details and hours'}
                    </MenuItem>
                    {n.level < max && (
                      <MenuItem icon="plus" onClick={() => (close(), setAdding({ parentId: n.id, many: true }))}>
                        Add several {levelName(names, n.level + 1).toLowerCase()}s
                      </MenuItem>
                    )}
                    <MenuItem icon="trash" danger onClick={() => (close(), void del(n))}>
                      Remove
                    </MenuItem>
                  </>
                )}
              </Menu>
            </div>
          )}
          {items && (
            <div onClick={(e) => e.stopPropagation()} className="flex shrink-0 cursor-default items-center gap-1.5">
              {can.outline && n.level < max && (
                <Button size="sm" variant="ghost" icon="plus" onClick={() => (setAdding({ parentId: n.id, many: false }), setClosed((s) => (s.delete(n.id), new Set(s))))}>
                  Add {levelName(names, n.level + 1)}
                </Button>
              )}
              {items.canAdd && (
                <Button size="sm" icon="plus" onClick={() => (items.onAdd(n.id), setClosed((s) => (s.delete(n.id), new Set(s))))}>
                  Add activity
                </Button>
              )}
            </div>
          )}
        </div>
        {open && hasBody && (
          <>
            {items ? held > 0 && items.item(n.id, 4 + n.level * 22 + 26) : (res.length > 0 || acts.length > 0) && <Attached res={res} acts={acts} courseId={course.id} indent={4 + n.level * 22 + 26} onOpenResource={onOpenResource} />}
            {kids.length > 0 && <ul className="flex flex-col">{kids.map((k, i) => renderNode(k, kids, `${path}.${i + 1}`))}</ul>}
            {adding?.parentId === n.id && adding.many && <AddItems courseId={course.id} parentId={n.id} level={n.level + 1} names={names} many={adding.many} onDone={() => setAdding(null)} indent={4 + n.level * 22 + 26} />}
          </>
        )}
      </li>
    );
  };

  /** A Tree course's first row: the whole course — its overview, and what's added for all of it. */
  const wholeRow = (t: TreeItems) => {
    const held = t.count(null);
    const toggle = () => setWholeOpen((o) => !o);
    return (
      <li className="relative flex flex-col">
        <div
          data-tree-row
          onClick={(e) => (e.detail > 1 || !window.getSelection()?.toString()) && toggle()}
          className="group flex cursor-pointer items-start gap-2 rounded-8 py-2 pr-2 hover:bg-subtle"
          style={{ paddingLeft: 4 }}
        >
          <button
            type="button"
            aria-label={wholeOpen ? 'Collapse' : 'Expand'}
            aria-expanded={wholeOpen}
            onClick={(e) => (e.stopPropagation(), toggle())}
            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-4 text-ink-4 hover:bg-shell hover:text-ink"
          >
            <Icon name={wholeOpen ? 'chevDown' : 'chevRight'} size={13} />
          </button>
          <span className="mt-0.5 flex w-8 shrink-0 text-ink-4">
            <Icon name="globe" size={15} />
          </span>
          <span className="min-w-0 flex-1 text-14 font-semibold text-ink">Whole course</span>
          {held > 0 && <span className="num mt-0.5 shrink-0 rounded-full bg-shell px-1.5 text-11 text-ink-3">{held}</span>}
          {t.canAdd && (
            <div onClick={(e) => e.stopPropagation()} className="flex shrink-0 cursor-default items-center gap-1.5">
              <Button size="sm" icon="plus" onClick={() => (t.onAdd(null), setWholeOpen(true))}>
                Add activity
              </Button>
            </div>
          )}
        </div>
        {wholeOpen && (
          <div className="flex flex-col gap-3 pb-3 pr-2 pt-1" style={{ paddingLeft: 30 }}>
            {t.overview?.(reveal)}
            {held > 0 && (
              <section className="flex flex-col gap-1 rounded-12 border border-card bg-white p-2">
                <span className="px-2 pb-1 text-13 font-semibold text-ink">For the whole course</span>
                {t.item(null, 8)}
              </section>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* The levels ("Module → Topic") on the Course structure page; a Tree course's content page doesn't name them. */}
        {!items && <span className="text-12 text-ink-3">{names.join(' → ')}</span>}
        {items?.switcher}
        {outline.length > 0 && !items && (
          <Segmented<'tree' | 'grid'>
            label="Outline view"
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'tree', label: 'Tree' },
              { value: 'grid', label: 'Structure grid' },
            ]}
          />
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {outline.length > 0 && view === 'tree' && (
            <Button size="sm" variant="ghost" onClick={() => (closed.size ? setClosed(new Set()) : (setClosed(new Set(outline.filter((n) => n.level === 1).map((n) => n.id))), setWholeOpen(false)))}>
              {closed.size ? 'Expand all' : 'Collapse all'}
            </Button>
          )}
          {can.outline && (
            <>
              {/* From Regulations' syllabus — only while other modules link to Regulations (lib/features). */}
              {ACADEMIC_LINKS && (
                <Button size="sm" loading={syllabus.isPending} onClick={() => syllabus.mutate()} title="Regulations → the subject’s syllabus units and topics">
                  Fill from syllabus
                </Button>
              )}
              <Button size="sm" icon="swap" onClick={() => setCopying(true)}>
                Copy from a course
              </Button>
              <Button size="sm" onClick={() => setAdding({ parentId: null, many: true })}>
                Add several
              </Button>
              <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding({ parentId: null, many: false })}>
                {items ? `Add ${names[0] ?? 'Module'}` : (names[0] ?? 'Module')}
              </Button>
            </>
          )}
        </div>
      </div>
      {view === 'grid' && outline.length > 0 ? (
        <>
          <StructureEditor detail={detail} onEdit={setEditing} onRemove={(n) => void del(n)} />
          {adding?.parentId === null && adding.many && (
            <div className="rounded-10 border border-card bg-white p-2">
              <AddItems courseId={course.id} parentId={null} level={1} names={names} many={adding.many} onDone={() => setAdding(null)} indent={8} />
            </div>
          )}
        </>
      ) : !outline.length && !(adding?.parentId === null && adding.many) ? (
        <EmptyState
          compact
          title="No outline yet"
          actions={
            can.outline ? (
              <Button variant="primary" icon="plus" onClick={() => setAdding({ parentId: null, many: false })}>
                Add the first {names[0]?.toLowerCase() ?? 'module'}
              </Button>
            ) : undefined
          }
        >
          {can.outline ? `Build it ${names.join(' → ')}${ACADEMIC_LINKS ? ' — or fill it from the subject’s syllabus' : ''}.` : 'The teacher hasn’t added the outline yet.'}
        </EmptyState>
      ) : (
        <div className="rounded-10 border border-card bg-white p-2">
          <ul className="flex flex-col">
            {items && wholeRow(items)}
            {tree.map((n, i) => renderNode(n, tree, String(i + 1)))}
          </ul>
          {adding?.parentId === null && adding.many ? (
            <AddItems courseId={course.id} parentId={null} level={1} names={names} many={adding.many} onDone={() => setAdding(null)} indent={30} />
          ) : (
            can.outline && (
              <div ref={treeEnd} className="scroll-mb-20 py-1.5 pl-[30px]">
                <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding({ parentId: null, many: false, atEnd: true })}>
                  {items ? `Add ${names[0] ?? 'Module'}` : (names[0] ?? 'Module')}
                </Button>
              </div>
            )
          )}
        </div>
      )}
      {/* With an outline, the whole course is the tree's first row; before there is one, its things are listed here. */}
      {items && !outline.length && (items.canAdd || items.count(null) > 0) && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-12 font-medium uppercase tracking-[.04em] text-ink-4">For the whole course</span>
            {items.canAdd && (
              <Button size="sm" icon="plus" onClick={() => items.onAdd(null)}>
                Add activity
              </Button>
            )}
          </div>
          {items.count(null) > 0 && <div className="rounded-10 border border-card bg-white p-2">{items.item(null, 8)}</div>}
        </div>
      )}
      {!items && (loose.res.length > 0 || loose.acts.length > 0) && (
        <div className="flex flex-col gap-1.5">
          <span className="text-12 font-medium uppercase tracking-[.04em] text-ink-4">For the whole course</span>
          <div className="rounded-10 border border-card bg-white p-2">
            <Attached res={loose.res} acts={loose.acts} courseId={course.id} indent={8} onOpenResource={onOpenResource} />
          </div>
        </div>
      )}
      {adding && !adding.many && (
        <AddNodeDialog
          course={items ? { ...course, pedagogy: NO_PEDAGOGY } : course}
          at={{ parentId: adding.parentId, after: adding.after ?? null, level: adding.parentId ? (outline.find((x) => x.id === adding.parentId)?.level ?? 0) + 1 : 1 }}
          parentTitle={adding.parentId ? outline.find((x) => x.id === adding.parentId)?.title : undefined}
          afterTitle={adding.after ? outline.find((x) => x.id === adding.after)?.title : undefined}
          siblings={idsUnder(adding.parentId)}
          onAdded={adding.atEnd ? () => void (follow.current = true) : undefined}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && <EditNode courseId={course.id} node={editing} outline={outline} names={names} pedagogy={items ? NO_PEDAGOGY : course.pedagogy} languages={course.languages} onClose={() => setEditing(null)} />}
      {copying && <CopyOutline detail={detail} onClose={() => setCopying(false)} />}
    </div>
  );
}

function isUnder(nodes: OutlineNode[], id: string, ancestor: string): boolean {
  let cur = nodes.find((n) => n.id === id);
  while (cur?.parentId) {
    if (cur.parentId === ancestor) return true;
    cur = nodes.find((n) => n.id === cur!.parentId);
  }
  return false;
}

/** Resources and activities on an item. */
function Attached({ res, acts, courseId, indent, onOpenResource }: { res: Resource[]; acts: ActivityItem[]; courseId: string; indent: number; onOpenResource: (r: Resource) => void }) {
  return (
    <ul className="flex flex-col gap-0.5 pb-1" style={{ paddingLeft: indent }}>
      {res.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpenResource(r)} className="flex w-full items-center gap-2 rounded-6 px-2 py-1 text-left text-13 hover:bg-shell">
            <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-shell px-2 text-115 font-medium text-ink-2">Resource</span>
            <Icon name={RESOURCE[r.kind].icon} size={13} className="shrink-0 text-ink-4" />
            <span className="min-w-0 flex-1 truncate text-ink-2">{r.title}</span>
            {!r.visible && <span className="text-115 text-ink-4">Hidden</span>}
          </button>
        </li>
      ))}
      {acts.map((a) => (
        <li key={a.id}>
          <Link href={`/lms/courses/${courseId}/activities/${a.id}`} className="flex items-center gap-2 rounded-6 px-2 py-1 text-13 hover:bg-shell">
            <PhaseTag phase={a.phase} />
            <span className="min-w-0 flex-1 truncate text-ink-2">{a.title}</span>
            <span className="text-115 text-ink-4">{a.status === 'DRAFT' ? 'Draft' : a.kind === 'ASSESSMENT' ? 'Assessment' : 'Assignment'}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Inline add: one item (Enter), or several (one per line). */
function AddItems({ courseId, parentId, level, names, many, onDone, indent }: { courseId: string; parentId: string | null; level: number; names: string[]; many: boolean; onDone: () => void; indent: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [several, setSeveral] = useState(many);
  const label = levelName(names, level);
  const add = useMutation({
    mutationFn: () => {
      const lines = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
      if (!lines.length) throw new Error(`Type the ${label.toLowerCase()}’s name`);
      return several || lines.length > 1 ? api.post(`/lms/courses/${courseId}/outline/bulk`, { parentId, titles: lines }) : api.post(`/lms/courses/${courseId}/outline`, { parentId, title: lines[0] });
    },
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
      if (several) onDone();
    },
    onError: (e) => toast({ message: e instanceof ApiError ? e.message : (e as Error).message, tone: 'error' }),
  });
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onDone();
    if (e.key === 'Enter' && !several) {
      e.preventDefault();
      add.mutate();
    }
  };
  return (
    <div className="flex flex-col gap-2 py-1.5 pr-2" style={{ paddingLeft: indent }}>
      {several ? (
        <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} placeholder={`One ${label.toLowerCase()} per line`} className="min-h-[110px]" />
      ) : (
        <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} placeholder={`New ${label.toLowerCase()} — Enter to add, Esc to stop`} />
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" loading={add.isPending} onClick={() => add.mutate()}>
          Add {several ? `${label.toLowerCase()}s` : label.toLowerCase()}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSeveral((v) => !v)}>
          {several ? 'Just one' : 'Several at once'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}

/** Rename, describe, or move under another item. */
export function EditNode({ courseId, node, outline, names, pedagogy, languages, onClose }: { courseId: string; node: OutlineNode; outline: OutlineNode[]; names: string[]; pedagogy: Pedagogy; languages: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(node.title);
  const [summary, setSummary] = useState(node.summary ?? '');
  const [difficulty, setDifficulty] = useState<NodeDifficulty[]>(node.difficulty);
  const [skills, setSkills] = useState<string[]>(node.skills);
  // Hours as typed, by stage and element.
  const [hours, setHours] = useState<Record<Stage, Record<string, string>>>(() =>
    Object.fromEntries(STAGES.map((st) => [st, Object.fromEntries(pedagogy[st].map((el) => [el, node.hours[st]?.[el] ? String(node.hours[st]![el]) : '']))])) as Record<Stage, Record<string, string>>,
  );
  const elements = elementsOf(pedagogy);
  const planned = STAGES.reduce((n, st) => n + Object.values(hours[st]).reduce((a, b) => a + (Number(b) || 0), 0), 0);
  const [parentId, setParentId] = useState(node.parentId ?? '');
  const [err, setErr] = useState<Record<string, string>>({});
  // It can go under any item that isn't itself or under it, and leaves room for what's under it.
  const depth = (id: string): number => Math.max(0, ...outline.filter((n) => n.parentId === id).map((n) => 1 + depth(n.id)));
  const below = depth(node.id);
  const max = names.length;
  const parents = flatOutline(outline).filter((n) => n.id !== node.id && !isUnder(outline, n.id, node.id) && n.level + 1 + below <= max);
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/lms/courses/${courseId}/outline/${node.id}`, {
        title,
        summary: summary || null,
        difficulty,
        skills,
        hours: Object.fromEntries(STAGES.map((st) => [st, Object.fromEntries(Object.entries(hours[st]).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]))])),
        ...(parentId !== (node.parentId ?? '') ? { parentId: parentId || null } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErr(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={760}
      title={`Edit ${levelName(names, node.level).toLowerCase()}`}
      stamp={<FormStamp entity={{ type: 'lms_outline', id: node.id }} />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Name" required error={err.title}>
        {(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />}
      </Field>
      <Field label="Description" optional error={err.summary}>
        {(id) => <Textarea id={id} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What it covers" />}
      </Field>
      <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
        <ChipField label="Difficulty" options={(Object.keys(NODE_DIFFICULTY) as NodeDifficulty[]).map((d) => ({ value: d, label: NODE_DIFFICULTY[d] }))} value={difficulty} onChange={(v) => setDifficulty(v as NodeDifficulty[])} />
        <ChipField label="Skills" options={skillOptions(languages, skills)} value={skills} onChange={setSkills} empty={NO_SKILLS} />
      </div>
      <div className="flex flex-col gap-2 rounded-10 border border-line-soft p-3">
        <span className="flex items-center justify-between">
          <span className="text-125 font-medium text-[#2B2D31]">Planned hours</span>
          <span className="num text-12 text-ink-3">{Math.round(planned * 100) / 100} h in all</span>
        </span>
        {elements.length ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 max-[640px]:grid-cols-1">
            {elements.map(({ stage: st, name: el }) => (
              <label key={el} className="flex items-center gap-2 text-13 text-ink-2">
                <span className="min-w-0 flex-1 truncate">{el}</span>
                <Input aria-label={`${el} hours`} type="number" min={0} step="0.5" value={hours[st][el] ?? ''} onChange={(e) => setHours((x) => ({ ...x, [st]: { ...x[st], [el]: e.target.value } }))} className="h-8 max-w-[76px]" />
                <span className="text-12 text-ink-4">h</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-12 text-ink-3">This course has no teaching elements yet — pick them in its details → Pedagogy, then plan hours here.</p>
        )}
        <p className="text-12 text-ink-3">The program calendar is built from these hours.</p>
      </div>
      <Field label="Sits under" help={`Moving it takes what’s under it along. This course has ${max} level${max === 1 ? '' : 's'}: ${names.join(' → ')}.`} error={err.parentId}>
        {(id) => (
          <OutlinePicker id={id} value={parentId} onChange={setParentId} outline={outline} levelNames={names} noneLabel={`Top level (${levelName(names, 1)})`} allowed={new Set(parents.map((p) => p.id))} invalid={!!err.parentId} />
        )}
      </Field>
    </Dialog>
  );
}
