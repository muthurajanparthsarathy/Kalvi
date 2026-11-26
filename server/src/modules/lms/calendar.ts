/**
 * LMS — a course's program calendar. Its teacher sets the day's sessions (and breaks), the start date, the working days
 * and any days cancelled since; the schedule is worked out from those and the outline's planned hours (setup.ts):
 * walking the outline in order, each item's hours element by element (Learn, Practical, Practice …) fill
 * the sessions day by day, skipping days that aren't working days and the College Calendar's holidays and vacations.
 * "Planned" is the course as it was laid out. "Actual" is how it really went: it skips the days cancelled since, and
 * takes an item's element for as long as it really ran (`actualHours`) rather than as long as it was given — a topic
 * that overran, or one cut short by leave. Both are worked out the same way, so the two can be read side by side.
 *
 * The actual schedule never runs ahead of the plan: a topic waits for the day it was planned for, however much time
 * the one before it gave back. Nobody teaches next week's topic because this morning's finished early — the rest of
 * the day is simply free. So a date only ever moves later, pushed there by an overrun or by time lost — `actualLost`,
 * the teaching time no class happened in at all. Lost time still passes: it takes its place in the sessions with
 * nothing taught in it, so the item it is against, and everything after, move later by that much. Students see the calendar once it's
 * published (and the course is). Changing it: whoever may edit the course's outline.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { errors } from '../../lib/errors.js';
import { actor, bad, courseAccess, needCourse, type Ctx } from './common.js';
import { elementsOf, hoursOf, pedagogyOf, type Pedagogy } from './setup.js';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time, like 09:30');
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export const calendarInput = z
  .object({
    startDate: isoDay.nullish(),
    sessions: z
      .array(z.object({ id: z.string().trim().min(1).max(20), kind: z.enum(['SESSION', 'BREAK']), name: z.string().trim().min(1, 'Name it').max(60), start: hhmm, end: hhmm }))
      .max(20)
      .default([]),
    workingDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one working day').max(7),
    deviations: z.array(z.object({ date: isoDay, reason: z.string().trim().min(1, 'Give the reason').max(200) })).max(300).default([]),
    /** What an item's elements really took, where it differed from the plan: { "<node id>": { "<element>": hours } }. */
    actualHours: z.record(z.string().min(1), z.record(z.string().trim().min(1).max(60), z.coerce.number().min(0).max(500))).default({}),
    /** Why an item ran differently, shown in Planned vs Actual: { "<node id>": "reason" }. */
    actualNotes: z.record(z.string().min(1), z.string().trim().max(300)).default({}),
    /** Teaching time no class happened in, by item: { "<node id>": hours }. It still passes, pushing what follows later. */
    actualLost: z.record(z.string().min(1), z.coerce.number().min(0).max(500)).default({}),
    published: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    const sorted = [...v.sessions].map((s, i) => ({ ...s, i })).sort((a, b) => minutes(a.start) - minutes(b.start));
    // Against whichever earlier row runs latest, so a long one is caught overlapping every row it covers.
    let latest: (typeof sorted)[number] | undefined;
    for (const s of sorted) {
      if (minutes(s.end) <= minutes(s.start)) c.addIssue({ code: 'custom', path: ['sessions', s.i, 'end'], message: 'Ends after it starts' });
      if (latest && minutes(s.start) < minutes(latest.end)) c.addIssue({ code: 'custom', path: ['sessions', s.i, 'start'], message: `Overlaps ${latest.name}` });
      if (!latest || minutes(s.end) > minutes(latest.end)) latest = s;
    }
    const days = v.deviations.map((d) => d.date);
    if (new Set(days).size !== days.length) c.addIssue({ code: 'custom', path: ['deviations'], message: 'A day is cancelled twice' });
  });
export type CalendarConfig = z.infer<typeof calendarInput>;

