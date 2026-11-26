/**
 * LMS — attendance: each student's day in a course — present (P), absent (A) or there for half the day (H, and which
 * half), with a reason if wanted. Days run from the program calendar's start (or the course's start) to the course's
 * end, and never ahead of today. A day that isn't a class day (not a working day, a College Calendar holiday or
 * vacation, cancelled in the program calendar) says so, and can still be marked — for an extra class.
 *
 * The day sheet lists the course's active students and anyone already marked that day; the report puts every student
 * against every class day (and any other day marked) with their totals. Who marks: whoever marks work or enrols people
 * here (common.ts, markAttendance); staff who see its people see it all; students see their own.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { todayIn } from '../../core/academic.js';
import { errors } from '../../lib/errors.js';
import { actor, bad, courseAccess, needCourse, type Ctx } from './common.js';
import { configOf, holidays, scheduleFor, type CalendarConfig } from './calendar.js';

export const MARKS = ['P', 'A', 'H'] as const;
export type Mark = (typeof MARKS)[number];
/** Below this share of days present a student is flagged (the report's "Below 75%"). */
export const SHORT_OF = 0.75;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => dayKey(new Date(asDate(d).getTime() + n * 86_400_000));
const nice = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(asDate(d));

const STUDENT = {
  id: true,
  name: true,
  rollNumber: true,
  section: { select: { name: true, department: { select: { code: true } }, batch: { select: { label: true } } } },
  department: { select: { code: true } },
  batch: { select: { label: true } },
} satisfies Prisma.UserSelect;
type Student = Prisma.UserGetPayload<{ select: typeof STUDENT }>;
/** `department` is their branch (CSE …) and `batch` "2025–2029" — their own, else their section's. */
const studentView = (u: Student, status: string | null) => ({
  id: u.id,
  name: u.name,
  number: u.rollNumber,
  section: u.section?.name ?? null,
  department: u.department?.code ?? u.section?.department.code ?? null,
  batch: u.batch?.label ?? u.section?.batch.label ?? null,
  status,
});
const byRoll = (a: { number: string | null; name: string }, b: { number: string | null; name: string }) => (a.number ?? '~').localeCompare(b.number ?? '~') || a.name.localeCompare(b.name);

/**
 * The days attendance can be marked on, the course's calendar setup, and today. Read on its own (not from the course
 * access check) so the two run side by side — the database is a round trip away.
 */
async function windowOf(courseId: string) {
  const [row, course] = await Promise.all([
    prisma.lmsCalendar.findUnique({ where: { courseId } }),
    prisma.lmsCourse.findUnique({ where: { id: courseId }, select: { startsOn: true, endsOn: true } }),
  ]);
  const cfg = configOf(row);
  return {
    from: cfg.startDate ?? (course?.startsOn ? dayKey(course.startsOn) : null),
    to: course?.endsOn ? dayKey(course.endsOn) : null,
    today: todayIn(),
    cfg,
    saved: !!row,
  };
}
type Window = Awaited<ReturnType<typeof windowOf>>;

/** Why a day can't be marked (or null when it can). */
function outside(w: Window, date: string) {
  if (date > w.today) return 'Days ahead of today can’t be marked yet';
  if (w.from && date < w.from) return `The course starts on ${nice(w.from)}`;
  if (w.to && date > w.to) return `The course ended on ${nice(w.to)}`;
  return null;
}

/** Whether each day is a class day — a working day that's neither a holiday nor cancelled — and why not. */
function dayKind(cfg: CalendarConfig, off: Map<string, string>, date: string) {
  const holiday = off.get(date) ?? null;
  const cancelled = cfg.deviations.find((d) => d.date === date)?.reason ?? null;
  const working = cfg.workingDays.includes(asDate(date).getUTCDay());
  return { working, holiday, cancelled, classDay: working && !holiday && !cancelled };
}

type Listed = ReturnType<typeof studentView>;
/** A course's students: the active ones (the day sheet), or all still in it (the report). */
async function studentsIn(courseId: string, activeOnly: boolean) {
  const rows = await prisma.lmsEnrolment.findMany({ where: { courseId, role: 'STUDENT', status: activeOnly ? 'ACTIVE' : { not: 'DROPPED' } }, select: { status: true, user: { select: STUDENT } } });
  return rows.map((r) => studentView(r.user, r.status));
}
/** …and anyone else marked: suspended or dropped since, or taken off the course (still on the record). */
async function withMarked(courseId: string, list: Listed[], marked: string[]) {
  const seen = new Set(list.map((x) => x.id));
  const rest = [...new Set(marked)].filter((id) => !seen.has(id));
  if (!rest.length) return [...list].sort(byRoll);
  const [rows, users] = await Promise.all([
    prisma.lmsEnrolment.findMany({ where: { courseId, userId: { in: rest } }, select: { userId: true, status: true } }),
    prisma.user.findMany({ where: { id: { in: rest } }, select: STUDENT }),
  ]);
  const status = new Map(rows.map((r) => [r.userId, r.status]));
  return [...list, ...users.map((u) => studentView(u, status.get(u.id) ?? null))].sort(byRoll);
}

