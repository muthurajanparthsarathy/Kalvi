'use client';

/**
 * The course structure as one grid, like the reference LMS's pedagogy grid: a column per outline level (Module, Topic …)
 * — a parent's cell spans the rows of everything under it — then each row's Skills, Level and planned hours for every
 * teaching element the course picked (Learn, Practical, Practice …), with the totals underneath.
 *
 * One row per leaf: a module with topics under it doesn't take a row of its own, so it reads on the same line as its
 * first topic. Skills and a level set on the module show, greyed, on the rows under it until the row sets its own —
 * the last one set is the one shown. A module only takes a row of its own for hours planned on the module itself.
 *
 * Merging. An hours cell's ⋮ → Merge cells starts picking: tick cells next to each other in that
 * column (a merged cell counts as its rows), the bar at the bottom says whether they can merge, Merge asks the hours for
 * the merged cell. Or tick rows next to each other, then
 *  - Merge cells: one Skills, Level or element-hours cell spanning them (a lab of 5 hours across two topics). Skills and
 *    level are set on each row's item alike; merged hours are shared out among them, so totals and the program calendar
 *    still add up. Kept on the course (PUT /structure/merges); a merged hours cell's Unmerge splits it back and takes its
 *    hours off the rows (a Skills / Level one keeps its value).
 *  - Group into one <level>: items under one parent go under a new item at their level (one level cell spanning them);
 *    or Put under one <parent>: items under different parents join one of them. A level cell's ⋯ splits it again.
 *
 * Editing: double-click (or Enter on) a cell — a name, an hours figure, skills or level — to change it in place; the
 * empty cell after an item adds one under it. A level cell's ⋯: Add (a new item of its own kind — a topic adds a topic,
 * right after it), Add inside (one level down), Edit, Delete, Multiple delete, Move (picks it up: drag it above or below
 * another item of its level, or onto one of the level above to go under it; Esc stops), Split (a merged one). More → Action settings (kept in this browser): Hierarchy actions (editing
 * at all), Direct actions (the quick + and ⋯ in cells), Multiple delete (remove ticked rows), Structure template (a blank
 * grid to print). Also: a module picker, teaching elements (a tick per element), View summary (hours by
 * element and by module), Preview / Print grid — the grid itself, merged cells and all, with its own choices: Columns,
 * Hours (by element or none), Teaching elements, Print summary (which elements, total hours) — and Excel,
 * Print / PDF (the same report preview as every other LMS print: fields, layout, watermark, Export — one row per item,
 * nothing merged), Full view (the grid alone, still editable,
 * zoomable) and CSV.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AddNodeDialog, ChipField, NO_SKILLS, skillOptions } from './AddNode';
import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Checkbox, Dialog, Field, Input, Menu, MenuItem, Popover, Select, Toggle, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { elementsOf, levelName, moveOutlineItem, NODE_DIFFICULTY, nodeHours, techLabel, type CourseDetail, type NodeDifficulty, type OutlineNode, type Stage, type StructureMerge } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { printable as reportFrom } from './printable';

const h = (n: number) => (n ? `${Math.round(n * 100) / 100}` : '');
/** An element column's colours: its heading, the lighter wash of its cells, and the same for print. */
const ELEMENT_HEAD = 'bg-[#FFF6D6]';
const ELEMENT_CELL = 'bg-[#FFFCF0]';
const ELEMENT_PRINT = '#FFF6D6';
/**
 * Whether an item with things under it still takes a row of its own: only for hours it planned itself, which have
 * nowhere else to go. Skills and a level set on a module don't claim a row — they show on the rows under it instead
 * (`fromAbove`), so a module and its first topic read on one line.
 */
