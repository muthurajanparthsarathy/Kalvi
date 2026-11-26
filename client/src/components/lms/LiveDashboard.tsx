'use client';

/**
 * An exercise's students, live — LMS 10-5-2026's Live dashboard (liveDashboard/SessionDetail), in Kalvi's look.
 *  - In numbers: Total students, Started, Not started, Completed (counted over the section picked; a click filters to it).
 *  - Students: sections (when there are several), search by name, email or roll no., a status, Print / Export.
 *  - A row: #, Roll no., the student (and what the exercise's security rules saw), Section, Status (Started: on it now or
 *    away, from its last save), Answered (of all its questions), Time (left, while started; taken, once handed in), and —
 *    graded — Marks (Pending until marked), Percentage and Grade (the exercise's bands; LMS's Poor · Average · Good ·
 *    Excellent when it has none). Review opens the marking console on them (a click on a handed-in row too); ⋯ has
 *    Detailed view (the hand-in, question by question) and Send message (to their inbox).
 * Read from the server (work.ts submissionsOf) every few seconds while anyone is answering, every 20 seconds otherwise.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { Button, Dialog, EmptyState, ErrorState, Field, MenuItem, Notice, Popover, SearchInput, Select, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useHandIns } from '@/lib/exam';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Grading, Proctor, SubmissionStatus } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { ProctorLine } from './Answers';
import { SubmissionDrawer } from './Marking';
import { printable } from './printable';

type Live = 'NOT_STARTED' | 'STARTED' | 'COMPLETED';
export type LiveRow = {
  user: { id: string; name: string; email: string | null; rollNumber: string | null; department: string | null; section: string | null };
  status: Live;
  submission: { id: string; attempt: number; tries: number; status: SubmissionStatus; late: boolean; autoScore: number | null; score: number | null; startedAt: string; submittedAt: string; answered: number; proctor: Proctor | null } | null;
  answering: { id: string; attempt: number; startedAt: string; savedAt: string; active: boolean; endsAt: string | null; answered: number; tabSwitches: number; copyBlocked: number; fullscreenExits: number } | null;
};
type LiveData = {
  now: string;
  activity: { id: string; title: string; code: string | null; kind: string; status: string; dueAt: string | null; opensAt: string | null; timeLimit: number | null; questions: number; total: number; courseId: string; graded: boolean; anonymous: boolean; grading: Grading };
  can: { grade: boolean; exportMarks: boolean };
  items: LiveRow[];
};

const STATUS: Record<Live, { label: string; tone: string; dot: string }> = {
  STARTED: { label: 'Started', tone: 'bg-ask-wash text-ask', dot: 'bg-ask' },
  NOT_STARTED: { label: 'Not started', tone: 'bg-[#F1F1EE] text-ink-3', dot: 'bg-[#A3A6AC]' },
  COMPLETED: { label: 'Completed', tone: 'bg-[#E7F3E4] text-[#1F6B2E]', dot: 'bg-ok' },
};
const ORDER: Live[] = ['STARTED', 'NOT_STARTED', 'COMPLETED'];
/** LMS 10-5-2026's bands, when the exercise has none of its own. */
const DEFAULT_BANDS = [
  { label: 'Poor', from: 0, to: 40 },
  { label: 'Average', from: 40, to: 60 },
  { label: 'Good', from: 60, to: 80 },
  { label: 'Excellent', from: 80, to: 100 },
];
/** A band's colour by where it sits, worst to best. */
const bandTone = (i: number, n: number) => {
  const at = n > 1 ? i / (n - 1) : 1;
  return at < 0.25 ? 'bg-[#FDECEA] text-[#B42318]' : at < 0.6 ? 'bg-[#FDF1DC] text-[#94590A]' : at < 0.85 ? 'bg-ask-wash text-ask' : 'bg-[#E7F3E4] text-[#1F6B2E]';
};
const PAGE_SIZES = [10, 20, 25, 50];

/** "1h 05m", "12m 30s", "40s". */
function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}
/** "just now", "4 min ago", "2 h ago". */
function ago(ms: number) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}

type SortKey = 'name' | 'status' | 'answered' | 'marks' | 'pct' | 'grade';

