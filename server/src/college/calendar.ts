/**
 * The college's academic calendar — holidays, vacations and events (permission core.calendar.*).
 * Holidays and vacations block hall bookings on those days (modules/hall/service.ts reads `blockingEntries`); events are
 * informational and shown to the people booking and approving a hall on that date (`entriesOn`).
 */
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { errors } from '../lib/errors.js';

export const CALENDAR_TYPES = ['HOLIDAY', 'VACATION', 'EVENT'] as const;
export type CalendarType = (typeof CALENDAR_TYPES)[number];

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);

const calendarBase = z.object({
  type: z.enum(CALENDAR_TYPES),
  title: z.string().trim().min(2, 'Give it a name').max(120),
  fromDate: isoDay,
  toDate: isoDay,
  note: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
  /** Block hall bookings on these days. */
  blocks: z.boolean().optional().default(false),
  /** Which halls to block (empty + blocks = every hall). */
  hallIds: z.array(z.string()).max(500).optional().default([]),
  /** Which sessions of the day to block — "09:00-10:00" … (empty + blocks = the whole day). */
  slots: z.array(z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/, 'A session like 09:00-10:00')).max(48).optional().default([]),
});
/** Create: both dates required and in order. */
export const calendarInput = calendarBase.refine((v) => v.toDate >= v.fromDate, { path: ['toDate'], message: 'End on or after the start' });
/** Edit: any field; the date order is re-checked in updateCalendarEntry. */
export const calendarPatch = calendarBase.partial();
export type CalendarInput = z.infer<typeof calendarBase>;

type Row = { id: string; type: string; title: string; fromDate: Date; toDate: Date; note: string | null; blocks: boolean; hallIds: string[]; slots: string[]; createdAt: Date };
const serialize = (r: Row) => ({
  id: r.id,
  type: r.type,
  title: r.title,
  fromDate: isoOf(r.fromDate),
  toDate: isoOf(r.toDate),
  note: r.note,
  blocks: r.blocks,
  hallIds: r.hallIds,
  slots: r.slots,
  createdAt: r.createdAt.toISOString(),
});

export async function listCalendar(collegeId: string) {
  const rows = await prisma.collegeCalendarEntry.findMany({ where: { collegeId }, orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }] });
  return { items: rows.map(serialize) };
}

export async function createCalendarEntry(collegeId: string, input: CalendarInput, actor: AuditActor) {
  const r = await prisma.collegeCalendarEntry.create({
    data: { collegeId, type: input.type, title: input.title, fromDate: toDate(input.fromDate), toDate: toDate(input.toDate), note: input.note, blocks: input.blocks, hallIds: input.blocks ? input.hallIds : [], slots: input.blocks ? input.slots : [], createdById: actor.actorId },
  });
  await audit({ ...actor, collegeId }, { action: 'create', entityType: 'calendar', entityId: r.id, summary: `added ${input.type.toLowerCase()} “${r.title}”`, after: input });
  return serialize(r);
}

export async function updateCalendarEntry(collegeId: string, id: string, input: Partial<CalendarInput>, actor: AuditActor) {
  const before = await prisma.collegeCalendarEntry.findFirst({ where: { id, collegeId } });
  if (!before) throw errors.notFound('That calendar entry is gone');
  const from = input.fromDate ?? isoOf(before.fromDate);
  const to = input.toDate ?? isoOf(before.toDate);
  if (to < from) throw errors.validation('End on or after the start', [{ path: 'toDate', message: 'End on or after the start' }]);
  const r = await prisma.collegeCalendarEntry.update({
    where: { id },
    data: {
      type: input.type,
      title: input.title,
      fromDate: input.fromDate ? toDate(input.fromDate) : undefined,
      toDate: input.toDate ? toDate(input.toDate) : undefined,
      note: input.note === undefined ? undefined : input.note,
      blocks: input.blocks,
      hallIds: input.blocks === false ? [] : input.hallIds,
      slots: input.blocks === false ? [] : input.slots,
    },
  });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'calendar', entityId: r.id, summary: `updated “${r.title}”`, after: input });
  return serialize(r);
}

export async function deleteCalendarEntry(collegeId: string, id: string, actor: AuditActor) {
  const before = await prisma.collegeCalendarEntry.findFirst({ where: { id, collegeId } });
  if (!before) throw errors.notFound('That calendar entry is gone');
  await prisma.collegeCalendarEntry.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'calendar', entityId: id, summary: `removed “${before.title}”`, before: serialize(before) });
}

/** Entries that cover a date — shown to people booking and approving a hall that day. */
export async function entriesOn(collegeId: string, date: string) {
  const d = toDate(date);
  const rows = await prisma.collegeCalendarEntry.findMany({ where: { collegeId, fromDate: { lte: d }, toDate: { gte: d } }, orderBy: [{ type: 'asc' }] });
  return rows.map(serialize);
}

/** Entries set to block, overlapping a date range, shaped like HallClosure rows (one per hall, or hallId null = every hall) so the hall booking logic blocks them. */
export async function blockingEntries(collegeId: string, from: Date, to: Date) {
  const rows = await prisma.collegeCalendarEntry.findMany({
    where: { collegeId, blocks: true, fromDate: { lte: to }, toDate: { gte: from } },
    select: { type: true, title: true, fromDate: true, toDate: true, hallIds: true, slots: true, createdById: true },
  });
  // `slots`: the sessions it holds ("09:00-10:00" …) — empty = the whole day. `by`: who added it (special requests go to them).
  const out: Array<{ hallId: string | null; fromDate: Date; toDate: Date; reason: string; title: string; type: string; slots: string[]; by: string | null }> = [];
  for (const r of rows) {
    const reason = `${r.type === 'VACATION' ? 'Vacation' : r.type === 'HOLIDAY' ? 'Holiday' : 'Blocked'} — ${r.title}`;
    if (r.hallIds.length) for (const hallId of r.hallIds) out.push({ hallId, fromDate: r.fromDate, toDate: r.toDate, reason, title: r.title, type: r.type, slots: r.slots, by: r.createdById });
    else out.push({ hallId: null, fromDate: r.fromDate, toDate: r.toDate, reason, title: r.title, type: r.type, slots: r.slots, by: r.createdById });
  }
  return out;
}

/** The college's halls and the sessions of its day — for the "block these halls / sessions" pickers on a calendar entry. */
export async function listHalls(collegeId: string) {
  const [items, slots] = await Promise.all([
    prisma.hall.findMany({ where: { collegeId }, select: { id: true, name: true, kind: true, building: true, floor: true, capacity: true, department: { select: { code: true } } }, orderBy: { name: 'asc' } }),
    prisma.hallSlot.findMany({ where: { collegeId }, orderBy: [{ sortOrder: 'asc' }, { startsAt: 'asc' }], select: { startsAt: true, endsAt: true, label: true } }),
  ]);
  return { items, slots };
}
