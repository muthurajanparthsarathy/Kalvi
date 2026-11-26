'use client';

/**
 * A course's program calendar. Its teacher sets the day's timetable (sessions and breaks), the start date, the working
 * days and any days since cancelled; Kalvi lays the outline's planned hours over the sessions — item by item, element by
 * → You Do — skipping days that aren't working days and the College Calendar's holidays and vacations. Shown by topic
 * (each item's first and last day), by day or as a month: planned (as set), actual (moved on past the cancelled days) or
 * the two side by side — printed through the college’s own report preview (Print / PDF) or taken as CSV. The schedule follows the form as it's changed, before it's saved. Students see
 * it once it's published.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, ErrorState, Field, Input, Notice, Segmented, SkeletonLines, TimeInput, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { type CourseDetail } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { Stat } from './Bits';
import { printable } from './printable';
import { LabelBox } from './ExerciseForm';

type Session = { id: string; kind: 'SESSION' | 'BREAK'; name: string; start: string; end: string };
type Cancelled = { date: string; reason: string };
/** `actualHours`: what an item's elements really took, where it differed from the plan — { nodeId: { element: hours } }. */
type ActualHours = Record<string, Record<string, number>>;
type CalendarConfig = { startDate: string | null; sessions: Session[]; workingDays: number[]; deviations: Cancelled[]; actualHours: ActualHours; actualNotes: Record<string, string>; actualLost: Record<string, number>; published: boolean };
type Entry = { date: string; session: string; start: string; end: string; nodeId: string; path: string; title: string; level: number; element: string; minutes: number };
type Built = { entries: Entry[]; skipped: Cancelled[]; end: string | null; unplaced: number; total: number };
type Span = { start: string; end: string } | null;
type Item = { nodeId: string; path: string; title: string; level: number; hours: Record<string, number>; actualHours: Record<string, number>; /** Why it ran differently, as the Deviation column holds it. */ note: string; /** Teaching time no class happened in. */ lost: number; own: Span; planned: Span; actual: Span };
/** `elements`: the course's teaching elements in order — a column each, and the key of an item's hours. */
type Schedule = { config: CalendarConfig; planned: Built; actual: Built; elements: string[]; items: Item[]; holidays: Array<{ date: string; title: string }> };
type CalendarData = Schedule & { saved: boolean; canEdit: boolean };
type Course = CourseDetail['course'];

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Monday first, as the week reads here. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
/** Noon UTC keeps a "YYYY-MM-DD" on its own day in any time zone. */
const at = (d: string) => new Date(`${d}T12:00:00Z`);
const dayOf = (d: string) => at(d).getUTCDay();
const dateLabel = (d: string | null | undefined) => (d ? fmt.date(at(d)) : '—');
const dayLabel = (d: string) => `${WEEKDAY[dayOf(d)]}, ${fmt.date(at(d))}`;
const isoOf = (t: Date) => t.toISOString().slice(0, 10);
const shift = (a: string, b: string) => Math.round((at(b).getTime() - at(a).getTime()) / 86_400_000);
const mins = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : 0);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const hrs = (n: number) => `${Math.round(n * 100) / 100}`;
function length(m: number) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h && r ? `${h} h ${r} min` : h ? `${h} h` : `${r} min`;
}
const teaching = (sessions: Session[]) => sessions.filter((s) => s.kind === 'SESSION').reduce((n, s) => n + Math.max(0, mins(s.end) - mins(s.start)), 0);
/**
 * The day's FN (sessions starting before 12), AN (12 on) and Full day, when it has both — the same split Hall booking
 * reads a day by (hall/BookHall.tsx sessionGroups). Each carries the sessions it covers, the hours they come to and the
 * stretch of the day they take.
 */
function dayHalves(sessions: Session[]) {
  const slots = sessions.filter((x) => x.kind === 'SESSION');
  const len = (i: number) => Math.max(0, mins(slots[i]!.end) - mins(slots[i]!.start)) / 60;
  const fn = slots.flatMap((x, i) => (mins(x.start) < 12 * 60 ? [i] : []));
  const an = slots.flatMap((x, i) => (mins(x.start) >= 12 * 60 ? [i] : []));
  const mk = (label: string, ix: number[]) => (ix.length ? [{ label, slots: ix, hours: ix.reduce((n, i) => n + len(i), 0), time: `${fmt.clockRange(slots[ix[0]!]!.start, slots[ix[ix.length - 1]!]!.end)}` }] : []);
  return [...mk('FN', fn), ...mk('AN', an), ...(fn.length && an.length ? mk('Full day', [...fn, ...an]) : [])];
}
const daysLabel = (days: number[]) => {
  const on = WEEK.filter((d) => days.includes(d));
  const run = WEEK.join(',').includes(on.join(',')) && on.length > 2;
  return run ? `${WEEKDAY[on[0]!]}–${WEEKDAY[on.at(-1)!]}` : on.map((d) => WEEKDAY[d]).join(', ');
};