type Session = CalendarConfig['sessions'][number];
const DEFAULT_SESSIONS: Session[] = [
  { id: 's1', kind: 'SESSION', name: 'Session 1', start: '09:00', end: '10:30' },
  { id: 'b1', kind: 'BREAK', name: 'Tea break', start: '10:30', end: '10:45' },
  { id: 's2', kind: 'SESSION', name: 'Session 2', start: '10:45', end: '12:15' },
  { id: 'b2', kind: 'BREAK', name: 'Lunch', start: '12:15', end: '13:00' },
  { id: 's3', kind: 'SESSION', name: 'Session 3', start: '13:00', end: '14:30' },
];

/** The outline in reading order (parents before children, siblings in their order), numbered 1, 1.1, 1.1.1 … */
type Node = { id: string; parentId: string | null; level: number; title: string; sortOrder: number; hours: unknown };
function inOrder(nodes: Node[]) {
  const kids = new Map<string | null, Node[]>();
  for (const n of nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  for (const list of kids.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
  const out: Array<Node & { path: string }> = [];
  const walk = (parent: string | null, prefix: string) =>
    (kids.get(parent) ?? []).forEach((n, i) => {
      const path = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      out.push({ ...n, path });
      walk(n.id, path);
    });
  walk(null, '');
  return out;
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
/** No calendar runs on for ever: two years of days at most. */
const MAX_DAYS = 731;

export type Entry = { date: string; session: string; start: string; end: string; nodeId: string; path: string; title: string; level: number; element: string; minutes: number };
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * The schedule: each item's hours across the sessions of the working days from the start date (skipping `off` days).
 * `real` is the actual hours by item and element — where it has a figure, that is how long the element ran; where it
 * doesn't, the planned hours stand. An element given 0 actual hours didn't run at all, so it takes no time.
 */
function build(cfg: CalendarConfig, outline: Array<Node & { path: string }>, pedagogy: Pedagogy, off: Map<string, string>, real?: CalendarConfig['actualHours'], notBefore?: Map<string, string>, lost?: CalendarConfig['actualLost']) {
  const elements = elementsOf(pedagogy);
  const queue = outline.flatMap((n) => {
    const h = hoursOf(n.hours);
    const taught = elements
      .map((e) => ({ node: n, element: e.name, hours: real?.[n.id]?.[e.name] ?? h[e.stage][e.name] ?? 0 }))
      .filter((q) => q.hours > 0)
      .map((q) => ({ node: q.node, element: q.element, minutes: Math.round(q.hours * 60), lost: false }));
    // Time no class happened in comes first: the item waits behind it, as it did in the room.
    const gone = Math.round((lost?.[n.id] ?? 0) * 60);
    return gone > 0 ? [{ node: n, element: '', minutes: gone, lost: true }, ...taught] : taught;
  });
  const slots = cfg.sessions.filter((s) => s.kind === 'SESSION').sort((a, b) => minutes(a.start) - minutes(b.start));
  // Lost time fills the day but teaches nothing, so it is no part of the hours a course comes to.
  const total = queue.reduce((n, q) => n + (q.lost ? 0 : q.minutes), 0);
  const entries: Entry[] = [];
  const skipped: Array<{ date: string; reason: string }> = [];
  if (!cfg.startDate || !slots.length || !queue.length) return { entries, skipped, end: null as string | null, unplaced: total, total };
  let qi = 0;
  let left = queue[0]!.minutes;
  let day = new Date(`${cfg.startDate}T00:00:00Z`);
  /** Whether what's next was planned for a day still to come, so today can give it no time. */
  const waits = (key: string) => {
    const q = qi < queue.length ? queue[qi] : undefined;
    return !!q && (notBefore?.get(`${q.node.id}|${q.element}`) ?? key) > key;
  };
  for (let i = 0; i < MAX_DAYS && qi < queue.length; i++, day = addDays(day, 1)) {
    const key = dayKey(day);
    if (!cfg.workingDays.includes(day.getUTCDay())) continue;
    const why = off.get(key);
    if (why) {
      skipped.push({ date: key, reason: why });
      continue;
    }
    for (const slot of slots) {
      // What's next belongs to a later day: the rest of today stays free rather than pulling the course forward.
      if (waits(key)) break;
      let t = minutes(slot.start);
      const stop = minutes(slot.end);
      while (t < stop && qi < queue.length && !waits(key)) {
        const q = queue[qi]!;
        const take = Math.min(left, stop - t);
        if (!q.lost) entries.push({ date: key, session: slot.name, start: clock(t), end: clock(t + take), nodeId: q.node.id, path: q.node.path, title: q.node.title, level: q.node.level, element: q.element, minutes: take });
        t += take;
        left -= take;
        if (left === 0 && ++qi < queue.length) left = queue[qi]!.minutes;
      }
    }
  }
  const placed = entries.reduce((n, e) => n + e.minutes, 0);
  return { entries, skipped, end: entries.at(-1)?.date ?? null, unplaced: total - placed, total };
}

/** The College Calendar's holidays and vacations from a day on (two years), by day. */
export async function holidays(collegeId: string, from: string | null | undefined) {
  const out = new Map<string, string>();
  if (!from) return out;
  const start = new Date(`${from}T00:00:00Z`);
  const rows = await prisma.collegeCalendarEntry.findMany({
    where: { collegeId, type: { in: ['HOLIDAY', 'VACATION'] }, toDate: { gte: start }, fromDate: { lte: addDays(start, MAX_DAYS) } },
    select: { title: true, fromDate: true, toDate: true },
  });
  for (const r of rows) for (let d = r.fromDate; d <= r.toDate; d = addDays(d, 1)) out.set(dayKey(d), r.title);
  return out;
}

/** Each outline item's hours — planned and as they really ran — and its first and last day, planned and actual. */
function byItem(outline: Array<Node & { path: string }>, pedagogy: Pedagogy, planned: Entry[], actual: Entry[], real: CalendarConfig['actualHours']) {
  const elements = elementsOf(pedagogy);
  const span = (list: Entry[], id: string) => {
    const mine = list.filter((e) => e.nodeId === id);
    return mine.length ? { start: mine[0]!.date, end: mine.at(-1)!.date } : null;
  };
  // A parent spans its own hours and everything under it.
  const under = (n: Node & { path: string }) => outline.filter((x) => x.path === n.path || x.path.startsWith(`${n.path}.`)).map((x) => x.id);
  const range = (list: Entry[], ids: string[]) => {
    const mine = list.filter((e) => ids.includes(e.nodeId));
    return mine.length ? { start: mine[0]!.date, end: mine.at(-1)!.date } : null;
  };
  return outline.map((n) => {
    const h = hoursOf(n.hours);
    const ids = under(n);
    return {
      nodeId: n.id,
      path: n.path,
      title: n.title,
      level: n.level,
      hours: Object.fromEntries(elements.map((e) => [e.name, h[e.stage][e.name] ?? 0])) as Record<string, number>,
      // How long each element really ran. Nothing set for it: as planned.
      actualHours: Object.fromEntries(elements.map((e) => [e.name, real[n.id]?.[e.name] ?? h[e.stage][e.name] ?? 0])) as Record<string, number>,
      own: span(planned, n.id),
      planned: range(planned, ids),
      actual: range(actual, ids),
    };
  });
}

export async function scheduleFor(ctx: Ctx, courseId: string, cfg: CalendarConfig, pedagogy: unknown) {
  const [nodes, off] = await Promise.all([
    prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true, level: true, title: true, sortOrder: true, hours: true } }),
    holidays(ctx.collegeId, cfg.startDate),
  ]);
  const outline = inOrder(nodes);
  const p = pedagogyOf(pedagogy);
  const cancelled = new Map(cfg.deviations.map((d) => [d.date, `Cancelled — ${d.reason}`]));
  // Only the items the course still has, so an item deleted since doesn't hold hours nothing can show.
  const ids = new Set(outline.map((n) => n.id));
  const real = Object.fromEntries(Object.entries(cfg.actualHours).filter(([id]) => ids.has(id)));
  const notes = Object.fromEntries(Object.entries(cfg.actualNotes).filter(([id, t]) => ids.has(id) && t.trim()));
  const lost = Object.fromEntries(Object.entries(cfg.actualLost).filter(([id, n]) => ids.has(id) && n > 0));
  const planned = build(cfg, outline, p, off);
  // The day each piece of teaching was planned to start on — the actual schedule won't begin it before then.
  const notBefore = new Map<string, string>();
  for (const e of planned.entries) {
    const k = `${e.nodeId}|${e.element}`;
    if (!notBefore.has(k)) notBefore.set(k, e.date);
  }
  const actual = build(cfg, outline, p, new Map([...off, ...cancelled]), real, notBefore, lost);
  return {
    planned,
    actual,
    elements: elementsOf(p).map((e) => e.name),
    items: byItem(outline, p, planned.entries, actual.entries, real).map((i) => ({ ...i, note: notes[i.nodeId] ?? '', lost: lost[i.nodeId] ?? 0 })),
    holidays: [...off].map(([date, title]) => ({ date, title })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export const configOf = (row: { startDate: Date | null; sessions: unknown; workingDays: number[]; deviations: unknown; actualHours: unknown; actualNotes: unknown; actualLost: unknown; published: boolean } | null): CalendarConfig => ({
  startDate: row?.startDate ? dayKey(row.startDate) : null,
  sessions: (row?.sessions as Session[] | null) ?? DEFAULT_SESSIONS,
  workingDays: row?.workingDays ?? [1, 2, 3, 4, 5, 6],
  deviations: (row?.deviations as CalendarConfig['deviations'] | null) ?? [],
  actualHours: (row?.actualHours as CalendarConfig['actualHours'] | null) ?? {},
  actualNotes: (row?.actualNotes as CalendarConfig['actualNotes'] | null) ?? {},
  actualLost: (row?.actualLost as CalendarConfig['actualLost'] | null) ?? {},
  published: row?.published ?? false,
});

/** The calendar and its schedule — staff always; students once it's published. */
export async function getCalendar(ctx: Ctx, courseId: string) {
  const a = await courseAccess(ctx, courseId);
  const row = await prisma.lmsCalendar.findUnique({ where: { courseId } });
  if (!a.can.staff && !row?.published) throw errors.notFound('Calendar');
  const cfg = configOf(row);
  return { saved: !!row, config: cfg, canEdit: a.can.outline, ...(await scheduleFor(ctx, courseId, cfg, a.course.pedagogy)) };
}

/** The schedule a calendar would give, before it's saved (the form shows it as it's changed). */
export async function previewCalendar(ctx: Ctx, courseId: string, v: CalendarConfig) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s calendar');
  return { config: v, ...(await scheduleFor(ctx, courseId, v, a.course.pedagogy)) };
}

export async function saveCalendar(ctx: Ctx, courseId: string, v: CalendarConfig) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s calendar');
  if (v.published && !v.startDate) throw bad('startDate', 'Pick the start date before publishing it');
  const data = {
    startDate: v.startDate ? new Date(`${v.startDate}T00:00:00Z`) : null,
    sessions: v.sessions as unknown as Prisma.InputJsonValue,
    workingDays: [...new Set(v.workingDays)].sort(),
    deviations: [...v.deviations].sort((x, y) => x.date.localeCompare(y.date)) as unknown as Prisma.InputJsonValue,
    // Only what differs from the plan is worth keeping: an element set back to its planned hours drops out on save.
    actualHours: v.actualHours as unknown as Prisma.InputJsonValue,
    actualNotes: Object.fromEntries(Object.entries(v.actualNotes).filter(([, t]) => t.trim())) as unknown as Prisma.InputJsonValue,
    actualLost: Object.fromEntries(Object.entries(v.actualLost).filter(([, n]) => n > 0)) as unknown as Prisma.InputJsonValue,
    published: v.published,
    updatedById: ctx.userId,
  };
  await prisma.lmsCalendar.upsert({ where: { courseId }, create: { collegeId: ctx.collegeId, courseId, ...data }, update: data });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `${v.published ? 'saved and published' : 'saved'} the program calendar of ${a.course.code}` });
  return { ok: true };
}
