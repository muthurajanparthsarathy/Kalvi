'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { Button, Input, Pager, SearchInput, Select } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { ACTIVITY_STATE, activityOn, activityState, CONTENT, LEVEL, SUB_STATUS, TODO_STATE, type ActivityItem, type Content, type Level } from '@/lib/lms';
import { ActivityStatusPill, SeqName, StudentStatePill } from './Bits';

const PAGE = 10;
const DAY = 86_400_000;

/** Where a row stands, in words (the Status filter): staff — the exercise now; a student — their own state. */
function statusOf(a: ActivityItem, staff: boolean): string {
  // Staff, in a course's own list: on or off, nothing finer (Bits → ActivityStatusPill `simple`).
  if (staff) return activityOn(a) ? 'Active' : 'Inactive';
  if (a.answering) return 'In progress';
  if (a.mine) return SUB_STATUS[a.mine.status].label;
  const s = activityState(a);
  return TODO_STATE[s === 'SCHEDULED' || s === 'LATE' || s === 'CLOSED' ? s : 'ACTIVE'].label;
}

/** Due, as LMS 10-5-2026 offers it a student: within the next 7 days, later (or no end), or a range of days. */
const DUE = { any: 'Any time', week: 'Due this week', later: 'Due later', range: 'Custom range' } as const;
type Due = keyof typeof DUE;
const LEVELS: Level[] = ['BEGINNER', 'INTERMEDIATE', 'EXPERT'];
/** A date field's value (yyyy-mm-dd) → the start of that day, in the viewer's time. */
const dayOf = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
};
/** The start of the day a moment falls on, in the viewer's time. */
const startOf = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
function dueIn(a: ActivityItem, due: Due, from: string, to: string) {
  if (due === 'any') return true;
  const end = a.dueAt ? new Date(a.dueAt).getTime() : null;
  const now = Date.now();
  if (due === 'week') return end != null && end >= now && end <= now + 7 * DAY;
  if (due === 'later') return end == null || end > now + 7 * DAY;
  if (!from && !to) return true;
  return end != null && (!from || end >= dayOf(from)) && (!to || end < dayOf(to) + DAY);
}
const dateTime = (iso: string) => `${fmt.date(iso)}, ${fmt.time12(iso)}`;

/**
 * Its due date as LMS 10-5-2026 words it for a student, the time under it: Due today / Due tomorrow / Due 7 Sep 2026; the
 * plain date once handed in; "Was due …" while late work is still taken, Closed … once it isn't.
 */