// ───────────── The day sheet ─────────────

export const dayQuery = z.object({ date: isoDay.optional() });

export async function daySheet(ctx: Ctx, courseId: string, date?: string) {
  const [a, w] = await Promise.all([needCourse(ctx, courseId, 'seeAttendance', 'You can’t see this course’s attendance'), windowOf(courseId)]);
  // With no day picked: today, or the course's last day once it's over.
  const day = date ?? (w.to && w.to < w.today ? w.to : w.today);
  const [marks, off, active, schedule] = await Promise.all([
    prisma.lmsAttendance.findMany({ where: { courseId, date: asDate(day) }, select: { userId: true, status: true, half: true, reason: true, markedById: true, updatedAt: true } }),
    holidays(ctx.collegeId, day),
    studentsIn(courseId, true),
    w.saved && w.cfg.startDate && day >= w.cfg.startDate ? scheduleFor(ctx, courseId, w.cfg, a.course.pedagogy) : null,
  ]);
  const markerIds = [...new Set(marks.map((m) => m.markedById).filter((x): x is string => !!x))];
  const [students, markers] = await Promise.all([
    withMarked(courseId, active, marks.map((m) => m.userId)),
    markerIds.length ? prisma.user.findMany({ where: { id: { in: markerIds } }, select: { id: true, name: true } }) : [],
  ]);
  const markedBy = new Map(markers.map((u) => [u.id, u.name]));
  const mine = new Map(marks.map((m) => [m.userId, m]));
  const why = outside(w, day);
  return {
    date: day,
    window: { from: w.from, to: w.to, today: w.today },
    day: dayKind(w.cfg, off, day),
    plan: (schedule?.actual.entries ?? []).filter((e) => e.date === day).map((e) => ({ start: e.start, end: e.end, session: e.session, path: e.path, title: e.title, element: e.element })),
    canMark: a.can.markAttendance && !why,
    locked: why,
    students: students.map((s) => {
      const m = mine.get(s.id);
      return { ...s, mark: m ? { status: m.status as Mark, half: m.half, reason: m.reason, by: m.markedById ? (markedBy.get(m.markedById) ?? null) : null, at: m.updatedAt.toISOString() } : null };
    }),
  };
}

export const markInput = z.object({
  date: isoDay,
  marks: z
    .array(
      z
        .object({ userId: z.string().min(1), status: z.enum(MARKS).nullable(), half: z.enum(['FIRST', 'SECOND']).nullish(), reason: z.string().trim().max(500, 'Up to 500 characters').nullish() })
        .superRefine((m, c) => {
          if (m.status === 'H' && !m.half) c.addIssue({ code: 'custom', path: ['half'], message: 'Which half were they there for?' });
          // As LMS 10-5-2026: every Absent and Half-day mark carries a reason (its remark).
          if ((m.status === 'A' || m.status === 'H') && !m.reason) c.addIssue({ code: 'custom', path: ['reason'], message: 'Give a reason for every Absent and Half-day mark' });
        }),
    )
    .min(1, 'Mark someone')
    .max(2000),
});

/** Save a day's marks — only the students sent change; a null status clears their mark. */
export async function markDay(ctx: Ctx, courseId: string, v: z.infer<typeof markInput>) {
  const ids = [...new Set(v.marks.map((m) => m.userId))];
  if (ids.length !== v.marks.length) throw bad('marks', 'A student is marked twice');
  const date = asDate(v.date);
  // Active students, or anyone already marked that day (to correct it).
  const [a, w, inCourse, had] = await Promise.all([
    needCourse(ctx, courseId, 'markAttendance', 'You can’t mark attendance in this course'),
    windowOf(courseId),
    prisma.lmsEnrolment.findMany({ where: { courseId, role: 'STUDENT', status: 'ACTIVE', userId: { in: ids } }, select: { userId: true } }),
    prisma.lmsAttendance.findMany({ where: { courseId, date, userId: { in: ids } }, select: { userId: true } }),
  ]);
  if (!a.course.takesAttendance) throw bad('date', 'This course doesn’t take attendance — turn it on in its details');
  const why = outside(w, v.date);
  if (why) throw bad('date', why);
  const ok = new Set([...inCourse, ...had].map((r) => r.userId));
  if (ids.some((id) => !ok.has(id))) throw bad('marks', 'Someone marked isn’t an active student here');
  const set = v.marks.filter((m) => m.status);
  await prisma.$transaction([
    prisma.lmsAttendance.deleteMany({ where: { courseId, date, userId: { in: ids } } }),
    prisma.lmsAttendance.createMany({
      data: set.map((m) => ({ collegeId: ctx.collegeId, courseId, userId: m.userId, date, status: m.status!, half: m.status === 'H' ? m.half! : null, reason: m.status === 'P' ? null : m.reason || null, markedById: ctx.userId })),
    }),
  ]);
  const n = (s: Mark) => set.filter((m) => m.status === s).length;
  const parts = [n('P') && `${n('P')} present`, n('A') && `${n('A')} absent`, n('H') && `${n('H')} half day`, v.marks.length - set.length && `${v.marks.length - set.length} cleared`].filter(Boolean).join(', ');
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `marked attendance for ${nice(v.date)} in ${a.course.code} (${parts})` });
  return { saved: set.length, cleared: v.marks.length - set.length };
}

