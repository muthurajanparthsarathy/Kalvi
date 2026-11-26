'use client';

/**
 * A course's attendance. Staff get the day sheet — pick a day (today first), see whether it's a class day and what the
 * program calendar has on it, mark each active student Present, Absent or Half day (and which half) with a reason, mark
 * the rest present in one go, then save — and the report: every student against every class day in a range, with their
 * totals and share of days present, a filter for those below 75 % — printed through the college’s own report preview
 * (Print / PDF: fields, layout, watermark) or taken as CSV. Students see their own days.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, EmptyState, ErrorState, Input, Menu, MenuItem, MenuLabel, MultiSelect, Notice, SearchInput, Segmented, Select, SkeletonLines, Textarea, useConfirm, useToast } from '@/components/ui';
import { RowsSwitch } from './ReportHead';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { ENROL_STATUS, type CourseDetail, type EnrolStatus } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportGroup, ReportSpec } from '@/components/reports/model';
import { Labelled } from './StudentReport';
import { Stat } from './Bits';
import { printable } from './printable';

type Mark = 'P' | 'A' | 'H';
type Half = 'FIRST' | 'SECOND';
type Win = { from: string | null; to: string | null; today: string };
/** `department`: their branch (CSE …); `batch`: "2025–2029". */
type Who = { id: string; name: string; number: string | null; section: string | null; department: string | null; batch?: string | null; status: EnrolStatus | null };
type DaySheet = {
  date: string;
  window: Win;
  day: { working: boolean; holiday: string | null; cancelled: string | null; classDay: boolean };
  plan: Array<{ start: string; end: string; session: string; path: string; title: string; element: string }>;
  canMark: boolean;
  locked: string | null;
  students: Array<Who & { mark: { status: Mark; half: Half | null; reason: string | null; by: string | null; at: string } | null }>;
};
type Cell = { s: Mark; h?: Half | null; r?: string | null };
type Totals = { present: number; absent: number; half: number; marked: number; pct: number | null };
type Report = { from: string; to: string; window: Win; shortOf: number; days: Array<{ date: string; classDay: boolean; holiday: string | null; cancelled: string | null; marked: number }>; students: Array<Who & Totals & { marks: Record<string, Cell> }> };
type Mine = Totals & { window: Win; shortOf: number; items: Array<{ date: string; status: Mark; half: Half | null; reason: string | null }> };