function DueDate({ a }: { a: ActivityItem }) {
  if (!a.dueAt) return <span className="text-ink-4">—</span>;
  const now = Date.now();
  const due = new Date(a.dueAt).getTime();
  const days = Math.round((startOf(due) - startOf(now)) / DAY);
  const handedIn = !!a.mine;
  const past = due < now;
  const lateOk = past && a.allowLate && (!a.cutOffAt || new Date(a.cutOffAt).getTime() > now);
  const head = handedIn ? fmt.date(a.dueAt) : past ? `${lateOk ? 'Was due' : 'Closed'} ${fmt.date(a.dueAt)}` : days <= 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${fmt.date(a.dueAt)}`;
  const urgent = !handedIn && (lateOk || (!past && days <= 1));
  return (
    <span title={dateTime(a.dueAt)} className="flex flex-col whitespace-nowrap leading-tight">
      <span className={cx('text-13', urgent ? 'font-semibold text-warn-text' : !handedIn && past ? 'font-medium text-ink-3' : 'font-medium text-ink')}>{head}</span>
      <span className="num mt-0.5 text-12 text-ink-4">{fmt.time12(a.dueAt)}</span>
    </span>
  );
}

/**
 * A tab of work (Practice, Practical, assignments, assessments, mock tests) as a list, the way LMS 10-5-2026's course
 * content lists them.
 *   A student: search, Status, Level and Due filters, then # · ID · Name · Available from · Due date · Level · Status
 *   (with the mark as a %, once out) · Actions — as LMS shows a student their assignments and assessments; no Created.
 *   Staff: search, Type and Status filters, then # · ID · Name · Type (MCQ / Programming …) · Created · Status · Review
 *   (the review console) · Actions.
 * The filters are out in the open — no Filter menu. A student's marked, graded work offers View result (My grades).
 */
export function WorkTable({
  items,
  staff,
  courseId,
  noun,
  actions,
  onOpen,
}: {
  items: ActivityItem[];
  staff: boolean;
  courseId: string;
  noun: { one: string; many: string };
  actions: (a: ActivityItem) => ReactNode;
  /** Staff on the course page: its name opens it there, in the panel (LearningTree manage) — not on a page of its own. */
  onOpen?: (a: ActivityItem) => void;
}) {
  const [q, setQ] = useState('');
  const [type, setType] = useState<Content | ''>('');
  const [status, setStatus] = useState('');
  const [level, setLevel] = useState<Level | ''>('');
  const [due, setDue] = useState<Due>('any');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  // View result's way back: this page as it is — its item and tab (MyGradesFlow's Back goes here).
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = encodeURIComponent(search ? `${pathname}?${search}` : pathname);

  const types = useMemo(() => (Object.keys(CONTENT) as Content[]).filter((c) => items.some((a) => a.content === c)), [items]);
  const statuses = useMemo(() => [...new Set(items.map((a) => statusOf(a, staff)))], [items, staff]);
  const levels = useMemo(() => LEVELS.filter((l) => items.some((a) => a.level === l)), [items]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items.filter(
      (a) =>
        (!t || a.title.toLowerCase().includes(t) || (a.code ?? '').toLowerCase().includes(t)) &&
        (!type || a.content === type) &&
        (!status || statusOf(a, staff) === status) &&
        (!level || a.level === level) &&
        dueIn(a, due, from, to),
    );
  }, [items, q, type, status, level, due, from, to, staff]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages);
  const shown = rows.slice((at - 1) * PAGE, at * PAGE);
  const filtering = !!(q || type || status || level || due !== 'any');
  const clear = () => (setQ(''), setType(''), setStatus(''), setLevel(''), setDue('any'), setFrom(''), setTo(''), setPage(1));
  // Whatever changes what shows goes back to its first page.
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => (set(e.target.value), setPage(1));

  const th = 'h-9 px-3 text-left text-11 font-semibold uppercase tracking-[.05em] text-ink-4 whitespace-nowrap';
  const td = 'h-12 px-3 align-middle text-13 text-ink-2';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label={`Search ${noun.many}`} placeholder={`Search ${noun.many}`} value={q} onChange={(v) => (setQ(v), setPage(1))} className="h-9 min-w-[200px] flex-1 max-[640px]:basis-full" />
        {staff && (
          <Select aria-label="Type" value={type} onChange={pick((v) => setType(v as Content | ''))} className="w-[170px] shrink-0 max-[640px]:flex-1">
            <option value="">All types</option>
            {types.map((c) => (
              <option key={c} value={c}>
                {CONTENT[c].label}
              </option>
            ))}
          </Select>
        )}
        <Select aria-label="Status" value={status} onChange={pick(setStatus)} className="w-[160px] shrink-0 max-[640px]:flex-1">
          <option value="">All status</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        {!staff && levels.length > 0 && (
          <Select aria-label="Level" value={level} onChange={pick((v) => setLevel(v as Level | ''))} className="w-[150px] shrink-0 max-[640px]:flex-1">
            <option value="">Any level</option>
            {levels.map((l) => (
              <option key={l} value={l}>
                {LEVEL[l]}
              </option>
            ))}
          </Select>
        )}
        {!staff && (
          <Select aria-label="Due" value={due} onChange={pick((v) => setDue(v as Due))} className="w-[160px] shrink-0 max-[640px]:flex-1">
            {(Object.keys(DUE) as Due[]).map((k) => (
              <option key={k} value={k}>
                {DUE[k]}
              </option>
            ))}
          </Select>
        )}
        {!staff && due === 'range' && (
          <>
            <Input aria-label="Due from" type="date" value={from} max={to || undefined} onChange={pick(setFrom)} className="h-9! w-[150px]!" />
            <Input aria-label="Due to" type="date" value={to} min={from || undefined} onChange={pick(setTo)} className="h-9! w-[150px]!" />
          </>
        )}
        {filtering && (
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear
          </Button>
        )}
      </div>

      {/* Name has what the other columns leave, a long one cut short. A student's, narrow: Available from goes first,
          then ID, then Level, before it scrolls sideways. */}
      <div className="@container overflow-x-auto rounded-10 border border-card bg-white">
        <table className={cx('w-full border-collapse', staff ? 'min-w-[720px]' : 'min-w-[560px]')}>
          <thead className="border-b border-card bg-shell">
            {staff ? (
              <tr>
                <th className={cx(th, 'w-12 pl-4')}>#</th>
                <th className={cx(th, 'w-[14%]')}>ID</th>
                <th className={th}>Name</th>
                <th className={cx(th, 'w-[12%]')}>Type</th>
                <th className={cx(th, 'w-[12%]')}>Created</th>
                <th className={cx(th, 'w-[13%]')}>Status</th>
                <th className={cx(th, 'w-[11%] text-center')}>Review</th>
                <th className={cx(th, 'w-[13%] pr-4 text-right')}>Actions</th>
              </tr>
            ) : (
              <tr>
                <th className={cx(th, 'w-12 pl-4')}>#</th>
                <th className={cx(th, 'w-[8%] @max-[860px]:hidden')}>ID</th>
                <th className={th}>Name</th>
                <th className={cx(th, 'w-[15%] @max-[1000px]:hidden')}>Available from</th>
                <th className={cx(th, 'w-[13%]')}>Due date</th>
                <th className={cx(th, 'w-[9%] @max-[760px]:hidden')}>Level</th>
                <th className={cx(th, 'w-[13%]')}>Status</th>
                <th className={cx(th, 'w-[12%] pr-4 text-right')}>Actions</th>
              </tr>
            )}
          </thead>
          <tbody>
            {shown.map((a, i) => {
              const href = `/lms/courses/${courseId}/activities/${a.id}`;
              // A student's mark on a graded one, once marked and its results are out.
              const score = !staff && a.graded && a.mine?.score != null ? a.mine.score : null;
              const pct = score != null && a.total ? Math.round((score / a.total) * 100) : null;
              return (
                <tr key={a.id} className="border-b border-card last:border-b-0 hover:bg-shell">
                  <td className={cx(td, 'num pl-4 text-ink-4')}>{(at - 1) * PAGE + i + 1}</td>
                  <td className={cx(td, 'font-mono text-12 text-ink-3', !staff && '@max-[860px]:hidden')}>
                    <span className="block truncate" title={a.code ?? undefined}>
                      {a.code || '—'}
                    </span>
                  </td>
                  <td className={cx(td, 'max-w-0')}>
                    {staff && onOpen ? (
                      <span className="flex min-w-0 items-baseline gap-1">
                        <button type="button" onClick={() => onOpen(a)} className="block min-w-0 truncate text-left font-medium text-ink hover:underline" title={a.title}>
                          {a.title}
                        </button>
                        <SeqName n={a.seq} className="text-12" />
                      </span>
                    ) : (
                      <span className="flex min-w-0 items-baseline gap-1">
                        <Link href={href} className="block min-w-0 truncate font-medium text-ink hover:underline" title={a.title}>
                          {a.title}
                        </Link>
                        <SeqName n={a.seq} className="text-12" />
                      </span>
                    )}
                  </td>
                  {staff ? (
                    <>
                      <td className={td}>{CONTENT[a.content].label}</td>
                      <td className={cx(td, 'num whitespace-nowrap')}>{a.createdAt ? fmt.date(a.createdAt) : '—'}</td>
                      <td className={td}>
                        <ActivityStatusPill a={a} simple />
                      </td>
                      <td className={cx(td, 'text-center')}>
                        {a.handedIn ? (
                          <Link href={`/lms/courses/${courseId}/activities/${a.id}/review`} className="inline-flex h-7 items-center gap-1 rounded-7 border border-control px-2.5 text-12 font-medium text-ink hover:bg-shell">
                            Review{a.toMark ? <span className="num rounded-full bg-warn-wash px-1.5 text-11 text-warn-text">{a.toMark}</span> : null}
                          </Link>
                        ) : (
                          <span className="text-ink-4">—</span>
                        )}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className={cx(td, 'num whitespace-nowrap @max-[1000px]:hidden')}>{a.opensAt ? dateTime(a.opensAt) : '—'}</td>
                      <td className={td}>
                        <DueDate a={a} />
                      </td>
                      <td className={cx(td, '@max-[760px]:hidden')}>
                        {a.level ? <span className="whitespace-nowrap rounded-full border border-card px-2 py-0.5 text-12 font-medium text-ink-2">{LEVEL[a.level]}</span> : <span className="text-ink-4">—</span>}
                      </td>
                      <td className={td}>
                        <span className="flex items-center gap-1.5 whitespace-nowrap" title={score != null ? `${Math.round(score * 100) / 100} / ${a.total}` : undefined}>
                          <StudentStatePill a={a} mine={a.mine} answering={a.answering} />
                          {pct != null && <span className="num text-12 font-medium text-ink-2">· {pct}%</span>}
                        </span>
                      </td>
                    </>
                  )}
                  <td className={cx(td, 'pr-4')}>
                    <div className="flex items-center justify-end gap-1">
                      {/* Marked and graded: its result — every question's marks, tests and feedback (My grades). */}
                      {score != null ? (
                        <Link href={`/lms/my/${courseId}/grades?exercise=${a.id}&from=${here}`} className="inline-flex h-8 items-center rounded-7 border border-control bg-white px-3 text-13 font-medium text-ink hover:bg-shell">
                          View result
                        </Link>
                      ) : (
                        actions(a)
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={8} className="h-24 text-center text-13 text-ink-3">
                  <span className="inline-flex flex-col items-center gap-2">
                    No matching {noun.many}
                    {filtering && (
                      <Button size="sm" onClick={clear}>
                        Clear filters
                      </Button>
                    )}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {pages > 1 && <Pager page={at} pageCount={pages} total={rows.length} shown={shown.length} from={(at - 1) * PAGE + 1} onPage={setPage} />}
      </div>
    </div>
  );
}
