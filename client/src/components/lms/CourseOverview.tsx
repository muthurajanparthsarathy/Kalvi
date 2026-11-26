'use client';

/**
 * A course's overview — its own page ("Course overview", first in the outline, where the course opens): what the course
 * is, how much is in it, and everything in it module by module, to search and filter. Not progress — that's the
 * learner's own (My grades), not the course's.
 *   About      its picture, name, code and level, its description; who teaches it, its degree, department and batch,
 *              when it runs, what its programs are written in (staff: how many students) — and, while the course has
 *              feedback open, a Feedback button (staff: Course details beside it)
 *   In numbers each level of its outline, then what's in it — Learning tabs and Tree: lessons (written tabs), resources,
 *              assignments, assessments; Structure grid: I Do, We Do, You Do (and planned hours). A click on one
 *              filters the content to it (a level: its items, listed) and marks it picked; again, everything.
 *   Content    each module, a card that opens: its items and what's on each — a click opens it. Searched by name or code,
 *              and filtered to one kind (the modules open, showing only where they are).
 * Counted from what's in the course now, so it changes as things are added.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { SearchInput } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { CONTENT, COURSE_LEVEL, withSeq, fileSize, levelName, nodeHours, REFERENCE, RES_KIND, tabsOf, treeOf, workOfTab, type ActivityItem, type CourseDetail, type OutlineTree, type ResKind, type Resource } from '@/lib/lms';
import { CourseThumb } from './Bits';
import { EXT, KIND_BADGE } from './Resources';
import type { FilledTab } from './TabPage';

const LANGUAGE_NAME: Record<string, string> = { c: 'C', cpp: 'C++', java: 'Java', python: 'Python', javascript: 'JavaScript' };

/** What's on an item, by kind — in the words of the course's way of running. */
type Kind = 'lessons' | 'resources' | 'assignments' | 'assessments' | 'ido' | 'wedo' | 'youdo';
const KIND: Record<Kind, { one: string; many: string; icon: IconName; tone: string }> = {
  lessons: { one: 'Lesson', many: 'Lessons', icon: 'book', tone: 'bg-[#EAF2FF] text-[#1F6CB0]' },
  resources: { one: 'Resource', many: 'Resources', icon: 'folder', tone: 'bg-[#FFF1E2] text-[#B4610F]' },
  assignments: { one: 'Assignment', many: 'Assignments', icon: 'edit', tone: 'bg-[#FDEBF6] text-[#A33A84]' },
  assessments: { one: 'Assessment', many: 'Assessments', icon: 'check', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
  ido: { one: 'Resource', many: 'Resources', icon: 'folder', tone: 'bg-[#EAF2FF] text-[#1F6CB0]' },
  wedo: { one: 'Assignment', many: 'Assignments', icon: 'edit', tone: 'bg-[#FDEBF6] text-[#A33A84]' },
  youdo: { one: 'Assessment', many: 'Assessments', icon: 'check', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
};

/** One thing on an item: a written lesson, a file or link, a piece of work. `open`: null — listed, not opened here. */
type Leaf = { key: string; kind: Kind; title: string; code: string | null; meta: string; badge: ReactNode; tone: string; draft: boolean; find: string; open: (() => void) | null };
/** An item as shown: its number, what's on it and the items under it that stay (a search or filter leaves some out). */
type Shown = { node: OutlineTree; no: string; leaves: Leaf[]; kids: Shown[] };

/** A file's look: its kind's badge (PPT, PDF …) and what it is. */
function lookOf(r: Resource): { badge: ReactNode; tone: string; what: string } {
  if (r.kind === 'VIDEO') return { badge: <Icon name="play" size={12} />, tone: 'bg-ask-wash text-ask', what: 'Video' };
  if (r.kind === 'LINK') return { badge: <Icon name="external" size={12} />, tone: 'bg-[#E6F3FF] text-[#1F6CB0]', what: 'Link' };
  if (r.kind === 'NOTE') return { badge: <Icon name="edit" size={12} />, tone: 'bg-accent-row text-accent-ink', what: 'Page' };
  const ext = r.fileName?.split('.').pop()?.toLowerCase() ?? '';
  const size = r.fileSize ? ` · ${fileSize(r.fileSize)}` : '';
  if (r.tags.includes(REFERENCE.tag)) return { badge: <Icon name="book" size={12} />, tone: REFERENCE.tone, what: `Reference${size}` };
  const k = (Object.keys(EXT) as ResKind[]).find((x) => EXT[x].includes(ext));
  return k ? { badge: KIND_BADGE[k].text, tone: KIND_BADGE[k].tone, what: `${RES_KIND[k].label}${size}` } : { badge: <Icon name="file" size={12} />, tone: 'bg-shell text-ink-2', what: `File${size}` };
}

/** The course's feedback, as the overview needs to know it: what state each form is in, and whether this student answered. */
type FeedbackList = { can: { results: boolean }; items: Array<{ id: string; state: 'DRAFT' | 'UPCOMING' | 'OPEN' | 'GRACE' | 'ENDED' | 'CLOSED'; answeredAt?: string | null }> };

/**
 * Feedback, at the head of the overview — only while there is feedback to act on, and gone again when there isn't: for
 * a student, a published form taking answers that they haven't answered; for its staff, a form that is open now. It
 * opens the course's feedback page, under My courses or under Courses, whichever they came by.
 */
function FeedbackAction({ courseId }: { courseId: string }) {
  const path = usePathname() ?? '';
  // The same list the feedback page itself loads, so it's already in hand when they get there.
  const q = useQuery({ queryKey: ['lms', 'feedback', courseId], queryFn: () => api.get<FeedbackList>(`/lms/courses/${courseId}/feedback`), retry: false });
  if (!q.data) return null;
  const staff = q.data.can.results;
  const open = q.data.items.filter((f) => f.state === 'OPEN' || f.state === 'GRACE');
  const waiting = staff ? open.length : open.filter((f) => !f.answeredAt).length;
  if (!waiting) return null;
  const href = `${path.startsWith('/lms/my/') ? '/lms/my' : '/lms/courses'}/${courseId}/feedback`;
  return (
    <Link
      href={href}
      className={cx(
        'inline-flex h-8 items-center gap-1.5 rounded-7 border px-3 text-13 font-medium',
        staff ? 'border-control bg-white text-ink hover:bg-hover' : 'border-[#F2D6E7] bg-[#FDEBF6] text-[#A33A84] hover:bg-[#FBE0EF]',
      )}
    >
      <Icon name="sparkle" size={13} /> {staff ? 'Feedback' : 'Give feedback'}
      {waiting > 1 && (
        <span className={cx('num inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 text-[11px] font-semibold text-white', staff ? 'bg-ink-3' : 'bg-[#A33A84]')} aria-label={fmt.plural(waiting, 'form')}>
          {waiting}
        </span>
      )}
    </Link>
  );
}

/** How far in an item's rows sit, a level deeper each time — its number column and the gap after it. */
const STEP = 40;

export function CourseOverview({
  detail,
  resources,
  activities,
  written = [],
  page = false,
  onPick,
  onWork,
  onWhole,
  onFile,
  tabOf,
}: {
  detail: CourseDetail;
  resources: Resource[];
  activities: ActivityItem[];
  /** A Learning tabs course: the tabs written, course-wide. */
  written?: FilledTab[];
  writtenLoading?: boolean;
  /** The overview is the page itself: the course's name is its title. */
  page?: boolean;
  /** Open an outline item — on one of its tabs (a Learning tabs course). */
  onPick: (id: string, tab?: string) => void;
  /** Open a piece of work (else its item). */
  onWork?: (a: ActivityItem) => void;
  /** Open what's on the whole course, on one of its tabs; without it, that's listed, not opened. */
  onWhole?: (tab?: string) => void;
  /** Open a file of the whole course (in the viewer). */
  onFile?: (r: Resource) => void;
  /** The tab a file sits in (a Learning tabs course). */
  tabOf?: (r: Resource) => string | undefined;
}) {
  const { course: c, outline, can } = detail;
  const layout = c.layout;
  const names = c.levelNames;
  const tree = useMemo(() => treeOf(outline), [outline]);
  const kept = tabsOf(c);
  // Lessons: a Learning tabs course's written tabs, in the tabs it keeps — not a tab of work (Assignment …).
  const lessons = layout === 'TABS' ? written.filter((w) => kept.includes(w.tab) && !workOfTab(c.resourceTypes, w.tab, kept)) : [];
  const acts = activities.filter((a) => can.staff || a.status !== 'DRAFT');
  const kinds: Kind[] = layout === 'GRID' ? ['ido', 'wedo', 'youdo'] : layout === 'TABS' ? ['lessons', 'resources', 'assignments', 'assessments'] : ['resources', 'assignments', 'assessments'];
  const workKind = (a: ActivityItem): Kind => (layout === 'GRID' ? (a.phase === 'WE_DO' ? 'wedo' : 'youdo') : a.kind === 'ASSIGNMENT' ? 'assignments' : 'assessments');
  const opener = (nodeId: string | null, tab?: string) => (nodeId ? () => onPick(nodeId, tab) : onWhole ? () => onWhole(tab) : null);
  const metaOf = (a: ActivityItem) =>
    [
      CONTENT[a.content].label,
      a.kind === 'ASSESSMENT' && a.testType ? (a.testType === 'MOCK' ? 'Mock test' : 'Final test') : null,
      a.questions ? fmt.plural(a.questions, 'question') : null,
      a.kind === 'ASSESSMENT' && a.timeLimit ? `${a.timeLimit} min` : null,
      a.graded && a.total ? fmt.plural(Math.round(a.total * 100) / 100, 'mark') : null,
      a.dueAt ? `Due ${fmt.date(a.dueAt)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  /** Everything on one item (null: the whole course), in order: lessons, files, work. */
  const leavesOf = (nodeId: string | null): Leaf[] => [
    ...lessons
      .filter((w) => w.nodeId === nodeId)
      .sort((x, y) => kept.indexOf(x.tab) - kept.indexOf(y.tab))
      .map((w) => ({ key: `l:${w.tab}`, kind: 'lessons' as Kind, title: w.tab, code: null, meta: '', badge: <Icon name="book" size={12} />, tone: KIND.lessons.tone, draft: false, find: w.tab.toLowerCase(), open: opener(nodeId, w.tab) })),
    ...resources
      .filter((r) => r.nodeId === nodeId)
      .map((r) => {
        const look = lookOf(r);
        const open = !nodeId && onFile ? () => onFile(r) : opener(nodeId, tabOf?.(r));
        return { key: `r:${r.id}`, kind: (layout === 'GRID' ? 'ido' : 'resources') as Kind, title: r.title, code: null, meta: look.what, badge: look.badge, tone: look.tone, draft: false, find: r.title.toLowerCase(), open };
      }),
    ...acts
      .filter((a) => a.nodeId === nodeId)
      .map((a) => {
        const k = workKind(a);
        return { key: `a:${a.id}`, kind: k, title: withSeq(a), code: a.code, meta: metaOf(a), badge: <Icon name={KIND[k].icon} size={12} />, tone: KIND[k].tone, draft: a.status === 'DRAFT', find: `${withSeq(a)} ${a.code ?? ''}`.toLowerCase(), open: onWork ? () => onWork(a) : opener(nodeId) };
      }),
  ];

  // Content: searched (an item's name — then all that's in it — or a piece's name or code) and filtered to one kind,
  // or to one level of the outline (its items, listed).
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<Kind | null>(null);
  const [lvl, setLvl] = useState<number | null>(null);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const t = q.trim().toLowerCase();
  const filtering = !!t || only !== null || lvl !== null;
  const showKind = (k: Kind | null) => {
    setOnly(k);
    setLvl(null);
  };
  const showLevel = (l: number | null) => {
    setLvl(l);
    setOnly(null);
  };

  // In numbers: each level of the outline, then what's in the course (lessons only once there are any) — a click
  // filters the content to it, a second click shows everything again.
  const everything = [null, ...outline.map((n) => n.id)].flatMap(leavesOf);
  const total = (k: Kind) => everything.filter((l) => l.kind === k).length;
  const hours = layout === 'GRID' ? outline.reduce((s, n) => s + nodeHours(n.hours), 0) : 0;
  const stats: { label: string; n: number; on?: boolean; pick?: () => void }[] = [
    ...names.map((name, i) => {
      const n = outline.filter((x) => x.level === i + 1).length;
      const on = lvl === i + 1;
      return { label: n === 1 ? name : `${name}s`, n, on, pick: () => showLevel(on ? null : i + 1) };
    }),
    ...kinds
      .filter((k) => k !== 'lessons' || total(k) > 0)
      .map((k) => {
        const on = only === k;
        return { label: total(k) === 1 ? KIND[k].one : KIND[k].many, n: total(k), on, pick: () => showKind(on ? null : k) };
      }),
    ...(hours > 0 ? [{ label: 'Planned hours', n: hours }] : []),
  ];

  /** One level of the outline: its items in order, numbered as in the outline, each with the item it sits under. */
  const levelRows = useMemo(() => {
    if (lvl === null) return [];
    const out: { node: OutlineTree; no: string; under: string | null }[] = [];
    const walk = (ns: OutlineTree[], pre: string, under: string | null) =>
      ns.forEach((n, i) => {
        const no = pre ? `${pre}.${i + 1}` : String(i + 1);
        if (n.level === lvl) out.push({ node: n, no, under });
        walk(n.children, no, n.title);
      });
    walk(tree, '', null);
    return out;
  }, [tree, lvl]);
  const levelShown = levelRows.filter((x) => !t || x.node.title.toLowerCase().includes(t));
  const countAll = (n: OutlineTree, k: Kind): number => leavesOf(n.id).filter((l) => l.kind === k).length + n.children.reduce((s, x) => s + countAll(x, k), 0);
  const fits = (l: Leaf, all: boolean) => (!only || l.kind === only) && (all || !t || l.find.includes(t));
  const shownOf = (n: OutlineTree, no: string, above: boolean): Shown | null => {
    const all = above || (!!t && n.title.toLowerCase().includes(t));
    const leaves = leavesOf(n.id).filter((l) => fits(l, all));
    const kids = n.children.map((k, i) => shownOf(k, `${no}.${i + 1}`, all)).filter((x): x is Shown => !!x);
    return leaves.length || kids.length || (!only && (all || !t)) ? { node: n, no, leaves, kids } : null;
  };
  const modules = tree.map((n, i) => shownOf(n, String(i + 1), false)).filter((x): x is Shown => !!x);
  const whole = leavesOf(null).filter((l) => fits(l, false));
  const countIn = (s: Shown, k: Kind): number => s.leaves.filter((l) => l.kind === k).length + s.kids.reduce((n, x) => n + countIn(x, k), 0);
  const hasAny = (s: Shown): boolean => s.leaves.length > 0 || s.kids.some(hasAny);
  const allOpen = tree.length > 0 && tree.every((n) => opened.has(n.id));
  const toggle = (id: string) =>
    setOpened((s) => {
      const x = new Set(s);
      if (!x.delete(id)) x.add(id);
      return x;
    });

  const leafRow = (l: Leaf, pad: number) => {
    const inner = (
      <>
        <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-6 text-[9.5px] font-bold', l.tone)}>{l.badge}</span>
        {l.code && <span className="num shrink-0 font-mono text-12 text-ink-4">{l.code}</span>}
        <span className="min-w-0 flex-1 truncate text-13 text-ink">{l.title}</span>
        {l.draft && <span className="shrink-0 rounded-full bg-shell px-2 py-0.5 text-11 font-medium text-ink-3">Draft</span>}
        {l.meta && <span className="shrink-0 text-12 text-ink-3 max-[760px]:hidden">{l.meta}</span>}
      </>
    );
    const cls = 'flex w-full min-w-0 items-center gap-2.5 rounded-8 py-1.5 pr-3 text-left';
    return l.open ? (
      <button key={l.key} type="button" onClick={l.open} title={l.title} className={cx(cls, 'hover:bg-shell')} style={{ paddingLeft: pad }}>
        {inner}
      </button>
    ) : (
      <div key={l.key} className={cls} style={{ paddingLeft: pad }}>
        {inner}
      </div>
    );
  };

  /** An item under a module: its number and name (a click opens it), what's on it, then the items under it. */
  const itemRows = (s: Shown, depth: number): ReactNode => {
    const pad = 12 + depth * STEP;
    const filled = hasAny(s);
    return (
      <div key={s.node.id} className="flex flex-col">
        <button type="button" onClick={() => onPick(s.node.id)} title={s.node.title} className="group flex w-full min-w-0 items-center gap-2 rounded-8 py-1.5 pr-3 text-left hover:bg-shell" style={{ paddingLeft: pad }}>
          <span className="num w-8 shrink-0 text-12 text-ink-4">{s.no}</span>
          <span className={cx('min-w-0 flex-1 truncate', depth === 0 ? 'text-14 font-semibold' : 'text-13', !filled ? 'text-ink-4' : depth === 0 ? 'text-ink' : 'text-ink-2')}>{s.node.title}</span>
          <Icon name="chevRight" size={12} className="shrink-0 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
        {s.leaves.map((l) => leafRow(l, pad + STEP))}
        {s.kids.map((k) => itemRows(k, depth + 1))}
      </div>
    );
  };

  /** A module: a card that opens — its number, name, what's in it by kind; then what's on it and its items. */
  const moduleCard = (s: Shown) => {
    const isOpen = filtering || opened.has(s.node.id);
    const under = s.node.children.length ? fmt.plural(s.node.children.length, levelName(names, s.node.level + 1).toLowerCase()) : null;
    return (
      <section key={s.node.id} className="overflow-hidden rounded-12 border border-card bg-white">
        <button type="button" aria-expanded={isOpen} disabled={filtering} onClick={() => toggle(s.node.id)} className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left enabled:hover:bg-subtle">
          <span className="num flex h-9 w-9 shrink-0 items-center justify-center rounded-10 bg-shell text-14 font-semibold text-ink-2">{s.no}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-15 font-semibold text-ink">{s.node.title}</span>
            {under && <span className="text-12 text-ink-3">{under}</span>}
          </span>
          <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 max-[640px]:hidden">
            {kinds.map((k) => {
              const n = countIn(s, k);
              return n ? (
                <span key={k} title={`${n} ${n === 1 ? KIND[k].one.toLowerCase() : KIND[k].many.toLowerCase()}`} className={cx('num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-12 font-medium', KIND[k].tone)}>
                  <Icon name={KIND[k].icon} size={12} />
                  {n}
                </span>
              ) : null;
            })}
          </span>
          {!filtering && <Icon name="chevDown" size={16} className={cx('shrink-0 text-ink-4 transition-transform duration-150', isOpen && 'rotate-180')} />}
        </button>
        {isOpen && (
          <div className="flex flex-col border-t border-line-soft px-2 py-2">
            {s.leaves.map((l) => leafRow(l, 12))}
            {s.kids.map((k) => itemRows(k, 0))}
            {!s.leaves.length && !s.kids.length && <p className="px-3 py-2 text-13 text-ink-4">Nothing here yet</p>}
          </div>
        )}
      </section>
    );
  };

  const when = [c.startsOn ? fmt.date(c.startsOn) : null, c.endsOn ? fmt.date(c.endsOn) : null].filter(Boolean).join(' – ');
  const facts = [
    { label: c.teachers.length === 1 ? 'Teacher' : 'Teachers', value: c.teachers.join(', ') },
    { label: 'Degree', value: c.degree?.shortName ?? c.degreeName ?? '' },
    { label: 'Department', value: c.department?.name ?? c.departmentName ?? '' },
    { label: 'Batch', value: [c.batch?.label, c.semester ? `Semester ${c.semester}` : null].filter(Boolean).join(' · ') },
    { label: 'Runs', value: when },
    { label: 'Programs in', value: c.languages.map((l) => LANGUAGE_NAME[l] ?? l.charAt(0).toUpperCase() + l.slice(1)).join(', ') },
    ...(can.staff ? [{ label: 'Students', value: String(c.students) }] : []),
  ].filter((f) => f.value);
  const Title = page ? 'h1' : 'h3';

  return (
    <div className="flex flex-col gap-4">
      {/* About: what the course is, and who and what it's for. */}
      <section className="flex flex-col gap-4 rounded-12 border border-card bg-white p-5 max-[640px]:p-4">
        <div className="flex flex-wrap items-start gap-4">
          <CourseThumb course={c} className="h-16 w-16 shrink-0 rounded-12" large />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Title className={cx('font-semibold tracking-[-0.02em] text-ink [overflow-wrap:anywhere]', page ? 'text-[28px] leading-[1.15] max-[700px]:text-[23px]' : 'text-[19px] leading-snug')}>{c.title}</Title>
            <div className="flex flex-wrap items-center gap-2 text-13 text-ink-3">
              <span className="num font-medium text-ink-2">{c.code}</span>
              {c.level && <span className="rounded-full bg-shell px-2 py-0.5 text-12 font-medium text-ink-2">{COURSE_LEVEL[c.level]}</span>}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <FeedbackAction courseId={c.id} />
            {can.staff && (
              <Link href={`/lms/courses/${c.id}/details`} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
                <Icon name="edit" size={13} /> Course details
              </Link>
            )}
          </div>
        </div>
        {c.description && <p className="max-w-[920px] whitespace-pre-line text-14 leading-6 text-ink-2">{c.description}</p>}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-6 gap-y-3 border-t border-line-soft pt-4">
            {facts.map((f) => (
              <div key={f.label} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-12 text-ink-4">{f.label}</dt>
                <dd className="text-13 font-medium text-ink [overflow-wrap:anywhere]">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {/* In numbers: label and number, nothing else — a click filters the content below to it. */}
      <section aria-label="In numbers" className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-px overflow-hidden rounded-12 border border-card bg-[#EEEDE8]">
        {stats.map((x) =>
          x.pick ? (
            <button
              key={x.label}
              type="button"
              aria-pressed={x.on}
              disabled={!x.n && !x.on}
              onClick={x.pick}
              className={cx(
                'flex flex-col gap-0.5 px-4 py-3 text-left transition-colors disabled:cursor-default',
                x.on ? 'bg-accent-wash shadow-[inset_0_-2px_0_var(--color-accent)]' : 'bg-white enabled:hover:bg-subtle',
              )}
            >
              <span className={cx('num text-[22px] font-semibold leading-7', x.on ? 'text-accent-ink' : 'text-ink')}>{x.n}</span>
              <span className={cx('text-12', x.on ? 'font-medium text-accent-ink' : 'text-ink-3')}>{x.label}</span>
            </button>
          ) : (
            <div key={x.label} className="flex flex-col gap-0.5 bg-white px-4 py-3">
              <span className="num text-[22px] font-semibold leading-7 text-ink">{x.n}</span>
              <span className="text-12 text-ink-3">{x.label}</span>
            </div>
          ),
        )}
      </section>

      {/* Content: every module, its items and what's on them — searched and filtered. */}
      <section aria-label="Course content" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-[17px] font-semibold text-ink">Course content</h2>
          {!filtering && tree.length > 0 && (
            <button type="button" onClick={() => setOpened(allOpen ? new Set() : new Set(tree.map((n) => n.id)))} className="text-13 font-medium text-link hover:underline">
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} label="Search the course" placeholder="Search the course" className="h-9 min-w-[220px] flex-1" />
          <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
            {[null, ...kinds.filter((k) => total(k) > 0)].map((k) => {
              const on = only === k && (k !== null || lvl === null);
              return (
                <button key={k ?? 'all'} type="button" role="radio" aria-checked={on} onClick={() => showKind(k)} className={cx('inline-flex h-9 items-center gap-1.5 rounded-8 border px-3 text-13 font-medium transition-colors', on ? 'border-ink bg-ink text-white' : 'border-control bg-white text-ink-2 hover:bg-shell')}>
                  {k && <Icon name={KIND[k].icon} size={13} />}
                  {k ? KIND[k].many : 'All'}
                  {k && <span className={cx('num text-12', on ? 'text-white/70' : 'text-ink-4')}>{total(k)}</span>}
                </button>
              );
            })}
          </div>
        </div>
        {lvl !== null ? (
          levelShown.length ? (
            <section aria-label={levelName(names, lvl)} className="flex flex-col rounded-12 border border-card bg-white px-2 py-2">
              {levelShown.map((x) => (
                <button key={x.node.id} type="button" onClick={() => onPick(x.node.id)} title={x.node.title} className="group flex w-full min-w-0 items-center gap-3 rounded-8 px-3 py-2 text-left hover:bg-shell">
                  <span className="num w-10 shrink-0 text-12 text-ink-4">{x.no}</span>
                  <span className="min-w-0 flex-1 truncate text-14 font-medium text-ink">{x.node.title}</span>
                  {x.under && <span className="max-w-[34%] shrink-0 truncate text-12 text-ink-3 max-[760px]:hidden">{x.under}</span>}
                  <span className="flex shrink-0 items-center gap-1.5 max-[640px]:hidden">
                    {kinds.map((k) => {
                      const n = countAll(x.node, k);
                      return n ? (
                        <span key={k} title={`${n} ${n === 1 ? KIND[k].one.toLowerCase() : KIND[k].many.toLowerCase()}`} className={cx('num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-12 font-medium', KIND[k].tone)}>
                          <Icon name={KIND[k].icon} size={12} />
                          {n}
                        </span>
                      ) : null;
                    })}
                  </span>
                  <Icon name="chevRight" size={12} className="shrink-0 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ))}
            </section>
          ) : (
            <p className="rounded-12 border border-card bg-white px-4 py-8 text-center text-13 text-ink-3">No matches</p>
          )
        ) : (
          <>
            {whole.length > 0 && (
              <section className="flex flex-col rounded-12 border border-card bg-white px-2 py-2">
                <span className="px-3 pb-1 pt-0.5 text-13 font-semibold text-ink">Whole course</span>
                {whole.map((l) => leafRow(l, 12))}
              </section>
            )}
            {modules.length ? (
              modules.map(moduleCard)
            ) : (
              <p className="rounded-12 border border-card bg-white px-4 py-8 text-center text-13 text-ink-3">{filtering ? 'No matches' : 'Nothing here yet'}</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