const MARK: Record<Mark, { label: string; short: string; tone: string }> = {
  P: { label: 'Present', short: 'P', tone: 'bg-accent-row text-accent-ink' },
  A: { label: 'Absent', short: 'A', tone: 'bg-danger-wash text-danger' },
  H: { label: 'Half day', short: 'H', tone: 'bg-warn-wash text-warn-text' },
};
const HALF: Record<Half, string> = { FIRST: 'First half', SECOND: 'Second half' };
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const at = (d: string) => new Date(`${d}T12:00:00Z`);
const shift = (d: string, n: number) => new Date(at(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const longDay = (d: string) => `${new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(at(d))}, ${fmt.date(at(d))}`;
const pctLabel = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);

function download(name: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

/** `views`: the staff views this page shows (Enrollment: the day sheet; Reports: the report). */
export function AttendanceTab({ detail, views = ['day', 'report'] }: { detail: CourseDetail; views?: Array<'day' | 'report'> }) {
  const [view, setView] = useState<'day' | 'report'>(views[0]!);
  if (!detail.can.seeAttendance) return <MyAttendance courseId={detail.course.id} />;
  return (
    <div className="flex flex-col gap-4">
      {views.length > 1 && (
        <Segmented<'day' | 'report'>
          label="Attendance view"
          size="sm"
          value={view}
          onChange={setView}
          options={views.map((v) => ({ value: v, label: v === 'day' ? 'Day sheet' : 'Report' }))}
        />
      )}
      {view === 'day' ? <DaySheetView course={detail.course} /> : <ReportView course={detail.course} />}
    </div>
  );
}

type Draft = { status: Mark | null; half: Half | null; reason: string };
const NO_DRAFT: Draft = { status: null, half: null, reason: '' };
/** LMS 10-5-2026's words on the marking sheet. */
const STATUS_WORD: Record<Mark, string> = { P: 'Present', A: 'Absent', H: 'Half-day' };
const HALF_SHORT: Record<Half, string> = { FIRST: '1st half', SECOND: '2nd half' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Mark attendance, as LMS 10-5-2026's sheet: one day at a time (Previous day · the date · Next day · Today), five tiles
 * (Total students · Present · Absent · Half-day · Not marked), a row per student with Present / Absent / Half-day — each
 * column's All marks everyone — and the Remark. Nothing is saved until Save changes; every Absent and Half-day mark
 * then needs a reason (and Half-day its half) in the Reasons required window. Reset day clears the day; Download and
 * Remarks print or export the day (the remarks: its Absent and Half-day students with their reasons).
 */
function DaySheetView({ course }: { course: CourseDetail['course'] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const me = useMe();
  const [date, setDate] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [asking, setAsking] = useState(false);
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  const q = useQuery({ queryKey: ['lms', 'attendance', course.id, 'day', date ?? 'today'], queryFn: () => api.get<DaySheet>(`/lms/courses/${course.id}/attendance/day`, { date }) });
  const d = q.data;
  const fromServer = useMemo(() => new Map((d?.students ?? []).map((s) => [s.id, { status: s.mark?.status ?? null, half: s.mark?.half ?? null, reason: s.mark?.reason ?? '' } satisfies Draft])), [d]);
  const [draft, setDraft] = useState<Map<string, Draft>>(new Map());
  useEffect(() => setDraft(new Map(fromServer)), [fromServer]);
  const changed = (d?.students ?? []).filter((s) => {
    const a = draft.get(s.id) ?? NO_DRAFT;
    const b = fromServer.get(s.id) ?? NO_DRAFT;
    return a.status !== b.status || (a.status === 'H' && a.half !== b.half) || (a.status !== 'P' && !!a.status && a.reason.trim() !== b.reason);
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['lms', 'attendance', course.id] });
  const save = useMutation({
    mutationFn: (ids: string[]) =>
      api.put<{ saved: number; cleared: number }>(`/lms/courses/${course.id}/attendance/day`, {
        date: d!.date,
        marks: ids.map((id) => {
          const x = draft.get(id) ?? NO_DRAFT;
          return { userId: id, status: x.status, half: x.status === 'H' ? x.half : null, reason: x.status && x.status !== 'P' ? x.reason.trim() || null : null };
        }),
      }),
    onSuccess: (r) => {
      setAsking(false);
      toast({ message: `Saved ${plural(r.saved + r.cleared, 'change')}` });
      refresh();
    },
    onError: (e) => toast({ message: (e as Error).message || 'Failed to save attendance', tone: 'error' }),
  });
  const reset = useMutation({
    mutationFn: (ids: string[]) => api.put<{ saved: number; cleared: number }>(`/lms/courses/${course.id}/attendance/day`, { date: d!.date, marks: ids.map((id) => ({ userId: id, status: null })) }),
    onSuccess: (r) => (toast({ message: `Reset — ${plural(r.cleared, 'record')} removed for this day` }), refresh()),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });

  if (q.isError) return <ErrorState title="Couldn’t load the day" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonLines rows={8} />;
  const go = async (to: string) => {
    if (changed.length && !(await confirm({ title: 'Discard unsaved marks?', body: `${plural(changed.length, 'unsaved change')} on ${fmt.date(at(d.date))} will be lost.`, action: 'Discard' }))) return;
    setDate(to);
  };
  const last = d.window.to && d.window.to < d.window.today ? d.window.to : d.window.today;
  const edit = d.canMark;
  const draftOf = (id: string) => draft.get(id) ?? NO_DRAFT;
  // A new mark starts without a reason (and a Half-day without its half): Save asks for them.
  const mark = (id: string, m: Mark) => setDraft((all) => new Map(all).set(id, draftOf(id).status === m ? NO_DRAFT : { status: m, half: null, reason: '' }));
  const allAre = (m: Mark) => d.students.length > 0 && d.students.every((s) => draftOf(s.id).status === m);
  // All: the whole list (not just a search), as LMS does — or clears it when everyone already is.
  const markAll = (m: Mark) => setDraft(new Map(d.students.map((s) => [s.id, allAre(m) ? NO_DRAFT : { status: m, half: null, reason: '' }])));
  const t = search.trim().toLowerCase();
  const shown = d.students.filter((s) => !t || s.name.toLowerCase().includes(t) || (s.number ?? '').toLowerCase().includes(t));
  const count = (m: Mark | null) => d.students.filter((s) => draftOf(s.id).status === m).length;
  // The changed Absent and Half-day marks: Save asks their reasons first.
  const needReason = changed.filter((s) => {
    const st = draftOf(s.id).status;
    return st === 'A' || st === 'H';
  });
  const valid = (id: string) => {
    const x = draftOf(id);
    return !!x.reason.trim() && (x.status !== 'H' || !!x.half);
  };
  const onSave = () => (needReason.length ? setAsking(true) : save.mutate(changed.map((s) => s.id)));
  const saved = d.students.filter((s) => s.mark);

  // ── Download & Remarks (the day as saved) ──
  const college = me.data?.college ?? null;
  const dayWords = longDay(d.date);
  const printDay = () =>
    setPrint(
      printable({
        id: 'lms-attendance-day',
        fieldsVersion: 1,
        title: `${course.code} — attendance · ${fmt.date(at(d.date))}`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'number', label: 'Roll No.' },
          { key: 'name', label: 'Name of the Student' },
          { key: 'department', label: 'Department' },
          { key: 'section', label: 'Section' },
          { key: 'batch', label: 'Batch' },
          { key: 'status', label: 'Status' },
          { key: 'half', label: 'Half Period' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: d.students.map((s, i) => ({ sno: i + 1, number: s.number, name: s.name, department: s.department, section: s.section, batch: s.batch ?? null, status: s.mark ? STATUS_WORD[s.mark.status] : 'Not marked', half: s.mark?.half ? HALF_SHORT[s.mark.half] : null, reason: s.mark?.reason ?? null })),
        filters: dayWords,
        counts: plural(d.students.length, 'student'),
        summary: [
          ['Present', saved.filter((s) => s.mark!.status === 'P').length],
          ['Absent', saved.filter((s) => s.mark!.status === 'A').length],
          ['Half-day', saved.filter((s) => s.mark!.status === 'H').length],
          ['Not marked', d.students.length - saved.length],
        ],
        filename: `${course.code}-attendance-${d.date}`,
        rowNoun: ['student', 'students'],
        empty: 'No students.',
        nameKey: 'name',
        college,
        meta: `${course.code} · ${course.title}`,
        orientation: 'landscape',
      }),
    );
  const remarks = saved.filter((s) => s.mark!.status !== 'P').sort((a, b) => a.name.localeCompare(b.name));
  const weekday = WEEKDAY[at(d.date).getUTCDay()]!;
  const printRemarks = () =>
    setPrint(
      printable({
        id: 'lms-attendance-remarks',
        fieldsVersion: 1,
        title: `${course.code} — remarks · ${fmt.date(at(d.date))}`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'date', label: 'Date' },
          { key: 'day', label: 'Day' },
          { key: 'number', label: 'Roll No.' },
          { key: 'name', label: 'Name of the Student' },
          { key: 'status', label: 'Attendance' },
          { key: 'half', label: 'Half Period' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: remarks.map((s, i) => ({ sno: i + 1, date: fmt.date(at(d.date)), day: weekday, number: s.number, name: s.name, status: STATUS_WORD[s.mark!.status], half: s.mark!.half ? HALF_SHORT[s.mark!.half] : null, reason: s.mark!.reason ?? null })),
        filters: dayWords,
        counts: plural(remarks.length, 'remark'),
        filename: `${course.code}-remarks-${d.date}`,
        rowNoun: ['remark', 'remarks'],
        empty: 'No remarks for this day',
        nameKey: 'name',
        college,
        meta: `${course.code} · ${course.title}`,
        orientation: 'landscape',
      }),
    );
  const dayCsv = () =>
    download(`attendance_${d.date}.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', `Status (${fmt.date(at(d.date))})`, 'Half Period', 'Reason'],
      ...d.students.map((s, i) => [i + 1, s.number ?? '', s.name, s.department ?? '', s.section ?? '', s.batch ?? '', s.mark ? STATUS_WORD[s.mark.status] : 'Not marked', s.mark?.half ? HALF_SHORT[s.mark.half] : '', s.mark?.reason ?? '']),
    ]);
  const remarksCsv = () =>
    download(`remarks_${d.date}.csv`, [
      ['S. No.', 'Date', 'Weekday', 'Roll No.', 'Name of the Student', 'Attendance', 'Half Period', 'Reason'],
      ...remarks.map((s, i) => [i + 1, d.date, weekday, s.number ?? '', s.name, STATUS_WORD[s.mark!.status], s.mark!.half ? HALF_SHORT[s.mark!.half] : '', s.mark!.reason ?? '']),
    ]);
  const outMenu = (label: string, icon: 'download' | 'file', onPrint: () => void, onCsv: () => void, disabled: boolean) => (
    <Menu
      align="right"
      trigger={({ toggle }) => (
        <Button size="sm" variant="ghost" icon={icon} iconRight="chevDown" disabled={disabled} onClick={toggle}>
          {label}
        </Button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>{label}</MenuLabel>
          <MenuItem icon="file" onClick={() => (close(), onPrint())}>
            Print / PDF
          </MenuItem>
          <MenuItem icon="download" onClick={() => (close(), onCsv())}>
            Excel (CSV)
          </MenuItem>
        </>
      )}
    </Menu>
  );

  const TH = 'border-b border-line bg-subtle px-3 py-2 text-left text-12 font-medium text-ink-3';
  return (
    <div className="flex flex-col gap-3">
      {/* The day, and what can be done with it. */}
      <div className="flex flex-wrap items-center gap-2 rounded-10 border border-card bg-white px-3 py-2.5">
        <Button size="sm" variant="ghost" icon="chevLeft" disabled={!!d.window.from && d.date <= d.window.from} onClick={() => void go(shift(d.date, -1))}>
          Previous day
        </Button>
        <Input aria-label="Day" type="date" value={d.date} min={d.window.from ?? undefined} max={last} onChange={(e) => e.target.value && void go(e.target.value)} className="h-8! w-[150px]!" />
        <Button size="sm" variant="ghost" iconRight="chevRight" disabled={d.date >= last} title={d.date >= d.window.today ? 'Future dates can’t be marked' : undefined} onClick={() => void go(shift(d.date, 1))}>
          Next day
        </Button>
        <Button size="sm" variant="ghost" disabled={d.date === d.window.today || d.window.today > last} onClick={() => void go(d.window.today)}>
          Today
        </Button>
        <span className="ml-1 text-13 font-semibold text-ink">{dayWords}</span>
        <span className={cx('rounded-full px-2 text-115 font-medium', d.day.classDay ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-3')}>
          {d.day.classDay ? 'Class day' : d.day.cancelled ? `Cancelled — ${d.day.cancelled}` : d.day.holiday ? `Holiday — ${d.day.holiday}` : 'Not a working day'}
        </span>
        <span className="flex-1" />
        {edit && (
          <Button
            size="sm"
            variant="ghost"
            icon="rotate"
            disabled={!saved.length}
            loading={reset.isPending}
            onClick={async () => {
              if (await confirm({ title: 'Reset attendance for this day?', body: `This clears every mark on ${fmt.date(at(d.date))}. It can’t be undone.`, action: 'Reset' })) reset.mutate(saved.map((s) => s.id));
            }}
          >
            Reset day
          </Button>
        )}
        {outMenu('Download', 'download', printDay, dayCsv, !d.students.length)}
        {outMenu('Remarks', 'file', printRemarks, remarksCsv, !d.students.length)}
      </div>

      {d.locked ? <Notice tone="info">{d.locked}.</Notice> : !d.day.classDay && edit ? <Notice tone="warn">Not a class day — you can still mark it, for an extra class.</Notice> : null}

      {d.plan.length > 0 && (
        <div className="flex flex-col gap-1 rounded-10 border border-line-soft bg-white px-3 py-2">
          <span className="text-12 font-medium text-ink-3">On the program calendar</span>
          <ul className="flex flex-col gap-0.5">
            {d.plan.map((p, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2 text-12 text-ink-2">
                <span className="num w-[140px] text-ink-3">{fmt.clockRange(p.start, p.end)}</span>
                <span className="num text-ink-4">{p.path}</span>
                <span className="text-ink">{p.title}</span>
                <span className="text-ink-3">· {p.element}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-5 gap-3 max-[900px]:grid-cols-3 max-[560px]:grid-cols-2">
        <Stat label="Total Students" value={d.students.length} />
        <Stat label="Present" value={<span className="text-accent-ink">{count('P')}</span>} />
        <Stat label="Absent" value={<span className="text-danger">{count('A')}</span>} />
        <Stat label="Half-day" value={<span className="text-warn-text">{count('H')}</span>} />
        <Stat label="Not marked" value={count(null)} />
      </div>

      {!d.students.length ? (
        <EmptyState compact title="No students enrolled">
          Enrol students to take their attendance.
        </EmptyState>
      ) : (
        <div className="flex flex-col rounded-10 border border-card bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
            <SearchInput value={search} onChange={setSearch} label="Search students" placeholder="Search students…" className="h-8 w-[260px]" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-13">
              <thead>
                <tr>
                  <th className={cx(TH, 'w-12 text-right')}>#</th>
                  <th className={TH}>Student</th>
                  <th className={TH}>Roll No.</th>
                  {(['P', 'A', 'H'] as const).map((m) => (
                    <th key={m} className={cx(TH, 'w-[112px] text-center')}>
                      <span className="inline-flex items-center gap-1.5">
                        {STATUS_WORD[m]}
                        {edit && (
                          <button
                            type="button"
                            onClick={() => markAll(m)}
                            title={allAre(m) ? `Everyone is ${STATUS_WORD[m]} — click to clear all` : `Mark all students as ${STATUS_WORD[m]}`}
                            className={cx('rounded-full border px-1.5 text-11 font-semibold leading-[18px]', allAre(m) ? cx('border-transparent', MARK[m].tone) : 'border-control text-ink-3 hover:border-check hover:text-ink')}
                          >
                            All
                          </button>
                        )}
                      </span>
                    </th>
                  ))}
                  <th className={TH}>Remark</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s, i) => {
                  const x = draftOf(s.id);
                  const dirty = changed.includes(s);
                  return (
                    <tr key={s.id} className={cx('border-t border-line-soft first:border-0', dirty && 'bg-[#FFFBEB]')}>
                      <td className="num px-3 py-2 text-right text-12 text-ink-4">{i + 1}</td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2 font-medium text-ink">
                          {s.name}
                          {s.status && s.status !== 'ACTIVE' && <span className={cx('rounded-full px-1.5 text-11 font-medium', ENROL_STATUS[s.status].tone)}>{ENROL_STATUS[s.status].label}</span>}
                          {!s.status && <span className="rounded-full bg-shell px-1.5 text-11 font-medium text-ink-3">Left the course</span>}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2 text-ink-2">{s.number ?? <span className="text-ink-4">—</span>}</td>
                      {(['P', 'A', 'H'] as const).map((m) => {
                        const on = x.status === m;
                        return (
                          <td key={m} className="px-3 py-1.5 text-center">
                            <button
                              type="button"
                              role="radio"
                              aria-checked={on}
                              aria-label={`${s.name}: ${STATUS_WORD[m]}`}
                              title={on ? `Marked ${STATUS_WORD[m]} — click to clear` : `Mark ${STATUS_WORD[m]}`}
                              disabled={!edit}
                              onClick={() => mark(s.id, m)}
                              className={cx('inline-flex h-8 min-w-[44px] items-center justify-center rounded-full border px-3 text-12 font-semibold transition-colors disabled:cursor-default', on ? cx('border-transparent', MARK[m].tone) : 'border-control text-ink-4 enabled:hover:border-check enabled:hover:text-ink')}
                            >
                              {MARK[m].short}
                            </button>
                          </td>
                        );
                      })}
                      <td className="max-w-[320px] px-3 py-2">
                        {x.status === 'A' || x.status === 'H' ? (
                          <span className="flex min-w-0 items-center gap-1.5" title={x.reason || 'Reason will be asked on Save'}>
                            {x.status === 'H' && x.half && <span className="shrink-0 rounded-full bg-warn-wash px-1.5 text-11 font-medium text-warn-text">{HALF_SHORT[x.half]}</span>}
                            {x.reason ? <span className="truncate text-12 text-ink-2">{x.reason}</span> : <span className="text-12 italic text-ink-4">Asked on Save</span>}
                          </span>
                        ) : (
                          <span className="text-12 text-ink-4" title="Remarks apply to Absent or Half-day only">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-12 text-ink-3">
                      No students match your search
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Nothing is saved until Save changes. */}
      {edit && changed.length > 0 && (
        <div role="status" className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-12 border border-card bg-white px-4 py-2.5 shadow-bulk">
          <span className="flex-1 text-13 text-ink-2">
            <b className="font-semibold text-ink">{plural(changed.length, 'unsaved change')}</b> — nothing is saved until you click Save changes.
          </span>
          <Button size="sm" variant="ghost" onClick={() => setDraft(new Map(fromServer))}>
            Discard
          </Button>
          <Button size="sm" variant="primary" loading={save.isPending && !asking} onClick={onSave}>
            Save changes
          </Button>
        </div>
      )}

      {/* Reasons required: every changed Absent and Half-day mark, before anything is saved. */}
      {asking && (
        <Dialog
          open
          onClose={() => setAsking(false)}
          confirmDiscard={false}
          width={640}
          title="Reasons required"
          description="Every Absent and Half-day mark needs a reason before the changes can be saved."
          footer={
            <>
              <span className="num mr-auto text-12 text-ink-3">
                {needReason.filter((s) => valid(s.id)).length} / {plural(needReason.length, 'reason')} filled
              </span>
              <Button onClick={() => setAsking(false)}>Cancel</Button>
              <Button variant="primary" disabled={!needReason.every((s) => valid(s.id))} title={needReason.every((s) => valid(s.id)) ? undefined : 'Fill every reason (and half for H) first'} loading={save.isPending} onClick={() => save.mutate(changed.map((s) => s.id))}>
                Save changes
              </Button>
            </>
          }
        >
          <ul className="flex max-h-[60vh] flex-col gap-2.5 overflow-y-auto">
            {needReason.map((s) => {
              const x = draftOf(s.id);
              const setX = (patch: Partial<Draft>) => setDraft((all) => new Map(all).set(s.id, { ...draftOf(s.id), ...patch }));
              return (
                <li key={s.id} className={cx('flex flex-col gap-2 rounded-10 border px-3 py-2.5', valid(s.id) ? 'border-card' : 'border-warn/40 bg-warn-wash/40')}>
                  <span className="flex flex-wrap items-center gap-2">
                    <b className="text-13 font-semibold text-ink">{s.name}</b>
                    <span className="num text-12 text-ink-3">{fmt.date(at(d.date))}</span>
                    <span className={cx('rounded-full px-2 text-11 font-semibold', MARK[x.status!].tone)}>
                      {x.status} · {STATUS_WORD[x.status!]}
                    </span>
                    {x.status === 'H' && (
                      <Segmented<Half> label={`Which half ${s.name} was there for`} size="sm" value={x.half} onChange={(h) => setX({ half: h })} options={(['FIRST', 'SECOND'] as const).map((h) => ({ value: h, label: HALF_SHORT[h] }))} className="ml-auto" />
                    )}
                  </span>
                  <Textarea
                    aria-label={`Reason for ${s.name}`}
                    rows={2}
                    maxLength={500}
                    value={x.reason}
                    onChange={(e) => setX({ reason: e.target.value })}
                    placeholder={x.status === 'A' ? 'e.g. Medical leave, family emergency…' : 'e.g. Left early for appointment…'}
                  />
                </li>
              );
            })}
          </ul>
        </Dialog>
      )}
      {print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />}
    </div>
  );
}

/** A mark's tone in the attendance list (Kalvi's: present green, absent red, half day amber). */
const pctTone = (p: number | null, cut: number) => (p == null ? 'text-ink-4' : p >= cut ? 'text-accent-ink' : p >= cut - 0.15 ? 'text-warn-text' : 'text-danger');
const markText = (c: Cell) => (c.s === 'H' ? (c.h === 'SECOND' ? 'H2' : 'H1') : c.s);
const half = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
type StatusPick = 'all' | Mark | 'N' | 'SHORT';
const ATH = 'sticky top-0 z-10 border-b border-r border-line bg-subtle px-2.5 py-2 text-12 font-medium text-ink-2';
const ATD = 'border-b border-r border-line-soft px-2.5 py-1.5 align-middle';

/**
 * The attendance report, laid out as LMS 10-5-2026's (Attendance → Report) in Kalvi's look: a filter card — Date (a day
 * or a range), Section, Students, Status — with Reset · Export CSV · Preview & print, then the attendance list as the
 * workbook has it: S.No · Student · Section (merged down its students) · one column per class day · Working days ·
 * Present · Absent · Percentage.
 */
function ReportView({ course }: { course: CourseDetail['course'] }) {
  const [mode, setMode] = useState<'day' | 'range'>('range');
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const [sections, setSections] = useState<string[]>([]);
  const [students, setStudents] = useState<string[]>([]);
  const [status, setStatus] = useState<StatusPick>('all');
  const [printing, setPrinting] = useState(false);
  const [leavePrint, setLeavePrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  // Group by section: off, every row shows its own section; on, sorted by section, each written once, merged down.
  const [grouped, setGrouped] = useState(false);
  const me = useMe();
  const q = useQuery({ queryKey: ['lms', 'attendance', course.id, 'report', range.from ?? '', range.to ?? ''], queryFn: () => api.get<Report>(`/lms/courses/${course.id}/attendance/report`, { from: range.from, to: range.to }), placeholderData: (p) => p });
  if (q.isError) return <ErrorState title="Couldn’t load the report" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const r = q.data;
  if (!r) return <SkeletonLines rows={8} />;
  const cut = r.shortOf;
  const cutoff = Math.round(cut * 100);
  // Working days: class days, and any other day someone was marked on.
  const days = r.days.filter((d) => d.classDay || d.marked);
  const allSections = [...new Set(r.students.map((s) => s.section).filter((x): x is string => !!x))].sort();
  const bySection = allSections.length > 1;
  type Row = Report['students'][number];
  const notMarked = (s: Row) => days.filter((d) => !s.marks[d.date]).length;
  const rows = r.students
    .filter(
      (s) =>
        (!sections.length || sections.includes(s.section ?? '')) &&
        (!students.length || students.includes(s.id)) &&
        (status === 'all' ||
          (status === 'P' ? s.present > 0 : status === 'A' ? s.absent > 0 : status === 'H' ? s.half > 0 : status === 'N' ? notMarked(s) > 0 : s.pct != null && s.pct < cut)),
    )
    .sort((a, b) => (grouped && bySection ? (a.section ?? '~').localeCompare(b.section ?? '~') : 0));
  const spans = rows.map((s, i) => {
    if (!grouped) return 1;
    if (i > 0 && rows[i - 1]!.section === s.section) return 0;
    let j = i;
    while (j < rows.length && rows[j]!.section === s.section) j++;
    return j - i;
  });
  const present = (s: Row) => s.present + s.half / 2;
  const absent = (s: Row) => s.absent + s.half / 2;
  const touched = mode !== 'range' || !!range.from || !!range.to || !!sections.length || !!students.length || status !== 'all';
  const reset = () => (setMode('range'), setRange({}), setSections([]), setStudents([]), setStatus('all'));
  const when = r.from === r.to ? fmt.date(at(r.from)) : `${fmt.date(at(r.from))} – ${fmt.date(at(r.to))}`;
  const STATUS_WORD: Record<StatusPick, string> = { all: '', P: 'Present', A: 'Absent', H: 'Half day', N: 'Not marked', SHORT: `Below ${cutoff}%` };
  const filters = [when, sections.length ? `Section ${sections.join(', ')}` : null, students.length ? `${students.length} student${students.length === 1 ? '' : 's'}` : null, STATUS_WORD[status] || null].filter(Boolean).join(' · ');

  // ── Preview & print: the college's own report page, sections merged down their students. ──
  const dayKey = (d: string) => `d${d}`;
  const spec: ReportSpec = {
    id: 'lms-attendance-report',
    // 2: S. No. · Roll No. · Name of the Student · Branch · Section · Batch, as every student sheet.
    fieldsVersion: 2,
    fields: [
      { key: 'sno', label: 'S. No.', section: 'Student', level: 'line', num: true, on: true },
      { key: 'number', label: 'Roll No.', section: 'Student', level: 'line', on: true },
      { key: 'name', label: 'Name of the Student', section: 'Student', level: 'line', on: true },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: true },
      { key: 'section', label: 'Section', section: 'Student', level: grouped ? 'group' : 'line', on: true },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: true },
      { key: 'status', label: 'Standing', section: 'Student', level: 'line', on: false },
      ...days.map((d) => ({ key: dayKey(d.date), label: fmt.dayPad(at(d.date)), section: 'Days', level: 'line' as const, on: true })),
      { key: 'working', label: 'Working days', section: 'Totals', level: 'line', num: true, on: true },
      { key: 'present', label: 'Present', section: 'Totals', level: 'line', num: true, on: true },
      { key: 'absent', label: 'Absent', section: 'Totals', level: 'line', num: true, on: true },
      { key: 'pct', label: 'Percentage', section: 'Totals', level: 'line', num: true, on: true },
    ],
    layout: { title: `${course.code} — attendance report`, signatory: 'Head of the department', orientation: 'landscape', flat: !grouped },
    filename: `${course.code}-attendance-${r.from}-to-${r.to}`,
    groupNoun: ['section', 'sections'],
    lineNoun: ['student', 'students'],
    empty: 'No students match.',
  };
  const groups: ReportGroup[] = [];
  rows.forEach((s, i) => {
    const key = grouped ? (s.section ?? '—') : 'all';
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) groups.push((g = { key, head: { section: s.section ?? '—' }, lines: [] }));
    g.lines.push({
      sno: i + 1,
      number: s.number,
      name: s.name,
      department: s.department,
      ...(grouped ? {} : { section: s.section ?? '—' }),
      batch: s.batch ?? null,
      status: s.status ? ENROL_STATUS[s.status].label : 'Left',
      ...Object.fromEntries(days.map((d) => [dayKey(d.date), s.marks[d.date] ? markText(s.marks[d.date]!) : '–'])),
      working: days.length,
      present: half(present(s)),
      absent: half(absent(s)),
      pct: pctLabel(s.pct),
    });
  });
  const withPct = rows.filter((s) => s.pct != null);
  const data: ReportData = {
    title: `${course.code} — attendance report`,
    filters,
    counts: `${rows.length} student${rows.length === 1 ? '' : 's'} · ${days.length} working day${days.length === 1 ? '' : 's'}`,
    generated: fmt.dayTime(new Date()),
    college: {
      name: me.data?.college?.name ?? 'Kalvi',
      initials: me.data?.college?.initials ?? 'K',
      brandColor: me.data?.college?.brandColor ?? '#17181b',
      code: me.data?.college?.code ?? '',
      meta: [course.title, me.data?.college?.academicYear && `AY ${me.data.college.academicYear}`].filter(Boolean).join(' · '),
    },
    summary: [
      ['Students', rows.length],
      ['Working days', days.length],
      ['Average present', pctLabel(withPct.length ? withPct.reduce((n, s) => n + s.pct!, 0) / withPct.length : null)],
      [`Below ${cutoff}%`, withPct.filter((s) => s.pct! < cut).length],
    ],
    groups,
  };
  const exportCsv = () =>
    download(`${course.code}-attendance-${r.from}-to-${r.to}.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', ...days.map((d) => d.date), 'Working days', 'Present', 'Absent', 'Percentage'],
      ...rows.map((s, i) => [i + 1, s.number ?? '', s.name, s.department ?? '', s.section ?? '', s.batch ?? '', ...days.map((d) => (s.marks[d.date] ? markText(s.marks[d.date]!) : '')), days.length, half(present(s)), half(absent(s)), s.pct == null ? '' : Math.round(s.pct * 100)]),
    ]);

  // Leave reasons, as LMS 10-5-2026's "Leave Reason" sheet: every Absent mark in the range, with its reason.
  const leaves = rows
    .flatMap((s) => days.filter((d) => s.marks[d.date]?.s === 'A').map((d) => ({ s, date: d.date, reason: s.marks[d.date]!.r ?? null })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.s.name.localeCompare(b.s.name));
  const leaveRows = leaves.map((x, i) => ({ sno: i + 1, date: fmt.date(at(x.date)), number: x.s.number, name: x.s.name, department: x.s.department, batch: x.s.batch ?? null, reason: x.reason }));
  const printLeaves = () =>
    setLeavePrint(
      printable({
        id: 'lms-attendance-leaves',
        fieldsVersion: 1,
        title: `${course.code} — leave reasons`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'date', label: 'Date' },
          { key: 'number', label: 'Roll No.' },
          { key: 'name', label: 'Name of the Student' },
          { key: 'department', label: 'Department' },
          { key: 'batch', label: 'Batch' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: leaveRows,
        filters,
        counts: `${leaves.length} absence${leaves.length === 1 ? '' : 's'}`,
        filename: `${course.code}-leave-reasons-${r.from}-to-${r.to}`,
        rowNoun: ['absence', 'absences'],
        empty: 'No absences in this period',
        nameKey: 'name',
        college: me.data?.college ?? null,
        meta: `${course.code} · ${course.title}`,
        orientation: 'landscape',
      }),
    );
  const leavesCsv = () =>
    download(`${course.code}-leave-reasons-${r.from}-to-${r.to}.csv`, [['S. No.', 'Date', 'Roll No.', 'Name of the Student', 'Department', 'Batch', 'Reason'], ...leaves.map((x, i) => [i + 1, x.date, x.s.number ?? '', x.s.name, x.s.department ?? '', x.s.batch ?? '', x.reason ?? ''])]);

  const dateBox = 'h-9 min-w-0 flex-1 bg-transparent text-13 text-ink outline-none';
  return (
    <div className={cx('flex flex-col gap-3 transition-opacity', q.isFetching && 'opacity-70')}>
      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label={mode === 'day' ? 'Date' : 'Date range'} className="min-w-[280px] flex-[2_1_320px]">
            <div className="flex h-9 items-center gap-2 rounded-7 border border-control bg-white pl-1 pr-2">
              <div className="inline-flex shrink-0 rounded-6 bg-shell p-0.5" role="tablist" aria-label="Date mode">
                {(['day', 'range'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => {
                      setMode(m);
                      if (m === 'day') setRange({ from: r.to, to: r.to });
                    }}
                    className={cx('h-7 rounded-5 px-2.5 text-12 font-medium', mode === m ? 'bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,.08)]' : 'text-ink-3 hover:text-ink')}
                  >
                    {m === 'day' ? 'Day' : 'Range'}
                  </button>
                ))}
              </div>
              {mode === 'day' ? (
                <input aria-label="Date" type="date" value={r.to} min={r.window.from ?? undefined} max={r.window.today} onChange={(e) => e.target.value && setRange({ from: e.target.value, to: e.target.value })} className={dateBox} />
              ) : (
                <>
                  <input aria-label="From" type="date" value={r.from} min={r.window.from ?? undefined} max={r.to} onChange={(e) => e.target.value && setRange((x) => ({ ...x, from: e.target.value, to: x.to ?? r.to }))} className={dateBox} />
                  <span className="shrink-0 text-ink-4">–</span>
                  <input aria-label="To" type="date" value={r.to} min={r.from} max={r.window.today} onChange={(e) => e.target.value && setRange((x) => ({ ...x, to: e.target.value, from: x.from ?? r.from }))} className={dateBox} />
                </>
              )}
            </div>
          </Labelled>
          {bySection && (
            <Labelled label="Section" className="flex-[1_1_150px] sm:max-w-[220px]">
              <MultiSelect size="lg" label="Section" allLabel="All sections" options={allSections.map((s) => ({ value: s, label: `Section ${s}` }))} value={sections} onChange={setSections} />
            </Labelled>
          )}
          <Labelled label="Students" className="flex-[1_1_190px] sm:max-w-[260px]">
            <MultiSelect
              size="lg"
              label="Students"
              allLabel="All students"
              options={r.students.filter((s) => !sections.length || sections.includes(s.section ?? '')).map((s) => ({ value: s.id, label: s.name, hint: s.number ?? undefined }))}
              value={students}
              onChange={setStudents}
              searchable
              panelWidth={300}
            />
          </Labelled>
          <Labelled label="Status" className="flex-[1_1_150px] sm:max-w-[190px]">
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusPick)} className="h-9 w-full">
              <option value="all">All statuses</option>
              <option value="P">Present</option>
              <option value="A">Absent</option>
              <option value="H">Half day</option>
              <option value="N">Not marked</option>
              <option value="SHORT">Below {cutoff}%</option>
            </Select>
          </Labelled>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5">
          {bySection && rows.length > 1 && <RowsSwitch grouped={grouped} onChange={setGrouped} by="section" />}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" icon="rotate" disabled={!touched} onClick={reset}>
            Reset
          </Button>
          <Button size="sm" variant="ghost" icon="download" disabled={!rows.length} onClick={exportCsv}>
            Export CSV
          </Button>
          <Menu
            align="right"
            trigger={({ toggle }) => (
              <Button size="sm" variant="ghost" icon="file" iconRight="chevDown" disabled={!rows.length} onClick={toggle}>
                Leave reasons
              </Button>
            )}
          >
            {(close) => (
              <>
                <MenuLabel>{`${leaves.length} absence${leaves.length === 1 ? '' : 's'}`}</MenuLabel>
                <MenuItem icon="file" onClick={() => (close(), printLeaves())}>
                  Print / PDF
                </MenuItem>
                <MenuItem icon="download" onClick={() => (close(), leavesCsv())}>
                  Excel (CSV)
                </MenuItem>
              </>
            )}
          </Menu>
          <Button size="sm" icon="file" disabled={!rows.length} onClick={() => setPrinting(true)}>
            Preview &amp; print
          </Button>
        </div>
      </div>
      {printing && <PrintPreview open onClose={() => setPrinting(false)} data={data} spec={spec} />}
      {leavePrint && <PrintPreview open onClose={() => setLeavePrint(null)} data={leavePrint.data} spec={leavePrint.spec} />}

      <div className="overflow-hidden rounded-10 border border-card bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="text-14 font-semibold text-ink">Attendance list</h2>
            <p className="num text-12 text-ink-3">{when}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-12 text-ink-3" aria-label="Legend">
            {(['P', 'A', 'H'] as const).map((m) => (
              <span key={m} className="inline-flex items-center gap-1">
                <span className={cx('inline-flex size-5 items-center justify-center rounded-4 text-11 font-semibold', MARK[m].tone)}>{m}</span>
                {MARK[m].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex size-5 items-center justify-center rounded-4 border border-line text-ink-4">–</span>
              Not marked
            </span>
          </div>
        </div>
        {!days.length ? (
          <p className="px-4 py-8 text-center text-13 text-ink-3">No class days in this range.</p>
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-max min-w-full border-separate border-spacing-0 text-12">
              <thead>
                <tr>
                  <th className={cx(ATH, 'left-0 z-20 w-12 text-center')}>S.No</th>
                  <th className={cx(ATH, 'left-12 z-20 min-w-[210px] text-left')}>Student name</th>
                  {bySection && <th className={cx(ATH, 'min-w-[110px] text-center')}>Section</th>}
                  {days.map((d) => (
                    <th key={d.date} className={cx(ATH, 'min-w-[58px] text-center', !d.classDay && 'bg-[#F3F0FF]')} title={[longDay(d.date), d.holiday && `Holiday — ${d.holiday}`, d.cancelled && `Cancelled — ${d.cancelled}`].filter(Boolean).join('\n')}>
                      <span className="num block whitespace-nowrap">
                        {d.date.slice(8)}-{new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(at(d.date))}
                      </span>
                      <span className="block text-11 font-normal text-ink-3">{WEEKDAY[at(d.date).getUTCDay()]}</span>
                    </th>
                  ))}
                  <th className={cx(ATH, 'min-w-[78px] text-center')}>Working days</th>
                  <th className={cx(ATH, 'min-w-[66px] text-center')}>Present</th>
                  <th className={cx(ATH, 'min-w-[66px] text-center')}>Absent</th>
                  <th className={cx(ATH, 'min-w-[82px] text-center')}>Percentage</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => (
                  <tr key={s.id} className="group">
                    <td className={cx(ATD, 'num sticky left-0 z-[1] w-12 bg-white text-center text-ink-4 group-hover:bg-subtle')}>{i + 1}</td>
                    <td className={cx(ATD, 'sticky left-12 z-[1] bg-white group-hover:bg-subtle')}>
                      <span className="block font-medium text-ink">
                        {s.name}
                        {s.status !== 'ACTIVE' && <span className="ml-1.5 text-11 font-normal text-ink-3">{s.status ? ENROL_STATUS[s.status].label : 'Left'}</span>}
                      </span>
                      {s.number && <span className="num block text-11 text-ink-3">{s.number}</span>}
                    </td>
                    {bySection && !grouped && <td className={cx(ATD, 'text-center group-hover:bg-subtle')}>{s.section ? `Section ${s.section}` : '—'}</td>}
                    {bySection && grouped && spans[i]! > 0 && (
                      <td rowSpan={spans[i]} className={cx(ATD, 'bg-subtle text-center align-middle!')}>
                        <span className="block font-medium text-ink">{s.section ? `Section ${s.section}` : 'No section'}</span>
                        <span className="num block text-11 text-ink-3">
                          {spans[i]} student{spans[i] === 1 ? '' : 's'}
                        </span>
                      </td>
                    )}
                    {days.map((d) => {
                      const c = s.marks[d.date];
                      return (
                        <td key={d.date} className={cx(ATD, 'text-center group-hover:bg-subtle', !d.classDay && 'bg-[#FAF9FF]')} title={c ? [MARK[c.s].label, c.h && HALF[c.h], c.r].filter(Boolean).join(' — ') : 'Not marked'}>
                          {c ? <span className={cx('inline-flex h-6 min-w-6 items-center justify-center rounded-4 px-1 text-11 font-semibold', MARK[c.s].tone)}>{markText(c)}</span> : <span className="text-ink-4">–</span>}
                        </td>
                      );
                    })}
                    <td className={cx(ATD, 'num text-center font-semibold text-ink group-hover:bg-subtle')}>{days.length}</td>
                    <td className={cx(ATD, 'num text-center text-accent-ink group-hover:bg-subtle')}>{half(present(s))}</td>
                    <td className={cx(ATD, 'num text-center text-danger group-hover:bg-subtle')}>{half(absent(s))}</td>
                    <td className={cx(ATD, 'num text-center font-semibold group-hover:bg-subtle', pctTone(s.pct, cut))}>{pctLabel(s.pct)}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={days.length + 7} className="px-3 py-8 text-center text-ink-3">
                      No students match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function MyAttendance({ courseId }: { courseId: string }) {
  const q = useQuery({ queryKey: ['lms', 'attendance', courseId, 'me'], queryFn: () => api.get<Mine>(`/lms/courses/${courseId}/attendance/me`) });
  if (q.isError) return <ErrorState title="Couldn’t load your attendance" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const m = q.data;
  if (!m) return <SkeletonLines rows={6} />;
  const low = m.pct != null && m.pct < m.shortOf;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Present" value={pctLabel(m.pct)} note={m.marked ? `Of ${m.marked} day${m.marked === 1 ? '' : 's'} marked` : 'Nothing marked yet'} />
        <Stat label="Days present" value={m.present} />
        <Stat label="Days absent" value={m.absent} />
        <Stat label="Half days" value={m.half} />
      </div>
      {low && <Notice tone="warn">Your attendance is below {Math.round(m.shortOf * 100)}% — talk to your teacher.</Notice>}
      {!m.items.length ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">No attendance marked yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-10 border border-card bg-white">
          {m.items.map((i) => (
            <li key={i.date} className="flex items-center gap-3 px-3.5 py-2 text-13">
              <span className="num w-[220px] shrink-0 text-ink">{longDay(i.date)}</span>
              <span className={cx('rounded-full px-2 text-115 font-medium', MARK[i.status].tone)}>{MARK[i.status].label}</span>
              {i.half && <span className="text-12 text-ink-3">{HALF[i.half]}</span>}
              {i.reason && <span className="min-w-0 truncate text-12 text-ink-3">— {i.reason}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