const ownRow = (n: OutlineNode) => nodeHours(n.hours) > 0;
/** The nearest item above this row that has a Skills / Level of its own — what the row falls back to when it has none. */
const fromAbove = (chain: OutlineNode[], field: 'skills' | 'difficulty') => {
  for (let k = chain.length - 2; k >= 0; k--) if (chain[k]![field].length) return chain[k]!;
  return null;
};
const colKey = (stage: Stage, el: string) => `${stage}:${el}`;
const isHours = (col: string) => col.includes(':');
const newMergeId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type Row = { node: OutlineNode; chain: OutlineNode[] };
type Editing = { id: string; field: 'title' | 'skills' | 'difficulty' } | { id: string; field: 'hours'; stage: Stage; element: string };
type Settings = { hierarchy: boolean; direct: boolean; multiDelete: boolean };
const SETTINGS_KEY = 'kalvi.lms.structureSettings';
const loadSettings = (): Settings => {
  try {
    return { hierarchy: true, direct: true, multiDelete: false, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return { hierarchy: true, direct: true, multiDelete: false };
  }
};

export function StructureEditor({ detail, onEdit, onRemove }: { detail: CourseDetail; onEdit: (n: OutlineNode) => void; onRemove: (n: OutlineNode) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { course, can } = detail;
  const names = course.levelNames;
  const depth = names.length;
  const [settings, setSettingsState] = useState<Settings>({ hierarchy: true, direct: true, multiDelete: false });
  useEffect(() => setSettingsState(loadSettings()), []);
  const setSettings = (patch: Partial<Settings>) =>
    setSettingsState((s) => {
      const next = { ...s, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        /* private window: the setting lasts for this visit */
      }
      return next;
    });
  const edit = can.outline && settings.hierarchy;
  const quick = edit && settings.direct;
  // What's just been saved shows at once, until the course comes back.
  const [mine, setMine] = useState<Record<string, Partial<OutlineNode>>>({});
  const [myMerges, setMyMerges] = useState<StructureMerge[] | null>(null);
  useEffect(() => (setMine({}), setMyMerges(null)), [detail.outline, course.merges]);
  const outline = useMemo(() => detail.outline.map((n) => ({ ...n, ...mine[n.id] })), [detail.outline, mine]);
  const merges = myMerges ?? course.merges;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState('');
  /** A new item being named: under `parentId`, right after `after` (a sibling) or at the end. */
  const [adding, setAdding] = useState<{ parentId: string | null; after: string | null } | null>(null);
  /** Moving by dragging: the item picked up (its menu's Move), and where a drop would put it. */
  const [moving, setMoving] = useState<OutlineNode | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; where: 'before' | 'after' | 'inside' } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'group' | 'move' | 'cells' | 'summary' | null>(null);
  const [preview, setPreview] = useState<{ blank: boolean } | null>(null);
  const [moduleId, setModuleId] = useState('');
  // The elements kept out of the grid (the Teaching elements ticks); everything is shown to start with.
  const [hidden, setHidden] = useState<string[]>([]);
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(1);
  /** Picking hours cells to merge: the column, and the rows ticked in it. */
  const [cellMode, setCellMode] = useState<{ column: string; rows: number[] } | null>(null);
  const [hoursMerge, setHoursMerge] = useState(false);
  /** The Skills / Level merge dialog (pick the merged cell's value). */
  const [valuesMerge, setValuesMerge] = useState(false);
  useEffect(() => setCellMode(null), [moduleId, hidden, detail.outline]);
  useEffect(() => {
    if (!cellMode) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=dialog]') && setCellMode(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cellMode]);
  useEffect(() => {
    if (!moving) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=dialog]') && (setMoving(null), setDropAt(null));
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moving]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=dialog]') && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  // The outline in reading order, numbered; a row for each item that is a leaf or carries its own planning.
  const { allRows, paths, kids } = useMemo(() => {
    const kids = new Map<string | null, OutlineNode[]>();
    for (const n of outline) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
    for (const list of kids.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    const allRows: Row[] = [];
    const paths = new Map<string, string>();
    const walk = (parent: string | null, chain: OutlineNode[], prefix: string) =>
      (kids.get(parent) ?? []).forEach((n, i) => {
        const path = prefix ? `${prefix}.${i + 1}` : String(i + 1);
        paths.set(n.id, path);
        const here = [...chain, n];
        const children = kids.get(n.id) ?? [];
        if (!children.length || ownRow(n)) allRows.push({ node: n, chain: here });
        walk(n.id, here, path);
      });
    walk(null, [], '');
    return { allRows, paths, kids };
  }, [outline]);
  const rows = moduleId ? allRows.filter((r) => r.chain[0]?.id === moduleId) : allRows;
  // The course's teaching elements, in order, and the ones ticked to show — a column each.
  const available = elementsOf(course.pedagogy);
  const elements = available.filter((e) => !hidden.includes(e.name));
  const columns = ['skills', 'level', ...elements.map((e) => colKey(e.stage, e.name))];
  const byId = new Map(outline.map((n) => [n.id, n]));

  // Merged value cells that still fit the rows shown: next to each other, none hidden, one per row in a column.
  const { span, covered, mergeAt } = useMemo(() => {
    const index = new Map(rows.map((r, i) => [r.node.id, i]));
    const span = new Map<string, number>();
    const covered = new Set<string>();
    const mergeAt = new Map<string, StructureMerge>();
    for (const m of merges) {
      const at = m.nodeIds.map((id) => index.get(id));
      if (at.some((i) => i === undefined)) continue;
      const sorted = (at as number[]).slice().sort((a, b) => a - b);
      if (sorted.some((v, k) => k > 0 && v !== sorted[k - 1]! + 1)) continue;
      if (sorted.some((i) => span.has(`${m.column}|${i}`) || covered.has(`${m.column}|${i}`))) continue;
      span.set(`${m.column}|${sorted[0]}`, sorted.length);
      mergeAt.set(`${m.column}|${sorted[0]}`, m);
      sorted.slice(1).forEach((i) => covered.add(`${m.column}|${i}`));
    }
    return { span, covered, mergeAt };
  }, [merges, rows]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] });
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  type Body = Partial<Pick<OutlineNode, 'title' | 'skills' | 'difficulty' | 'hours'>>;
  const patch = useMutation({
    mutationFn: async (list: Array<{ id: string; body: Body }>) => {
      for (const v of list) await api.patch(`/lms/courses/${course.id}/outline/${v.id}`, v.body);
    },
    onMutate: (list) => setMine((m) => ({ ...m, ...Object.fromEntries(list.map((v) => [v.id, { ...m[v.id], ...v.body }])) })),
    onSuccess: () => void refresh(),
    onError: (e) => (setMine({}), fail(e)),
  });
  const saveMerges = useMutation({
    mutationFn: (list: StructureMerge[]) => api.put(`/lms/courses/${course.id}/structure/merges`, { merges: list }),
    onMutate: (list) => setMyMerges(list),
    onSuccess: () => void refresh(),
    onError: (e) => (setMyMerges(null), fail(e)),
  });
  /** Unmerging an hours cell: its rows' hours cleared and the merge dropped, together (shown at once, one refresh). */
  const clearMerged = useMutation({
    mutationFn: ({ list, merges: next }: { list: Array<{ id: string; body: Body }>; merges: StructureMerge[] }) =>
      Promise.all([...list.map((v) => api.patch(`/lms/courses/${course.id}/outline/${v.id}`, v.body)), api.put(`/lms/courses/${course.id}/structure/merges`, { merges: next })]),
    onMutate: ({ list, merges: next }) => (setMine((m) => ({ ...m, ...Object.fromEntries(list.map((v) => [v.id, { ...m[v.id], ...v.body }])) })), setMyMerges(next)),
    onSuccess: () => (toast({ message: 'Unmerged — its hours are cleared' }), void refresh()),
    onError: (e) => (setMine({}), setMyMerges(null), fail(e), void refresh()),
  });
  /** Whether `x` sits somewhere under `ancestor`. */
  const isUnder = (x: OutlineNode, ancestor: string) => {
    for (let pid = x.parentId; pid; pid = byId.get(pid)?.parentId ?? null) if (pid === ancestor) return true;
    return false;
  };
  /** Where the item being moved may land on this cell: beside one of its level, or into one of the level above. */
  const dropKind = (t: OutlineNode): 'beside' | 'inside' | null => {
    if (!moving || t.id === moving.id || isUnder(t, moving.id)) return null;
    return t.level === moving.level ? 'beside' : t.level === moving.level - 1 ? 'inside' : null;
  };
  const drop = useMutation({
    mutationFn: ({ node, target, where }: { node: OutlineNode; target: OutlineNode; where: 'before' | 'after' | 'inside' }) => moveOutlineItem(course.id, (p) => (kids.get(p) ?? []).map((x) => x.id), node, target, where),
    onSuccess: (_r, v) => {
      toast({ message: v.where === 'inside' ? `Moved “${v.node.title}” into “${v.target.title}”` : `Moved “${v.node.title}”` });
      setMoving(null);
      setDropAt(null);
      void refresh();
    },
    onError: (e) => (fail(e), setDropAt(null), void refresh()),
  });
  const reorder = useMutation({
    mutationFn: (v: { parentId: string | null; ids: string[] }) => api.put(`/lms/courses/${course.id}/outline/order`, v),
    onSuccess: () => void refresh(),
    onError: fail,
  });
  const split = useMutation({
    mutationFn: (id: string) => api.post<{ moved: number }>(`/lms/courses/${course.id}/outline/${id}/split`),
    onSuccess: (r) => (toast({ message: `Split — its ${r.moved} item${r.moved === 1 ? '' : 's'} moved up` }), void refresh(), void qc.invalidateQueries({ queryKey: ['lms', 'resources', course.id] }), void qc.invalidateQueries({ queryKey: ['lms', 'activities', course.id] })),
    onError: fail,
  });
  const removeMany = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await api.del(`/lms/courses/${course.id}/outline/${id}`).catch(() => null);
    },
    onSuccess: () => (toast({ message: 'Removed' }), setPicked(new Set()), void refresh(), void qc.invalidateQueries({ queryKey: ['lms', 'resources', course.id] }), void qc.invalidateQueries({ queryKey: ['lms', 'activities', course.id] })),
    onError: fail,
  });

  const start = (e: Editing, value: string) => {
    if (!edit) return;
    setEditing(e);
    setDraft(value);
  };
  const stop = () => setEditing(null);
  /** The rows a value cell covers: the merge starting at this row in this column, or just this row. */
  const membersOf = (col: string, rowIndex: number) => mergeAt.get(`${col}|${rowIndex}`)?.nodeIds.map((id) => byId.get(id)!).filter(Boolean) ?? [rows[rowIndex]!.node];
  const save = (rowIndex: number) => {
    if (!editing) return;
    const n = outline.find((x) => x.id === editing.id);
    if (!n) return stop();
    if (editing.field === 'title') {
      const t = draft.trim();
      if (t && t !== n.title) patch.mutate([{ id: n.id, body: { title: t } }]);
    } else if (editing.field === 'hours') {
      const { stage: st, element: el } = editing;
      const members = membersOf(colKey(st, el), rowIndex);
      const total = Math.max(0, Math.min(500, Number(draft) || 0));
      const before = members.reduce((s, m) => s + (m.hours[st]?.[el] ?? 0), 0);
      // A merged figure is shared out evenly among its rows.
      if (Math.abs(total - before) > 1e-9)
        patch.mutate(
          members.map((m) => {
            const part = total / members.length;
            const next = { ...(m.hours[st] ?? {}) };
            if (part) next[el] = part;
            else delete next[el];
            return { id: m.id, body: { hours: { ...m.hours, [st]: next } } };
          }),
        );
    }
    stop();
  };
  const keys = (rowIndex: number) => (e: KeyboardEvent) => {
    if (e.key === 'Enter') (e.preventDefault(), save(rowIndex));
    if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), stop());
  };
  /** A cell that edits on double-click (or Enter when focused). */
  const editable = (onOpen: () => void) => (edit ? { tabIndex: 0, onDoubleClick: onOpen, onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && e.target === e.currentTarget && onOpen(), title: 'Double-click to edit' } : {});

  const totals = elements.map((e) => outline.reduce((n, x) => n + (x.hours[e.stage]?.[e.name] ?? 0), 0));
  const all = outline.reduce((n, x) => n + nodeHours(x.hours), 0);
  const skill = techLabel;
  const modules = outline.filter((n) => n.level === 1).sort((a, b) => a.sortOrder - b.sortOrder);

  // Ticked rows.
  const sel = outline.filter((n) => picked.has(n.id));
  // A ticked unit (or, while deleting several, any ticked item) takes in all its rows.
  const selRows = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.chain.some((x) => picked.has(x.id)));
  const togglePick = (id: string, on: boolean) => setPicked((s) => (on ? new Set(s).add(id) : new Set([...s].filter((x) => x !== id))));
  const adjacent = selRows.length > 1 && selRows.every(({ i }, k) => k === 0 || i === selRows[k - 1]!.i + 1);
  const sameLevel = sel.length > 0 && sel.every((n) => n.level === sel[0]!.level);
  const sameParent = sameLevel && sel.every((n) => n.parentId === sel[0]!.parentId);
  const parents = sameLevel && sel[0]!.level > 1 ? [...new Set(sel.map((n) => n.parentId))].map((id) => outline.find((n) => n.id === id)!).filter(Boolean) : [];

  /**
   * The grid as a report, for the college's own print preview (components/reports) — the same Fields / Layout /
   * watermark / Export / Print window as every other LMS print. A sheet of rows, so nothing is merged: a level's name
   * shows on the row it starts on and is left blank underneath, the way the grid reads, and Skills / Level fall back to
   * the nearest one set above (`fromAbove`), as on screen. Print grid, beside it, still prints the grid itself with its
   * merged cells.
   */
  const [printing, setPrinting] = useState(false);
  const college = useMe().data?.college ?? null;
  const report = useMemo(() => {
    const seen = new Set<string>();
    return reportFrom({
      id: 'lms-course-structure',
      title: `${course.code} — course structure`,
      columns: [
        { key: 'no', label: '#' },
        ...names.map((n, i) => ({ key: `l${i + 1}`, label: n })),
        { key: 'skills', label: 'Skills' },
        { key: 'level', label: 'Level' },
        ...elements.map((e) => ({ key: colKey(e.stage, e.name), label: `${e.name} (h)`, num: true })),
        { key: 'total', label: 'Total hours', num: true },
      ],
      rows: rows.map((r) => {
        const sk = r.node.skills.length ? r.node.skills : (fromAbove(r.chain, 'skills')?.skills ?? []);
        const df = r.node.difficulty.length ? r.node.difficulty : (fromAbove(r.chain, 'difficulty')?.difficulty ?? []);
        const line: Record<string, string | number | null> = {
          no: paths.get(r.node.id) ?? null,
          skills: sk.map(skill).join(', ') || null,
          level: df.map((d) => NODE_DIFFICULTY[d]).join(' & ') || null,
          total: nodeHours(r.node.hours) || null,
        };
        for (const [i, _n] of names.entries()) {
          const x = r.chain[i];
          // Only where that level's item starts — blank underneath, as its merged cell reads.
          line[`l${i + 1}`] = x && !seen.has(x.id) ? (seen.add(x.id), x.title) : null;
        }
        for (const e of elements) line[colKey(e.stage, e.name)] = r.node.hours[e.stage]?.[e.name] || null;
        return line;
      }),
      filters: [moduleId ? `${paths.get(moduleId) ?? ''} ${byId.get(moduleId)?.title ?? ''}`.trim() : null, hidden.length ? elements.map((e) => e.name).join(' · ') : null].filter(Boolean).join(' · '),
      counts: `${rows.length} row${rows.length === 1 ? '' : 's'} · ${h(rows.reduce((n, r) => n + nodeHours(r.node.hours), 0)) || 0} hours`,
      summary: [
        ['Rows', rows.length],
        ['Hours planned', h(rows.reduce((n, r) => n + nodeHours(r.node.hours), 0)) || 0],
        ...elements.map((e) => [e.name, h(rows.reduce((n, r) => n + (r.node.hours[e.stage]?.[e.name] ?? 0), 0)) || 0] as [string, string | number]),
      ],
      filename: `${course.code}-structure`,
      rowNoun: ['row', 'rows'],
      empty: 'Nothing in the structure yet.',
      orientation: 'landscape',
      college,
      meta: course.title,
    });
  }, [course, names, elements, rows, paths, moduleId, hidden, byId, college]);

  const exportCsv = () => {
    const head = [...names, 'Description', 'Difficulty', 'Skills', ...available.map((e) => `${e.name} (h)`), 'Total hours'];
    const flat: OutlineNode[] = [];
    const walk = (p: string | null) => (kids.get(p) ?? []).forEach((n) => (flat.push(n), walk(n.id)));
    walk(null);
    const out = flat.map((n) => [
      ...names.map((_, i) => (n.level === i + 1 ? `${paths.get(n.id)} ${n.title}` : '')),
      n.summary ?? '',
      n.difficulty.map((d) => NODE_DIFFICULTY[d]).join(' & '),
      n.skills.map(skill).join(', '),
      ...available.map((e) => h(n.hours[e.stage]?.[e.name] ?? 0)),
      h(nodeHours(n.hours)),
    ]);
    const csv = [head, ...out].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${course.code}-structure.csv` }).click();
    URL.revokeObjectURL(url);
  };

  /** The grid as a printable page, as the print choices say (the preview shows the same; Excel saves it). */
  const printable = (o: PrintOptions) => {
    const blank = o.blank;
    const cell = (col: string, i: number, inner: string, extra = '') => {
      if (covered.has(`${col}|${i}`)) return '';
      const sp = span.get(`${col}|${i}`);
      return `<td${sp ? ` rowspan="${sp}"` : ''}${extra}>${inner}</td>`;
    };
    const levels = names.map((_, k) => k + 1).filter((lv) => o.levels.includes(lv));
    // The element columns kept (none when hours aren't printed).
    const shown = o.hours === 'none' ? [] : available.filter((e) => o.elements.includes(colKey(e.stage, e.name)));
    const elHours = (n: OutlineNode, e: { stage: Stage; name: string }) => n.hours[e.stage]?.[e.name] ?? 0;
    const rowTotal = (n: OutlineNode) => shown.reduce((a, e) => a + elHours(n, e), 0);
    const body = rows
      .map((r, i) => {
        const tds: string[] = [];
        for (const lv of levels) {
          const anc = r.chain[lv - 1];
          if (anc) {
            if (i === 0 || rows[i - 1]!.chain[lv - 1]?.id !== anc.id) {
              let k = i;
              while (k < rows.length && rows[k]!.chain[lv - 1]?.id === anc.id) k++;
              tds.push(`<td rowspan="${k - i}" class="lv${lv === 1 ? ' l1' : ''}">${esc(`${paths.get(anc.id)} ${anc.title}`)}</td>`);
            }
          } else tds.push('<td></td>');
        }
        if (o.skills) tds.push(cell('skills', i, blank ? '' : esc(r.node.skills.map(skill).join(', '))));
        if (o.level) tds.push(cell('level', i, blank ? '' : esc(r.node.difficulty.map((d) => NODE_DIFFICULTY[d]).join(' & '))));
        for (const { stage: st, name: el } of shown) {
          const col = colKey(st, el);
          const v = membersOf(col, i).reduce((a, m) => a + (m.hours[st]?.[el] ?? 0), 0);
          tds.push(cell(col, i, blank ? '' : h(v), ` class="num" style="background:${ELEMENT_PRINT}55"`));
        }
        if (o.total && shown.length) tds.push(`<td class="num"><b>${blank ? '' : h(rowTotal(r.node))}</b></td>`);
        return `<tr>${tds.join('')}</tr>`;
      })
      .join('');
    const head1 = `${levels.map((lv) => `<th>${esc(names[lv - 1]!)}</th>`).join('')}${o.skills ? '<th>Skills</th>' : ''}${o.level ? '<th>Level</th>' : ''}${shown.map((e) => `<th style="background:${ELEMENT_PRINT}">${esc(e.name)}</th>`).join('')}${o.total && shown.length ? '<th>Total h</th>' : ''}`;
    const lead = levels.length + (o.skills ? 1 : 0) + (o.level ? 1 : 0);
    const sum = (nodes: OutlineNode[], e: { stage: Stage; name: string }) => nodes.reduce((a, n) => a + elHours(n, e), 0);
    const visible = rows.map((r) => r.node);
    const foot =
      blank || !o.total || !shown.length
        ? ''
        : `<tfoot><tr><td colspan="${Math.max(1, lead)}" style="text-align:right">Total hours</td>${shown.map((e) => `<td class="num">${h(sum(visible, e)) || 0}</td>`).join('')}<td class="num">${h(visible.reduce((a, n) => a + rowTotal(n), 0)) || 0}</td></tr></tfoot>`;
    const summaryPart = o.summary && !blank ? summaryHtml(course.pedagogy, outline, modules, o.summaryElements, o.summaryTotal) : '';
    const scope = moduleId ? `${levelName(names, 1)}: ${byId.get(moduleId)?.title}` : '';
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(course.code)} — Course structure</title><style>
      body{font-family:Inter,"Segoe UI",system-ui,Arial,sans-serif;margin:24px;color:#17181B}
      h1{font-size:18px;margin:0}.sub{color:#6b6e75;font-size:12px;margin:4px 0 16px}
      table{border-collapse:collapse;width:100%;font-size:12px;margin-bottom:18px}
      th,td{border:1px solid #d9d6cf;padding:6px 8px;vertical-align:middle;text-align:left}
      th{background:#F6F1EA;font-weight:600}.num{text-align:center}.l1{font-weight:600;background:#FBF8F3}
      td:empty::after{content:"\\00a0"}${blank ? 'td{height:28px}' : ''}
      tfoot td{font-weight:600;background:#f5f4f1}h2{font-size:14px;margin:18px 0 8px}
      @media print{body{margin:0}@page{size:A4 landscape;margin:10mm}}
    </style></head><body><h1>${esc(course.code)} · ${esc(course.title)}</h1><p class="sub">Course structure${blank ? ' — template' : ''} · ${esc(names.join(' → '))}${scope ? ` · ${esc(scope)}` : ''}</p>
    <table><thead><tr>${head1}</tr></thead><tbody>${body}</tbody>${foot}</table>${summaryPart}</body></html>`;
  };

  const chips = (members: OutlineNode[], field: 'skills' | 'difficulty') => {
    const first = members[0]!;
    // Skills: only what the course's Test configuration ticks (and any the row already has).
    const options = field === 'skills' ? skillOptions(course.languages, first.skills) : (Object.keys(NODE_DIFFICULTY) as NodeDifficulty[]).map((d) => ({ value: d, label: NODE_DIFFICULTY[d] }));
    const value: string[] = field === 'skills' ? first.skills : first.difficulty;
    return (
      <div className="flex flex-col gap-1.5" onKeyDown={(e) => e.key === 'Escape' && stop()}>
        <div className="flex flex-wrap gap-1">
          {options.map((o) => {
            const on = value.includes(o.value);
            const next = on ? value.filter((x) => x !== o.value) : [...value, o.value];
            return (
              <button key={o.value} type="button" aria-pressed={on} onClick={() => patch.mutate(members.map((m) => ({ id: m.id, body: { [field]: next } })))} className={cx('inline-flex h-6 items-center rounded-full border px-2 text-11 font-medium', on ? 'border-ink bg-ink text-white' : 'border-control bg-white text-ink-2 hover:border-control-hover')}>
                {o.label}
              </button>
            );
          })}
          {!options.length && <span className="max-w-[220px] text-11 text-ink-4">{NO_SKILLS}</span>}
        </div>
        <button type="button" autoFocus onClick={stop} className="self-start text-11 font-medium text-ink-3 hover:text-ink">
          Done
        </button>
      </div>
    );
  };

  /** A merged value cell's corner: how many rows it spans. */
  const mergedMark = (m: StructureMerge | undefined) =>
    m ? (
      <span className="absolute left-1 top-1 rounded-full bg-white/80 px-1 text-[10px] font-medium text-ink-4" title={`Merged across ${m.nodeIds.length} rows`}>
        ⇕{m.nodeIds.length}
      </span>
    ) : null;
  /** Unmerge: a merged hours cell's hours come off its rows (a Skills / Level one keeps its value). */
  /** Delete hours: a cell's hours (a merged cell's, from all its rows — it stays merged) come off, with Undo. */
  const clearHours = (col: string, rowIndex: number) => {
    const [st, el] = col.split(':') as [Stage, string];
    const members = membersOf(col, rowIndex).filter((x) => (x.hours[st]?.[el] ?? 0) > 0);
    if (!members.length) return;
    const total = members.reduce((a, x) => a + (x.hours[st]?.[el] ?? 0), 0);
    const before = members.map((x) => ({ id: x.id, body: { hours: x.hours } }));
    patch.mutate(
      members.map((x) => {
        const next = { ...(x.hours[st] ?? {}) };
        delete next[el];
        return { id: x.id, body: { hours: { ...x.hours, [st]: next } } };
      }),
      { onSuccess: () => toast({ message: `Deleted ${h(total)} h of ${columnLabel(col)}`, undo: () => patch.mutateAsync(before).then(() => undefined) }) },
    );
  };
  /** Clear a Skills / Level cell (a merged one: on all its rows), with Undo. */
  const clearValue = (col: 'skills' | 'level', rowIndex: number) => {
    const field = col === 'skills' ? 'skills' : 'difficulty';
    const members = membersOf(col, rowIndex).filter((x) => x[field].length > 0);
    if (!members.length) return;
    const before = members.map((x) => ({ id: x.id, body: { [field]: x[field] } as Body }));
    patch.mutate(
      members.map((x) => ({ id: x.id, body: { [field]: [] } as Body })),
      { onSuccess: () => toast({ message: `Cleared ${columnLabel(col)}`, undo: () => patch.mutateAsync(before).then(() => undefined) }) },
    );
  };
  const clearCell = (col: string, rowIndex: number) => (isHours(col) ? clearHours(col, rowIndex) : clearValue(col as 'skills' | 'level', rowIndex));
  /** Merging Skills / Level cells: the value picked in the dialog, on all the rows, as one cell spanning them. */
  const mergeValues = async (values: string[]) => {
    if (!cellMode || !cellValid || isHours(cellMode.column)) return;
    const col = cellMode.column;
    const field = col === 'skills' ? 'skills' : 'difficulty';
    const items = cellRows.map((k) => rows[k]!.node);
    const ids = items.map((x) => x.id);
    await patch.mutateAsync(items.map((x) => ({ id: x.id, body: { [field]: values } as Body })));
    const kept = merges.filter((m) => !(m.column === col && m.nodeIds.some((id) => ids.includes(id))));
    saveMerges.mutate([...kept, { id: newMergeId(), column: col, nodeIds: ids }]);
    toast({ message: `Merged ${items.length} ${columnLabel(col)} cells${values.length ? ` — ${values.map((v) => (field === 'skills' ? skill(v) : NODE_DIFFICULTY[v as NodeDifficulty])).join(field === 'skills' ? ', ' : ' & ')}` : ''}` });
    setValuesMerge(false);
    setCellMode(null);
  };
  const unmerge = async (m: StructureMerge) => {
    const rest = merges.filter((x) => x.id !== m.id);
    if (!isHours(m.column)) return saveMerges.mutate(rest);
    const [st, el] = m.column.split(':') as [Stage, string];
    const members = m.nodeIds.map((id) => byId.get(id)).filter((x): x is OutlineNode => !!x);
    const total = members.reduce((a, x) => a + (x.hours[st]?.[el] ?? 0), 0);
    if (!(await confirm({ title: `Unmerge this ${columnLabel(m.column)} cell?`, body: `It splits back into ${members.length} cells${total ? `, and its ${h(total)} h come off them — add hours to them again after` : ''}.`, action: 'Unmerge' }))) return;
    clearMerged.mutate({
      list: members.map((x) => {
        const next = { ...(x.hours[st] ?? {}) };
        delete next[el];
        return { id: x.id, body: { hours: { ...x.hours, [st]: next } } };
      }),
      merges: rest,
    });
  };
  /** Cells being picked to merge (hours, Skills or Level): one column at a time; a merged cell goes in or out whole. */
  const toggleCell = (col: string, own: number[]) =>
    setCellMode((cm) => (!cm || cm.column !== col ? { column: col, rows: own } : own.every((k) => cm.rows.includes(k)) ? { ...cm, rows: cm.rows.filter((k) => !own.includes(k)) } : { ...cm, rows: [...cm.rows, ...own] }));
  const cellRows = cellMode ? [...new Set(cellMode.rows)].sort((a, b) => a - b) : [];
  const cellValid = cellRows.length > 1 && cellRows.every((k, j) => j === 0 || k === cellRows[j - 1]! + 1);
  const cellSum = cellMode && isHours(cellMode.column) ? cellRows.reduce((s, k) => { const [st, el] = cellMode.column.split(':') as [Stage, string]; return s + (rows[k]?.node.hours[st]?.[el] ?? 0); }, 0) : 0;

  const titleCell = (n: OutlineNode, rowSpan: number) => {
    const isEditing = editing?.id === n.id && editing.field === 'title';
    const children = kids.get(n.id) ?? [];
    const rowIndex = rows.findIndex((r) => r.chain.includes(n));
    const lifted = moving?.id === n.id;
    const kind = dropKind(n);
    const hint = dropAt?.id === n.id ? dropAt.where : null;
    const whereAt = (e: DragEvent<HTMLElement>) => {
      if (kind === 'inside') return 'inside' as const;
      const box = e.currentTarget.getBoundingClientRect();
      return e.clientY - box.top < box.height / 2 ? ('before' as const) : ('after' as const);
    };
    return (
      <td
        key={`l${n.level}`}
        rowSpan={rowSpan}
        {...(isEditing || moving ? {} : editable(() => start({ id: n.id, field: 'title' }, n.title)))}
        draggable={lifted || undefined}
        onDragStart={lifted ? (e) => ((e.dataTransfer.effectAllowed = 'move'), e.dataTransfer.setData('text/plain', n.id)) : undefined}
        onDragEnd={lifted ? () => setDropAt(null) : undefined}
        onDragOver={
          kind
            ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const where = whereAt(e);
                if (dropAt?.id !== n.id || dropAt.where !== where) setDropAt({ id: n.id, where });
              }
            : undefined
        }
        onDragLeave={kind ? (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropAt((d) => (d?.id === n.id ? null : d)) : undefined}
        onDrop={kind && moving ? (e) => (e.preventDefault(), drop.mutate({ node: moving, target: n, where: whereAt(e) })) : undefined}
        className={cx(
          'group/cell relative border-b border-r border-line px-3 py-2 align-middle outline-none focus-visible:bg-[#F1F5FF]',
          n.level === 1 ? 'bg-[#FBF8F3]' : 'bg-white',
          lifted && 'cursor-grab bg-[#EEF3FF]! outline-2 -outline-offset-2 outline-dashed outline-[#2a78d6] active:cursor-grabbing',
          moving && !lifted && !kind && 'opacity-60',
          hint === 'before' && 'shadow-[inset_0_3px_0_#2a78d6]',
          hint === 'after' && 'shadow-[inset_0_-3px_0_#2a78d6]',
          hint === 'inside' && 'bg-[#EAF2FF]! shadow-[inset_0_0_0_2px_#2a78d6]',
        )}
      >
        {isEditing ? (
          <Input autoFocus aria-label={`${levelName(names, n.level)} name`} value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} onKeyDown={keys(rowIndex)} onBlur={() => save(rowIndex)} className="h-8! text-13" />
        ) : (
          <span className="flex items-start gap-1.5">
            {lifted && <Icon name="grip" size={14} className="mt-0.5 shrink-0 text-[#2a78d6]" />}
            {edit && settings.multiDelete && !moving && n.level > 1 && (
              <span className="mt-0.5 shrink-0" onDoubleClick={(e) => e.stopPropagation()}>
                <Checkbox label={`Select ${n.title}`} checked={picked.has(n.id)} onChange={(on) => togglePick(n.id, on)} />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx('text-13 leading-snug text-ink', n.level === 1 && 'font-semibold')}>
                <span className="num mr-1.5 text-11 font-normal text-ink-4">{paths.get(n.id)}</span>
                {n.title}
              </span>
              {lifted && <span className="text-11 font-medium text-[#1f5fb0]">Drag me to the new place</span>}
              {hint === 'inside' && <span className="text-11 font-medium text-[#1f5fb0]">Drop to put it here</span>}
            </span>
            {quick && !moving && (
              <span className="flex shrink-0 items-center">
                <Popover
                  role="menu"
                  label={`${levelName(names, n.level)} — ${n.title}`}
                  align="right"
                  width={250}
                  trigger={({ toggle, ref }) => (
                    <button
                      ref={ref}
                      type="button"
                      aria-label={`More for ${n.title}`}
                      onClick={(e) => (e.stopPropagation(), toggle())}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[#c9c6bf] transition-colors hover:bg-[#FFE0C2] focus-visible:text-[#C2540F] group-hover/cell:bg-[#FFF1E2] group-hover/cell:text-[#C2540F] group-hover/cell:shadow-[0_0_0_1px_#F7C9A1]"
                    >
                      <Icon d="M12 5h.01M12 12h.01M12 19h.01" size={16} strokeWidth={3.5} />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="flex flex-col p-1">
                      <MenuItem icon="plus" onClick={() => (close(), setAdding({ parentId: n.parentId, after: n.id }))}>
                        Add <span className="text-[#B4610F]">(New {levelName(names, n.level)})</span>
                      </MenuItem>
                      {n.level < depth && (
                        <MenuItem icon="circlePlus" onClick={() => (close(), setAdding({ parentId: n.id, after: null }))}>
                          Add inside <span className="text-[#B4610F]">(New {levelName(names, n.level + 1)})</span>
                        </MenuItem>
                      )}
                      <MenuItem icon="edit" onClick={() => (close(), onEdit(n))}>
                        Edit
                      </MenuItem>
                      <MenuItem icon="trash" danger onClick={() => (close(), onRemove(n))}>
                        Delete
                      </MenuItem>
                      <MenuItem
                        icon="trash"
                        onClick={() => {
                          close();
                          setSettings({ multiDelete: true });
                          setCellMode(null);
                          setPicked(new Set([n.id]));
                          toast({ message: 'Multiple delete is on — tick the rows to remove, then Remove' });
                        }}
                      >
                        Multiple delete
                      </MenuItem>
                      <MenuItem icon="arrange" onClick={() => (close(), setCellMode(null), setPicked(new Set()), setMoving(n))}>
                        Move
                      </MenuItem>
                      {children.length > 0 && (
                        <MenuItem
                          icon="swap"
                          onClick={async () => {
                            close();
                            if (await confirm({ title: `Split “${n.title}”?`, body: `Its ${children.length} item${children.length === 1 ? '' : 's'} move up a level and take its place; it goes. Its resources and activities move to ${n.parentId ? 'the item above' : 'the whole course'}.`, action: 'Split' })) split.mutate(n.id);
                          }}
                        >
                          Split this merged cell
                        </MenuItem>
                      )}
                    </div>
                  )}
                </Popover>
              </span>
            )}
          </span>
        )}
      </td>
    );
  };

  /** Where the add dialog puts the new item. */
  const addParent = adding?.parentId ? byId.get(adding.parentId) : undefined;
  const addLevel = adding ? (addParent ? addParent.level + 1 : 1) : 1;

  if (!allRows.length && !adding) return null;
  return (
    <div className={cx('flex flex-col gap-2', full && 'fixed inset-0 z-50 overflow-auto bg-[#F7F6F3] p-4')}>
      <div className="flex flex-wrap items-center gap-2 rounded-10 border border-card bg-white px-3 py-2">
        {can.outline && (
          <Menu
            align="left"
            trigger={({ toggle }) => (
              <Button size="sm" icon="columns" onClick={toggle}>
                More
              </Button>
            )}
          >
            {(close) => (
              <div className="flex w-[320px] flex-col gap-1 p-1">
                <span className="px-2 pb-1 pt-1.5 text-12 font-semibold text-ink">Action settings</span>
                <SettingRow title="Hierarchy actions" hint="Change the structure here — add, rename, merge, edit values" on={settings.hierarchy} onChange={(v) => setSettings({ hierarchy: v })} />
                <SettingRow title="Direct actions" hint="Quick + and ⋯ buttons in the cells" on={settings.direct} disabled={!settings.hierarchy} onChange={(v) => setSettings({ direct: v })} />
                <SettingRow title="Multiple delete" hint="Tick rows, then remove them together" on={settings.multiDelete} disabled={!settings.hierarchy} onChange={(v) => (setSettings({ multiDelete: v }), setPicked(new Set()))} />
                <button type="button" onClick={() => (close(), setPreview({ blank: true }))} className="flex items-center justify-between gap-3 rounded-8 px-2 py-2 text-left hover:bg-subtle">
                  <span className="flex flex-col">
                    <span className="text-13 font-medium text-ink">Structure template</span>
                    <span className="text-11 text-ink-3">A blank grid of modules and topics, to print</span>
                  </span>
                  <span className="rounded-full bg-[#FFF1E2] px-2 py-0.5 text-11 font-semibold text-[#B4610F]">Open</span>
                </button>
              </div>
            )}
          </Menu>
        )}
        <Select aria-label={levelName(names, 1)} value={moduleId} onChange={(e) => setModuleId(e.target.value)} className="h-8 w-[220px]">
          <option value="">All {/s$/i.test(levelName(names, 1)) ? levelName(names, 1).toLowerCase() : `${levelName(names, 1).toLowerCase()}s`}</option>
          {modules.map((m) => (
            <option key={m.id} value={m.id}>
              {paths.get(m.id)} {m.title}
            </option>
          ))}
        </Select>
        <Popover
          role="menu"
          label="Teaching elements"
          width={240}
          trigger={({ toggle, ref, open }) => (
            <button ref={ref} type="button" aria-expanded={open} onClick={toggle} className={cx('inline-flex h-8 min-w-[200px] items-center justify-between gap-2 rounded-7 border bg-white px-2.5 text-13 text-ink', open ? 'border-ink' : 'border-control hover:border-control-hover')}>
              <span className="truncate">{!available.length ? 'No teaching elements yet' : !hidden.length ? 'All teaching elements' : elements.length ? elements.map((e) => e.name).join(' · ') : 'No teaching elements'}</span>
              <Icon name="chevDown" size={14} className={cx('shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
            </button>
          )}
        >
          {() => (
            <div className="flex flex-col p-1">
              <TickItem checked={available.length > 0 && !hidden.length} disabled={!available.length} onToggle={() => setHidden(hidden.length ? [] : available.map((e) => e.name))}>
                All teaching elements
              </TickItem>
              {available.map((e) => (
                <TickItem key={e.name} checked={!hidden.includes(e.name)} onToggle={() => setHidden((x) => (x.includes(e.name) ? x.filter((y) => y !== e.name) : [...x, e.name]))}>
                  {e.name}
                </TickItem>
              ))}
            </div>
          )}
        </Popover>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button size="sm" icon="chart" onClick={() => setDialog('summary')}>
            View summary
          </Button>
          <Button size="sm" icon="eye" onClick={() => setPreview({ blank: false })}>
            Preview
          </Button>
          <Button size="sm" icon="file" onClick={() => setPreview({ blank: false })}>
            Print grid
          </Button>
          <Button size="sm" icon="file" disabled={!rows.length} onClick={() => setPrinting(true)}>
            Print / PDF
          </Button>
          <Button size="sm" icon={full ? 'x' : 'external'} variant={full ? 'primary' : undefined} onClick={() => setFull((f) => !f)}>
            {full ? 'Close full view' : 'Full view'}
          </Button>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12 text-ink-3">
        <span className="num">
          {h(all) || 0} hours planned{all ? ` — ${available.map((e) => `${e.name} ${h(outline.reduce((n, x) => n + (x.hours[e.stage]?.[e.name] ?? 0), 0)) || 0}`).join(' · ')}` : ''}
        </span>
        {!available.length && <span className="rounded-full bg-[#FFF1E2] px-2 py-0.5 text-11 font-medium text-[#9A4A0C]">No teaching elements yet — pick them in Course details → Pedagogy</span>}
        {!edit && can.outline && <span className="rounded-full bg-shell px-2 py-0.5 text-11 font-medium text-ink-2">View only — Hierarchy actions are off (More)</span>}
        {moving && (
          <span className="flex flex-wrap items-center gap-1.5 rounded-full bg-[#EAF2FF] py-0.5 pl-2.5 pr-1 text-11 font-medium text-[#1f5fb0]">
            Moving “{moving.title}” — drag it above or below another {levelName(names, moving.level).toLowerCase()}
            {moving.level > 1 ? `, or onto a ${levelName(names, moving.level - 1).toLowerCase()} to put it there` : ''} · Esc to stop
            {(() => {
              const ids = (kids.get(moving.parentId) ?? []).map((x) => x.id);
              const at = ids.indexOf(moving.id);
              const shift = (by: -1 | 1) => {
                const next = [...ids];
                [next[at], next[at + by]] = [next[at + by]!, next[at]!];
                reorder.mutate({ parentId: moving.parentId, ids: next });
              };
              return (
                <>
                  <button type="button" disabled={at <= 0 || reorder.isPending} onClick={() => shift(-1)} className="rounded-full bg-white px-2 py-0.5 text-ink-2 hover:text-ink disabled:opacity-40">
                    Move up
                  </button>
                  <button type="button" disabled={at < 0 || at >= ids.length - 1 || reorder.isPending} onClick={() => shift(1)} className="rounded-full bg-white px-2 py-0.5 text-ink-2 hover:text-ink disabled:opacity-40">
                    Move down
                  </button>
                  <button type="button" onClick={() => (setMoving(null), setDropAt(null))} className="rounded-full bg-[#2a78d6] px-2 py-0.5 text-white">
                    Done
                  </button>
                </>
              );
            })()}
          </span>
        )}
        {cellMode && <span className="rounded-full bg-[#EAF2FF] px-2 py-0.5 text-11 font-medium text-[#1f5fb0]">Merging {columnLabel(cellMode.column)} — tick the cells next to each other · Esc to stop</span>}
        <span className="ml-auto flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Zoom out" disabled={zoom <= 0.6} onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 10) / 10))}>
            <Icon d="M5 12h14" size={14} />
          </Button>
          <button type="button" onClick={() => setZoom(1)} title="Back to 100%" className="num min-w-[48px] rounded-6 border border-card bg-white px-1.5 py-0.5 text-center text-12 text-ink-2">
            {Math.round(zoom * 100)}%
          </button>
          <Button size="icon" variant="ghost" aria-label="Zoom in" disabled={zoom >= 1.5} onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))}>
            <Icon name="plus" size={14} />
          </Button>
          <Button size="sm" variant="ghost" icon="download" onClick={exportCsv}>
            Export CSV
          </Button>
        </span>
      </div>
      {cellMode && (
        <div role="toolbar" aria-label="Merge cells" className="fixed bottom-6 left-1/2 z-[55] flex max-w-[calc(100vw-32px)] -translate-x-1/2 flex-wrap items-center gap-2.5 rounded-14 border border-card bg-white py-2 pl-3 pr-2 text-13 shadow-[0_12px_32px_rgba(0,0,0,.18)]">
          <span className="num flex h-7 min-w-7 items-center justify-center rounded-full bg-[#1baf7a] px-2 text-12 font-semibold text-white">{cellRows.length}</span>
          <span className="text-ink-2">cells selected for</span>
          <span className={cx('rounded-full px-2.5 py-1 text-12 font-semibold text-ink', isHours(cellMode.column) ? ELEMENT_HEAD : 'bg-[#F6F1EA]')}>{columnLabel(cellMode.column)}</span>
          <span className="text-ink-2">merging</span>
          <span className={cx('rounded-full px-2 py-0.5 text-12 font-medium', cellValid ? 'bg-accent-row text-accent-ink' : 'bg-warn-wash text-warn-text')}>{cellValid ? '✓ Selection valid for merging' : cellRows.length < 2 ? 'Tick at least two cells' : 'Pick cells next to each other'}</span>
          <Button size="sm" variant="primary" icon="columns" disabled={!cellValid} onClick={() => (isHours(cellMode.column) ? setHoursMerge(true) : setValuesMerge(true))}>
            Merge
          </Button>
          <Button size="icon" variant="ghost" aria-label="Stop merging" onClick={() => setCellMode(null)}>
            <Icon name="x" size={14} />
          </Button>
        </div>
      )}
      {edit && !cellMode && picked.size > 0 && (
        // Ticked rows: a bar fixed at the bottom (like the merge bar), so it stays in view while the grid scrolls.
        <div role="toolbar" aria-label="Selected rows" className="fixed bottom-6 left-1/2 z-[55] flex max-w-[calc(100vw-32px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-14 border border-card bg-white py-2 pl-3 pr-2 text-13 shadow-[0_12px_32px_rgba(0,0,0,.18)]">
          <span className="num flex h-7 min-w-7 items-center justify-center rounded-full bg-[#1baf7a] px-2 text-12 font-semibold text-white">{picked.size}</span>
          <span className="text-ink-2">selected</span>
          {adjacent && (
            <Button size="sm" icon="columns" onClick={() => setDialog('cells')}>
              Merge cells…
            </Button>
          )}
          {sameParent && sel[0]!.level < depth && (
            <Button size="sm" icon="circlePlus" onClick={() => setDialog('group')}>
              Group into one {levelName(names, sel[0]!.level).toLowerCase()}
            </Button>
          )}
          {parents.length > 1 && (
            <Button size="sm" icon="arrange" onClick={() => setDialog('move')}>
              Put under one {levelName(names, sel[0]!.level - 1).toLowerCase()}
            </Button>
          )}
          {settings.multiDelete && (
            <Button
              size="sm"
              variant="danger"
              icon="trash"
              loading={removeMany.isPending}
              onClick={async () => (await confirm({ title: `Remove ${sel.length} item${sel.length === 1 ? '' : 's'}?`, body: 'Items under them go too. Resources and activities on them stay in the course, unattached.', action: 'Remove' })) && removeMany.mutate(sel.map((n) => n.id))}
            >
              Remove {sel.length}
            </Button>
          )}
          {!adjacent && picked.size > 1 && <span className="rounded-full bg-warn-wash px-2 py-0.5 text-12 font-medium text-warn-text">Rows next to each other merge their cells</span>}
          <Button size="icon" variant="ghost" aria-label="Clear the selection" title="Clear" onClick={() => setPicked(new Set())}>
            <Icon name="x" size={14} />
          </Button>
        </div>
      )}
      <div className="overflow-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[900px] border-collapse text-13" style={zoom !== 1 ? { zoom } : undefined}>
          <thead>
            <tr className="text-left text-12 text-ink-2">
              {edit && <th className="w-9 border-b border-r border-line bg-subtle px-2" />}
              {names.map((nm, i) => (
                <th key={nm} className="min-w-[170px] border-b border-r border-line bg-[#F6F1EA] px-3 py-2 font-semibold text-ink">
                  <span className="flex items-center gap-1.5">
                    {nm}
                    {i === 0 && edit && (
                      <button type="button" aria-label={`Add a ${nm.toLowerCase()}`} title={`Add a ${nm.toLowerCase()}`} onClick={() => setAdding({ parentId: null, after: null })} className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-white hover:bg-ink-hover">
                        <Icon name="plus" size={11} strokeWidth={3} />
                      </button>
                    )}
                  </span>
                </th>
              ))}
              <th className="min-w-[110px] border-b border-r border-line bg-[#F6F1EA] px-3 py-2 font-semibold text-ink">
                Skills
              </th>
              <th className="min-w-[110px] border-b border-r border-line bg-[#F6F1EA] px-3 py-2 font-semibold text-ink">
                Level
              </th>
              {elements.map((e) => (
                <th key={e.name} className={cx('min-w-[86px] border-b border-r border-line px-2 py-2 text-center font-semibold text-ink', ELEMENT_HEAD)}>
                  {e.name}
                </th>
              ))}
              <th className="w-[72px] border-b border-line bg-[#F6F1EA] px-3 py-2 text-right font-semibold text-ink">
                Total h
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const n = r.node;
              const firstOf = (anc: OutlineNode) => i === 0 || rows[i - 1]!.chain[anc.level - 1]?.id !== anc.id;
              const spanOf = (anc: OutlineNode) => {
                let k = i;
                while (k < rows.length && rows[k]!.chain[anc.level - 1]?.id === anc.id) k++;
                return k - i;
              };
              const cells: ReactNode[] = [];
              for (let lv = 1; lv <= depth; lv++) {
                const anc = r.chain[lv - 1];
                if (anc) {
                  if (firstOf(anc)) cells.push(titleCell(anc, spanOf(anc)));
                } else
                  cells.push(
                    <td
                      key={`l${lv}`}
                      {...(edit && lv === n.level + 1 ? { tabIndex: 0, onDoubleClick: () => setAdding({ parentId: n.id, after: null }), onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && setAdding({ parentId: n.id, after: null }), title: `Double-click to add a ${levelName(names, lv).toLowerCase()} under “${n.title}”` } : {})}
                      className={cx('border-b border-r border-line px-3 py-2 text-12 text-ink-4 outline-none focus-visible:bg-[#F1F5FF]', edit && lv === n.level + 1 && 'cursor-cell hover:bg-[#F7FAFF]')}
                    >
                      {edit && lv === n.level + 1 ? <span className="opacity-0 hover:opacity-100">+ {levelName(names, lv).toLowerCase()}</span> : null}
                    </td>,
                  );
              }
              const ed = editing?.id === n.id ? editing : null;
              /** A value cell: merged (spanning rows), covered by one above (nothing), or this row's own. */
              const valueCell = (col: string, content: ReactNode, onOpen: (() => void) | null, className: string, value = 0) => {
                if (covered.has(`${col}|${i}`)) return null;
                const sp = span.get(`${col}|${i}`);
                const m = mergeAt.get(`${col}|${i}`);
                const hours = isHours(col);
                const own = Array.from({ length: sp ?? 1 }, (_, k) => i + k);
                const picking = !!cellMode && cellMode.column === col;
                const ticked = picking && cellMode!.column === col && own.every((k) => cellMode!.rows.includes(k));
                return (
                  <td
                    key={col}
                    rowSpan={sp}
                    {...(onOpen && !picking ? editable(onOpen) : {})}
                    {...(edit && onOpen && !picking
                      ? {
                          onKeyDown: (e: KeyboardEvent) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter') onOpen();
                            else if ((e.key === 'Delete' || e.key === 'Backspace') && value) (e.preventDefault(), clearCell(col, i));
                          },
                          title: value ? 'Double-click to edit · Delete clears it' : 'Double-click to edit',
                        }
                      : {})}
                    onClick={picking ? () => toggleCell(col, own) : undefined}
                    className={cx('group/v relative border-b border-r border-line outline-none focus-visible:bg-[#F1F5FF]', m && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(0,0,0,.025)_6px,rgba(0,0,0,.025)_12px)]', picking && 'cursor-pointer', className, ticked && 'bg-[#EAF2FF]! shadow-[inset_0_0_0_2px_#2a78d6]')}
                  >
                    {content}
                    {mergedMark(m)}
                    {picking ? (
                      <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
                        <Checkbox label={`Merge ${columnLabel(col)} for ${n.title}`} checked={ticked} onChange={() => toggleCell(col, own)} />
                      </span>
                    ) : edit && onOpen ? (
                      <Popover
                        role="menu"
                        label={`${columnLabel(col)} — ${n.title}`}
                        align="right"
                        width={190}
                        trigger={({ toggle, ref }) => (
                          <button
                            ref={ref}
                            type="button"
                            aria-label={`Actions for ${columnLabel(col)} — ${n.title}`}
                            onClick={(e) => (e.stopPropagation(), toggle())}
                            onDoubleClick={(e) => e.stopPropagation()}
                            className="absolute right-0.5 top-1/2 flex h-7 w-6 -translate-y-1/2 items-center justify-center rounded-6 text-[#cfccc5] transition-colors hover:bg-[#FFE0C2] focus-visible:text-[#C2540F] group-hover/v:bg-[#FFF1E2] group-hover/v:text-[#C2540F] group-hover/v:shadow-[0_0_0_1px_#F7C9A1]"
                          >
                            <Icon d="M12 5h.01M12 12h.01M12 19h.01" size={16} strokeWidth={3.5} />
                          </button>
                        )}
                      >
                        {(close) => (
                          <div className="flex flex-col p-1">
                            <MenuItem icon={value ? 'edit' : 'plus'} onClick={() => (close(), onOpen())}>
                              {value ? 'Edit' : 'Add'} {hours ? 'hours' : col === 'skills' ? 'skills' : 'level'}
                            </MenuItem>
                            {value > 0 && (
                              <MenuItem icon="trash" danger onClick={() => (close(), clearCell(col, i))}>
                                {hours ? 'Delete hours' : col === 'skills' ? 'Clear skills' : 'Clear level'}
                              </MenuItem>
                            )}
                            <MenuItem icon="columns" onClick={() => (close(), setPicked(new Set()), setCellMode({ column: col, rows: own }))}>
                              Merge cells
                            </MenuItem>
                            {m && (
                              <MenuItem icon="x" onClick={() => (close(), void unmerge(m))}>
                                Unmerge
                              </MenuItem>
                            )}
                          </div>
                        )}
                      </Popover>
                    ) : null}
                  </td>
                );
              };
              const skillsMembers = membersOf('skills', i);
              const levelMembers = membersOf('level', i);
              // A row with none of its own shows the nearest module's, greyed — typing here sets the row's own.
              const skillsAbove = skillsMembers[0]!.skills.length ? null : fromAbove(r.chain, 'skills');
              const levelAbove = levelMembers[0]!.difficulty.length ? null : fromAbove(r.chain, 'difficulty');
              return (
                <Fragment key={n.id}>
                  <tr className={cx(r.chain.some((x) => picked.has(x.id)) && '[&>td]:bg-[#EEF3FF]')}>
                    {edit &&
                      (i === 0 || rows[i - 1]!.chain[0]?.id !== r.chain[0]?.id) &&
                      (() => {
                        const unit = r.chain[0]!;
                        let k = i;
                        while (k < rows.length && rows[k]!.chain[0]?.id === unit.id) k++;
                        return (
                          <td rowSpan={k - i} className="border-b border-r border-line px-2 text-center align-middle">
                            <Checkbox label={`Select ${unit.title}`} checked={picked.has(unit.id)} onChange={(on) => togglePick(unit.id, on)} />
                          </td>
                        );
                      })()}
                    {cells}
                    {valueCell(
                      'skills',
                      ed?.field === 'skills' ? (
                        chips(skillsMembers, 'skills')
                      ) : skillsMembers[0]!.skills.length || skillsAbove ? (
                        <span className={cx('flex flex-wrap gap-1', skillsAbove && 'opacity-55')} title={skillsAbove ? `From ${skillsAbove.title}` : undefined}>
                          {(skillsAbove ?? skillsMembers[0]!).skills.map((s) => (
                            <span key={s} className="rounded-full bg-[#FFF1E4] px-2 py-0.5 text-11 font-semibold text-[#A2561B]">
                              {skill(s)}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-ink-4">—</span>
                      ),
                      ed?.field === 'skills' ? null : () => start({ id: n.id, field: 'skills' }, ''),
                      'py-2 pl-3 pr-8 align-middle',
                      skillsMembers[0]!.skills.length,
                    )}
                    {valueCell(
                      'level',
                      ed?.field === 'difficulty' ? (
                        chips(levelMembers, 'difficulty')
                      ) : levelMembers[0]!.difficulty.length || levelAbove ? (
                        <span className={levelAbove ? 'opacity-55' : undefined} title={levelAbove ? `From ${levelAbove.title}` : undefined}>
                          {(levelAbove ?? levelMembers[0]!).difficulty.map((d) => NODE_DIFFICULTY[d]).join(' & ')}
                        </span>
                      ) : (
                        <span className="text-ink-4">—</span>
                      ),
                      ed?.field === 'difficulty' ? null : () => start({ id: n.id, field: 'difficulty' }, ''),
                      'py-2 pl-3 pr-8 align-middle text-12 text-ink-2',
                      levelMembers[0]!.difficulty.length,
                    )}
                    {elements.map(({ stage: st, name: el }) => {
                      const col = colKey(st, el);
                      const on = ed?.field === 'hours' && ed.stage === st && ed.element === el;
                      const v = membersOf(col, i).reduce((s, m) => s + (m.hours[st]?.[el] ?? 0), 0);
                      return valueCell(
                        col,
                        on ? <Input autoFocus aria-label={`${el} hours for ${n.title}`} type="number" min={0} max={500} step="0.5" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={keys(i)} onBlur={() => save(i)} className="h-7! w-[60px]! px-1.5 text-center text-13" /> : h(v),
                        on ? null : () => start({ id: n.id, field: 'hours', stage: st, element: el }, v ? String(Math.round(v * 100) / 100) : ''),
                        cx('num px-2 py-2 text-center text-ink-2', ELEMENT_CELL),
                        v,
                      );
                    })}
                    <td className="num border-b border-line px-3 py-2 text-right font-medium text-ink">{h(nodeHours(n.hours))}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-subtle font-semibold text-ink">
              <td colSpan={(edit ? 1 : 0) + depth + 2} className="border-t border-r border-line px-3 py-2 text-right">
                Total hours
              </td>
              {elements.map((e, si) => (
                <td key={e.name} className={cx('num border-t border-r border-line px-2 py-2 text-center', ELEMENT_HEAD)}>
                  {h(totals[si]!) || 0}
                </td>
              ))}
              <td className="num border-t border-line px-3 py-2 text-right">{h(all) || 0}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {edit && <p className="text-12 text-ink-3">Double-click a cell to add or edit · a cell’s ⋮ adds, edits, clears, merges or moves (Skills and Level merge too) · Delete clears a focused cell · tick a first-column box to merge its rows’ cells or group them.</p>}
      {hoursMerge && cellMode && cellValid && (
        <HoursMergeDialog
          label={columnLabel(cellMode.column)}
          items={cellRows.map((k) => rows[k]!.node)}
          total={cellSum}
          onClose={() => setHoursMerge(false)}
          onMerge={async (value) => {
            const [st, el] = cellMode.column.split(':') as [Stage, string];
            const items = cellRows.map((k) => rows[k]!.node);
            const ids = items.map((x) => x.id);
            // The figure is shared out evenly among the rows, so totals and the calendar still add up.
            await patch.mutateAsync(
              items.map((x) => {
                const next = { ...(x.hours[st] ?? {}) };
                if (value) next[el] = value / items.length;
                else delete next[el];
                return { id: x.id, body: { hours: { ...x.hours, [st]: next } } };
              }),
            );
            const kept = merges.filter((m) => !(m.column === cellMode.column && m.nodeIds.some((id) => ids.includes(id))));
            saveMerges.mutate([...kept, { id: newMergeId(), column: cellMode.column, nodeIds: ids }]);
            toast({ message: `Merged ${items.length} ${columnLabel(cellMode.column)} cells — ${h(value) || 0} h` });
            setHoursMerge(false);
            setCellMode(null);
          }}
        />
      )}
      {valuesMerge && cellMode && cellValid && !isHours(cellMode.column) && (
        <ValuesMergeDialog column={cellMode.column as 'skills' | 'level'} items={cellRows.map((k) => rows[k]!.node)} languages={course.languages} onClose={() => setValuesMerge(false)} onMerge={mergeValues} />
      )}
      {dialog === 'cells' && adjacent && (
        <CellsDialog
          items={selRows.map(({ r }) => r.node)}
          columns={columns}
          onClose={() => setDialog(null)}
          onMerge={async (cols, typed) => {
            const items = selRows.map(({ r }) => r.node);
            const ids = items.map((n) => n.id);
            const body: Array<{ id: string; body: Body }> = [];
            const next = new Map(items.map((n) => [n.id, { skills: n.skills, difficulty: n.difficulty, hours: structuredClone(n.hours) }]));
            for (const col of cols) {
              if (col === 'skills') {
                const union = [...new Set(items.flatMap((n) => n.skills))];
                for (const n of items) next.get(n.id)!.skills = union;
              } else if (col === 'level') {
                const union = [...new Set(items.flatMap((n) => n.difficulty))];
                for (const n of items) next.get(n.id)!.difficulty = union;
              } else {
                const [st, el] = col.split(':') as [Stage, string];
                // The hours typed for the merged cell (else what the rows hold now), shared out evenly.
                const total = typed[col] ?? items.reduce((s, n) => s + (n.hours[st]?.[el] ?? 0), 0);
                for (const n of items) {
                  const hrs = next.get(n.id)!.hours;
                  const stageHours = { ...(hrs[st] ?? {}) };
                  if (total) stageHours[el] = total / items.length;
                  else delete stageHours[el];
                  hrs[st] = stageHours;
                }
              }
            }
            for (const n of items) {
              const v = next.get(n.id)!;
              body.push({ id: n.id, body: { skills: v.skills, difficulty: v.difficulty, hours: v.hours } });
            }
            await patch.mutateAsync(body);
            // These columns' old merges over any of the rows give way to the new ones.
            const kept = merges.filter((m) => !(cols.includes(m.column) && m.nodeIds.some((id) => ids.includes(id))));
            saveMerges.mutate([...kept, ...cols.map((column) => ({ id: newMergeId(), column, nodeIds: ids }))]);
            setPicked(new Set());
            setDialog(null);
            toast({ message: `Merged ${cols.length} column${cols.length === 1 ? '' : 's'} across ${ids.length} rows` });
          }}
        />
      )}
      {adding && (
        <AddNodeDialog
          course={course}
          at={{ parentId: adding.parentId, after: adding.after, level: addLevel }}
          parentTitle={addParent?.title}
          afterTitle={adding.after ? byId.get(adding.after)?.title : undefined}
          siblings={(kids.get(adding.parentId) ?? []).map((x) => x.id)}
          onClose={() => setAdding(null)}
        />
      )}
      {dialog === 'group' && sameParent && <GroupDialog courseId={course.id} items={sel} levelLabel={levelName(names, sel[0]!.level)} onClose={() => setDialog(null)} onDone={() => (setPicked(new Set()), void refresh())} />}
      {dialog === 'move' && parents.length > 1 && <MoveDialog courseId={course.id} items={sel} parents={parents} levelLabel={levelName(names, sel[0]!.level - 1)} onClose={() => setDialog(null)} onDone={() => (setPicked(new Set()), void refresh())} />}
      {dialog === 'summary' && <SummaryDialog detail={detail} outline={outline} modules={modules} onClose={() => setDialog(null)} />}
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={report.data} spec={report.spec} />
      {preview && (
        <PreviewDialog
          title={`${course.code} · ${course.title}`}
          fileName={`${course.code}-structure`}
          names={names}
          pedagogy={course.pedagogy}
          start={{ blank: preview.blank, levels: names.map((_, k) => k + 1), skills: true, level: true, hours: 'element', elements: elements.map((e) => colKey(e.stage, e.name)), total: true, summary: false, summaryTotal: true, summaryElements: available.map((e) => colKey(e.stage, e.name)) }}
          build={printable}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

function SettingRow({ title, hint, on, disabled, onChange }: { title: string; hint: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 rounded-8 px-2 py-2', disabled ? 'opacity-50' : 'hover:bg-subtle')}>
      <span className="flex flex-col">
        <span className="text-13 font-medium text-ink">{title}</span>
        <span className="text-11 text-ink-3">{hint}</span>
      </span>
      <Toggle label={title} checked={on} disabled={disabled} onChange={onChange} />
    </div>
  );
}

const columnLabel = (col: string) => (col === 'skills' ? 'Skills' : col === 'level' ? 'Level' : col.split(':').slice(1).join(':'));

/** Which columns' cells to merge across the ticked rows — and, for an hours column, the merged cell's hours. */
function CellsDialog({ items, columns, onClose, onMerge }: { items: OutlineNode[]; columns: string[]; onClose: () => void; onMerge: (cols: string[], hours: Record<string, number>) => Promise<void> }) {
  const [cols, setCols] = useState<string[]>([]);
  const [hours, setHours] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const sum = (col: string) => {
    const [st, el] = col.split(':') as [Stage, string];
    return items.reduce((s, n) => s + (n.hours[st]?.[el] ?? 0), 0);
  };
  const valueOf = (col: string) => Math.max(0, Math.min(500, Number(hours[col] ?? sum(col)) || 0));
  const toggle = (col: string, on: boolean) => {
    setCols((c) => (on ? [...c, col] : c.filter((x) => x !== col)));
    // An hours column starts at what its cells hold now.
    if (on && isHours(col) && hours[col] === undefined) setHours((x) => ({ ...x, [col]: sum(col) ? String(Math.round(sum(col) * 100) / 100) : '' }));
  };
  const merge = async () => {
    setBusy(true);
    await onMerge(cols, Object.fromEntries(cols.filter(isHours).map((c) => [c, valueOf(c)]))).finally(() => setBusy(false));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={`Merge cells across ${items.length} rows`}
      description={`${items.map((n) => `“${n.title}”`).join(', ')} — each column picked becomes one cell spanning them.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!cols.length} loading={busy} onClick={() => void merge()}>
            Merge {cols.length || ''} column{cols.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {columns.map((col) => {
          const on = cols.includes(col);
          const v = valueOf(col);
          return (
            <div key={col} className={cx('flex min-h-11 items-center gap-3 rounded-8 px-2 py-1.5', on ? 'bg-subtle' : 'hover:bg-subtle')}>
              <Checkbox label={columnLabel(col)} checked={on} onChange={(x) => toggle(col, x)} />
              <button type="button" onClick={() => toggle(col, !on)} className="flex-1 text-left text-13 text-ink">
                {columnLabel(col)}
              </button>
              {isHours(col) && on ? (
                <span className="flex items-center gap-2">
                  <Input aria-label={`Hours for the merged ${columnLabel(col)} cell`} type="number" min={0} max={500} step="0.5" value={hours[col] ?? ''} onChange={(e) => setHours((x) => ({ ...x, [col]: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && void merge()} className="h-8! w-[84px]! text-center" />
                  <span className="num w-[92px] text-12 text-ink-3">h{v ? ` · ${h(v / items.length)} h each` : ''}</span>
                </span>
              ) : (
                <span className="num text-12 text-ink-3">{isHours(col) ? `${h(sum(col)) || 0} h now — shared among them` : 'the same for all'}</span>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-12 text-ink-3">Skills and level become everything the rows had together. For an hours column, type the merged cell’s hours (it starts at the rows’ total) — they’re shared out evenly, so totals and the program calendar still add up.</p>
    </Dialog>
  );
}

/** How many hours the merged cell holds (it starts at the cells' total). */
function HoursMergeDialog({ label, items, total, onClose, onMerge }: { label: string; items: OutlineNode[]; total: number; onClose: () => void; onMerge: (value: number) => Promise<void> }) {
  const [value, setValue] = useState(total ? String(Math.round(total * 100) / 100) : '');
  const [busy, setBusy] = useState(false);
  const v = Math.max(0, Math.min(500, Number(value) || 0));
  const go = async () => {
    setBusy(true);
    await onMerge(v).finally(() => setBusy(false));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Merge ${items.length} cells`}
      description={`${label} · ${items.map((n) => `“${n.title}”`).join(', ')} — one cell spanning their rows.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="columns" loading={busy} onClick={() => void go()}>
            Merge
          </Button>
        </>
      }
    >
      <Field label="Hours for the merged cell" required help={`Shared evenly among the ${items.length} rows${v ? ` — ${h(v / items.length)} h each` : ''}, so totals and the program calendar still add up.`}>
        {(id) => <Input id={id} autoFocus type="number" min={0} max={500} step="0.5" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void go()} className="max-w-[160px]" />}
      </Field>
      <p className="text-12 text-ink-3">The cells hold {h(total) || 0} h between them now.</p>
    </Dialog>
  );
}

/** Merging Skills or Level cells: pick the one value the merged cell holds (it starts with every one the rows have) —
 * skills from the course's Test configuration, levels Basic / Easy / Medium / Hard. */
function ValuesMergeDialog({ column, items, languages, onClose, onMerge }: { column: 'skills' | 'level'; items: OutlineNode[]; languages: string[]; onClose: () => void; onMerge: (values: string[]) => Promise<void> }) {
  const field = column === 'skills' ? 'skills' : 'difficulty';
  const have = [...new Set(items.flatMap((x) => x[field] as string[]))];
  const [value, setValue] = useState<string[]>(have);
  const [busy, setBusy] = useState(false);
  const options = column === 'skills' ? skillOptions(languages, have) : (Object.keys(NODE_DIFFICULTY) as NodeDifficulty[]).map((d) => ({ value: d, label: NODE_DIFFICULTY[d] }));
  const go = async () => {
    setBusy(true);
    await onMerge(value).finally(() => setBusy(false));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      width={540}
      title={`Merge ${items.length} ${column === 'skills' ? 'Skills' : 'Level'} cells`}
      description={`${items.map((n) => `“${n.title}”`).join(', ')} — one cell spanning their rows.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="columns" loading={busy} onClick={() => void go()}>
            Merge
          </Button>
        </>
      }
    >
      <ChipField label={column === 'skills' ? 'Skills for the merged cell' : 'Level for the merged cell'} options={options} value={value} onChange={setValue} empty={column === 'skills' ? NO_SKILLS : undefined} />
      <div className="flex flex-col gap-1 rounded-10 border border-line-soft bg-subtle px-3 py-2 text-12 text-ink-3">
        <span className="font-medium text-ink-2">The cells hold now</span>
        {items.map((n) => (
          <span key={n.id} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate">{n.title}</span>
            <span className="shrink-0 text-ink-2">{(n[field] as string[]).length ? (n[field] as string[]).map((v) => (column === 'skills' ? techLabel(v) : NODE_DIFFICULTY[v as NodeDifficulty])).join(column === 'skills' ? ', ' : ' & ') : '—'}</span>
          </span>
        ))}
      </div>
      <p className="text-12 text-ink-3">Every row gets the {column === 'skills' ? 'skills' : 'level'} picked here.</p>
    </Dialog>
  );
}

/** Hours by element (and stage), and by module — for the elements picked, with the total hours or not. */
function summaryHtml(all: CourseDetail['course']['pedagogy'], outline: OutlineNode[], modules: OutlineNode[], picked: string[], withTotal: boolean) {
  const elements = elementsOf(all).filter((e) => picked.includes(colKey(e.stage, e.name)));
  const total = (e: { stage: Stage; name: string }, nodes = outline) => nodes.reduce((n, x) => n + (x.hours[e.stage]?.[e.name] ?? 0), 0);
  const under = (m: OutlineNode) => {
    const ids = new Set([m.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of outline) if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) (ids.add(n.id), (grew = true));
    }
    return outline.filter((n) => ids.has(n.id));
  };
  if (!elements.length) return '';
  const rows = elements.map((e) => `<tr><td>${esc(e.name)}</td><td class="num">${h(total(e)) || 0}</td></tr>`).join('');
  const grand = elements.reduce((n, e) => n + total(e), 0);
  const mods = modules
    .map((m) => {
      const nodes = under(m);
      const by = elements.map((e) => total(e, nodes));
      return `<tr><td>${esc(m.title)}</td>${by.map((v) => `<td class="num">${h(v) || 0}</td>`).join('')}${withTotal ? `<td class="num"><b>${h(by.reduce((a, b) => a + b, 0)) || 0}</b></td>` : ''}</tr>`;
    })
    .join('');
  return `<h2>Hours by element</h2><table><thead><tr><th>Element</th><th>Hours</th></tr></thead><tbody>${rows}</tbody>${withTotal ? `<tfoot><tr><td style="text-align:right">Total hours</td><td class="num">${h(grand) || 0}</td></tr></tfoot>` : ''}</table>
  <h2>By module</h2><table><thead><tr><th>Module</th>${elements.map((e) => `<th>${esc(e.name)}</th>`).join('')}${withTotal ? '<th>Total</th>' : ''}</tr></thead><tbody>${mods}</tbody></table>`;
}

function SummaryDialog({ detail, outline, modules, onClose }: { detail: CourseDetail; outline: OutlineNode[]; modules: OutlineNode[]; onClose: () => void }) {
  const elements = elementsOf(detail.course.pedagogy);
  const total = (e: { stage: Stage; name: string }, nodes = outline) => nodes.reduce((n, x) => n + (x.hours[e.stage]?.[e.name] ?? 0), 0);
  const all = elements.reduce((n, e) => n + total(e), 0);
  const under = (m: OutlineNode) => {
    const ids = new Set([m.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of outline) if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) (ids.add(n.id), (grew = true));
    }
    return outline.filter((n) => ids.has(n.id));
  };
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={760} title="Hours summary" description={`${detail.course.code} · ${detail.course.title} — planned hours by teaching element and by ${levelName(detail.course.levelNames, 1).toLowerCase()}.`} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex flex-col gap-4">
        <table className="w-full border-collapse text-13">
          <thead>
            <tr className="bg-[#F6F1EA] text-left text-12 text-ink-2">
              <th className="border border-line px-3 py-2 font-semibold">Element</th>
              <th className="border border-line px-3 py-2 text-right font-semibold">Hours</th>
            </tr>
          </thead>
          <tbody>
            {elements.length ? (
              elements.map((e) => (
                <tr key={e.name}>
                  <td className={cx('border border-line px-3 py-2 font-medium text-ink', ELEMENT_HEAD)}>{e.name}</td>
                  <td className="num border border-line px-3 py-2 text-right text-ink-2">{h(total(e)) || 0}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={2} className="border border-line px-3 py-2 text-ink-4">
                  No elements — pick them in Course details → Pedagogy.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="bg-subtle font-semibold text-ink">
              <td className="border border-line px-3 py-2 text-right">Total hours</td>
              <td className="num border border-line px-3 py-2 text-right">{h(all) || 0}</td>
            </tr>
          </tfoot>
        </table>
        {modules.length > 0 && (
          <table className="w-full border-collapse text-13">
            <thead>
              <tr className="bg-[#F6F1EA] text-left text-12 text-ink-2">
                <th className="border border-line px-3 py-2 font-semibold">{levelName(detail.course.levelNames, 1)}</th>
                {elements.map((e) => (
                  <th key={e.name} className={cx('border border-line px-3 py-2 text-right font-semibold', ELEMENT_HEAD)}>
                    {e.name}
                  </th>
                ))}
                <th className="border border-line px-3 py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => {
                const nodes = under(m);
                const by = elements.map((e) => total(e, nodes));
                return (
                  <tr key={m.id}>
                    <td className="border border-line px-3 py-2 text-ink">{m.title}</td>
                    {by.map((v, i) => (
                      <td key={i} className="num border border-line px-3 py-2 text-right text-ink-2">
                        {h(v) || 0}
                      </td>
                    ))}
                    <td className="num border border-line px-3 py-2 text-right font-semibold text-ink">{h(by.reduce((a, b) => a + b, 0)) || 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}

/** What a print (and its Excel copy) holds. */
type PrintOptions = {
  blank: boolean;
  /** Outline levels shown as columns (1 = the top level). */
  levels: number[];
  skills: boolean;
  level: boolean;
  /** Hours: a column per element, or none at all. */
  hours: 'element' | 'none';
  /** The element columns kept (keyed "<stage>:<element>", as merged cells are). */
  elements: string[];
  /** The Total h column and the totals row. */
  total: boolean;
  summary: boolean;
  summaryTotal: boolean;
  summaryElements: string[];
};
const HOURS_AS: Record<PrintOptions['hours'], string> = { element: 'By element', none: 'None' };

/** A tick that keeps its menu open. */
function TickItem({ checked, onToggle, children, indent, disabled }: { checked: boolean; onToggle: () => void; children: ReactNode; indent?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={onToggle}
      className={cx('flex w-full items-center gap-2 rounded-7 px-2 py-1.5 text-left text-13 text-ink hover:bg-[#FFF3EA] focus-visible:bg-[#FFF3EA] focus-visible:outline-none disabled:opacity-40', indent && 'pl-7')}
    >
      <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-4 border', checked ? 'border-[#E8742A] bg-[#E8742A] text-white' : 'border-check bg-white')}>{checked && <Icon name="check" size={11} strokeWidth={3} />}</span>
      <span className="flex-1">{children}</span>
    </button>
  );
}

/** A print-bar dropdown's button: what it is and what it's set to. */
function BarTrigger({ icon, label, value, open, toggle, refEl, active }: { icon: Parameters<typeof Icon>[0]['name']; label: string; value: string; open: boolean; toggle: () => void; refEl: React.RefObject<HTMLButtonElement | null>; active?: boolean }) {
  return (
    <button ref={refEl} type="button" aria-expanded={open} onClick={toggle} className={cx('inline-flex h-8 items-center gap-1.5 rounded-8 border px-2.5 text-12', open ? 'border-[#E8742A] bg-[#FFF3EA]' : active ? 'border-[#F7C9A1] bg-[#FFF8F2]' : 'border-control bg-white hover:border-control-hover')}>
      <Icon name={icon} size={13} className="text-[#E8742A]" />
      <span className="font-semibold text-ink-2">{label}</span>
      <span className="num rounded-full bg-shell px-1.5 py-0.5 text-[11px] font-semibold text-ink-3">{value}</span>
      <Icon name="chevDown" size={12} className={cx('text-ink-4 transition-transform', open && 'rotate-180')} />
    </button>
  );
}

/** Elements ticked by stage, with a whole-stage tick. */
function ElementTicks({ pedagogy, value, onChange }: { pedagogy: CourseDetail['course']['pedagogy']; value: string[]; onChange: (v: string[]) => void }) {
  const every = elementsOf(pedagogy).map((e) => colKey(e.stage, e.name));
  return (
    <>
      <TickItem checked={every.length > 0 && every.every((c) => value.includes(c))} onToggle={() => onChange(every.every((c) => value.includes(c)) ? [] : every)}>
        <b className="font-semibold">Select all</b>
      </TickItem>
      <div className="mx-1 my-1 h-px bg-line-soft" />
      {elementsOf(pedagogy).map((e) => {
        const c = colKey(e.stage, e.name);
        return (
          <TickItem key={c} checked={value.includes(c)} onToggle={() => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c])}>
            {e.name}
          </TickItem>
        );
      })}
    </>
  );
}

/** The printable page, previewed with the reference's print bar — Columns, Hours, Teaching elements, Print summary — then Print or Excel. */
function PreviewDialog({ title, fileName, names, pedagogy, start, build, onClose }: { title: string; fileName: string; names: string[]; pedagogy: CourseDetail['course']['pedagogy']; start: PrintOptions; build: (o: PrintOptions) => string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [o, setO] = useState<PrintOptions>(start);
  const set = (patch: Partial<PrintOptions>) => setO((x) => ({ ...x, ...patch }));
  const html = build(o);
  const columnCount = names.length + 2;
  const columnsOn = o.levels.length + (o.skills ? 1 : 0) + (o.level ? 1 : 0);
  const allElements = elementsOf(pedagogy).map((e) => colKey(e.stage, e.name));
  const excel = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${fileName}${o.blank ? '-template' : ''}.xls` }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={1240}
      title={`${o.blank ? 'Structure template' : 'Pedagogy preview'} — ${title}`}
      description="Choose what the print holds; Print opens your browser’s print window (save as PDF there), Excel saves it as a spreadsheet."
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-13 text-ink-2">
            <Checkbox label="Blank template" checked={o.blank} onChange={(v) => set({ blank: v })} />
            Blank template (no values)
          </label>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 rounded-10 bg-subtle p-2">
          <Popover role="menu" label="Columns" width={230} trigger={({ toggle, ref, open }) => <BarTrigger icon="columns" label="Columns" value={`${columnsOn}/${columnCount}`} open={open} toggle={toggle} refEl={ref} active={columnsOn < columnCount} />}>
            {() => (
              <div className="flex flex-col p-1">
                <span className="px-2 pb-1 pt-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Course hierarchy</span>
                {names.map((nm, k) => (
                  <TickItem key={nm} checked={o.levels.includes(k + 1)} onToggle={() => set({ levels: o.levels.includes(k + 1) ? o.levels.filter((x) => x !== k + 1) : [...o.levels, k + 1] })}>
                    {nm}
                  </TickItem>
                ))}
                <div className="mx-1 my-1 h-px bg-line-soft" />
                <TickItem checked={o.skills} onToggle={() => set({ skills: !o.skills })}>
                  Skills
                </TickItem>
                <TickItem checked={o.level} onToggle={() => set({ level: !o.level })}>
                  Level
                </TickItem>
              </div>
            )}
          </Popover>
          <Popover role="menu" label="Hours" width={220} trigger={({ toggle, ref, open }) => <BarTrigger icon="clock" label="Hours" value={HOURS_AS[o.hours]} open={open} toggle={toggle} refEl={ref} active={o.hours !== 'element'} />}>
            {(close) => (
              <div className="flex flex-col p-1">
                <span className="px-2 pb-1 pt-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Show hours as</span>
                {(Object.keys(HOURS_AS) as Array<PrintOptions['hours']>).map((k) => (
                  <MenuItem key={k} icon={o.hours === k ? 'check' : undefined} onClick={() => (set({ hours: k }), close())}>
                    {HOURS_AS[k]}
                  </MenuItem>
                ))}
                <div className="mx-1 my-1 h-px bg-line-soft" />
                <TickItem checked={o.total} disabled={o.hours === 'none'} onToggle={() => set({ total: !o.total })}>
                  Total hours column and row
                </TickItem>
              </div>
            )}
          </Popover>
          <Popover role="menu" label="Teaching elements" width={260} trigger={({ toggle, ref, open }) => <BarTrigger icon="sparkle" label="Teaching elements" value={`${o.elements.length}/${allElements.length}`} open={open} toggle={toggle} refEl={ref} active={o.elements.length < allElements.length} />}>
            {() => (
              <div className="flex max-h-[360px] flex-col overflow-y-auto p-1">
                <ElementTicks pedagogy={pedagogy} value={o.elements} onChange={(v) => set({ elements: v })} />
              </div>
            )}
          </Popover>
          <Popover role="menu" label="Print summary" width={280} trigger={({ toggle, ref, open }) => <BarTrigger icon="file" label="Print summary" value={o.summary ? 'On' : 'Off'} open={open} toggle={toggle} refEl={ref} active={o.summary} />}>
            {() => (
              <div className="flex max-h-[380px] flex-col overflow-y-auto p-1">
                <TickItem checked={o.summary} disabled={o.blank} onToggle={() => set({ summary: !o.summary })}>
                  <b className="font-semibold">Include customized summary in print</b>
                </TickItem>
                <TickItem checked={o.summaryTotal} disabled={!o.summary || o.blank} onToggle={() => set({ summaryTotal: !o.summaryTotal })}>
                  Include total hours
                </TickItem>
                <div className={cx('flex flex-col', (!o.summary || o.blank) && 'pointer-events-none opacity-50')}>
                  <div className="mx-1 my-1 h-px bg-line-soft" />
                  <ElementTicks pedagogy={pedagogy} value={o.summaryElements} onChange={(v) => set({ summaryElements: v })} />
                </div>
              </div>
            )}
          </Popover>
          <span className="ml-auto flex items-center gap-2">
            <Button size="sm" icon="file" onClick={() => frame.current?.contentWindow?.print()}>
              Print
            </Button>
            <Button size="sm" variant="primary" icon="download" onClick={excel}>
              Excel
            </Button>
          </span>
        </div>
        <iframe ref={frame} title={title} srcDoc={html} className="h-[62vh] w-full rounded-10 border border-card bg-white" />
      </div>
    </Dialog>
  );
}

/** Ticked items under one parent → a new item at their level, holding them. */
function GroupDialog({ courseId, items, levelLabel, onClose, onDone }: { courseId: string; items: OutlineNode[]; levelLabel: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const go = useMutation({
    mutationFn: () => api.post(`/lms/courses/${courseId}/outline/group`, { nodeIds: items.map((n) => n.id), title }),
    onSuccess: () => (toast({ message: `Grouped under “${title.trim()}”` }), onDone(), onClose()),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Group ${items.length} into one ${levelLabel.toLowerCase()}`}
      description={`${items.map((n) => `“${n.title}”`).join(', ')} go under a new ${levelLabel.toLowerCase()} — one cell spanning their rows. They move one level down.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!title.trim()} loading={go.isPending} onClick={() => go.mutate()}>
            Group
          </Button>
        </>
      }
    >
      <Field label={`New ${levelLabel.toLowerCase()} name`} required>
        {(id) => <Input id={id} autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && title.trim() && go.mutate()} />}
      </Field>
    </Dialog>
  );
}

/** Ticked items under different parents → all under one of those parents (their cells merge into its). */
function MoveDialog({ courseId, items, parents, levelLabel, onClose, onDone }: { courseId: string; items: OutlineNode[]; parents: OutlineNode[]; levelLabel: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState(parents[0]!.id);
  const go = useMutation({
    mutationFn: async () => {
      for (const n of items) if (n.parentId !== to) await api.patch(`/lms/courses/${courseId}/outline/${n.id}`, { parentId: to });
    },
    onSuccess: () => (toast({ message: `Moved under “${parents.find((p) => p.id === to)?.title}”` }), onDone(), onClose()),
    onError: (e) => (toast({ message: (e as Error).message, tone: 'error' }), onDone()),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Put ${items.length} under one ${levelLabel.toLowerCase()}`}
      description={`They join the ${levelLabel.toLowerCase()} you pick — its cell then spans their rows. Their resources and activities go with them.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={go.isPending} onClick={() => go.mutate()}>
            Move
          </Button>
        </>
      }
    >
      <Field label={levelLabel} required>
        {(id) => (
          <Select id={id} value={to} onChange={(e) => setTo(e.target.value)}>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Dialog>
  );
}