function download(name: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export function CalendarTab({ detail }: { detail: CourseDetail }) {
  const id = detail.course.id;
  const q = useQuery({ queryKey: ['lms', 'calendar', id], queryFn: () => api.get<CalendarData>(`/lms/courses/${id}/calendar`) });
  if (q.isError) return <ErrorState title="Couldn’t load the calendar" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonLines rows={8} />;
  if (q.data.canEdit) return <CalendarEditor course={detail.course} data={q.data} />;
  return (
    <div className="flex flex-col gap-4">
      {!q.data.config.published && <Notice tone="info">A draft — its students don’t see it yet.</Notice>}
      <ScheduleView s={q.data} course={detail.course} />
    </div>
  );
}

function CalendarEditor({ course, data }: { course: Course; data: CalendarData }) {
  const qc = useQueryClient();
  const toast = useToast();
  const id = course.id;
  const [f, setF] = useState<CalendarConfig>(data.config);
  const [saveErr, setSaveErr] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(!data.saved);
  const saved = JSON.stringify(data.config);
  // A saved change comes back tidied (days and cancelled days in order): the form starts again from it.
  useEffect(() => setF(JSON.parse(saved) as CalendarConfig), [saved]);
  const dirty = JSON.stringify(f) !== saved;

  // The schedule as the form now stands, a moment after each change.
  const [asked, setAsked] = useState(f);
  useEffect(() => {
    const t = setTimeout(() => setAsked(f), 400);
    return () => clearTimeout(t);
  }, [f]);
  const askedKey = JSON.stringify(asked);
  const preview = useQuery({
    queryKey: ['lms', 'calendar', id, 'preview', askedKey],
    queryFn: () => api.post<Schedule>(`/lms/courses/${id}/calendar/preview`, asked),
    enabled: dirty && askedKey !== saved,
    placeholderData: (prev) => prev,
    retry: false,
  });
  const previewErr = dirty && preview.error instanceof ApiError ? preview.error.fieldErrors : {};
  const err = { ...previewErr, ...saveErr };
  const shown: Schedule = dirty && preview.data && !preview.isError ? preview.data : data;

  const save = useMutation({
    mutationFn: (v: CalendarConfig) => api.put(`/lms/courses/${id}/calendar`, v),
    onSuccess: (_r, v) => {
      setSaveErr({});
      toast({ message: v.published && !data.config.published ? 'Calendar published — its students can see it now' : !v.published && data.config.published ? 'Calendar unpublished — back to a draft' : 'Calendar saved' });
      void qc.invalidateQueries({ queryKey: ['lms', 'calendar', id] });
      void qc.invalidateQueries({ queryKey: ['lms', 'course', id] });
    },
    onError: (e) => {
      if (e instanceof ApiError) setSaveErr(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });

  const set = (patch: Partial<CalendarConfig>) => setF((x) => ({ ...x, ...patch }));
  const setSession = (i: number, patch: Partial<Session>) => setF((x) => ({ ...x, sessions: x.sessions.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));
  const addSession = (kind: Session['kind']) =>
    setF((x) => {
      const from = Math.min(Math.max(540, ...x.sessions.map((s) => mins(s.end))), 23 * 60);
      const n = x.sessions.filter((s) => s.kind === kind).length + 1;
      return { ...x, sessions: [...x.sessions, { id: `${kind === 'SESSION' ? 's' : 'b'}${Date.now().toString(36)}`, kind, name: kind === 'SESSION' ? `Session ${n}` : 'Break', start: hhmm(from), end: hhmm(Math.min(from + (kind === 'SESSION' ? 60 : 15), 23 * 60 + 59)) }] };
    });
  const holidayOn = new Map(shown.holidays.map((h) => [h.date, h.title]));
  const perDay = teaching(f.sessions);
  const summary = [f.startDate ? `Starts ${dateLabel(f.startDate)}` : 'No start date', daysLabel(f.workingDays), `${f.sessions.filter((s) => s.kind === 'SESSION').length} sessions (${length(perDay)} a day)`, f.deviations.length ? `${f.deviations.length} cancelled day${f.deviations.length === 1 ? '' : 's'}` : null, Object.keys(f.actualHours).length ? `${Object.keys(f.actualHours).length} item${Object.keys(f.actualHours).length === 1 ? '' : 's'} ran differently` : null].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-4">
      <section className={cx('rounded-12 border bg-white', Object.keys(err).length ? 'border-danger' : 'border-card')}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Icon name="calendar" size={16} className="shrink-0 text-ink-3" />
            <span className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2 text-14 font-semibold text-ink">
                Calendar setup
                <span className={cx('rounded-full px-2 text-115 font-medium', data.config.published ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-2')}>{data.config.published ? 'Published' : data.saved ? 'Draft' : 'Not saved yet'}</span>
              </span>
              <span className="truncate text-12 text-ink-3">{summary}</span>
            </span>
            <Icon name="chevDown" size={15} className={cx('ml-auto shrink-0 text-ink-4 transition-transform', open && 'rotate-180')} />
          </button>
          {dirty && <span className="rounded-full bg-warn-wash px-2 text-115 font-medium text-warn-text">Unsaved changes</span>}
          {dirty && (
            <Button size="sm" variant="ghost" onClick={() => (setF(data.config), setSaveErr({}))}>
              Reset
            </Button>
          )}
          <Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending && save.variables?.published === f.published} onClick={() => save.mutate(f)}>
            Save
          </Button>
          <Button size="sm" loading={save.isPending && save.variables?.published !== f.published} onClick={() => save.mutate({ ...f, published: !f.published })} title={f.published ? 'Hide it from students again' : 'Students see the schedule'}>
            {f.published ? 'Unpublish' : dirty ? 'Save and publish' : 'Publish'}
          </Button>
        </div>
        {open && (
          <div className="grid grid-cols-[minmax(0,340px)_minmax(0,1fr)] gap-6 border-t border-line-soft px-4 pb-4 pt-3.5 max-[960px]:grid-cols-1">
            <div className="flex flex-col gap-4">
              <Field label="Start date" required error={err.startDate}>
                {(fid, desc, bad) => <Input id={fid} type="date" value={f.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || null })} invalid={bad} aria-describedby={desc} />}
              </Field>
              {course.startsOn && f.startDate !== course.startsOn.slice(0, 10) && (
                <button type="button" onClick={() => set({ startDate: course.startsOn!.slice(0, 10) })} className="-mt-2.5 self-start text-12 font-medium text-ink-2 underline-offset-2 hover:underline">
                  Use the course’s start, {dateLabel(course.startsOn.slice(0, 10))}
                </button>
              )}
              <LabelBox label="Working days" required hint="Classes run on these days, except the College Calendar’s holidays and vacations.">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Working days">
                  {WEEK.map((d) => {
                    const on = f.workingDays.includes(d);
                    return (
                      <button key={d} type="button" aria-pressed={on} onClick={() => setF((x) => ({ ...x, workingDays: on ? x.workingDays.filter((w) => w !== d) : [...x.workingDays, d] }))} className={cx('inline-flex h-8 min-w-[46px] items-center justify-center rounded-8 border px-2 text-12 font-medium', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}>
                        {WEEKDAY[d]}
                      </button>
                    );
                  })}
                </div>
                {err.workingDays && <span className="text-12 text-danger">{err.workingDays}</span>}
              </LabelBox>
              <LabelBox label="Cancelled days" hint="Days a class didn’t happen (a strike, rain, an exam). The actual schedule moves on past them; the planned one stays as it was.">
                <div className="flex flex-col gap-2">
                  {f.deviations.map((d, i) => {
                    const note = d.date && !f.workingDays.includes(dayOf(d.date)) ? 'Not a working day anyway' : holidayOn.get(d.date) ? `A holiday anyway — ${holidayOn.get(d.date)}` : f.startDate && d.date && d.date < f.startDate ? 'Before the start date' : null;
                    return (
                      <div key={i} className="flex flex-col gap-1">
                        <div className="flex items-start gap-2">
                          <Input aria-label={`Cancelled day ${i + 1}`} type="date" value={d.date} onChange={(e) => setF((x) => ({ ...x, deviations: x.deviations.map((y, k) => (k === i ? { ...y, date: e.target.value } : y)) }))} invalid={!!err[`deviations.${i}.date`]} className="h-8! w-[150px]! shrink-0" />
                          <Input aria-label={`Why day ${i + 1} was cancelled`} value={d.reason} placeholder="Why" maxLength={200} onChange={(e) => setF((x) => ({ ...x, deviations: x.deviations.map((y, k) => (k === i ? { ...y, reason: e.target.value } : y)) }))} invalid={!!err[`deviations.${i}.reason`]} className="h-8! min-w-0 flex-1" />
                          <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove cancelled day ${i + 1}`} onClick={() => setF((x) => ({ ...x, deviations: x.deviations.filter((_, k) => k !== i) }))} />
                        </div>
                        {(err[`deviations.${i}.date`] || err[`deviations.${i}.reason`]) && <span className="text-12 text-danger">{err[`deviations.${i}.date`] ?? err[`deviations.${i}.reason`]}</span>}
                        {note && <span className="text-12 text-warn-text">{note}</span>}
                      </div>
                    );
                  })}
                  {err.deviations && <span className="text-12 text-danger">{err.deviations}</span>}
                  <Button size="sm" icon="plus" className="self-start" onClick={() => setF((x) => ({ ...x, deviations: [...x.deviations, { date: isoOf(new Date()), reason: '' }] }))}>
                    Cancel a day
                  </Button>
                </div>
              </LabelBox>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Day timetable <span className="text-danger">*</span>
                </span>
                <span className="num text-12 text-ink-3">{length(perDay)} of teaching a day</span>
              </div>
              <div className="overflow-x-auto rounded-10 border border-line-soft">
                <table className="w-full min-w-[560px] text-13">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                      <th className="w-[84px] px-3 py-2 font-medium">Kind</th>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="w-[124px] px-3 py-2 font-medium">Starts</th>
                      <th className="w-[124px] px-3 py-2 font-medium">Ends</th>
                      <th className="w-[76px] px-3 py-2 text-right font-medium">Length</th>
                      <th className="w-[44px]" />
                    </tr>
                  </thead>
                  <tbody>
                    {f.sessions.map((s, i) => {
                      const e = err[`sessions.${i}.start`] ?? err[`sessions.${i}.end`] ?? err[`sessions.${i}.name`];
                      return (
                        <tr key={s.id} className={cx('border-b border-line-soft last:border-0 align-top', s.kind === 'BREAK' && 'bg-[#FAFAFB]')}>
                          <td className="px-3 py-2">
                            <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-115 font-medium', s.kind === 'SESSION' ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-3')}>{s.kind === 'SESSION' ? 'Session' : 'Break'}</span>
                          </td>
                          <td className="px-3 py-1.5">
                            <Input aria-label={`Name of row ${i + 1}`} value={s.name} maxLength={60} onChange={(ev) => setSession(i, { name: ev.target.value })} invalid={!!err[`sessions.${i}.name`]} className="h-8!" />
                            {e && <span className="mt-1 block text-12 text-danger">{e}</span>}
                          </td>
                          <td className="px-3 py-1.5">
                            <TimeInput value={s.start} onChange={(v) => setSession(i, { start: v })} invalid={!!err[`sessions.${i}.start`]} className="h-8" />
                          </td>
                          <td className="px-3 py-1.5">
                            <TimeInput value={s.end} min={s.start} onChange={(v) => setSession(i, { end: v })} invalid={!!err[`sessions.${i}.end`]} className="h-8" />
                          </td>
                          <td className="num px-3 py-2 text-right text-ink-2">{mins(s.end) > mins(s.start) ? length(mins(s.end) - mins(s.start)) : '—'}</td>
                          <td className="px-1 py-1.5">
                            <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove ${s.name || `row ${i + 1}`}`} onClick={() => setF((x) => ({ ...x, sessions: x.sessions.filter((_, k) => k !== i) }))} />
                          </td>
                        </tr>
                      );
                    })}
                    {!f.sessions.length && (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-12 text-ink-3">
                          No sessions yet — add the day’s sessions and breaks.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" icon="plus" disabled={f.sessions.length >= 20} onClick={() => addSession('SESSION')}>
                  Add session
                </Button>
                <Button size="sm" icon="plus" variant="ghost" disabled={f.sessions.length >= 20} onClick={() => addSession('BREAK')}>
                  Add break
                </Button>
                <span className="ml-auto text-12 text-ink-3">Teaching fills the sessions in time order; breaks stay free.</span>
              </div>
            </div>
          </div>
        )}
      </section>
      {dirty && preview.isError && <Notice tone="warn">Fix the setup above to see its schedule — showing the saved one meanwhile.</Notice>}
      <ScheduleView s={shown} course={course} pending={dirty && (preview.isFetching || askedKey !== JSON.stringify(f))} notes={f.actualNotes}
        actualHours={f.actualHours}
        actualLost={f.actualLost}
        onLost={(nodeId, h) =>
          setF((x) => {
            const next = { ...x.actualLost };
            if (h === null || h <= 0) delete next[nodeId];
            else next[nodeId] = h;
            return { ...x, actualLost: next };
          })
        }
        onSave={() => save.mutate(f)}
        saving={save.isPending}
        onNote={(nodeId, text) => setF((x) => ({ ...x, actualNotes: { ...x.actualNotes, [nodeId]: text } }))}
        onHours={(nodeId, element, hours) =>
          setF((x) => {
            const next: ActualHours = { ...x.actualHours, [nodeId]: { ...(x.actualHours[nodeId] ?? {}) } };
            // Null, or back to what it was planned for: nothing is kept, so the blob holds only the differences.
            if (hours === null) delete next[nodeId]![element];
            else next[nodeId]![element] = hours;
            if (!Object.keys(next[nodeId]!).length) delete next[nodeId];
            return { ...x, actualHours: next };
          })
        }
      />
    </div>
  );
}


/**
 * One item's deviation. Three things can have happened to it, and they are not the same thing:
 *  - the class didn't happen (leave, a function, a strike) — the time still passed, so the item and everything after
 *    it move later by that much (`actualLost`);
 *  - it overran — it took longer than it was given, which also pushes what follows later;
 *  - it took less time — the time is simply given back, and nothing moves earlier for it, because nobody teaches
 *    next week's topic because this morning finished early.
 *
 * How much is picked the way a hall is booked — the morning, the afternoon, a whole teaching day, or Custom to tick
 * the sessions — or typed in. Dates aren't typed: the calendar lays the hours over the sessions and works them out,
 * and the line at the foot shows what this item's days become. Save writes the calendar.
 */
type Deviation = 'lost' | 'over' | 'short';
const DEVIATION: Record<Deviation, { label: string; hint: string }> = {
  lost: { label: 'Class didn’t happen', hint: 'How much teaching time was lost' },
  over: { label: 'It overran', hint: 'How much longer it took' },
  short: { label: 'It took less time', hint: 'How long it really took' },
};
function DeviationDialog({ item, elements, sessions, note, hours, lost, onHours, onLost, onNote, onSave, saving, onClose }: { item: Item; elements: string[]; sessions: Session[]; note: string; hours: Record<string, number>; lost: number; onHours: (nodeId: string, element: string, hours: number | null) => void; onLost: (nodeId: string, hours: number | null) => void; onNote: (nodeId: string, text: string) => void; onSave: () => void; saving?: boolean; onClose: () => void }) {
  const slots = sessions.filter((x) => x.kind === 'SESSION');
  const halves = dayHalves(sessions);
  const mine = elements.filter((el) => (item.hours[el] ?? 0) > 0);
  const planned = mine.reduce((n, el) => n + (item.hours[el] ?? 0), 0);
  const actual = mine.reduce((n, el) => n + (hours[el] ?? item.hours[el] ?? 0), 0);
  const moved = item.planned && item.actual ? shift(item.planned.end, item.actual.end) : 0;
  // What it already says, so reopening it starts where it was left.
  const [kind, setKind] = useState<Deviation>(lost > 0 ? 'lost' : actual > planned ? 'over' : actual < planned ? 'short' : 'lost');
  const [custom, setCustom] = useState(false);
  const [ticks, setTicks] = useState<number[]>([]);
  const ticked = ticks.reduce((n, i) => n + Math.max(0, mins(slots[i]!.end) - mins(slots[i]!.start)) / 60, 0);
  // The figure the picker stands for: the time lost, the time over, or the hours it really took.
  const amount = kind === 'lost' ? lost : kind === 'over' ? Math.max(0, actual - planned) : actual;

  /**
   * One figure for the item, shared out across its elements as they were planned — a topic planned 2 h Learn and 1 h
   * Practical that really took 4.5 h reads 3 h Learn, 1.5 h Practical. The last one takes the rounding, so the parts
   * always add back up to the whole. `null` puts every element back to its planned hours.
   */
  const setTotal = (total: number | null) => {
    if (total === null) return mine.forEach((el) => onHours(item.nodeId, el, null));
    const want = Math.max(0, Math.round(total * 100) / 100);
    let left = want;
    mine.forEach((el, i) => {
      const share = i === mine.length - 1 ? left : Math.round(((want * (item.hours[el] ?? 0)) / planned) * 100) / 100;
      left = Math.round((left - share) * 100) / 100;
      onHours(item.nodeId, el, Math.max(0, share));
    });
  };
  /** The picked figure, written the way this kind of deviation is kept. Only one kind is held at a time. */
  const apply = (v: number) => {
    const n = Math.max(0, Math.round(v * 100) / 100);
    if (kind === 'lost') {
      setTotal(null);
      onLost(item.nodeId, n || null);
    } else {
      onLost(item.nodeId, null);
      setTotal(kind === 'over' ? planned + n : n);
    }
  };
  const clear = () => (setCustom(false), setTicks([]), setTotal(null), onLost(item.nodeId, null));
  const same = (ix: number[]) => ix.length > 0 && ix.length === ticks.length && ix.every((i) => ticks.includes(i));
  const pick = (label: string, hint: string, on: boolean, go: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={go}
      className={cx('inline-flex h-11 flex-col items-start justify-center rounded-8 border px-3 text-13 font-medium leading-tight', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}
    >
      {label}
      {hint && <span className={cx('num text-11 font-normal', on ? 'text-white/70' : 'text-ink-4')}>{hint}</span>}
    </button>
  );
  const changed = lost > 0 || actual !== planned;
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={580}
      title={`Deviation — ${item.title}`}
      description="What happened to it, and why. The calendar works the dates out from it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={onSave}>
            Save
          </Button>
        </>
      }
    >
      {!mine.length ? (
        <Notice tone="info">This item has no planned hours yet — plan them on the outline first (its ⋯ → Edit details and hours).</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="What happened">
            {() => (
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(DEVIATION) as Deviation[]).map((k) =>
                  pick(DEVIATION[k].label, '', kind === k, () => (setKind(k), setCustom(false), setTicks([]), clear())),
                )}
              </div>
            )}
          </Field>
          <Field label={DEVIATION[kind].hint} optional help="The morning, the afternoon, a whole day, or the sessions it took — as a hall is booked.">
            {() => (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {halves.map((g) => pick(g.label, `${g.time} · ${hrs(g.hours)} h`, !custom && same(g.slots), () => (setCustom(false), setTicks(g.slots), apply(g.hours))))}
                  {pick('Custom', custom && ticks.length ? `${ticks.length} session${ticks.length === 1 ? '' : 's'} · ${hrs(ticked)} h` : 'Pick the sessions', custom, () => setCustom((c) => !c))}
                  <span className="ml-auto flex items-center gap-1.5">
                    <Input aria-label={DEVIATION[kind].hint} type="number" min={0} max={500} step="0.5" value={String(amount)} onChange={(e) => (setCustom(false), setTicks([]), apply(Number(e.target.value)))} className={cx('h-9! w-[88px]! text-center', changed && 'border-ink! font-semibold')} />
                    <span className="text-13 text-ink-3">h</span>
                    {changed && (
                      <Button size="sm" variant="ghost" onClick={clear}>
                        Reset
                      </Button>
                    )}
                  </span>
                </div>
                {custom && (
                  <div className="flex flex-col gap-1.5 rounded-10 border border-line-soft p-2.5">
                    {slots.map((x, i) => {
                      const len = Math.max(0, mins(x.end) - mins(x.start)) / 60;
                      return (
                        <label key={x.id} className="flex items-center gap-2 text-13 text-ink-2">
                          <Checkbox
                            label={`${x.name}, ${fmt.clockRange(x.start, x.end)}`}
                            checked={ticks.includes(i)}
                            onChange={(v) => {
                              const next = v ? [...ticks, i] : ticks.filter((k) => k !== i);
                              setTicks(next);
                              apply(next.reduce((n, k) => n + Math.max(0, mins(slots[k]!.end) - mins(slots[k]!.start)) / 60, 0));
                            }}
                          />
                          <span className="min-w-0 flex-1 truncate">{x.name}</span>
                          <span className="num text-12 text-ink-4">{fmt.clockRange(x.start, x.end)}</span>
                          <span className="num w-[52px] text-right text-12 text-ink-3">{hrs(len)} h</span>
                        </label>
                      );
                    })}
                    <span className="num border-t border-line-soft pt-1.5 text-12 text-ink-3">
                      {ticks.length} session{ticks.length === 1 ? '' : 's'} · {hrs(ticked)} h
                    </span>
                  </div>
                )}
              </div>
            )}
          </Field>
          <Field label="Why it ran differently" optional help="Shown in Planned vs Actual, and in the calendar its students see.">
            {(id) => <Input id={id} value={note} maxLength={300} placeholder="A day lost to the college function, the class needed more practice …" onChange={(e) => onNote(item.nodeId, e.target.value)} />}
          </Field>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-10 bg-subtle px-3 py-2 text-12 text-ink-2">
            <span className="num">
              Taught: {hrs(planned)} → {hrs(actual)} h
              {actual !== planned && <b className={cx('ml-1 font-semibold', actual > planned ? 'text-danger' : 'text-warn-text')}>({actual > planned ? '+' : ''}{hrs(actual - planned)})</b>}
            </span>
            {lost > 0 && <span className="num font-semibold text-danger">{hrs(lost)} h lost</span>}
            <span className="num">
              Days: {item.planned ? `${dateLabel(item.planned.start)} – ${dateLabel(item.planned.end)}` : '—'} → {item.actual ? `${dateLabel(item.actual.start)} – ${dateLabel(item.actual.end)}` : '—'}
              {moved !== 0 && <b className="ml-1 font-semibold text-danger">({moved > 0 ? '+' : ''}{moved} day{Math.abs(moved) === 1 ? '' : 's'})</b>}
            </span>
          </div>
        </div>
      )}
    </Dialog>
  );
}

type Mode = 'planned' | 'actual' | 'compare';
/** How an item went against its plan, in Planned vs Actual. */
type Status = 'ontrack' | 'moved' | 'cancelled';
const STATUS: Record<Status, { label: string; dot: string }> = {
  ontrack: { label: 'On track', dot: 'bg-[#1C7A45]' },
  moved: { label: 'Rescheduled', dot: 'bg-[#C98A12]' },
  cancelled: { label: 'Cancelled', dot: 'bg-[#D1495B]' },
};
type View = 'topic' | 'day' | 'month';

function ScheduleView({ s, course, pending, notes, actualHours, actualLost, onNote, onHours, onLost, onSave, saving }: { s: Schedule; course: Course; pending?: boolean; notes?: Record<string, string>; actualHours?: ActualHours; actualLost?: Record<string, number>; onNote?: (nodeId: string, text: string) => void; onHours?: (nodeId: string, element: string, hours: number | null) => void; onLost?: (nodeId: string, hours: number | null) => void; onSave?: () => void; saving?: boolean }) {
  // "Actual" is its own schedule once a day is cancelled or an item ran for a different length.
  const changed = Object.keys(s.config.actualHours).length > 0 || Object.keys(s.config.actualLost).length > 0;
  const cancelled = s.config.deviations.length > 0 || changed;
  const [mode, setMode] = useState<Mode>(cancelled ? 'actual' : 'planned');
  const [view, setView] = useState<View>('topic');
  // Side by side only reads by topic; the day and month views show the actual dates then.
  const m: Mode = view === 'topic' || mode !== 'compare' ? mode : 'actual';
  const built = m === 'planned' ? s.planned : s.actual;
  const total = s.planned.total;
  // Only the elements something is planned for take a column.
  const elements = s.elements.filter((el) => s.items.some((i) => i.hours[el]));
  const elementTotal = elements.map((el) => s.items.reduce((n, i) => n + (i.hours[el] ?? 0), 0));
  const actualTotal = elements.map((el) => s.items.reduce((n, i) => n + (i.actualHours[el] ?? 0), 0));
  const plannedSum = elementTotal.reduce((a, b) => a + b, 0);
  const actualSum = actualTotal.reduce((a, b) => a + b, 0);
  const classDays = new Set(built.entries.map((e) => e.date)).size;
  const late = s.planned.end && s.actual.end ? shift(s.planned.end, s.actual.end) : 0;
  const slots = s.config.sessions.some((x) => x.kind === 'SESSION');

  // The calendar on the college's own report page (components/reports) — the same Fields / Layout / watermark / Export /
  // Print window as every other LMS print. By topic it prints the Planned vs Actual sheet; by day or month, the days.
  const [printing, setPrinting] = useState(false);
  const college = useMe().data?.college ?? null;
  const print = useMemo(() => {
    const sum = (x: Record<string, number>) => elements.reduce((n, el) => n + (x[el] ?? 0), 0);
    const leaves = s.items.filter((i) => !s.items.some((x) => x.path.startsWith(`${i.path}.`)));
    const moduleOf = (i: Item) => s.items.find((x) => x.path === i.path.split('.')[0]) ?? i;
    const span = (x: Span) => (x ? `${dateLabel(x.start)} – ${dateLabel(x.end)}` : null);
    const common = {
      filename: `${course.code}-calendar-${view === 'topic' ? 'by-topic' : m}`,
      college,
      meta: course.title,
      orientation: 'landscape' as const,
      summary: [
        ['Starts', dateLabel(s.config.startDate)],
        ['Ends', dateLabel(m === 'planned' ? s.planned.end : s.actual.end)],
        ['Hours', hrs(m === 'planned' || !changed ? plannedSum : actualSum)],
        ['Class days', classDays],
      ] as Array<[string, string | number]>,
    };
    if (view === 'topic') {
      const rows = leaves.map((i) => {
        const planned = sum(i.hours);
        const actual = sum(i.actualHours);
        const moved = i.planned && i.actual ? shift(i.planned.end, i.actual.end) : 0;
        const state: Status = planned > 0 && actual === 0 ? 'cancelled' : actual !== planned || moved !== 0 || i.lost > 0 ? 'moved' : 'ontrack';
        return {
          no: i.path,
          module: moduleOf(i) === i ? null : moduleOf(i).title,
          title: i.title,
          ...Object.fromEntries(elements.map((el) => [`el:${el}`, i.hours[el] ? hrs(i.hours[el]!) : null])),
          planned: planned ? hrs(planned) : null,
          actualH: planned || actual ? hrs(actual) : null,
          deviation: actual === planned ? null : `${actual > planned ? '+' : ''}${hrs(actual - planned)}`,
          lost: i.lost ? hrs(i.lost) : null,
          plannedDays: span(i.planned),
          actualDays: span(i.actual),
          moved: moved === 0 ? null : `${moved > 0 ? '+' : ''}${moved} day${Math.abs(moved) === 1 ? '' : 's'}`,
          status: STATUS[state].label,
          reason: notes?.[i.nodeId] ?? i.note ?? null,
        };
      });
      return printable({
        ...common,
        id: 'lms-calendar-by-topic',
        title: `${course.code} — program calendar`,
        columns: [
          { key: 'no', label: '#' },
          { key: 'module', label: 'Module' },
          { key: 'title', label: 'Topic' },
          ...elements.map((el) => ({ key: `el:${el}`, label: `${el} (h)`, num: true })),
          { key: 'planned', label: 'Planned (h)', num: true },
          { key: 'actualH', label: 'Actual (h)', num: true },
          { key: 'deviation', label: 'Deviation (h)', num: true },
          { key: 'lost', label: 'Time lost (h)', num: true },
          { key: 'plannedDays', label: 'Planned dates' },
          { key: 'actualDays', label: 'Actual dates' },
          { key: 'moved', label: 'Moved' },
          { key: 'status', label: 'Status' },
          { key: 'reason', label: 'Reason' },
        ],
        rows,
        filters: mode === 'compare' ? 'Planned vs Actual' : mode === 'planned' ? 'Planned' : 'Actual',
        counts: `${rows.length} topic${rows.length === 1 ? '' : 's'}`,
        rowNoun: ['topic', 'topics'],
        empty: 'Nothing planned yet.',
        nameKey: 'title',
      });
    }
    const days = [
      ...built.entries.map((e) => ({ date: e.date, day: WEEKDAY[dayOf(e.date)]!, session: e.session, start: e.start, end: e.end, minutes: e.minutes, no: e.path, title: e.title, element: e.element })),
      ...built.skipped.map((x) => ({ date: x.date, day: WEEKDAY[dayOf(x.date)]!, session: null, start: null, end: null, minutes: null, no: null, title: `No class — ${x.reason}`, element: null })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? ''));
    return printable({
      ...common,
      id: 'lms-calendar-by-day',
      title: `${course.code} — ${m === 'planned' ? 'planned' : 'actual'} calendar`,
      columns: [
        { key: 'date', label: 'Date' },
        { key: 'day', label: 'Day' },
        { key: 'session', label: 'Session' },
        { key: 'start', label: 'Starts' },
        { key: 'end', label: 'Ends' },
        { key: 'minutes', label: 'Minutes', num: true },
        { key: 'no', label: 'Item' },
        { key: 'title', label: 'Title' },
        { key: 'element', label: 'Element' },
      ],
      rows: days,
      filters: m === 'planned' ? 'Planned' : 'Actual',
      counts: `${days.length} session${days.length === 1 ? '' : 's'} · ${classDays} class day${classDays === 1 ? '' : 's'}`,
      rowNoun: ['session', 'sessions'],
      empty: 'Nothing scheduled yet.',
      nameKey: 'title',
    });
  }, [s, course, view, m, mode, elements, built, classDays, changed, plannedSum, actualSum, notes, college]);

  const exportCsv = () => {
    if (view === 'topic') {
      download(`${course.code}-calendar-by-topic.csv`, [
        ['Item', 'Title', ...elements.map((el) => `${el} (h)`), 'Planned total (h)', 'Actual total (h)', 'Difference (h)', 'Planned start', 'Planned end', 'Actual start', 'Actual end'],
        ...s.items.map((i) => {
          const p = elements.reduce((n, el) => n + (i.hours[el] ?? 0), 0);
          const a = elements.reduce((n, el) => n + (i.actualHours[el] ?? 0), 0);
          return [i.path, i.title, ...elements.map((el) => (i.hours[el] ? hrs(i.hours[el]!) : '')), p ? hrs(p) : '', p || a ? hrs(a) : '', a === p ? '' : hrs(a - p), i.planned?.start ?? '', i.planned?.end ?? '', i.actual?.start ?? '', i.actual?.end ?? ''];
        }),
      ]);
      return;
    }
    const rows: Array<Array<string | number>> = built.entries.map((e) => [e.date, WEEKDAY[dayOf(e.date)]!, e.session, e.start, e.end, e.minutes, e.path, e.title, e.element]);
    for (const x of built.skipped) rows.push([x.date, WEEKDAY[dayOf(x.date)]!, '', '', '', 0, '', `No class — ${x.reason}`, '']);
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[3]).localeCompare(String(b[3])));
    download(`${course.code}-calendar-${m}.csv`, [['Date', 'Day', 'Session', 'Starts', 'Ends', 'Minutes', 'Item', 'Title', 'Element'], ...rows]);
  };

  return (
    <div className={cx('flex flex-col gap-3 transition-opacity', pending && 'opacity-70')} aria-busy={pending || undefined}>
      <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Starts" value={dateLabel(s.config.startDate)} note={s.config.startDate ? WEEKDAY[dayOf(s.config.startDate)] : 'Not set'} />
        <Stat label="Ends" value={dateLabel(m === 'planned' ? s.planned.end : s.actual.end)} note={cancelled && late > 0 ? (m === 'planned' ? `Actually ${dateLabel(s.actual.end)} (+${late} day${late === 1 ? '' : 's'})` : `Planned ${dateLabel(s.planned.end)} (+${late} day${late === 1 ? '' : 's'})`) : s.planned.end ? 'As planned' : '—'} />
        <Stat
          label={changed ? 'Hours' : 'Planned hours'}
          value={hrs(m === 'planned' || !changed ? plannedSum : actualSum)}
          note={!plannedSum ? 'None yet' : changed ? `Planned ${hrs(plannedSum)} · actual ${hrs(actualSum)}${actualSum === plannedSum ? '' : ` (${actualSum > plannedSum ? '+' : ''}${hrs(actualSum - plannedSum)})`}` : elements.map((el, i) => `${el} ${hrs(elementTotal[i]!)}`).join(' · ')}
        />
        <Stat label="Class days" value={classDays} note={`${built.skipped.length} skipped (holidays${m === 'planned' ? '' : ', cancelled'})`} />
      </div>
      {!s.config.startDate ? (
        <Notice tone="info">Pick the start date to build the schedule.</Notice>
      ) : !slots ? (
        <Notice tone="info">Add at least one session to the day’s timetable.</Notice>
      ) : !total ? (
        <Notice tone="info">No planned hours yet — plan each outline item’s hours, element by element, in the Outline (an item’s ⋯ → Edit details and hours).</Notice>
      ) : built.unplaced > 0 ? (
        <Notice tone="warn">{length(built.unplaced)} don’t fit within two years of sessions — add sessions or working days.</Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<View>
          label="Calendar view"
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'topic', label: 'By topic' },
            { value: 'day', label: 'By day' },
            { value: 'month', label: 'Month' },
          ]}
        />
        <Segmented<Mode>
          label="Which dates"
          size="sm"
          value={m}
          onChange={setMode}
          options={[{ value: 'planned', label: 'Planned' }, { value: 'actual', label: cancelled ? 'Actual' : 'Actual (same)' }, ...(view === 'topic' ? [{ value: 'compare' as const, label: 'Planned vs Actual' }] : [])]}
        />
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" icon="file" disabled={!s.items.length} onClick={() => setPrinting(true)}>
            Print / PDF
          </Button>
          <Button size="sm" variant="ghost" icon="download" disabled={!s.items.length} onClick={exportCsv}>
            Export CSV
          </Button>
        </span>
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
      {view === 'topic' ? (
        <TopicTable s={s} elements={elements} mode={mode} notes={notes} actualHours={actualHours} actualLost={actualLost} onNote={onNote} onHours={onHours} onLost={onLost} onSave={onSave} saving={saving} />
      ) : view === 'day' ? <ByDay built={built} /> : <Month s={s} built={built} mode={m} />}
    </div>
  );
}