// ───────────── The report ─────────────

type Cell = { s: Mark; h?: string | null; r?: string | null };
const tally = (cells: Cell[]) => {
  const present = cells.filter((c) => c.s === 'P').length;
  const absent = cells.filter((c) => c.s === 'A').length;
  const half = cells.filter((c) => c.s === 'H').length;
  const marked = cells.length;
  return { present, absent, half, marked, pct: marked ? (present + half / 2) / marked : null };
};
/** At most a year of days in one report. */
const MAX_RANGE = 370;

export const reportQuery = z.object({ from: isoDay.optional(), to: isoDay.optional() });

export async function report(ctx: Ctx, courseId: string, q: z.infer<typeof reportQuery>) {
  const [, w] = await Promise.all([needCourse(ctx, courseId, 'seeAttendance', 'You can’t see this course’s attendance'), windowOf(courseId)]);
  const last = w.to && w.to < w.today ? w.to : w.today;
  const to = q.to ?? last;
  const from = q.from ?? w.from ?? addDays(to, -30);
  if (from > to) throw bad('from', 'The range starts after it ends');
  if ((asDate(to).getTime() - asDate(from).getTime()) / 86_400_000 > MAX_RANGE) throw bad('from', 'Pick a year at most');
  const [marks, off, inCourse] = await Promise.all([
    prisma.lmsAttendance.findMany({ where: { courseId, date: { gte: asDate(from), lte: asDate(to) } }, select: { userId: true, date: true, status: true, half: true, reason: true } }),
    holidays(ctx.collegeId, from),
    studentsIn(courseId, false),
  ]);
  const students = await withMarked(courseId, inCourse, marks.map((m) => m.userId));
  // Days: the class days in range up to today, and any other day someone was marked on.
  const markedOn = new Map<string, number>();
  for (const m of marks) markedOn.set(dayKey(m.date), (markedOn.get(dayKey(m.date)) ?? 0) + 1);
  const days: Array<{ date: string; classDay: boolean; holiday: string | null; cancelled: string | null; marked: number }> = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = dayKind(w.cfg, off, d);
    const count = markedOn.get(d) ?? 0;
    if ((k.classDay && d <= w.today && (!w.from || d >= w.from)) || count) days.push({ date: d, classDay: k.classDay, holiday: k.holiday, cancelled: k.cancelled, marked: count });
  }
  const cells = new Map<string, Record<string, Cell>>();
  for (const m of marks) {
    const row = cells.get(m.userId) ?? {};
    row[dayKey(m.date)] = { s: m.status as Mark, h: m.half, r: m.reason };
    cells.set(m.userId, row);
  }
  return {
    from,
    to,
    window: { from: w.from, to: w.to, today: w.today },
    shortOf: SHORT_OF,
    days,
    students: students.map((s) => {
      const row = cells.get(s.id) ?? {};
      return { ...s, marks: row, ...tally(Object.values(row)) };
    }),
  };
}

/** A student's own attendance in a course. */
export async function myAttendance(ctx: Ctx, courseId: string) {
  const [a, w, rows] = await Promise.all([
    courseAccess(ctx, courseId),
    windowOf(courseId),
    prisma.lmsAttendance.findMany({ where: { courseId, userId: ctx.userId }, select: { date: true, status: true, half: true, reason: true }, orderBy: { date: 'desc' } }),
  ]);
  if (a.role !== 'STUDENT') throw errors.forbidden('Only students have attendance here');
  const items = rows.map((r) => ({ date: dayKey(r.date), status: r.status as Mark, half: r.half, reason: r.reason }));
  return { window: { from: w.from, to: w.to, today: w.today }, shortOf: SHORT_OF, items, ...tally(items.map((i) => ({ s: i.status }))) };
}