export function LiveDashboard({ activityId }: { activityId: string }) {
  const q = useQuery({
    queryKey: ['lms', 'roster', activityId],
    queryFn: () => api.get<LiveData>(`/lms/activities/${activityId}/submissions`),
    // Live: every few seconds while anyone is answering, else every 20 seconds (a student may start any time).
    refetchInterval: (query) => (query.state.data?.items.some((r) => r.status === 'STARTED') ? 5_000 : 20_000),
  });
  // Handed in in another window of this browser: at once.
  useHandIns();
  const college = useMe().data?.college ?? null;
  const toast = useToast();

  // The server's clock (time left is the server's), and a tick to keep "left" and "ago" moving between reads.
  const skew = q.data ? Date.parse(q.data.now) - q.dataUpdatedAt : 0;
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTick(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  const now = Math.max(tick, q.dataUpdatedAt) + skew;

  const [section, setSection] = useState<string>('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Live | ''>('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<LiveRow | null>(null);
  const [printing, setPrinting] = useState(false);

  const d = q.data;
  const a = d?.activity;
  const rows = d?.items ?? [];
  const sections = useMemo(() => [...new Set(rows.map((r) => r.user.section).filter((x): x is string => !!x))].sort((x, y) => x.localeCompare(y)), [rows]);
  const bands = a ? (a.grading.bands.length ? a.grading.bands : DEFAULT_BANDS) : DEFAULT_BANDS;

  /** Marks, percentage and grade — once marked. */
  const scored = (r: LiveRow) => {
    const s = r.submission;
    if (!a || !s || s.score === null || r.status !== 'COMPLETED') return null;
    const pct = a.total ? (s.score / a.total) * 100 : 0;
    const i = bands.findIndex((b, k) => pct >= b.from && (pct < b.to || (k === bands.length - 1 && pct <= b.to)));
    return { score: s.score, pct, band: i >= 0 ? bands[i]!.label : null, bandAt: i };
  };
  const answeredOf = (r: LiveRow) => (r.status === 'STARTED' ? (r.answering?.answered ?? 0) : r.status === 'COMPLETED' ? (r.submission?.answered ?? 0) : null);

  // The section picked narrows everything; the numbers count it whole, the table the search and status too.
  const inSection = rows.filter((r) => !section || r.user.section === section);
  const count = (s: Live) => inSection.filter((r) => r.status === s).length;
  const t = search.trim().toLowerCase();
  const shown = inSection.filter((r) => (!status || r.status === status) && (!t || [r.user.name, r.user.email ?? '', r.user.rollNumber ?? ''].some((x) => x.toLowerCase().includes(t))));
  const sorted = useMemo(() => {
    if (!sort) return shown;
    const val = (r: LiveRow): number | string | null => {
      const m = scored(r);
      switch (sort.key) {
        case 'name':
          return r.user.name.toLowerCase();
        case 'status':
          return ORDER.indexOf(r.status);
        case 'answered':
          return answeredOf(r);
        case 'marks':
          return m?.score ?? null;
        case 'pct':
          return m?.pct ?? null;
        case 'grade':
          return m ? m.bandAt * 1000 + m.pct : null;
      }
    };
    // Nothing to compare (not marked, not started): always at the foot, whichever way.
    return [...shown].sort((x, y) => {
      const vx = val(x);
      const vy = val(y);
      if (vx === null || vy === null) return vx === null ? (vy === null ? 0 : 1) : -1;
      return (vx < vy ? -1 : vx > vy ? 1 : 0) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  useEffect(() => setPage(1), [section, search, status, sort, size, rows.length]);
  const onPage = sorted.slice((Math.min(page, pages) - 1) * size, Math.min(page, pages) * size);

  const message$ = useMutation({
    mutationFn: (v: { userId: string; text: string }) => api.post<{ ok: true }>(`/lms/activities/${activityId}/students/${v.userId}/message`, { text: v.text }),
    onSuccess: () => {
      toast({ message: `Message sent to ${message?.user.name ?? 'the student'}`, tone: 'success' });
      setMessage(null);
    },
  });

  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => void q.refetch()} />;
  if (!d || !a) return <SkeletonLines rows={8} />;

  const reviewHref = (r: LiveRow) => `/lms/courses/${a.courseId}/activities/${a.id}/review?student=${encodeURIComponent(r.user.id)}`;
  const review = (r: LiveRow) => window.open(reviewHref(r), '_blank', 'noopener');
  const toMark = inSection.filter((r) => r.status === 'COMPLETED' && r.submission?.status === 'SUBMITTED').length;
  const graded = a.graded;
  const showSection = sections.length > 0;
  const sortBy = (key: SortKey) => setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));

  const tiles: Array<{ label: string; n: number; on: boolean; pick: () => void }> = [
    { label: 'Total students', n: inSection.length, on: status === '', pick: () => setStatus('') },
    ...ORDER.map((s) => ({ label: STATUS[s].label, n: count(s), on: status === s, pick: () => setStatus(status === s ? '' : s) })),
  ];

  // Print / Export: the table as it's filtered, every page of it, on the college's report preview.
  const print = printable({
    id: 'lms-live-dashboard',
    title: `${a.code ? `${a.code} — ` : ''}${a.title}`,
    columns: [
      { key: 'roll', label: 'Roll no.' },
      { key: 'name', label: 'Student' },
      ...(a.anonymous ? [] : [{ key: 'email', label: 'Email' }]),
      ...(showSection ? [{ key: 'section', label: 'Section' }] : []),
      { key: 'status', label: 'Status' },
      { key: 'answered', label: 'Answered', num: true },
      { key: 'time', label: 'Time' },
      ...(graded ? [{ key: 'marks', label: 'Marks', num: true }, { key: 'pct', label: '%', num: true }, { key: 'grade', label: 'Grade' }] : []),
    ],
    rows: sorted.map((r) => {
      const m = scored(r);
      return {
        roll: r.user.rollNumber ?? '',
        name: r.user.name,
        email: r.user.email ?? '',
        section: r.user.section ?? '',
        status: STATUS[r.status].label,
        answered: answeredOf(r) === null ? '' : `${answeredOf(r)} / ${a.questions}`,
        time: timeText(r, now),
        marks: m ? `${Math.round(m.score * 10) / 10} / ${a.total}` : r.status === 'COMPLETED' && graded ? 'Pending' : '',
        pct: m ? `${Math.round(m.pct)}%` : '',
        grade: m?.band ?? '',
      };
    }),
    filters: [section && `Section ${section}`, status && STATUS[status].label, t && `“${search.trim()}”`].filter(Boolean).join(' · '),
    counts: fmt.plural(sorted.length, 'student'),
    summary: [
      ['Total students', inSection.length],
      ['Started', count('STARTED')],
      ['Not started', count('NOT_STARTED')],
      ['Completed', count('COMPLETED')],
    ],
    filename: `${a.code ?? 'exercise'}-students`,
    rowNoun: ['student', 'students'],
    empty: 'No students match',
    nameKey: 'name',
    college,
  });

  return (
    <div className="flex flex-col gap-4">
      {/* In numbers — label and number; a click filters the table to it. */}
      <section aria-label="In numbers" className="grid grid-cols-4 gap-px overflow-hidden rounded-12 border border-card bg-[#EEEDE8] max-[700px]:grid-cols-2">
        {tiles.map((x) => (
          <button
            key={x.label}
            type="button"
            aria-pressed={x.on}
            onClick={x.pick}
            className={cx('flex flex-col gap-0.5 px-4 py-3 text-left transition-colors', x.on ? 'bg-accent-wash shadow-[inset_0_-2px_0_var(--color-accent)]' : 'bg-white hover:bg-subtle')}
          >
            <span className={cx('num text-[22px] font-semibold leading-7', x.on ? 'text-accent-ink' : 'text-ink')}>{x.n}</span>
            <span className={cx('text-12', x.on ? 'font-medium text-accent-ink' : 'text-ink-3')}>{x.label}</span>
          </button>
        ))}
      </section>

      {graded && toMark > 0 && (
        <Notice tone="warn">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {fmt.plural(toMark, 'hand-in')} {toMark === 1 ? 'needs' : 'need'} marking.
            <a href={`/lms/courses/${a.courseId}/activities/${a.id}/review`} target="_blank" rel="noopener" className="font-medium underline">
              Mark them
            </a>
          </span>
        </Notice>
      )}

      {/* Students: sections, search, status, Print / Export. */}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-15 font-semibold text-ink">
          Students
          <span className="num rounded-full bg-shell px-2 py-0.5 text-12 font-medium text-ink-2">{inSection.length}</span>
          {rows.some((r) => r.status === 'STARTED') && <span title="Live — updates every few seconds" className="h-2 w-2 animate-pulse rounded-full bg-ok" />}
        </h3>
        {sections.length > 1 && (
          <div role="tablist" aria-label="Section" className="flex flex-wrap gap-1">
            {['', ...sections].map((s) => (
              <button key={s || 'all'} type="button" role="tab" aria-selected={section === s} onClick={() => setSection(s)} className={cx('h-8 rounded-8 border px-3 text-13 font-medium', section === s ? 'border-ink bg-ink text-white' : 'border-control bg-white text-ink-2 hover:bg-shell')}>
                {s ? `Section ${s}` : 'All sections'}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SearchInput label="Search students" placeholder="Search name, email or roll no." value={search} onChange={setSearch} className="h-9 w-[260px] max-[600px]:w-full" />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Live | '')} className="h-9 w-[150px]">
            <option value="">All statuses</option>
            {ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS[s].label}
              </option>
            ))}
          </Select>
          <Button size="sm" icon="file" disabled={!sorted.length} onClick={() => setPrinting(true)}>
            Print / Export
          </Button>
        </div>
      </div>

      {!rows.length ? (
        <EmptyState compact title="No students in this course">
          Enrol students in the course’s People tab.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-12 border border-card bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-13">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-12 font-medium text-ink-3">
                  <th className="w-10 px-3 py-2.5 font-medium">#</th>
                  <th className="px-3 py-2.5 font-medium">Roll no.</th>
                  <Sortable label="Student" k="name" sort={sort} onSort={sortBy} />
                  {showSection && <th className="px-3 py-2.5 font-medium">Section</th>}
                  <Sortable label="Status" k="status" sort={sort} onSort={sortBy} />
                  <Sortable label="Answered" k="answered" sort={sort} onSort={sortBy} />
                  <th className="px-3 py-2.5 font-medium">Time</th>
                  {graded && <Sortable label="Marks" k="marks" sort={sort} onSort={sortBy} />}
                  {graded && <Sortable label="Percentage" k="pct" sort={sort} onSort={sortBy} className="max-[900px]:hidden" />}
                  {graded && <Sortable label="Grade" k="grade" sort={sort} onSort={sortBy} className="max-[900px]:hidden" />}
                  <th className="w-[120px] px-3 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {!onPage.length ? (
                  <tr>
                    <td colSpan={12} className="px-3 py-8 text-center text-13 text-ink-3">
                      No students match this search or filter.
                    </td>
                  </tr>
                ) : (
                  onPage.map((r, i) => {
                    const m = scored(r);
                    const n = answeredOf(r);
                    const seen: Proctor | null = r.status === 'STARTED' && r.answering ? { tabSwitches: r.answering.tabSwitches, copyBlocked: r.answering.copyBlocked, fullscreenExits: r.answering.fullscreenExits, forced: null } : r.status === 'COMPLETED' ? (r.submission?.proctor ?? null) : null;
                    const done = r.status === 'COMPLETED' && !!r.submission;
                    return (
                      <tr key={r.user.id} onClick={done ? () => review(r) : undefined} title={done ? 'Open their hand-in to review it (a new tab)' : undefined} className={cx('border-b border-line-soft last:border-0', done && 'cursor-pointer hover:bg-subtle')}>
                        <td className="num px-3 py-2.5 text-ink-4">{(Math.min(page, pages) - 1) * size + i + 1}</td>
                        <td className="num px-3 py-2.5 text-ink-2">{r.user.rollNumber ?? '—'}</td>
                        <td className="px-3 py-2.5">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-row text-12 font-semibold text-accent-ink">
                              {initials(r.user.name)}
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate font-semibold text-ink">{r.user.name}</span>
                              <span className="truncate text-12 text-ink-3">{r.user.email ?? (r.user.department ?? '—')}</span>
                              {seen && (seen.tabSwitches || seen.copyBlocked || seen.fullscreenExits || seen.forced) ? <ProctorLine p={seen} /> : null}
                            </span>
                          </span>
                        </td>
                        {showSection && <td className="px-3 py-2.5 text-ink-2">{r.user.section ?? '—'}</td>}
                        <td className="px-3 py-2.5">
                          <span className="flex flex-col items-start gap-1">
                            <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-12 font-medium', STATUS[r.status].tone)}>
                              {r.status === 'COMPLETED' ? <Icon name="check" size={11} strokeWidth={3} /> : <span className={cx('h-1.5 w-1.5 rounded-full', STATUS[r.status].dot)} />}
                              {STATUS[r.status].label}
                            </span>
                            {r.status === 'STARTED' && r.answering && (
                              <span className={cx('inline-flex items-center gap-1 text-115', r.answering.active ? 'text-ok' : 'text-ink-4')} title={`Last saved ${fmt.dayTime(r.answering.savedAt)}`}>
                                {r.answering.active && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" />}
                                {r.answering.active ? 'On it now' : `Away · ${ago(now - Date.parse(r.answering.savedAt))}`}
                              </span>
                            )}
                            {r.status === 'COMPLETED' && r.submission && (r.submission.late || r.submission.tries > 1 || r.submission.status === 'RETURNED') && (
                              <span className="text-115 text-ink-4">{[r.submission.status === 'RETURNED' ? 'Sent back' : null, r.submission.late ? 'Late' : null, r.submission.tries > 1 ? `${r.submission.tries} tries` : null].filter(Boolean).join(' · ')}</span>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {n === null ? (
                            <span className="text-ink-4">—</span>
                          ) : (
                            <span className="flex w-[96px] flex-col gap-1">
                              <span className="num text-12 text-ink-2">
                                {n} / {a.questions}
                              </span>
                              <span className="h-1.5 overflow-hidden rounded-full bg-shell">
                                <span className={cx('block h-full rounded-full', r.status === 'COMPLETED' ? 'bg-ok' : 'bg-ask')} style={{ width: `${a.questions ? Math.round((n / a.questions) * 100) : 0}%` }} />
                              </span>
                            </span>
                          )}
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2.5 text-12 text-ink-2">{timeText(r, now) || <span className="text-ink-4">—</span>}</td>
                        {graded && (
                          <td className="num whitespace-nowrap px-3 py-2.5">
                            {m ? (
                              <span className="font-medium text-ink">
                                {Math.round(m.score * 10) / 10}
                                {a.total ? <span className="text-ink-4"> / {a.total}</span> : null}
                              </span>
                            ) : r.status === 'COMPLETED' ? (
                              <span className="rounded-full bg-[#FDF1DC] px-2 py-0.5 text-12 font-medium text-[#94590A]">Pending</span>
                            ) : (
                              <span className="text-ink-4">—</span>
                            )}
                          </td>
                        )}
                        {graded && <td className="num px-3 py-2.5 text-ink-2 max-[900px]:hidden">{m ? `${Math.round(m.pct)}%` : <span className="text-ink-4">—</span>}</td>}
                        {graded && (
                          <td className="px-3 py-2.5 max-[900px]:hidden">
                            {m?.band ? <span className={cx('rounded-full px-2 py-0.5 text-12 font-medium', bandTone(m.bandAt, bands.length))}>{m.band}</span> : <span className="text-ink-4">—</span>}
                          </td>
                        )}
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <span className="flex items-center justify-end gap-1">
                            {done && (
                              <Button size="sm" icon="external" onClick={() => review(r)}>
                                Review
                              </Button>
                            )}
                            <RowMenu label={`More for ${r.user.name}`}>
                              {(close) => (
                                <>
                                  {done && (
                                    <MenuItem icon="eye" onClick={() => (close(), setOpen(r.submission!.id))}>
                                      Detailed view
                                    </MenuItem>
                                  )}
                                  <MenuItem icon="mail" onClick={() => (close(), message$.reset(), setMessage(r))}>
                                    Send message
                                  </MenuItem>
                                </>
                              )}
                            </RowMenu>
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {/* Foot: how many, and the pages. */}
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-3 py-2.5 text-12 text-ink-3">
            <span className="num">{fmt.plural(sorted.length, 'student')}</span>
            {sorted.length > PAGE_SIZES[0]! && (
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <Pager page={Math.min(page, pages)} pages={pages} onPage={setPage} />
                <Select aria-label="Rows a page" value={String(size)} onChange={(e) => setSize(Number(e.target.value))} className="h-8 w-[92px]">
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n} / page
                    </option>
                  ))}
                </Select>
              </span>
            )}
          </div>
        </div>
      )}

      {open && <SubmissionDrawer id={open} onClose={() => setOpen(null)} />}
      {message && <MessageDialog row={message} busy={message$.isPending} error={message$.error ? (message$.error as Error).message : null} onSend={(text) => message$.mutate({ userId: message.user.id, text })} onClose={() => setMessage(null)} />}
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
    </div>
  );
}

/** Time: left, while they're answering (when it has a time limit or an end); taken, once handed in. */
function timeText(r: LiveRow, now: number) {
  if (r.status === 'STARTED' && r.answering?.endsAt) {
    const left = Date.parse(r.answering.endsAt) - now;
    return left <= 0 ? 'Time up' : `${span(left)} left`;
  }
  if (r.status === 'COMPLETED' && r.submission) return span(Date.parse(r.submission.submittedAt) - Date.parse(r.submission.startedAt));
  return '';
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

function Sortable({ label, k, sort, onSort, className }: { label: string; k: SortKey; sort: { key: SortKey; dir: 1 | -1 } | null; onSort: (k: SortKey) => void; className?: string }) {
  const on = sort?.key === k;
  return (
    <th aria-sort={on ? (sort!.dir === 1 ? 'ascending' : 'descending') : 'none'} className={cx('px-3 py-2.5 font-medium', className)}>
      <button type="button" onClick={() => onSort(k)} className={cx('inline-flex items-center gap-1 hover:text-ink', on && 'text-ink')}>
        {label}
        <Icon name={on ? (sort!.dir === 1 ? 'chevUp' : 'chevDown') : 'chevUpDown'} size={12} className={on ? 'text-ink' : 'text-ink-4'} />
      </button>
    </th>
  );
}

function RowMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  return (
    <Popover
      role="menu"
      label={label}
      align="right"
      width={200}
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

/** Pages: Previous, the numbers round this one (first and last always), Next. */
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const nums = [...new Set([1, pages, ...Array.from({ length: 5 }, (_, i) => page - 2 + i)])].filter((n) => n >= 1 && n <= pages).sort((x, y) => x - y);
  const btn = 'num flex h-8 min-w-8 items-center justify-center rounded-7 border px-2 text-12 font-medium disabled:opacity-40';
  return (
    <span className="flex items-center gap-1">
      <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className={cx(btn, 'border-card text-ink-2 hover:bg-shell')}>
        <Icon name="chevLeft" size={13} />
      </button>
      {nums.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - nums[i - 1]! > 1 && <span className="px-0.5 text-ink-4">…</span>}
          <button type="button" aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)} className={cx(btn, n === page ? 'border-ink bg-ink text-white' : 'border-card text-ink-2 hover:bg-shell')}>
            {n}
          </button>
        </span>
      ))}
      <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} className={cx(btn, 'border-card text-ink-2 hover:bg-shell')}>
        <Icon name="chevRight" size={13} />
      </button>
    </span>
  );
}

/** Send message: to the student's inbox (and a live notice where they're signed in). */
function MessageDialog({ row, busy, error, onSend, onClose }: { row: LiveRow; busy: boolean; error: string | null; onSend: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title="Send message"
      confirmDiscard={!!text.trim()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="mail" loading={busy} disabled={!text.trim()} onClick={() => onSend(text.trim())}>
            Send message
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-13 text-ink-2">
          To <b className="font-semibold text-ink">{row.user.name}</b>
          {row.user.email ? <span className="text-ink-3"> · {row.user.email}</span> : null}
        </p>
        <Field label="Message" error={error ?? undefined}>
          {(id, describedBy, invalid) => <Textarea id={id} aria-describedby={describedBy} invalid={invalid} value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={5} placeholder="Type your message…" autoFocus />}
        </Field>
        <span className="num self-end text-115 text-ink-4">{text.length} / 1000</span>
      </div>
    </Dialog>
  );
}