/**
 * The course item by item: the module its topics sit under, the hours it was given, and the days it runs on with the
 * time it takes in each. One table, read three ways:
 *  - Planned: the course as it was laid out, and nothing more;
 *  - Actual: how it really went, with a Deviation to record against each row — the + opens the window;
 *  - Planned vs Actual: both date pairs side by side, with the deviations read back, changing nothing.
 *
 * In the last two a row reads On track while it ran as planned, Rescheduled once its hours or its days moved, and
 * Cancelled when it didn't run at all.
 */
function TopicTable({ s, elements, mode, notes, actualHours, actualLost, onNote, onHours, onLost, onSave, saving }: { s: Schedule; elements: string[]; mode: Mode; notes?: Record<string, string>; actualHours?: ActualHours; actualLost?: Record<string, number>; onNote?: (nodeId: string, text: string) => void; onHours?: (nodeId: string, element: string, hours: number | null) => void; onLost?: (nodeId: string, hours: number | null) => void; onSave?: () => void; saving?: boolean }) {
  if (!s.items.length) return <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">No outline yet — build it in the Outline tab.</p>;
  // Planned reads the course as it was laid out, so it has no Deviation to show and nothing to mark as off track.
  const asPlanned = mode === 'planned';
  const compare = mode === 'compare';
  const sum = (h: Record<string, number>) => elements.reduce((n, el) => n + (h[el] ?? 0), 0);
  // One row per item at the foot of the outline; the item above it in the tree names the module column.
  const leaves = s.items.filter((i) => !s.items.some((x) => x.path.startsWith(`${i.path}.`)));
  const moduleOf = (i: Item) => s.items.find((x) => x.path === i.path.split('.')[0]) ?? i;
  const rows = leaves.map((i) => {
    const planned = sum(i.hours);
    const actual = sum(i.actualHours);
    const moved = i.planned && i.actual ? shift(i.planned.end, i.actual.end) : 0;
    const state: Status = planned > 0 && actual === 0 ? 'cancelled' : actual !== planned || moved !== 0 || i.lost > 0 ? 'moved' : 'ontrack';
    return { i, planned, actual, moved, state, module: moduleOf(i) };
  });
  const noteOf = (i: Item) => notes?.[i.nodeId] ?? i.note;
  // The row whose deviation window is open.
  const [openFor, setOpenFor] = useState<string | null>(null);
  // Actual is where a deviation is recorded; Planned vs Actual reads the two side by side and changes nothing.
  const edit = mode === 'actual' && !!onNote && !!onHours && !!onLost && !!onSave;
  /** The days an item really runs on, with the time it takes in each — "30 Sept (9:00 AM – 10:00 AM)". */
  const dayLines = (entries: Entry[], nodeId: string) => {
    const byDay = new Map<string, { start: string; end: string }>();
    for (const e of entries.filter((x) => x.nodeId === nodeId)) {
      const had = byDay.get(e.date);
      byDay.set(e.date, { start: had ? (had.start < e.start ? had.start : e.start) : e.start, end: had && had.end > e.end ? had.end : e.end });
    }
    return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, t]) => `${fmt.date(at(date))} (${fmt.clockRange(t.start, t.end)})`);
  };
  const dateCell = (d: string | undefined, tone: string) => (d ? <span className={cx('num inline-flex items-center rounded-6 px-2 py-1 text-12 font-semibold', tone)}>{fmt.date(at(d))}</span> : <span className="text-ink-4">—</span>);
  return (
    <div className="flex flex-col gap-2">
      <div className={cx('flex flex-wrap items-center gap-4 text-12 text-ink-2', asPlanned && 'hidden')}>
        {(Object.keys(STATUS) as Status[]).map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={cx('h-2.5 w-2.5 rounded-full', STATUS[k].dot)} aria-hidden="true" />
            {STATUS[k].label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[980px] border-collapse text-13">
          <thead>
            <tr className="text-white">
              <th rowSpan={2} className="w-10 border border-[#2F3A4A] bg-[#3B4858] px-2 py-2 text-center font-semibold">#</th>
              <th rowSpan={2} className="w-[170px] border border-[#2F3A4A] bg-[#3B4858] px-3 py-2 text-left font-semibold">Module</th>
              <th rowSpan={2} className="border border-[#2F3A4A] bg-[#3B4858] px-3 py-2 text-left font-semibold">Topic</th>
              <th rowSpan={compare ? 2 : 1} className="w-[96px] border border-[#8A6212] bg-[#A4761A] px-2 py-2 text-center font-semibold">Total Hours</th>
              {compare ? (
                <>
                  <th colSpan={2} className="border border-[#2C5D86] bg-[#36719F] px-3 py-2 text-center font-semibold">Planned</th>
                  <th colSpan={2} className="border border-[#1F6346] bg-[#277954] px-3 py-2 text-center font-semibold">Actual</th>
                </>
              ) : (
                <>
                  <th className="w-[160px] border border-[#1F6346] bg-[#277954] px-3 py-2 text-center font-semibold">Start Date</th>
                  <th className="w-[200px] border border-[#4B3A86] bg-[#5C4AA0] px-3 py-2 text-center font-semibold">End Date</th>
                </>
              )}
              {!asPlanned && <th rowSpan={compare ? 2 : 1} className="w-[220px] border border-[#8E3D4A] bg-[#A4505D] px-3 py-2 text-center font-semibold">Deviation</th>}
            </tr>
            {compare && (
              <tr className="text-12">
                <th className="w-[130px] border border-[#2C5D86] bg-[#DCEBF7] px-3 py-1.5 text-center font-semibold text-[#1F4C70]">Start Date</th>
                <th className="w-[130px] border border-[#2C5D86] bg-[#DCEBF7] px-3 py-1.5 text-center font-semibold text-[#1F4C70]">End Date</th>
                <th className="w-[130px] border border-[#1F6346] bg-[#DCF0E4] px-3 py-1.5 text-center font-semibold text-[#1C5F42]">Start Date</th>
                <th className="w-[130px] border border-[#1F6346] bg-[#DCF0E4] px-3 py-1.5 text-center font-semibold text-[#1C5F42]">End Date</th>
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map((r, k) => {
              const first = k === 0 || rows[k - 1]!.module.nodeId !== r.module.nodeId;
              let span = 0;
              if (first) for (let j = k; j < rows.length && rows[j]!.module.nodeId === r.module.nodeId; j++) span++;
              const late = r.moved > 0;
              return (
                <tr key={r.i.nodeId} className={cx(k % 2 ? 'bg-[#FBFBFA]' : 'bg-white', r.state === 'cancelled' && 'opacity-70')}>
                  <td className="num border border-line px-2 py-2 text-center text-12 text-ink-3">{k + 1}</td>
                  {first && (
                    <td rowSpan={span} className="border border-line bg-[#FDEBD8] px-3 py-2 text-center align-middle text-13 font-semibold text-[#1F4C96]">
                      {r.module.title}
                    </td>
                  )}
                  <td className="border border-line px-3 py-2 text-ink">
                    <span className="flex items-center gap-2">
                      {!asPlanned && <span className={cx('h-2 w-2 shrink-0 rounded-full', STATUS[r.state].dot)} title={STATUS[r.state].label} />}
                      <span className="min-w-0 truncate">{r.i.title}</span>
                    </span>
                  </td>
                  <td className="num border border-line bg-[#FFF8DF] px-2 py-2 text-center font-semibold text-ink">
                    {r.planned ? hrs(r.planned) : ''}
                    {!asPlanned && r.actual !== r.planned && <span className={cx('ml-1 text-11 font-semibold', r.actual > r.planned ? 'text-danger' : 'text-warn-text')}>→ {hrs(r.actual)}</span>}
                  </td>
                  {compare && (
                    <>
                      <td className="border border-line bg-[#F4F9FD] px-3 py-2 text-center">{dateCell(r.i.planned?.start, 'bg-[#DCEBF7] text-[#1F4C70]')}</td>
                      <td className="border border-line bg-[#F4F9FD] px-3 py-2 text-center">{dateCell(r.i.planned?.end, 'bg-[#DCEBF7] text-[#1F4C70]')}</td>
                    </>
                  )}
                  <td className="border border-line bg-[#F5FBF7] px-3 py-2 text-center">{dateCell((asPlanned ? r.i.planned : r.i.actual)?.start, 'bg-[#DCF0E4] text-[#1C5F42]')}</td>
                  <td className="border border-line bg-[#F5FBF7] px-3 py-2 text-center align-top">
                    {dateCell((asPlanned ? r.i.planned : r.i.actual)?.end, late && !asPlanned ? 'bg-[#FDE6D8] text-[#A4501A]' : 'bg-[#DCF0E4] text-[#1C5F42]')}
                    {/* The days it really runs on, each with the time it takes there — Planned vs Actual keeps to the dates. */}
                    {!compare &&
                      dayLines(asPlanned ? s.planned.entries : s.actual.entries, r.i.nodeId).map((line) => (
                        <span key={line} className="num mt-0.5 block text-11 text-ink-3">
                          {line}
                        </span>
                      ))}
                  </td>
                  {!asPlanned && (
                  <td className="border border-line px-2 py-2 text-center align-middle">
                    {edit ? (
                      <button
                        type="button"
                        aria-label={`${noteOf(r.i) || r.state !== 'ontrack' ? 'Change the' : 'Add a'} deviation for ${r.i.title}`}
                        onClick={() => setOpenFor(r.i.nodeId)}
                        className={cx(
                          'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full border px-2 text-12 font-medium',
                          r.state === 'ontrack' && !noteOf(r.i) ? 'border-dashed border-[#D9A3AB] text-[#A4505D] hover:bg-[#FDEEF0]' : 'border-[#A4505D] bg-[#FDEEF0] text-[#8E3D4A]',
                        )}
                      >
                        {r.state === 'ontrack' && !noteOf(r.i) ? (
                          <Icon name="plus" size={13} strokeWidth={3} />
                        ) : (
                          <>{late ? `+${r.moved} d` : r.state === 'cancelled' ? 'Cancelled' : r.i.lost > 0 ? `${hrs(r.i.lost)} h lost` : `${r.actual > r.planned ? '+' : ''}${hrs(r.actual - r.planned)} h`}</>
                        )}
                      </button>
                    ) : (
                      <span className="text-12 text-ink-2">{noteOf(r.i) || (late ? `+${r.moved} day${r.moved === 1 ? '' : 's'}` : '—')}</span>
                    )}
                    {edit && noteOf(r.i) && <span className="mt-1 block truncate text-11 text-ink-3" title={noteOf(r.i)}>{noteOf(r.i)}</span>}
                  </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {openFor && edit && (
        <DeviationDialog
          item={s.items.find((i) => i.nodeId === openFor)!}
          elements={elements}
          sessions={s.config.sessions}
          note={noteOf(s.items.find((i) => i.nodeId === openFor)!)}
          hours={actualHours?.[openFor] ?? {}}
          lost={actualLost ? (actualLost[openFor] ?? 0) : s.items.find((i) => i.nodeId === openFor)!.lost}
          onLost={onLost!}
          onSave={() => (onSave!(), setOpenFor(null))}
          saving={saving}
          onHours={onHours!}
          onNote={onNote!}
          onClose={() => setOpenFor(null)}
        />
      )}
    </div>
  );
}

/** An element's tag. Its tone comes from its name, so the same element always reads the same wherever it shows. */
const ELEMENT_TONES = ['bg-[#EEF2FF] text-[#3B4BA8]', 'bg-accent-row text-accent-ink', 'bg-warn-wash text-warn-text', 'bg-[#E7F6EC] text-[#1C7A45]', 'bg-[#FDEBF6] text-[#A33A84]', 'bg-[#FFF1E2] text-[#9A4A0C]'];
function ElementPill({ element }: { element: string }) {
  const tone = ELEMENT_TONES[[...element].reduce((n, c) => n + c.charCodeAt(0), 0) % ELEMENT_TONES.length]!;
  return <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-1.5 text-11 font-medium', tone)}>{element}</span>;
}

function ByDay({ built }: { built: Built }) {
  const days = useMemo(() => {
    const map = new Map<string, { entries: Entry[]; off?: string }>();
    for (const e of built.entries) map.set(e.date, { entries: [...(map.get(e.date)?.entries ?? []), e] });
    for (const x of built.skipped) map.set(x.date, { entries: [], off: x.reason });
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [built]);
  if (!days.length) return <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">Nothing scheduled yet.</p>;
  return (
    <div className="flex flex-col gap-2">
      {days.map(([date, d]) => (
        <section key={date} className={cx('rounded-10 border', d.off ? 'border-dashed border-card bg-subtle' : 'border-card bg-white')}>
          <header className="flex items-center gap-2 px-3 py-2">
            <span className="num text-13 font-semibold text-ink">{dayLabel(date)}</span>
            {d.off ? <span className={cx('text-12', d.off.startsWith('Cancelled') ? 'text-danger' : 'text-ink-3')}>No class — {d.off}</span> : <span className="num ml-auto text-12 text-ink-3">{length(d.entries.reduce((n, e) => n + e.minutes, 0))}</span>}
          </header>
          {d.entries.length > 0 && (
            <ul className="flex flex-col border-t border-line-soft">
              {d.entries.map((e, k) => (
                <li key={k} className="flex items-center gap-3 border-b border-line-soft px-3 py-1.5 text-13 last:border-0 max-[640px]:flex-wrap">
                  <span className="num w-[150px] shrink-0 text-12 text-ink-3">{fmt.clockRange(e.start, e.end)}</span>
                  <span className="w-[90px] shrink-0 truncate text-12 text-ink-4">{e.session}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="num mr-1.5 text-12 text-ink-4">{e.path}</span>
                    {e.title}
                  </span>
                  <ElementPill element={e.element} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function Month({ s, built, mode }: { s: Schedule; built: Built; mode: Mode }) {
  const first = s.config.startDate ?? isoOf(new Date());
  const last = [built.end, s.planned.end, s.actual.end].filter(Boolean).sort().at(-1) ?? first;
  const months = useMemo(() => {
    const out: string[] = [];
    for (let y = Number(first.slice(0, 4)), mo = Number(first.slice(5, 7)); `${y}-${String(mo).padStart(2, '0')}` <= last.slice(0, 7) && out.length < 25; mo === 12 ? (y++, (mo = 1)) : mo++) out.push(`${y}-${String(mo).padStart(2, '0')}`);
    return out.length ? out : [first.slice(0, 7)];
  }, [first, last]);
  const [k, setK] = useState(0);
  const month = months[Math.min(k, months.length - 1)]!;
  const byDate = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of built.entries) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return map;
  }, [built]);
  const skipped = new Map(built.skipped.map((x) => [x.date, x.reason]));
  const holiday = new Map(s.holidays.map((h) => [h.date, h.title]));
  const cancelledLater = new Map(s.config.deviations.map((d) => [d.date, d.reason]));
  const start = at(`${month}-01`);
  const lead = (start.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const today = isoOf(new Date());
  return (
    <div className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" icon="chevLeft" aria-label="Previous month" disabled={k === 0} onClick={() => setK((x) => Math.max(0, x - 1))} />
        <span className="min-w-[140px] text-center text-14 font-semibold text-ink">{new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start)}</span>
        <Button size="sm" variant="ghost" icon="chevRight" aria-label="Next month" disabled={k >= months.length - 1} onClick={() => setK((x) => Math.min(months.length - 1, x + 1))} />
        <span className="ml-auto flex flex-wrap items-center gap-3 text-115 text-ink-3">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#F3F0FF]" /> Holiday
          </span>
          {mode !== 'planned' && (
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-danger-wash" /> Cancelled
            </span>
          )}
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-subtle" /> Not a working day
          </span>
        </span>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[640px] grid-cols-7 gap-1">
          {WEEK.map((d) => (
            <span key={d} className="px-1.5 text-115 font-medium text-ink-4">
              {WEEKDAY[d]}
            </span>
          ))}
          {cells.map((date, i) => {
            if (!date) return <span key={`x${i}`} />;
            const list = byDate.get(date) ?? [];
            const off = skipped.get(date);
            const isHoliday = holiday.has(date);
            const isCancelled = mode !== 'planned' && cancelledLater.has(date);
            const working = s.config.workingDays.includes(dayOf(date));
            const lines = [...new Map(list.map((e) => [`${e.nodeId}:${e.element}`, e])).values()];
            return (
              <div
                key={date}
                title={off ?? (list.length ? list.map((e) => `${fmt.clockRange(e.start, e.end)}  ${e.path} ${e.title} — ${e.element}`).join('\n') : undefined)}
                className={cx('flex min-h-[84px] flex-col gap-0.5 rounded-8 border p-1.5 text-115', isCancelled ? 'border-danger/30 bg-danger-wash' : isHoliday ? 'border-transparent bg-[#F3F0FF]' : !working ? 'border-transparent bg-subtle' : 'border-line-soft', date === today && 'ring-1 ring-ink')}
              >
                <span className={cx('num font-medium', list.length ? 'text-ink' : 'text-ink-4')}>{Number(date.slice(8))}</span>
                {isCancelled ? (
                  <span className="truncate text-danger">Cancelled — {cancelledLater.get(date)}</span>
                ) : isHoliday ? (
                  <span className="truncate text-[#5B45B0]">{holiday.get(date)}</span>
                ) : null}
                {lines.slice(0, 2).map((e) => (
                  <span key={`${e.nodeId}:${e.element}`} className="flex min-w-0 items-center gap-1">
                    <ElementPill element={e.element} />
                    <span className="truncate text-ink-2">
                      {e.path} {e.title}
                    </span>
                  </span>
                ))}
                {lines.length > 2 && <span className="text-ink-4">+{lines.length - 2} more</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
