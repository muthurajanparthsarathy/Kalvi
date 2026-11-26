/**
 * Hall booking: halls (with their support team and rules), the college's slots, closed days, and bookings of
 * consecutive slots on one day. A booking is confirmed straight away or waits for approval, by the hall's rule:
 *  - INSTANT: always straight away;  APPROVAL: always waits;  RULES: straight away within its limits (up to N slots,
 *    only people of its department), otherwise waits.
 * Whoever approves a hall (its in-charge, or Hall booking → approve within their data scope) books it straight away —
 * unless the hall says who approves, in order (approval.ts): then a request goes step by step (in-charge, the booker's
 * HOD, people chosen), and only a Hall Manager books past the steps.
 * A waiting request holds its slots; nobody can take slots that are booked or waiting (one booking per hall and day
 * at a time — a row lock keeps two people from taking the same slots).
 *
 * Emergencies — ask to move: slots someone else booked can be asked for, with a reason. The ask (status ASKING) holds
 * the slots it needs that are free, and waits on that one booking. Its booker can move it to another date / time (same
 * hall, up to the same length — it stays as it was, booked or waiting), give it up, or say they can't. Once those
 * slots are free the ask becomes a booking — straight away, or waiting for approval, by the hall's rule for the asker.
 * An ask nobody answers lapses when its slots would start.
 *
 * Every ask to move goes to the holder first, then to the hall's approver: whatever the holder answers — agree, move theirs,
 * give it up, or say they can't — the ask becomes a request waiting for whoever approves the hall (its steps, or on a day the
 * academic calendar blocks, the special approver). Agreed: the holder's booking stays until the approver approves, then it
 * is cancelled and the slots are the asker's; turned down, nothing changes. Can't move: the approver may leave it (turn it
 * down — the holder keeps theirs) or, for an important event, approve it — the holder's booking is then cancelled.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { rememberOption } from '../../college/fields.js';
import { blockingEntries, entriesOn } from '../../college/calendar.js';
import { errors } from '../../lib/errors.js';
import { notify } from '../../core/notifications.js';
import { storage, tenantKey } from '../../services/storage.js';
import type { tenant } from '../../middleware/guards.js';
import {
  addDays,
  AFTER,
  contactsOf,
  dayLabel,
  dutyOf,
  expandTeam,
  HALL_SETTINGS,
  hhmm,
  isoDay,
  isoOf,
  jobsFor,
  localNow,
  readyTime,
  settingsOf,
  slotsOf,
  span,
  teamFor,
  timezoneOf,
  toDate,
  type Slot,
  vocabOf,
} from './common.js';
import { NOTICE_INCLUDE, onAsked, onAskWithdrawn, onCancelled, onConfirmed, onHallReady, onMoved, onRejected, onRequested, onStepApproved, where } from './notices.js';
import { approveStep, blockApproversOf, managersOf, peopleOf, planFor, planOf, rejectStep, saveSteps, stepsInput, stepsView, type PlanStep } from './approval.js';

type Ctx = ReturnType<typeof tenant>;
const actor = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' as const });
const bad = (path: string, message: string) => errors.validation(message, [{ path, message }]);
/** A booking that's on: booked, or waiting for approval. */
const LIVE = ['PENDING', 'CONFIRMED'];
/** What takes slots: live bookings, and asks to move (they hold what they need). */
const HOLD = ['PENDING', 'CONFIRMED', 'ASKING'];
const overlaps = (a: { startsAt: string; endsAt: string }, b: { startsAt: string; endsAt: string }) => a.startsAt < b.endsAt && a.endsAt > b.startsAt;
/** A calendar block over these times: no sessions named = the whole day; else any session ("09:00-10:00") they overlap. */
const holdsTime = (sessions: string[], t: { startsAt: string; endsAt: string }) =>
  !sessions.length || sessions.some((r) => overlaps({ startsAt: r.slice(0, 5), endsAt: r.slice(6, 11) }, t));
/** Keeps others off this hall's slots of a day while we check and save. */
const lockDay = (tx: Prisma.TransactionClient, hallId: string, date: string) => tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`hall:${hallId}:${date}`}))) AS l`;

// ───────────── Halls ─────────────

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);
export const hallInput = z
  .object({
    name: z.string().trim().min(2, 'Enter the hall’s name').max(80),
    kind: z.string().trim().min(1, 'Pick its type').max(40),
    building: optText(60),
    floor: optText(30),
    capacity: z.coerce.number().int().min(1, 'At least 1').max(5000),
    facilities: z.array(z.string().trim().min(1).max(40)).max(40).default([]),
    /** How many of each facility this hall has (code → count); a ticked facility without one counts as 1. */
    facilityCounts: z.record(z.string().trim().min(1).max(40), z.coerce.number().int().min(1, 'At least 1').max(10000)).default({}),
    description: optText(500),
    departmentId: z.string().min(1).nullable().optional(),
    bookableBy: z.enum(['ALL', 'DEPARTMENT']).default('ALL'),
    approval: z.enum(['INSTANT', 'APPROVAL', 'RULES']),
    instantMaxSlots: z.coerce.number().int().min(1).max(16).nullable().optional(),
    instantOwnDept: z.boolean().default(false),
    advanceDays: z.coerce.number().int().min(1).max(365).default(60),
    maxSlots: z.coerce.number().int().min(1).max(16).nullable().optional(),
    active: z.boolean().optional(),
    /** Why it's paused (kept only while it is). */
    pauseNote: optText(120),
    /** Who approves, in order (when it needs approval). */
    approvalSteps: stepsInput.default([]),
  })
  .superRefine((v, c) => {
    if (v.approval !== 'INSTANT' && !v.approvalSteps.length) c.addIssue({ code: 'custom', path: ['approvalSteps'], message: 'Say who approves — add at least one step' });
    if (v.bookableBy === 'DEPARTMENT' && !v.departmentId) c.addIssue({ code: 'custom', path: ['departmentId'], message: 'Pick the department it belongs to' });
    if (v.approval === 'RULES' && !v.instantMaxSlots && !v.instantOwnDept) c.addIssue({ code: 'custom', path: ['approval'], message: 'Pick at least one rule for instant booking' });
    if (v.instantOwnDept && !v.departmentId) c.addIssue({ code: 'custom', path: ['departmentId'], message: 'Pick the department it belongs to' });
  });

const HALL_INCLUDE = {
  department: { select: { id: true, code: true, name: true } },
  team: { select: { id: true, role: true, label: true, user: { select: { id: true, name: true, designation: true, department: { select: { code: true } } } } }, orderBy: { createdAt: 'asc' } },
  approvalSteps: { select: { level: true, kind: true, userIds: true, roleId: true }, orderBy: { level: 'asc' } },
} satisfies Prisma.HallInclude;
type HallRow = Prisma.HallGetPayload<{ include: typeof HALL_INCLUDE }>;

async function photoUrl(key: string | null) {
  return key ? storage.signedUrl(key, 12 * 3600).catch(() => null) : null;
}

/** Hall Manager for this hall: Hall booking → approve, within their data scope. They can approve any step. */
async function managerOf(ctx: Ctx, hall: { departmentId: string | null }) {
  const scope = ctx.access.perms.get('hall.approvals.approve');
  if (scope === 'COLLEGE') return true;
  if (hall.departmentId) {
    if (scope === 'DEPARTMENT' && ctx.access.anchors.departmentIds.includes(hall.departmentId)) return true;
    if (scope === 'DEGREE') {
      const d = await prisma.department.findUnique({ where: { id: hall.departmentId }, select: { degreeId: true } });
      if (d?.degreeId && ctx.access.anchors.degreeIds.includes(d.degreeId)) return true;
    }
  }
  return false;
}

/** Whether this person approves this hall: its in-charge, or a Hall Manager for it. */
async function approves(ctx: Ctx, hall: { id: string; departmentId: string | null }, team?: Array<{ role: string; user: { id: string } }>) {
  if (await managerOf(ctx, hall)) return true;
  if (team) return team.some((m) => m.role === 'INCHARGE' && m.user.id === ctx.userId);
  return !!(await prisma.hallTeamMember.findFirst({ where: { hallId: hall.id, userId: ctx.userId, role: 'INCHARGE' } }));
}

async function hallView(ctx: Ctx, h: HallRow) {
  const youApprove = await approves(ctx, h, h.team);
  return {
    id: h.id,
    name: h.name,
    kind: h.kind,
    building: h.building,
    floor: h.floor,
    capacity: h.capacity,
    facilities: h.facilities,
    facilityCounts: h.facilityCounts as Record<string, number>,
    description: h.description,
    photoUrl: await photoUrl(h.photoKey),
    department: h.department,
    bookableBy: h.bookableBy,
    approval: h.approval,
    instantMaxSlots: h.instantMaxSlots,
    instantOwnDept: h.instantOwnDept,
    advanceDays: h.advanceDays,
    maxSlots: h.maxSlots,
    active: h.active,
    pauseNote: h.active ? null : h.pauseNote,
    // One row per person and thing (an old Electrical / AV row shows as the things it covers).
    team: expandTeam(h.team).map((m) => ({
      id: `${m.id}:${m.role}`,
      role: m.role,
      label: m.label,
      user: { id: m.user.id, name: m.user.name, designation: m.user.designation, department: m.user.department?.code ?? null },
    })),
    approvalSteps: await stepsView(ctx.collegeId, h.approvalSteps),
    youApprove,
    // Books it without waiting: with steps, when every step is their own (nobody else to approve); without, whoever approves it.
    instantForYou: h.approvalSteps.length ? (await planFor(ctx.collegeId, h, { id: ctx.userId, departmentId: ctx.user.departmentId ?? null }))?.first === null : youApprove,
    canBook: ctx.access.perms.has('hall.book.create') && (h.bookableBy === 'ALL' || youApprove || (!!h.departmentId && ctx.user.departmentId === h.departmentId)),
    createdAt: h.createdAt.toISOString(),
  };
}

export async function listHalls(ctx: Ctx) {
  const tz = await timezoneOf(ctx.collegeId);
  const today = toDate(localNow(tz).date);
  const [halls, upcoming] = await Promise.all([
    prisma.hall.findMany({ where: { collegeId: ctx.collegeId }, include: HALL_INCLUDE, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    prisma.hallBooking.groupBy({ by: ['hallId'], where: { collegeId: ctx.collegeId, status: { in: LIVE }, date: { gte: today } }, _count: { _all: true } }),
  ]);
  return Promise.all(halls.map(async (h) => ({ ...(await hallView(ctx, h)), upcoming: upcoming.find((u) => u.hallId === h.id)?._count._all ?? 0 })));
}

/** "Paused — AC repair" */
const pausedText = (h: { pauseNote: string | null }) => `Paused${h.pauseNote ? ` — ${h.pauseNote}` : ''}`;

async function hallOr404(ctx: Ctx, id: string) {
  const h = await prisma.hall.findFirst({ where: { id, collegeId: ctx.collegeId }, include: HALL_INCLUDE });
  if (!h) throw errors.notFound('Hall');
  return h;
}

/** Each ticked facility's count (1 if none given) — the college's total is what its halls add up to. */
async function facilityCountsOf(_ctx: Ctx, facilities: string[], counts: Record<string, number>) {
  const out: Record<string, number> = {};
  for (const code of new Set(facilities)) out[code] = counts[code] ?? 1;
  return out;
}

export async function createHall(ctx: Ctx, input: z.infer<typeof hallInput>) {
  if (await prisma.hall.findFirst({ where: { collegeId: ctx.collegeId, name: { equals: input.name, mode: 'insensitive' } } })) throw bad('name', 'A hall with this name exists');
  if (input.departmentId && !(await prisma.department.findFirst({ where: { id: input.departmentId, collegeId: ctx.collegeId } }))) throw bad('departmentId', 'That department isn’t here');
  const { approvalSteps, ...rest } = input;
  const fields = { ...rest, facilityCounts: await facilityCountsOf(ctx, input.facilities, input.facilityCounts) };
  const h = await prisma.hall.create({
    data: {
      collegeId: ctx.collegeId,
      ...fields,
      departmentId: input.departmentId ?? null,
      instantMaxSlots: input.instantMaxSlots ?? null,
      maxSlots: input.maxSlots ?? null,
      active: input.active ?? true,
      pauseNote: input.active === false ? input.pauseNote : null,
      createdById: ctx.userId,
    },
    include: HALL_INCLUDE,
  });
  await saveSteps(ctx.collegeId, h.id, approvalSteps);
  await audit(actor(ctx), { action: 'create', entityType: 'hall', entityId: h.id, summary: `added hall ${h.name}`, after: input });
  await rememberOption(ctx.collegeId, 'hall_name', h.name, actor(ctx));
  return hallView(ctx, await hallOr404(ctx, h.id));
}

export async function updateHall(ctx: Ctx, id: string, input: z.infer<typeof hallInput>) {
  const before = await hallOr404(ctx, id);
  if (await prisma.hall.findFirst({ where: { collegeId: ctx.collegeId, id: { not: id }, name: { equals: input.name, mode: 'insensitive' } } })) throw bad('name', 'A hall with this name exists');
  const { approvalSteps, ...rest } = input;
  const fields = { ...rest, facilityCounts: await facilityCountsOf(ctx, input.facilities, input.facilityCounts) };
  const h = await prisma.hall.update({
    where: { id },
    data: {
      ...fields,
      departmentId: input.departmentId ?? null,
      instantMaxSlots: input.instantMaxSlots ?? null,
      maxSlots: input.maxSlots ?? null,
      active: input.active ?? before.active,
      pauseNote: (input.active ?? before.active) ? null : input.active === undefined ? before.pauseNote : input.pauseNote,
    },
    include: HALL_INCLUDE,
  });
  await saveSteps(ctx.collegeId, id, approvalSteps);
  await audit(actor(ctx), { action: 'update', entityType: 'hall', entityId: id, summary: `updated hall ${h.name}`, after: input });
  await rememberOption(ctx.collegeId, 'hall_name', h.name, actor(ctx));
  return hallView(ctx, await hallOr404(ctx, id));
}

/** Pause / resume bookings (maintenance, repairs), with why — the hall keeps its bookings. */
export async function setActive(ctx: Ctx, id: string, active: boolean, note: string | null = null) {
  const h = await hallOr404(ctx, id);
  await prisma.hall.update({ where: { id }, data: { active, pauseNote: active ? null : note } });
  await audit(actor(ctx), { action: 'update', entityType: 'hall', entityId: id, summary: `${active ? 'opened' : 'paused'} bookings of ${h.name}${!active && note ? ` — ${note}` : ''}` });
  return { ok: true };
}

export async function deleteHall(ctx: Ctx, id: string) {
  const h = await hallOr404(ctx, id);
  const today = toDate(localNow(await timezoneOf(ctx.collegeId)).date);
  const upcoming = await prisma.hallBooking.count({ where: { hallId: id, status: { in: HOLD }, date: { gte: today } } });
  if (upcoming) throw errors.conflict(`${upcoming} upcoming booking${upcoming === 1 ? '' : 's'} — pause the hall instead, or cancel them first`);
  await prisma.hall.delete({ where: { id } });
  if (h.photoKey) await storage.remove(h.photoKey).catch(() => null);
  await audit(actor(ctx), { action: 'delete', entityType: 'hall', entityId: id, summary: `removed hall ${h.name}` });
  return { ok: true };
}

const PHOTO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export async function setPhoto(ctx: Ctx, id: string, file: { buffer: Buffer; mimetype: string; originalname: string } | undefined) {
  const h = await hallOr404(ctx, id);
  if (!file) throw errors.badRequest('Choose a photo');
  const ext = PHOTO_TYPES[file.mimetype];
  if (!ext) throw errors.badRequest('Use a PNG, JPG or WebP photo');
  const key = tenantKey(ctx.collegeId, 'hall', `${h.id}.${ext}`);
  await storage.put(key, file.buffer, file.mimetype);
  await prisma.hall.update({ where: { id }, data: { photoKey: key } });
  if (h.photoKey) await storage.remove(h.photoKey).catch(() => null);
  await audit(actor(ctx), { action: 'update', entityType: 'hall', entityId: id, summary: `changed the photo of ${h.name}` });
  return { photoUrl: await photoUrl(key) };
}
export async function removePhoto(ctx: Ctx, id: string) {
  const h = await hallOr404(ctx, id);
  if (h.photoKey) {
    await prisma.hall.update({ where: { id }, data: { photoKey: null } });
    await storage.remove(h.photoKey).catch(() => null);
  }
  return { ok: true };
}

export const teamInput = z.object({ members: z.array(z.object({ userId: z.string().min(1), role: z.string().trim().min(2).max(40), label: optText(40) })).max(400) });
/** Replace a hall's support team. */
export async function setTeam(ctx: Ctx, id: string, input: z.infer<typeof teamInput>) {
  const h = await hallOr404(ctx, id);
  const vocab = await vocabOf(ctx.collegeId);
  const odd = input.members.find((m) => !vocab.things.has(m.role) && m.role !== 'ELECTRICAL');
  if (odd) throw bad('members', `“${odd.role}” isn’t something a team member can look after — check Settings → Dynamic fields → Hall`);
  const ids = [...new Set(input.members.map((m) => m.userId))];
  const people = await prisma.user.findMany({ where: { id: { in: ids }, collegeId: ctx.collegeId, deletedAt: null }, select: { id: true, kind: true } });
  for (const m of input.members) {
    const p = people.find((x) => x.id === m.userId);
    if (!p) throw bad('members', 'Someone in the team isn’t here any more');
    if (p.kind === 'STUDENT') throw bad('members', 'Students can’t be on a hall’s team');
  }
  const seen = new Set<string>();
  const rows = input.members.filter((m) => !seen.has(`${m.userId}|${m.role}`) && seen.add(`${m.userId}|${m.role}`));
  await prisma.$transaction([
    prisma.hallTeamMember.deleteMany({ where: { hallId: id } }),
    prisma.hallTeamMember.createMany({ data: rows.map((m) => ({ collegeId: ctx.collegeId, hallId: id, userId: m.userId, role: m.role, label: m.label })) }),
  ]);
  await audit(actor(ctx), { action: 'update', entityType: 'hall', entityId: id, summary: `set the team of ${h.name} (${rows.length})` });
  return hallView(ctx, await hallOr404(ctx, id));
}

/** Everyone who can be on a hall's team (teaching and non-teaching staff), with the halls they already look after. */
export async function allStaff(ctx: Ctx) {
  const [people, teams] = await Promise.all([
    prisma.user.findMany({
      where: { collegeId: ctx.collegeId, deletedAt: null, kind: { in: ['FACULTY', 'STAFF'] }, status: { not: 'DISABLED' } },
      select: {
        id: true,
        name: true,
        email: true,
        designation: true,
        kind: true,
        employeeId: true,
        hallThings: true,
        department: { select: { id: true, code: true, name: true } },
        userRoles: { select: { role: { select: { id: true, name: true, moduleKey: true, categories: true } } } },
      },
      orderBy: { name: 'asc' },
      take: 3000,
    }),
    prisma.hallTeamMember.findMany({ where: { collegeId: ctx.collegeId }, select: { userId: true, role: true, hall: { select: { id: true, name: true } } } }),
  ]);
  return people.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    roles: [...new Set(u.userRoles.map((r) => r.role.name))].sort(),
    /** Their roles (to pick approvers by role) and the categories those roles are in (Hall booking …). */
    roleList: u.userRoles.map((r) => ({ id: r.role.id, name: r.role.name, categories: [...new Set([...(r.role.moduleKey ? [r.role.moduleKey] : []), ...r.role.categories])] })),
    roleCategories: [...new Set(u.userRoles.flatMap((r) => [...(r.role.moduleKey ? [r.role.moduleKey] : []), ...r.role.categories]))],
    designation: u.designation,
    kind: u.kind,
    employeeId: u.employeeId,
    /** Hall tasks this person can do (thing codes) — the team picker shows them under the matching task. */
    hallThings: u.hallThings,
    department: u.department,
    looksAfter: teams.filter((t) => t.userId === u.id).map((t) => ({ hallId: t.hall.id, hall: t.hall.name, role: t.role })),
  }));
}

/** Staff to pick for a hall's team. */
export async function findStaff(ctx: Ctx, q: string) {
  const items = await prisma.user.findMany({
    where: {
      collegeId: ctx.collegeId,
      deletedAt: null,
      kind: { in: ['FACULTY', 'STAFF'] },
      OR: [{ name: { contains: q, mode: 'insensitive' } }, { designation: { contains: q, mode: 'insensitive' } }, { employeeId: { contains: q, mode: 'insensitive' } }],
    },
    select: { id: true, name: true, designation: true, kind: true, department: { select: { code: true } } },
    orderBy: { name: 'asc' },
    take: 12,
  });
  return items.map((u) => ({ id: u.id, name: u.name, designation: u.designation, kind: u.kind, department: u.department?.code ?? null }));
}

// ───────────── Slots, closed days, settings ─────────────

export const slotsInput = z.object({
  slots: z
    .array(z.object({ startsAt: hhmm, endsAt: hhmm, label: optText(30) }))
    .min(1, 'Keep at least one slot')
    .max(16),
});
export async function setSlots(ctx: Ctx, input: z.infer<typeof slotsInput>) {
  const s = [...input.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const [i, x] of s.entries()) {
    if (x.endsAt <= x.startsAt) throw bad('slots', `${span(x.startsAt, x.endsAt)}: ends before it starts`);
    const next = s[i + 1];
    if (next && next.startsAt < x.endsAt) throw bad('slots', `${span(x.startsAt, x.endsAt)} overlaps ${span(next.startsAt, next.endsAt)}`);
  }
  await prisma.$transaction([
    prisma.hallSlot.deleteMany({ where: { collegeId: ctx.collegeId } }),
    prisma.hallSlot.createMany({ data: s.map((x, i) => ({ collegeId: ctx.collegeId, ...x, sortOrder: i })) }),
  ]);
  await audit(actor(ctx), { action: 'update', entityType: 'hall_slots', summary: `set the hall booking slots (${s.length})`, after: s });
  return { slots: await slotsOf(ctx.collegeId) };
}

export const closureInput = z
  .object({ hallId: z.string().min(1).nullable().optional(), fromDate: isoDay, toDate: isoDay, reason: z.string().trim().min(2, 'Say why').max(120) })
  .refine((v) => v.toDate >= v.fromDate, { path: ['toDate'], message: 'Ends before it starts' });
export async function listClosures(ctx: Ctx) {
  const today = localNow(await timezoneOf(ctx.collegeId)).date;
  const rows = await prisma.hallClosure.findMany({
    where: { collegeId: ctx.collegeId, toDate: { gte: toDate(addDays(today, -30)) } },
    include: { hall: { select: { id: true, name: true } } },
    orderBy: { fromDate: 'asc' },
  });
  return rows.map((r) => ({ id: r.id, hall: r.hall, fromDate: isoOf(r.fromDate), toDate: isoOf(r.toDate), reason: r.reason, past: isoOf(r.toDate) < today }));
}
export async function addClosure(ctx: Ctx, input: z.infer<typeof closureInput>) {
  if (input.hallId) await hallOr404(ctx, input.hallId);
  const c = await prisma.hallClosure.create({
    data: { collegeId: ctx.collegeId, hallId: input.hallId ?? null, fromDate: toDate(input.fromDate), toDate: toDate(input.toDate), reason: input.reason, createdById: ctx.userId },
  });
  // Bookings already on those days stay — say how many, so they can be moved or cancelled.
  const affected = await prisma.hallBooking.count({
    where: { collegeId: ctx.collegeId, status: { in: LIVE }, date: { gte: toDate(input.fromDate), lte: toDate(input.toDate) }, ...(input.hallId ? { hallId: input.hallId } : {}) },
  });
  await audit(actor(ctx), {
    action: 'create',
    entityType: 'hall_closure',
    entityId: c.id,
    summary: `closed ${input.hallId ? 'a hall' : 'all halls'} ${input.fromDate}${input.toDate !== input.fromDate ? ` to ${input.toDate}` : ''}: ${input.reason}`,
  });
  return { id: c.id, affected };
}
export async function removeClosure(ctx: Ctx, id: string) {
  const c = await prisma.hallClosure.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!c) throw errors.notFound('Closed day');
  await prisma.hallClosure.delete({ where: { id } });
  await audit(actor(ctx), { action: 'delete', entityType: 'hall_closure', entityId: id, summary: `reopened ${isoOf(c.fromDate)}: ${c.reason}` });
  return { ok: true };
}

export async function getSettings(ctx: Ctx) {
  return settingsOf(ctx.collegeId);
}
export async function setSettings(ctx: Ctx, input: z.infer<typeof HALL_SETTINGS>) {
  const json = input as unknown as Prisma.InputJsonValue;
  await prisma.moduleSetting.upsert({
    where: { collegeId_moduleKey: { collegeId: ctx.collegeId, moduleKey: 'hall' } },
    create: { collegeId: ctx.collegeId, moduleKey: 'hall', settings: json },
    update: { settings: json },
  });
  await audit(actor(ctx), { action: 'update', entityType: 'hall_settings', summary: `hall notices: reminder at ${input.reminderAt}${input.email ? ', with email' : ', in-app only'}` });
  return input;
}

// ───────────── The day: halls × slots ─────────────

type CellBooking = { id: string; code: string; title: string; by: string; dept: string | null; status: string; mine: boolean; asked: boolean };
type Cell = {
  slotId: string;
  startsAt: string;
  endsAt: string;
  state: 'free' | 'booked' | 'pending' | 'closed' | 'past' | 'later';
  booking?: CellBooking;
  /** Someone asked the booker to move off this slot. */
  ask?: { id: string; by: string; mine: boolean };
  /** The slot has started — a booking here is done. */
  over?: boolean;
  /** Free, but the academic calendar holds this hall then (an event, holiday …): booked only by special request. */
  event?: DayEvent;
};
/**
 * `slots`: the sessions it holds ("09:00-10:00" …) — empty = the whole day. `by`: who added it — an ask request to use
 * it goes to them; `mine`: you hold this hall then (it's yours already — My bookings); `yours`: you book it like any
 * free slot (you added it for every hall, or you may book held halls).
 */
type DayEvent = { title: string; type: string; slots: string[]; by: string | null; mine: boolean; yours: boolean };
type Block = { hallId: string | null; fromDate: Date; toDate: Date; title: string; type: string; slots: string[]; by: string | null };
/** The academic-calendar entries that hold a hall on a day (every hall, or this one among those chosen) — whole day first. */
function eventsOn(ctx: Ctx, blocks: Block[], names: Map<string, string>, hallId: string, date: string): DayEvent[] {
  return blocks
    .filter((x) => (!x.hallId || x.hallId === hallId) && isoOf(x.fromDate) <= date && isoOf(x.toDate) >= date)
    .map((b) => {
      const added = !!b.by && b.by === ctx.userId;
      // Holding this very hall is like a booking of yours; a block of every hall (a holiday …) isn't.
      const mine = added && !!b.hallId;
      return { title: b.title, type: b.type, slots: b.slots, by: b.by ? (names.get(b.by) ?? null) : null, mine, yours: added || ctx.access.perms.has('hall.blocked.approve') };
    })
    .sort((a, b) => a.slots.length - b.slots.length);
}
/** The names of whoever added these calendar entries. */
async function holderNames(collegeId: string, blocks: Block[]) {
  const ids = [...new Set(blocks.map((b) => b.by).filter((x): x is string => !!x))];
  if (!ids.length) return new Map<string, string>();
  const rows = await prisma.user.findMany({ where: { id: { in: ids }, collegeId }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

function closureOn(closures: Array<{ hallId: string | null; fromDate: Date; toDate: Date; reason: string }>, hallId: string, date: string) {
  return closures.find((c) => (!c.hallId || c.hallId === hallId) && isoOf(c.fromDate) <= date && isoOf(c.toDate) >= date) ?? null;
}

/** Hard hall closures (maintenance, admin) over a date range — these fully close a hall. Academic-calendar blocks are soft
 *  (a request a "Book blocked halls" holder approves) and handled separately in assess(), not here. */
async function closuresBetween(collegeId: string, from: Date, to: Date) {
  return prisma.hallClosure.findMany({ where: { collegeId, fromDate: { lte: to }, toDate: { gte: from } }, select: { hallId: true, fromDate: true, toDate: true, reason: true } });
}

const CELL_SELECT = {
  id: true,
  code: true,
  hallId: true,
  date: true,
  startsAt: true,
  endsAt: true,
  title: true,
  status: true,
  bookedById: true,
  askedBookingId: true,
  bookedBy: { select: { name: true, department: { select: { code: true } } } },
} satisfies Prisma.HallBookingSelect;
type CellRow = Prisma.HallBookingGetPayload<{ select: typeof CELL_SELECT }>;

/** One hall's slots on one day as seats: booked (or done), waiting, held by an ask, free, past, closed, or too far ahead. */
function cellsOf(
  ctx: Ctx,
  o: { hall: { id: string; active: boolean; advanceDays: number }; youApprove: boolean; date: string; now: { date: string; time: string }; slots: Slot[]; bookings: CellRow[]; closed: boolean; events: DayEvent[] },
): Cell[] {
  const details = ctx.access.perms.has('hall.schedule.view');
  const here = o.bookings.filter((b) => b.hallId === o.hall.id && isoOf(b.date) === o.date);
  const live = here.filter((b) => LIVE.includes(b.status));
  const asks = here.filter((b) => b.status === 'ASKING');
  const asked = new Set(asks.map((a) => a.askedBookingId));
  const later = o.date > addDays(o.now.date, o.hall.advanceDays) && !o.youApprove;
  const info = (b: CellRow): CellBooking => {
    const mine = b.bookedById === ctx.userId;
    return {
      id: b.id,
      code: b.code,
      title: details || mine ? b.title : 'Booked',
      by: details ? b.bookedBy.name : '',
      dept: details ? (b.bookedBy.department?.code ?? null) : null,
      status: b.status,
      mine,
      asked: asked.has(b.id),
    };
  };
  return o.slots.map((s) => {
    const b = live.find((x) => overlaps(x, s));
    const ask = asks.find((x) => overlaps(x, s));
    const started = o.date < o.now.date || (o.date === o.now.date && s.startsAt <= o.now.time);
    const base = { slotId: s.id, startsAt: s.startsAt, endsAt: s.endsAt, ...(started ? { over: true } : {}) };
    if (b) {
      // The person asked (and whoever sees all bookings) sees who's asking.
      const askInfo = ask ? { id: ask.id, by: details || b.bookedById === ctx.userId ? ask.bookedBy.name : '', mine: ask.bookedById === ctx.userId } : undefined;
      return { ...base, state: b.status === 'PENDING' ? 'pending' : 'booked', booking: info(b), ...(askInfo ? { ask: askInfo } : {}) };
    }
    // A free slot an ask holds for itself.
    if (ask) return { ...base, state: 'pending', booking: info(ask) };
    if (started) return { ...base, state: 'past' };
    if (o.closed || !o.hall.active) return { ...base, state: 'closed' };
    if (later) return { ...base, state: 'later' };
    // Held by the calendar only in the sessions it names (or all day). Someone else's hold first (it needs an ask
    // request); one that's yours to book (you added it, or may book held halls) is shown as yours — still free to book.
    const event = o.events.find((e) => !e.yours && holdsTime(e.slots, s)) ?? o.events.find((e) => holdsTime(e.slots, s));
    return { ...base, state: 'free', ...(event ? { event } : {}) };
  });
}

/** Every hall's slots on a day: free, booked, waiting for approval, closed, already past, or too far ahead. */
export async function day(ctx: Ctx, date: string) {
  const tz = await timezoneOf(ctx.collegeId);
  const now = localNow(tz);
  const [slots, halls, bookings, closures, blocks] = await Promise.all([
    slotsOf(ctx.collegeId),
    prisma.hall.findMany({ where: { collegeId: ctx.collegeId }, include: HALL_INCLUDE, orderBy: [{ active: 'desc' }, { capacity: 'desc' }, { name: 'asc' }] }),
    prisma.hallBooking.findMany({ where: { collegeId: ctx.collegeId, date: toDate(date), status: { in: HOLD } }, select: CELL_SELECT }),
    closuresBetween(ctx.collegeId, toDate(date), toDate(date)),
    blockingEntries(ctx.collegeId, toDate(date), toDate(date)),
  ]);
  const names = await holderNames(ctx.collegeId, blocks);
  const out = await Promise.all(
    halls.map(async (h) => {
      const view = await hallView(ctx, h);
      const closed = closureOn(closures, h.id, date);
      const events = eventsOn(ctx, blocks, names, h.id, date);
      const cells = cellsOf(ctx, { hall: h, youApprove: view.youApprove, date, now, slots, bookings, closed: !!closed, events });
      return { ...view, closed: closed ? closed.reason : !h.active ? pausedText(h) : null, event: events[0] ?? null, cells };
    }),
  );
  return { date, today: now.date, now: now.time, slots, halls: out };
}

/** One hall over several days (its details panel): the hall, and each day's seats. */
export async function hallWeek(ctx: Ctx, id: string, from: string, count: number) {
  const now = localNow(await timezoneOf(ctx.collegeId));
  const to = addDays(from, count - 1);
  const [h, slots, bookings, closures, blocks] = await Promise.all([
    hallOr404(ctx, id),
    slotsOf(ctx.collegeId),
    prisma.hallBooking.findMany({ where: { hallId: id, date: { gte: toDate(from), lte: toDate(to) }, status: { in: HOLD } }, select: CELL_SELECT }),
    closuresBetween(ctx.collegeId, toDate(from), toDate(to)),
    blockingEntries(ctx.collegeId, toDate(from), toDate(to)),
  ]);
  const view = await hallView(ctx, h);
  const names = await holderNames(ctx.collegeId, blocks);
  const upcoming = await prisma.hallBooking.count({ where: { hallId: id, status: { in: LIVE }, date: { gte: toDate(now.date) } } });
  const days = Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i);
    const closed = closureOn(closures, h.id, date);
    const events = eventsOn(ctx, blocks, names, h.id, date);
    return { date, closed: closed ? closed.reason : !h.active ? pausedText(h) : null, event: events[0] ?? null, cells: cellsOf(ctx, { hall: h, youApprove: view.youApprove, date, now, slots, bookings, closed: !!closed, events }) };
  });
  return { hall: { ...view, upcoming }, today: now.date, now: now.time, slots, days };
}

/**
 * The date strip and the calendar: each day's free slots (all open halls this person can book that far ahead), closures,
 * and how many of this person's own bookings fall on it. `later` = no hall takes bookings that far ahead yet.
 */
/**
 * The calendar (Hall booking → Calendar, and the Academic calendar): the institution's holidays, vacations and events
 * and every hall's bookings (booked and waiting) between two dates. Others' booking titles show only with
 * Hall booking → view bookings — like the Schedule.
 */
export async function month(ctx: Ctx, from: string, to: string) {
  const details = ctx.access.perms.has('hall.schedule.view');
  const tz = await timezoneOf(ctx.collegeId);
  const [entries, halls, bookings] = await Promise.all([
    prisma.collegeCalendarEntry.findMany({
      where: { collegeId: ctx.collegeId, fromDate: { lte: toDate(to) }, toDate: { gte: toDate(from) } },
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, type: true, title: true, fromDate: true, toDate: true, note: true, blocks: true, hallIds: true },
    }),
    prisma.hall.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, name: true, kind: true, active: true }, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    prisma.hallBooking.findMany({
      where: { collegeId: ctx.collegeId, status: { in: LIVE }, date: { gte: toDate(from), lte: toDate(to) } },
      select: { id: true, code: true, hallId: true, date: true, startsAt: true, endsAt: true, title: true, status: true, attendees: true, bookedById: true, bookedBy: { select: { name: true, department: { select: { code: true } } } } },
      orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
    }),
  ]);
  return {
    from,
    to,
    today: localNow(tz).date,
    canBook: ctx.access.perms.has('hall.book.create'),
    halls: halls.map((h) => ({ id: h.id, name: h.name, kind: h.kind, active: h.active })),
    entries: entries.map((e) => ({ id: e.id, type: e.type, title: e.title, fromDate: isoOf(e.fromDate), toDate: isoOf(e.toDate), note: e.note, blocks: e.blocks, hallIds: e.hallIds })),
    bookings: bookings.map((b) => {
      const mine = b.bookedById === ctx.userId;
      return {
        id: b.id,
        code: b.code,
        hallId: b.hallId,
        date: isoOf(b.date),
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        title: details || mine ? b.title : 'Booked',
        by: details ? b.bookedBy.name : '',
        dept: details ? (b.bookedBy.department?.code ?? null) : null,
        attendees: details || mine ? b.attendees : null,
        status: b.status,
        mine,
      };
    }),
  };
}

export async function days(ctx: Ctx, from: string, count: number) {
  const tz = await timezoneOf(ctx.collegeId);
  const now = localNow(tz);
  const to = addDays(from, count - 1);
  const [slots, halls, bookings, closures] = await Promise.all([
    slotsOf(ctx.collegeId),
    prisma.hall.findMany({
      where: { collegeId: ctx.collegeId, active: true },
      select: { id: true, departmentId: true, advanceDays: true, team: { where: { role: 'INCHARGE' }, select: { role: true, user: { select: { id: true } } } } },
    }),
    prisma.hallBooking.findMany({
      where: { collegeId: ctx.collegeId, status: { in: HOLD }, date: { gte: toDate(from), lte: toDate(to) } },
      select: { hallId: true, date: true, startsAt: true, endsAt: true, bookedById: true },
    }),
    closuresBetween(ctx.collegeId, toDate(from), toDate(to)),
  ]);
  // How far ahead each hall can be booked by this person (no limit for whoever approves it).
  const reach = new Map<string, string | null>();
  for (const h of halls) reach.set(h.id, (await approves(ctx, h, h.team)) ? null : addDays(now.date, h.advanceDays));
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i);
    const all = closures.find((c) => !c.hallId && isoOf(c.fromDate) <= date && isoOf(c.toDate) >= date);
    const open = halls.filter((h) => {
      const until = reach.get(h.id);
      return until === null || date <= until!;
    });
    let free = 0;
    if (!all && date >= now.date)
      for (const h of open) {
        if (closureOn(closures, h.id, date)) continue;
        for (const s of slots) {
          if (date === now.date && s.startsAt <= now.time) continue;
          if (!bookings.some((b) => b.hallId === h.id && isoOf(b.date) === date && overlaps(b, s))) free++;
        }
      }
    const mine = bookings.filter((b) => b.bookedById === ctx.userId && isoOf(b.date) === date).length;
    return { date, closed: all?.reason ?? null, free, total: open.length * slots.length, mine, later: halls.length > 0 && !open.length };
  });
}

// ───────────── Booking ─────────────

export const bookingInput = z.object({
  hallId: z.string().min(1),
  date: isoDay,
  startsAt: hhmm,
  endsAt: hhmm,
  title: z.string().trim().min(3, 'Name the event').max(120),
  purpose: optText(500),
  attendees: z.coerce.number().int().min(1, 'How many people?').max(5000),
  needs: z.array(z.string().trim().min(1).max(40)).max(40).default([]),
  /** How many of each need (e.g. { mic: 2 }) — up to what the hall has. */
  needCounts: z.record(z.string().trim().min(1).max(40), z.coerce.number().int().min(1, 'At least 1').max(10000)).default({}),
  notes: optText(500),
  contactName: optText(80),
  contactPhone: optText(20),
  /** Contact people (up to 5): name, phone, email. The first is also kept as contactName / contactPhone. */
  contacts: z
    .array(
      z.object({
        name: z.string().trim().max(80).default(''),
        phone: z.string().trim().max(20).default(''),
        email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email').max(120)]).default(''),
      }),
    )
    .max(5, 'Up to 5 contact people')
    .default([]),
  /** Slots someone else booked: why you need them — sent to them with the ask to move. */
  askReason: optText(300),
});
export const checkInput = bookingInput.pick({ hallId: true, date: true, startsAt: true, endsAt: true }).extend({ attendees: z.coerce.number().int().min(0).max(5000).optional() });

const CLASH_INCLUDE = {
  bookedBy: { select: { id: true, name: true, department: { select: { code: true } } } },
  asks: { where: { status: 'ASKING' }, select: { id: true } },
} satisfies Prisma.HallBookingInclude;
type ClashRow = Prisma.HallBookingGetPayload<{ include: typeof CLASH_INCLUDE }>;
const clashesIn = (db: Prisma.TransactionClient | typeof prisma, hallId: string, v: { date: string; startsAt: string; endsAt: string }, except?: string) =>
  db.hallBooking.findMany({
    where: { hallId, date: toDate(v.date), status: { in: HOLD }, startsAt: { lt: v.endsAt }, endsAt: { gt: v.startsAt }, ...(except ? { id: { not: except } } : {}) },
    include: CLASH_INCLUDE,
    orderBy: { startsAt: 'asc' },
  });

/** Slots that are taken can be asked for when exactly one other person's booking (booked or waiting) is in the way, and nobody has asked them yet. */
function askTarget(ctx: Ctx, clashes: ClashRow[]): { target: ClashRow } | { problem: string } {
  const own = clashes.find((c) => c.bookedById === ctx.userId);
  if (own) return { problem: own.status === 'ASKING' ? 'You’ve already asked for some of these slots' : 'You’ve booked some of these slots already' };
  if (clashes.some((c) => c.status === 'ASKING')) return { problem: 'Someone is already asking for some of these slots — pick others' };
  if (clashes.length > 1) return { problem: 'These slots are booked by more than one person — ask for one booking’s slots at a time' };
  const t = clashes[0]!;
  if (t.asks.length) return { problem: `Someone already asked ${t.bookedBy.name} to move this booking — wait for their reply` };
  return { target: t };
}

/** Checks a request against the hall, its slots and rules; says whether it's confirmed straight away (and why not). */
async function assess(ctx: Ctx, h: HallRow, v: z.infer<typeof checkInput>, slots: Slot[]) {
  const tz = await timezoneOf(ctx.collegeId);
  const now = localNow(tz);
  const youApprove = await approves(ctx, h, h.team);
  if (!ctx.access.perms.has('hall.book.create') && !youApprove) throw errors.forbidden('You can’t book halls');
  if (!h.active) throw bad('hallId', `${h.name} is paused${h.pauseNote ? ` — ${h.pauseNote}` : ' — not taking bookings right now'}`);
  if (h.bookableBy === 'DEPARTMENT' && !youApprove && ctx.user.departmentId !== h.departmentId)
    throw bad('hallId', `${h.name} is booked by ${h.departmentId ? 'its own department' : 'its team'} only`);
  const i = slots.findIndex((s) => s.startsAt === v.startsAt);
  const j = slots.findIndex((s) => s.endsAt === v.endsAt);
  if (i < 0 || j < i) throw bad('startsAt', 'Pick the slots again');
  const slotCount = j - i + 1;
  if (v.date < now.date || (v.date === now.date && v.startsAt <= now.time)) throw bad('date', 'That time has already started');
  if (!youApprove && v.date > addDays(now.date, h.advanceDays)) throw bad('date', `${h.name} can be booked up to ${h.advanceDays} days ahead`);
  if (h.maxSlots && slotCount > h.maxSlots && !youApprove) throw bad('endsAt', `${h.name} takes at most ${h.maxSlots} slot${h.maxSlots === 1 ? '' : 's'} at a time`);
  if (v.attendees && v.attendees > h.capacity) throw bad('attendees', `${h.name} seats ${h.capacity}`);
  const closures = await closuresBetween(ctx.collegeId, toDate(v.date), toDate(v.date));
  const closed = closureOn(closures, h.id, v.date);
  if (closed) throw bad('date', `Closed on ${dayLabel(v.date)} — ${closed.reason}`);
  // Your own academic-calendar hold on this hall: it's yours already (My bookings) — nothing to book.
  const own = (await blockingEntries(ctx.collegeId, toDate(v.date), toDate(v.date))).find((c) => c.hallId === h.id && c.by === ctx.userId && holdsTime(c.slots, v));
  if (own) throw bad('startsAt', `You already hold ${h.name} then for “${own.title}” on the academic calendar — it’s yours (cancel it in My bookings to free it)`);

  // Straight away, or waits — and why. With approval steps, the booker's own steps are skipped and everyone else in the
  // chain still approves — straight away only when nobody else is left (e.g. the in-charge of a hall they alone approve).
  // Without steps, whoever approves the hall (its in-charge, a Hall Manager) books it straight away.
  const reasons: string[] = [];
  if (h.approval === 'APPROVAL') reasons.push(`${h.name} needs approval for every booking`);
  if (h.approval === 'RULES') {
    if (h.instantMaxSlots && slotCount > h.instantMaxSlots) reasons.push(`More than ${h.instantMaxSlots} slot${h.instantMaxSlots === 1 ? '' : 's'}`);
    if (h.instantOwnDept && ctx.user.departmentId !== h.departmentId) reasons.push(`You’re not from ${h.department?.code ?? 'its department'}`);
  }
  // Academic-calendar block: anyone WITHOUT "Book blocked halls" can still request — the hall isn't hard-closed. The
  // request goes to whoever added the calendar entry (it's theirs to give up); if they're gone, to the "Book blocked
  // halls" holders (College Admins always). Holders, and whoever added it, book it under the hall's normal rule.
  if (!ctx.access.perms.has('hall.blocked.approve')) {
    const block = (await blockingEntries(ctx.collegeId, toDate(v.date), toDate(v.date))).find((c) => (!c.hallId || c.hallId === h.id) && holdsTime(c.slots, v) && c.by !== ctx.userId);
    if (block) {
      const holder = block.by ? await prisma.user.findFirst({ where: { id: block.by, collegeId: ctx.collegeId, deletedAt: null, status: { not: 'DISABLED' } }, select: { id: true, name: true } }) : null;
      const people = holder ? [holder] : await blockApproversOf(ctx.collegeId);
      const step: PlanStep = { kind: 'BLOCK', label: holder ? `Special approval · ${holder.name}` : 'Special approval', userIds: people.map((p) => p.id), names: people.map((p) => p.name), state: 'WAITING' };
      return { slotCount, instant: false, reasons: [...reasons, `${block.reason} — needs special approval`], youApprove: false, plan: { steps: [step], first: 0 } };
    }
  }
  const plan = reasons.length ? await planFor(ctx.collegeId, h, { id: ctx.userId, departmentId: ctx.user.departmentId ?? null }) : null;
  if (reasons.length && !plan && youApprove) return { slotCount, instant: true, reasons: [], youApprove: true, plan: null };
  // Every step is the booker's own (or has nobody to approve it).
  const instant = !reasons.length || (!!plan && plan.first === null);
  return { slotCount, instant, reasons, youApprove: youApprove || (instant && !!plan), plan: instant ? null : plan };
}

/** Who approves a hall without steps: its in-charge(s), else those who approve hall bookings, else the College Admins. */
async function approversOf(collegeId: string, h: HallRow) {
  const pick = { id: true, name: true, email: true, status: true, deletedAt: true } as const;
  const inCharge = await prisma.user.findMany({ where: { id: { in: h.team.filter((m) => m.role === 'INCHARGE').map((m) => m.user.id) }, deletedAt: null }, select: pick });
  if (inCharge.length) return inCharge;
  return managersOf(collegeId);
}

/** The steps as the booker sees them before asking. */
const stepsShown = (steps: PlanStep[]) => steps.map((x) => ({ label: x.label, names: x.names, state: x.state, why: x.why ?? null }));

/** Before booking: is it free, and will it be confirmed straight away? */
export async function check(ctx: Ctx, v: z.infer<typeof checkInput>) {
  const [h, slots] = await Promise.all([hallOr404(ctx, v.hallId), slotsOf(ctx.collegeId)]);
  try {
    const a = await assess(ctx, h, v, slots);
    // Taken: can they be asked for? (exactly one other person's booking in the way)
    const clashes = await clashesIn(prisma, h.id, v);
    let ask: { bookingId: string; by: string; dept: string | null; title: string | null; status: string; startsAt: string; endsAt: string } | undefined;
    if (clashes.length) {
      const t = askTarget(ctx, clashes);
      if ('problem' in t) return { ok: false, problem: t.problem };
      const x = t.target;
      ask = {
        bookingId: x.id,
        by: x.bookedBy.name,
        dept: x.bookedBy.department?.code ?? null,
        title: ctx.access.perms.has('hall.schedule.view') ? x.title : null,
        status: x.status,
        startsAt: x.startsAt,
        endsAt: x.endsAt,
      };
    }
    // An ask always ends with the hall's approver, even on an instant hall.
    const approvers = a.instant && !ask ? [] : a.plan && a.plan.first !== null ? a.plan.steps[a.plan.first]!.names : (await approversOf(ctx.collegeId, h)).map((p) => p.name);
    const told = teamFor(h.team, { needs: [], startsAt: v.startsAt, date: v.date }).map((m) => ({ role: m.role, name: m.user.name }));
    return { ok: true, slotCount: a.slotCount, instant: a.instant, reasons: a.reasons, approvers, steps: a.plan ? stepsShown(a.plan.steps) : null, team: told, ask, calendar: await entriesOn(ctx.collegeId, v.date) };
  } catch (e) {
    return { ok: false, problem: e instanceof Error ? e.message : 'Can’t book this' };
  }
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => `HB-${Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('')}`;

export async function book(ctx: Ctx, v: z.infer<typeof bookingInput>) {
  const [h, slots] = await Promise.all([hallOr404(ctx, v.hallId), slotsOf(ctx.collegeId)]);
  const vocab = await vocabOf(ctx.collegeId);
  const unknown = v.needs.find((n) => !vocab.activeNeeds.has(n));
  if (unknown) throw bad('needs', `“${vocab.needLabel(unknown)}” can’t be asked for any more — pick again`);
  // Contact people: blank rows dropped; a phone or an email needs a name. Older callers send one name / phone.
  const contacts = (v.contacts.length ? v.contacts : [{ name: v.contactName ?? '', phone: v.contactPhone ?? '', email: '' }]).filter((c) => c.name || c.phone || c.email);
  const nameless = v.contacts.findIndex((c) => !c.name && (c.phone || c.email));
  if (nameless >= 0) throw bad(`contacts.${nameless}.name`, 'Add the contact person’s name');
  // Counts only for what's asked for, and never more than this hall has.
  const hallCounts = (h.facilityCounts ?? {}) as Record<string, number>;
  const needCounts: Record<string, number> = {};
  for (const n of v.needs) {
    const want = v.needCounts[n];
    if (want === undefined) continue;
    const has = h.facilities.includes(n) ? Number(hallCounts[n] ?? 1) : null;
    if (has !== null && want > has) throw bad('needCounts', `${h.name} has ${has} ${vocab.needLabel(n).toLowerCase()} — ask for up to ${has}`);
    needCounts[n] = want;
  }
  const a = await assess(ctx, h, v, slots);
  const { created, target } = await prisma.$transaction(async (tx) => {
    // One booking per hall and day at a time: nobody else can take these slots while we check and save.
    await lockDay(tx, h.id, v.date);
    const clashes = await clashesIn(tx, h.id, v);
    let target: ClashRow | null = null;
    if (clashes.length) {
      // Taken — unless this is an ask to move (then exactly one other person's booking may be in the way).
      if (!v.askReason) throw errors.conflict(`Someone just took ${span(clashes[0]!.startsAt, clashes[0]!.endsAt)} — pick other slots`);
      if (v.askReason.length < 5) throw bad('askReason', 'Say why you need it — they’ll read it');
      const t = askTarget(ctx, clashes);
      if ('problem' in t) throw errors.conflict(t.problem);
      target = t.target;
    }
    let code = newCode();
    for (let k = 0; k < 5 && (await tx.hallBooking.findFirst({ where: { collegeId: ctx.collegeId, code } })); k++) code = newCode();
    const created = await tx.hallBooking.create({
      data: {
        collegeId: ctx.collegeId,
        hallId: h.id,
        code,
        date: toDate(v.date),
        startsAt: v.startsAt,
        endsAt: v.endsAt,
        slotCount: a.slotCount,
        title: v.title,
        purpose: v.purpose,
        attendees: v.attendees,
        needs: v.needs,
        needCounts,
        notes: v.notes,
        contactName: contacts[0]?.name || null,
        contactPhone: contacts[0]?.phone || null,
        contacts: contacts.map((c) => ({ name: c.name, phone: c.phone || null, email: c.email || null })),
        bookedById: ctx.userId,
        // An ask waits on the other booking; `instant` remembers how it goes once the slots are free.
        status: target ? 'ASKING' : a.instant ? 'CONFIRMED' : 'PENDING',
        instant: a.instant,
        ...(!target && a.instant && a.youApprove ? { decidedById: ctx.userId, decidedAt: new Date() } : {}),
        // Approval in steps: the plan for this booker, waiting on its first step.
        ...(!target && a.plan ? { approvalPlan: a.plan.steps as unknown as Prisma.InputJsonValue, approvalStep: a.plan.first, approverIds: a.plan.steps[a.plan.first!]!.userIds } : {}),
        ...(target ? { askedBookingId: target.id, askReason: v.askReason } : {}),
        // An ask keeps the asker's approval plan (hall steps, or the special approver on a blocked day) — not yet on a
        // step: it goes to the approver once the holder has answered. No plan = whoever approves the hall.
        ...(target && a.plan && a.plan.first !== null ? { approvalPlan: a.plan.steps as unknown as Prisma.InputJsonValue } : {}),
      },
      include: NOTICE_INCLUDE,
    });
    return { created, target };
  });
  if (target) {
    await audit(actor(ctx), {
      action: 'create',
      entityType: 'hall_booking',
      entityId: created.id,
      summary: `asked ${target.bookedBy.name} to move ${target.code} for ${where(created)} — ${created.title}`,
    });
    const full = await prisma.hallBooking.findUniqueOrThrow({ where: { id: target.id }, include: NOTICE_INCLUDE });
    await onAsked(created, full, v.askReason!);
  } else {
    await audit(actor(ctx), { action: 'create', entityType: 'hall_booking', entityId: created.id, summary: `${a.instant ? 'booked' : 'asked for'} ${where(created)} — ${created.title}` });
    if (a.instant) await onConfirmed(created, 'instant');
    else if (a.plan) {
      const step = a.plan.steps[a.plan.first!]!;
      await onRequested(created, await peopleOf(ctx.collegeId, step), { step: stepNote(a.plan.steps, a.plan.first!) });
    } else await onRequested(created, await approversOf(ctx.collegeId, h));
  }
  return bookingOf(ctx, created.id);
}

/** The holder has answered an ask: it now waits for the hall's approver — its plan's first open step, or whoever approves the hall. */
async function escalateAsk(ask: Prisma.HallBookingGetPayload<{ include: typeof DECIDE_INCLUDE }>, data: Prisma.HallBookingUpdateInput, note: string) {
  const plan = planOf(ask.approvalPlan);
  const at = plan ? plan.findIndex((x) => x.state === 'WAITING') : -1;
  const step = plan && at >= 0 ? plan[at]! : null;
  const updated = await prisma.hallBooking.update({
    where: { id: ask.id },
    data: { ...data, status: 'PENDING', instant: false, approvalStep: step ? at : null, approverIds: step ? step.userIds : [] },
    include: NOTICE_INCLUDE,
  });
  await onRequested(updated, step ? await peopleOf(ask.collegeId, step) : await approversOf(ask.collegeId, ask.hall), { extra: note });
  return updated;
}

type Run = { startsAt: string; endsAt: string; slotCount: number };
/**
 * What's left of a booking once an ask takes some of its sessions: the back-to-back run before the ask and the one
 * after it (either may be missing). Null when the ask takes all of it.
 */
async function leftOver(collegeId: string, holder: { startsAt: string; endsAt: string }, ask: { startsAt: string; endsAt: string }) {
  if (ask.startsAt <= holder.startsAt && ask.endsAt >= holder.endsAt) return null;
  const own = (await slotsOf(collegeId)).filter((s) => s.startsAt >= holder.startsAt && s.endsAt <= holder.endsAt);
  const run = (xs: typeof own): Run | undefined => (xs.length ? { startsAt: xs[0]!.startsAt, endsAt: xs[xs.length - 1]!.endsAt, slotCount: xs.length } : undefined);
  const before = run(own.filter((s) => s.endsAt <= ask.startsAt));
  const after = run(own.filter((s) => s.startsAt >= ask.endsAt));
  return before || after ? { before, after } : null;
}

/**
 * Giving up for an ask: the holder keeps the sessions the ask doesn't need. An ask from the middle splits the booking —
 * it keeps the sessions before, and the sessions after become a booking of their own (same event, booker, status and
 * approvals; a new code). The team hears the new times. Returns false when nothing is left, so the caller cancels it.
 */
async function trimForAsk(ctx: Ctx, holder: Prisma.HallBookingGetPayload<{ include: typeof NOTICE_INCLUDE }>, ask: { startsAt: string; endsAt: string; title: string }) {
  const rest = await leftOver(ctx.collegeId, holder, ask);
  if (!rest) return false;
  const first = (rest.before ?? rest.after)!;
  // The ask needs none of it.
  if (!(rest.before && rest.after) && first.startsAt === holder.startsAt && first.endsAt === holder.endsAt) return true;
  const fromLabel = `${dayLabel(isoOf(holder.date))} · ${span(holder.startsAt, holder.endsAt)}`;
  const kept = await prisma.hallBooking.update({ where: { id: holder.id }, data: first, include: NOTICE_INCLUDE });
  const parts = [kept];
  if (rest.before && rest.after) {
    let code = newCode();
    for (let k = 0; k < 5 && (await prisma.hallBooking.findFirst({ where: { collegeId: ctx.collegeId, code } })); k++) code = newCode();
    const h = holder;
    parts.push(
      await prisma.hallBooking.create({
        data: {
          collegeId: h.collegeId, hallId: h.hallId, code, date: h.date, ...rest.after,
          title: h.title, purpose: h.purpose, attendees: h.attendees, needs: h.needs, needCounts: h.needCounts as Prisma.InputJsonValue, notes: h.notes,
          contactName: h.contactName, contactPhone: h.contactPhone, contacts: h.contacts as Prisma.InputJsonValue, bookedById: h.bookedById,
          status: h.status, instant: h.instant, decidedById: h.decidedById, decidedAt: h.decidedAt, decisionNote: h.decisionNote,
          ...(h.approvalPlan != null ? { approvalPlan: h.approvalPlan as Prisma.InputJsonValue } : {}), approvalStep: h.approvalStep, approverIds: h.approverIds, deciderIds: h.deciderIds,
        },
        include: NOTICE_INCLUDE,
      }),
    );
  }
  const keptText = parts.map((x) => span(x.startsAt, x.endsAt)).join(' and ');
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: holder.id, summary: `gave ${span(ask.startsAt, ask.endsAt)} of ${holder.code} to ${ask.title} — kept ${keptText}${parts[1] ? ` (now ${holder.code} and ${parts[1].code})` : ''}` });
  for (const x of parts) await onMoved(x, fromLabel);
  return true;
}

/** An approved ask: the holder's booking, if it's still on, gives up the asked sessions (cancelled if that's all of it). */
async function takeFromHolder(ctx: Ctx, b: { askedBookingId: string | null; title: string; askOutcome: string | null; startsAt: string; endsAt: string }) {
  const holder = b.askedBookingId ? await prisma.hallBooking.findUnique({ where: { id: b.askedBookingId }, include: NOTICE_INCLUDE }) : null;
  if (!holder || !LIVE.includes(holder.status)) return;
  if (await trimForAsk(ctx, holder, b)) return;
  const why = b.askOutcome === 'AGREED' ? `Given up for ${b.title}` : `Moved for an important event — ${b.title}`;
  const gone = await prisma.hallBooking.update({
    where: { id: holder.id },
    data: { status: 'CANCELLED', cancelledById: ctx.userId, cancelledAt: new Date(), cancelNote: `${why} (approved by ${ctx.user.name})` },
    include: NOTICE_INCLUDE,
  });
  await audit(actor(ctx), { action: 'cancel', entityType: 'hall_booking', entityId: holder.id, summary: `cancelled ${where(gone)} — ${why}` });
  await onCancelled(gone, holder.status === 'CONFIRMED', false, holder.status === 'PENDING');
}

/**
 * Asks waiting on a booking that just moved, was given up, cancelled or turned down: once nothing live is left in an
 * ask's slots it follows the hall's rule for the asker — booked straight away when the hall is instant for them,
 * else it goes to the hall's approvers (in steps, when the hall approves in steps).
 */
async function settleAsks(collegeId: string, targetId: string, outcome: 'MOVED' | 'GAVE_UP' | 'FREED', reply: string | null, by: { id: string; name: string }) {
  const asks = await prisma.hallBooking.findMany({ where: { collegeId, askedBookingId: targetId, status: 'ASKING' }, include: { ...NOTICE_INCLUDE, hall: { include: HALL_INCLUDE } } });
  const system = { collegeId, actorId: null, actorName: 'Hall booking', source: 'system' } as const;
  for (const ask of asks) {
    const still = await prisma.hallBooking.findFirst({ where: { hallId: ask.hallId, date: ask.date, status: { in: LIVE }, startsAt: { lt: ask.endsAt }, endsAt: { gt: ask.startsAt } } });
    if (still) continue;
    const what = outcome === 'MOVED' ? 'moved their booking' : outcome === 'GAVE_UP' ? 'gave their booking up' : 'freed the slots';
    if (ask.instant) {
      // Instant for the asker (decided when they asked): the slots are free, so it's theirs now — no approval.
      const booked = await prisma.hallBooking.update({
        where: { id: ask.id, status: 'ASKING' },
        data: { askOutcome: outcome, askReply: reply, askRepliedAt: new Date(), status: 'CONFIRMED', decidedAt: new Date() },
        include: NOTICE_INCLUDE,
      });
      await audit(system, { action: 'update', entityType: 'hall_booking', entityId: ask.id, summary: `${by.name} ${what} — booked for ${ask.bookedBy.name} (instant for them)` });
      await onConfirmed(booked, 'instant');
      continue;
    }
    await escalateAsk(ask, { askOutcome: outcome, askReply: reply, askRepliedAt: new Date() }, `${by.name} ${what} — the slots are free; it needs your approval`);
    await audit(system, { action: 'update', entityType: 'hall_booking', entityId: ask.id, summary: `${by.name} ${what} — waiting for the hall’s approver` });
  }
}

export const moveInput = z.object({ date: isoDay, startsAt: hhmm, endsAt: hhmm, note: optText(300) });
/**
 * The booker moves their booking to another date / time in the same hall — up to the length they booked. It stays as
 * it was (booked, or waiting for approval); the hall's team hears the new time. Asks waiting on it settle.
 */
export async function move(ctx: Ctx, id: string, v: z.infer<typeof moveInput>) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { ...NOTICE_INCLUDE, hall: { include: HALL_INCLUDE } } });
  if (!b) throw errors.notFound('Booking');
  if (b.bookedById !== ctx.userId) throw errors.forbidden('Only the person who booked can move it');
  if (!ctx.access.perms.has('hall.mybookings.edit')) throw errors.forbidden('Changing a booking’s time needs Hall booking → My bookings → Edit');
  if (!LIVE.includes(b.status)) throw errors.conflict('Only a booking that’s booked or waiting for approval can be moved');
  const now = localNow(await timezoneOf(ctx.collegeId));
  const from = { date: isoOf(b.date), startsAt: b.startsAt, endsAt: b.endsAt };
  if (from.date < now.date || (from.date === now.date && from.startsAt <= now.time)) throw errors.conflict('It has already started');
  if (from.date === v.date && from.startsAt === v.startsAt && from.endsAt === v.endsAt) throw bad('date', 'That’s where it is now — pick another time');
  const slots = await slotsOf(ctx.collegeId);
  const a = await assess(ctx, b.hall, { hallId: b.hallId, ...v }, slots);
  if (a.slotCount > b.slotCount) throw bad('endsAt', `Pick up to ${b.slotCount} slot${b.slotCount === 1 ? '' : 's'} — the length you booked`);
  const updated = await prisma.$transaction(async (tx) => {
    for (const d of [...new Set([from.date, v.date])].sort()) await lockDay(tx, b.hallId, d);
    const clashes = await clashesIn(tx, b.hallId, v, b.id);
    const c = clashes[0];
    if (c)
      throw errors.conflict(
        c.status === 'ASKING' ? `${span(c.startsAt, c.endsAt)} is asked for by ${c.bookedBy.name} — pick other slots` : `${span(c.startsAt, c.endsAt)} is taken — pick other slots`,
      );
    return tx.hallBooking.update({
      where: { id },
      data: {
        date: toDate(v.date),
        startsAt: v.startsAt,
        endsAt: v.endsAt,
        slotCount: a.slotCount,
        movedAt: new Date(),
        movedFromDate: toDate(from.date),
        movedFromStartsAt: from.startsAt,
        readyNotifiedAt: null,
        escalatedAt: null,
        movedFromEndsAt: from.endsAt,
        moveNote: v.note,
        remindedAt: null,
      },
      include: NOTICE_INCLUDE,
    });
  });
  // A new time: the jobs get ready again.
  await prisma.hallDuty.deleteMany({ where: { bookingId: id } });
  const fromLabel = `${dayLabel(from.date)} · ${span(from.startsAt, from.endsAt)}`;
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: id, summary: `moved ${updated.code} from ${fromLabel} to ${where(updated)}` });
  await onMoved(updated, fromLabel);
  await settleAsks(ctx.collegeId, id, 'MOVED', v.note, ctx.user);
  return bookingOf(ctx, id);
}

export const replyInput = z.object({ note: optText(300) });
/** The booker says they can't move it: the hall's approver decides (with their note). */
export async function declineAsk(ctx: Ctx, id: string, v: z.infer<typeof replyInput>) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: NOTICE_INCLUDE });
  if (!b) throw errors.notFound('Booking');
  if (b.bookedById !== ctx.userId) throw errors.forbidden('Only the person who booked can answer');
  const ask = await prisma.hallBooking.findFirst({ where: { askedBookingId: id, status: 'ASKING' }, include: NOTICE_INCLUDE });
  if (!ask) throw errors.conflict('Nobody is waiting on this booking now');
  // The holder can't move: the hall's approver decides — leave it, or move the holder for an important event.
  const full = await prisma.hallBooking.findUniqueOrThrow({ where: { id: ask.id }, include: DECIDE_INCLUDE });
  await escalateAsk(
    full,
    { askOutcome: 'DECLINED', askReply: v.note, askRepliedAt: new Date() },
    `${ctx.user.name} says they can’t move${v.note ? ` — “${v.note}”` : ''}. If this is an important event you can approve it: their booking is then cancelled. Turning it down leaves theirs as it is`,
  );
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: ask.id, summary: `couldn’t move ${b.code} for ${ask.bookedBy.name} — sent to the hall’s approver` });
  return bookingOf(ctx, id);
}

/**
 * The booker agrees to give their booking up. It stays theirs until the hall's approver decides — their approval cancels
 * it and books the asker; if the approver turns it down, nothing changes.
 */
export async function agreeAsk(ctx: Ctx, id: string, v: z.infer<typeof replyInput>) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: NOTICE_INCLUDE });
  if (!b) throw errors.notFound('Booking');
  if (b.bookedById !== ctx.userId) throw errors.forbidden('Only the person who booked can answer');
  const ask = await prisma.hallBooking.findFirst({ where: { askedBookingId: id, status: 'ASKING' }, include: DECIDE_INCLUDE });
  if (!ask) throw errors.conflict('Nobody is waiting on this booking now');
  await escalateAsk(ask, { askOutcome: 'AGREED', askReply: v.note, askRepliedAt: new Date() }, `${ctx.user.name} agrees to give up ${b.code}${v.note ? ` — “${v.note}”` : ''}. Approve and the hall is booked for ${ask.bookedBy.name}; their booking is then cancelled`);
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: ask.id, summary: `agreed to give up ${b.code} for ${ask.bookedBy.name} — sent to the hall’s approver` });
  return bookingOf(ctx, id);
}

export const decideInput = z
  .object({ decision: z.enum(['APPROVE', 'REJECT']), note: optText(300) })
  .refine((v) => v.decision === 'APPROVE' || !!v.note, { path: ['note'], message: 'Say why it’s not approved' });
export async function decide(ctx: Ctx, id: string, v: z.infer<typeof decideInput>) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { ...NOTICE_INCLUDE, hall: { include: HALL_INCLUDE } } });
  if (!b) throw errors.notFound('Booking');
  if (b.status !== 'PENDING') throw errors.conflict('This request was already decided');
  const now = localNow(await timezoneOf(ctx.collegeId));
  if (isoOf(b.date) < now.date || (isoOf(b.date) === now.date && b.startsAt <= now.time)) throw errors.conflict('Its time has already started — a request not decided before it starts expires');
  const plan = planOf(b.approvalPlan);
  if (plan && b.approvalStep !== null) return decideStep(ctx, b, plan, b.approvalStep, v);
  if (!(await approves(ctx, b.hall, b.hall.team))) throw errors.forbidden('You don’t approve this hall');
  if (v.decision === 'APPROVE') await takeFromHolder(ctx, b);
  const updated = await prisma.hallBooking.update({
    where: { id },
    data: { status: v.decision === 'APPROVE' ? 'CONFIRMED' : 'REJECTED', decidedById: ctx.userId, decidedAt: new Date(), decisionNote: v.note },
    include: NOTICE_INCLUDE,
  });
  await audit(actor(ctx), {
    action: v.decision === 'APPROVE' ? 'approve' : 'reject',
    entityType: 'hall_booking',
    entityId: id,
    summary: `${v.decision === 'APPROVE' ? 'approved' : 'turned down'} ${where(updated)} — ${updated.title}`,
  });
  if (v.decision === 'APPROVE') await onConfirmed(updated, 'approved');
  else {
    await onRejected(updated);
    await settleAsks(ctx.collegeId, id, 'FREED', null, b.bookedBy);
  }
  return bookingOf(ctx, id);
}

/** "Step 2 of 3 · Principal — HOD · CSE approved (Dr. Meena Krishnan)" */
function stepNote(steps: PlanStep[], at: number) {
  const live = steps.filter((x) => x.state !== 'SKIPPED' || x === steps[at]);
  const n = live.indexOf(steps[at]!) + 1;
  const prev = [...steps.slice(0, at)].reverse().find((x) => x.state === 'APPROVED');
  return { n, of: live.length, label: steps[at]!.label, prev: prev ? `${prev.label} approved (${prev.by})` : null };
}

/** A decision on the step a request waits on — by one of its people, or a Hall Manager on their behalf. */
const DECIDE_INCLUDE = { ...NOTICE_INCLUDE, hall: { include: HALL_INCLUDE } } satisfies Prisma.HallBookingInclude;
async function decideStep(ctx: Ctx, b: Prisma.HallBookingGetPayload<{ include: typeof DECIDE_INCLUDE }>, plan: PlanStep[], at: number, v: z.infer<typeof decideInput>) {
  const step = plan[at]!;
  const theirs = step.userIds.includes(ctx.userId);
  // A block step (academic-calendar block) is approved only by a "Book blocked halls" holder (College Admins always);
  // other steps may also be approved by a Hall Manager on the step's behalf.
  const blockOk = step.kind === 'BLOCK' && ctx.access.perms.has('hall.blocked.approve');
  const managerOk = step.kind !== 'BLOCK' && (await managerOf(ctx, b.hall));
  if (!theirs && !blockOk && !managerOk) throw errors.forbidden(`It’s waiting for ${step.label}${step.names.length ? ` (${step.names.join(', ')})` : ''}`);
  const onBehalf = theirs || blockOk ? null : 'Hall Manager';
  const me = { id: ctx.userId, name: ctx.user.name };
  const deciderIds = [...new Set([...b.deciderIds, ctx.userId])];
  if (v.decision === 'REJECT') {
    const steps = rejectStep(plan, at, me, v.note, onBehalf);
    const updated = await prisma.hallBooking.update({
      where: { id: b.id, status: 'PENDING', approvalStep: at },
      data: {
        status: 'REJECTED',
        decidedById: ctx.userId,
        decidedAt: new Date(),
        decisionNote: v.note,
        approvalPlan: steps as unknown as Prisma.InputJsonValue,
        approvalStep: null,
        approverIds: [],
        deciderIds,
      },
      include: NOTICE_INCLUDE,
    });
    await audit(actor(ctx), { action: 'reject', entityType: 'hall_booking', entityId: b.id, summary: `turned down ${where(updated)} at ${step.label} — ${updated.title}` });
    await onRejected(updated);
    await settleAsks(ctx.collegeId, b.id, 'FREED', null, b.bookedBy);
    return bookingOf(ctx, b.id);
  }
  const { steps, next } = approveStep(plan, at, me, v.note, onBehalf);
  if (next === null) {
    // An ask: the holder's booking, if still on, is cancelled — the slots are the asker's.
    await takeFromHolder(ctx, b);
    const updated = await prisma.hallBooking.update({
      where: { id: b.id, status: 'PENDING', approvalStep: at },
      data: {
        status: 'CONFIRMED',
        decidedById: ctx.userId,
        decidedAt: new Date(),
        decisionNote: v.note,
        approvalPlan: steps as unknown as Prisma.InputJsonValue,
        approvalStep: null,
        approverIds: [],
        deciderIds,
      },
      include: NOTICE_INCLUDE,
    });
    await audit(actor(ctx), { action: 'approve', entityType: 'hall_booking', entityId: b.id, summary: `approved ${where(updated)} (${step.label}, the last step) — ${updated.title}` });
    await onConfirmed(updated, 'approved');
    return bookingOf(ctx, b.id);
  }
  const updated = await prisma.hallBooking.update({
    where: { id: b.id, status: 'PENDING', approvalStep: at },
    data: { approvalPlan: steps as unknown as Prisma.InputJsonValue, approvalStep: next, approverIds: steps[next]!.userIds, deciderIds },
    include: NOTICE_INCLUDE,
  });
  await audit(actor(ctx), { action: 'approve', entityType: 'hall_booking', entityId: b.id, summary: `approved ${where(updated)} at ${step.label} — now with ${steps[next]!.label}` });
  await onRequested(updated, await peopleOf(ctx.collegeId, steps[next]!), { skipBooker: true, step: stepNote(steps, next) });
  await onStepApproved(updated, `${step.label} approved (${ctx.user.name})`, steps[next]!);
  return bookingOf(ctx, b.id);
}

/** `forAsk`: the booker gives up for the ask waiting on it — only the sessions it asks for go (see trimForAsk). */
export const cancelInput = z.object({ note: optText(300), forAsk: z.boolean().optional() });
export async function cancel(ctx: Ctx, id: string, v: z.infer<typeof cancelInput>) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { ...NOTICE_INCLUDE, hall: { include: HALL_INCLUDE } } });
  if (!b) throw errors.notFound('Booking');
  const mine = b.bookedById === ctx.userId;
  // Taking back an ask to move: only the asker; the person asked hears it's no longer needed.
  if (b.status === 'ASKING') {
    if (!mine) throw errors.forbidden('Only the person who asked can take it back');
    const updated = await prisma.hallBooking.update({
      where: { id },
      data: { status: 'CANCELLED', askOutcome: 'WITHDRAWN', cancelledById: ctx.userId, cancelledAt: new Date(), cancelNote: v.note },
      include: NOTICE_INCLUDE,
    });
    await audit(actor(ctx), { action: 'cancel', entityType: 'hall_booking', entityId: id, summary: `took back the ask for ${where(updated)}` });
    const target = b.askedBookingId ? await prisma.hallBooking.findUnique({ where: { id: b.askedBookingId }, include: NOTICE_INCLUDE }) : null;
    if (target) await onAskWithdrawn(updated, target);
    return bookingOf(ctx, id);
  }
  const approver = await approves(ctx, b.hall, b.hall.team);
  if (!mine && !approver) throw errors.forbidden('Only the person who booked, or whoever approves the hall, can cancel it');
  if (mine && !approver && !ctx.access.perms.has('hall.mybookings.delete')) throw errors.forbidden('Cancelling needs Hall booking → My bookings → Delete');
  if (!LIVE.includes(b.status)) throw errors.conflict('This booking is not active');
  const now = localNow(await timezoneOf(ctx.collegeId));
  if (isoOf(b.date) < now.date || (isoOf(b.date) === now.date && b.endsAt <= now.time)) throw errors.conflict('This booking is over');
  if (!mine && !v.note) throw bad('note', 'Say why — it’s sent to the person who booked');
  // Giving up for an ask that needs only some of the sessions: keep the rest.
  const asker = mine && v.forAsk ? await prisma.hallBooking.findFirst({ where: { askedBookingId: id, status: 'ASKING' }, select: { startsAt: true, endsAt: true, title: true } }) : null;
  if (asker && (await trimForAsk(ctx, b, asker))) {
    await settleAsks(ctx.collegeId, id, 'GAVE_UP', v.note, b.bookedBy);
    return bookingOf(ctx, id);
  }
  const updated = await prisma.hallBooking.update({ where: { id }, data: { status: 'CANCELLED', cancelledById: ctx.userId, cancelledAt: new Date(), cancelNote: v.note }, include: NOTICE_INCLUDE });
  await audit(actor(ctx), { action: 'cancel', entityType: 'hall_booking', entityId: id, summary: `cancelled ${where(updated)} — ${updated.title}` });
  await onCancelled(updated, b.status === 'CONFIRMED', mine, b.status === 'PENDING');
  // Someone asked for these slots: they're theirs now.
  await settleAsks(ctx.collegeId, id, mine ? 'GAVE_UP' : 'FREED', mine ? v.note : null, b.bookedBy);
  return bookingOf(ctx, id);
}

// ───────────── Getting the hall ready ─────────────

export const dutyInput = z.object({ roles: z.array(z.string().trim().min(2).max(40)).min(1).max(40), step: z.enum(['ready', 'done']), undo: z.boolean().optional() });
/**
 * Mark things of a booking: ready (before the start) or done (after — cleaned up, switched off, locked up); `undo`
 * takes it back. Whoever looks after a thing, the hall's in-charge and whoever approves the hall can mark it — several
 * at once ("all mine ready"). Once everything is ready, the in-charge and the booker hear it.
 */
export async function markDuty(ctx: Ctx, id: string, v: z.infer<typeof dutyInput>) {
  const vocab = await vocabOf(ctx.collegeId);
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: NOTICE_INCLUDE });
  if (!b) throw errors.notFound('Booking');
  if (b.status !== 'CONFIRMED') throw errors.conflict('Only a booked hall has tasks');
  const hall = await hallOr404(ctx, b.hallId);
  const date = isoOf(b.date);
  const now = localNow(await timezoneOf(ctx.collegeId));
  if (date < now.date) throw errors.conflict('This booking is over');
  const jobs = jobsFor(hall.team, { needs: b.needs, startsAt: b.startsAt, date });
  const mine = expandTeam(hall.team)
    .filter((m) => m.user.id === ctx.userId)
    .map((m) => m.role);
  // Only the people on a job mark it — from their own login. A job nobody looks after is the in-charge's.
  const team = expandTeam(hall.team);
  const roles = [...new Set(v.roles)];
  for (const role of roles) {
    const label = vocab.thingLabel(role);
    if (!jobs.includes(role)) throw bad('roles', `${label} has no task for this booking`);
    if (v.step === 'done' && !AFTER[role]) throw bad('step', `${label} has nothing to do after`);
    const assigned = team.some((m) => m.role === role);
    if (!mine.includes(role) && (assigned || !mine.includes('INCHARGE'))) throw errors.forbidden(`Only whoever looks after ${label.toLowerCase()} here can mark this`);
  }
  const at = v.undo ? null : new Date();
  const by = v.undo ? null : ctx.userId;
  const data = v.step === 'ready' ? { readyAt: at, readyById: by } : { doneAt: at, doneById: by };
  for (const role of roles) await prisma.hallDuty.upsert({ where: { bookingId_role: { bookingId: id, role } }, create: { collegeId: ctx.collegeId, bookingId: id, role, ...data }, update: data });
  const labels = roles.map((r) => vocab.thingLabel(r)).join(', ');
  const what = v.step === 'ready' ? 'ready' : 'done after';
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: id, summary: `${v.undo ? 'took back' : 'marked'} ${labels} ${what} for ${where(b)}` });
  if (v.step === 'ready') {
    if (v.undo) {
      if (b.readyNotifiedAt) await prisma.hallBooking.update({ where: { id }, data: { readyNotifiedAt: null } });
    } else if (!b.readyNotifiedAt) {
      const rows = await prisma.hallDuty.findMany({ where: { bookingId: id }, select: { role: true, readyAt: true } });
      if (jobs.every((r) => rows.some((x) => x.role === r && x.readyAt))) {
        await prisma.hallBooking.update({ where: { id }, data: { readyNotifiedAt: new Date() } });
        await onHallReady(
          b,
          jobs.map((r) => vocab.thingLabel(r)),
        );
      }
    }
  }
  return bookingOf(ctx, id);
}

export const teamNoteInput = z.object({ roles: z.array(z.string().trim().min(2).max(40)).max(40).default([]), message: z.string().trim().min(2, 'Write the note').max(500) });
/**
 * The person who booked sends a note to the hall's team — those on the roles picked (`roles`, none = the whole team:
 * the in-charge and every job), or the in-charge for a job nobody looks after. Only their own booking — booked or
 * waiting for approval — before it's over.
 */
export async function noteToTeam(ctx: Ctx, id: string, v: z.infer<typeof teamNoteInput>) {
  const vocab = await vocabOf(ctx.collegeId);
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: NOTICE_INCLUDE });
  if (!b) throw errors.notFound('Booking');
  if (b.bookedById !== ctx.userId) throw errors.forbidden('Only the person who booked can send the team a note');
  if (b.status !== 'CONFIRMED' && b.status !== 'PENDING') throw errors.conflict('Only a booking that’s booked or waiting for approval has a team to tell');
  const hall = await hallOr404(ctx, b.hallId);
  const date = isoOf(b.date);
  const now = localNow(await timezoneOf(ctx.collegeId));
  if (date < now.date || (date === now.date && b.endsAt <= now.time)) throw errors.conflict('This booking is over');
  const jobs = jobsFor(hall.team, { needs: b.needs, startsAt: b.startsAt, date });
  const team = expandTeam(hall.team);
  const known = new Set([...jobs, ...team.map((m) => m.role)]);
  const roles = v.roles.length ? [...new Set(v.roles)] : [...new Set(['INCHARGE', ...jobs])];
  for (const role of roles) if (!known.has(role)) throw bad('roles', `${vocab.thingLabel(role)} isn’t on this hall’s team`);
  const incharge = team.filter((m) => m.role === 'INCHARGE').map((m) => m.user.id);
  const to = new Set<string>();
  for (const role of roles) {
    const on = team.filter((m) => m.role === role).map((m) => m.user.id);
    for (const u of on.length ? on : incharge) to.add(u);
  }
  to.delete(ctx.userId);
  if (!to.size) throw bad('roles', 'Nobody looks after this here yet — not even an in-charge');
  const about = v.roles.length ? roles.map((r) => vocab.thingLabel(r)).join(', ') : 'the team';
  await notify({
    collegeId: ctx.collegeId,
    moduleKey: 'hall',
    userIds: [...to],
    eventKey: 'hall.note',
    title: `Note from ${ctx.user.name} — ${b.title}`,
    body: `${hall.name} · ${where(b)}: ${v.message}`,
    href: '/hall/duties',
  });
  await audit(actor(ctx), { action: 'update', entityType: 'hall_booking', entityId: id, summary: `sent ${about} a note for ${where(b)}` });
  return { sent: to.size };
}

// ───────────── Reading bookings ─────────────

const BOOKING_INCLUDE = {
  hall: { include: HALL_INCLUDE },
  bookedBy: { select: { id: true, name: true, designation: true, department: { select: { code: true, name: true } } } },
  decidedBy: { select: { id: true, name: true } },
  // This booking is an ask: whose booking it waits on.
  askedBooking: { select: { id: true, code: true, title: true, status: true, startsAt: true, endsAt: true, cancelledAt: true, bookedBy: { select: { id: true, name: true, designation: true, department: { select: { code: true } } } } } },
  // Asks on this booking (waiting, or settled by it).
  asks: {
    select: {
      id: true,
      code: true,
      title: true,
      attendees: true,
      startsAt: true,
      endsAt: true,
      status: true,
      askReason: true,
      askOutcome: true,
      askReply: true,
      askRepliedAt: true,
      approvalPlan: true,
      createdAt: true,
      bookedBy: { select: { id: true, name: true, designation: true, department: { select: { code: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  },
  // Each job's task: ready before, done after.
  duties: { include: { readyBy: { select: { name: true } }, doneBy: { select: { name: true } } } },
} satisfies Prisma.HallBookingInclude;
type BookingRow = Prisma.HallBookingGetPayload<{ include: typeof BOOKING_INCLUDE }>;

async function present(ctx: Ctx, b: BookingRow, now: { date: string; time: string }) {
  const vocab = await vocabOf(ctx.collegeId);
  const date = isoOf(b.date);
  const over = date < now.date || (date === now.date && b.endsAt <= now.time);
  const started = date < now.date || (date === now.date && b.startsAt <= now.time);
  const approver = await approves(ctx, b.hall, b.hall.team);
  const mine = b.bookedById === ctx.userId;
  const plan = planOf(b.approvalPlan);
  // With steps, the step's people decide (a Hall Manager on their behalf); without, whoever approves the hall.
  const curStep = plan && b.approvalStep !== null ? plan[b.approvalStep] : null;
  const decides = curStep
    ? b.approverIds.includes(ctx.userId) || (curStep.kind === 'BLOCK' ? ctx.access.perms.has('hall.blocked.approve') : await managerOf(ctx, b.hall))
    : approver;
  const told = teamFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date });
  const person = (p: { id: string; name: string; designation?: string | null; department: { code: string } | null }) => ({
    id: p.id,
    name: p.name,
    designation: p.designation ?? null,
    department: p.department?.code ?? null,
  });
  const openAsk = b.asks.find((x) => x.status === 'ASKING');
  // Who got these slots from this booking (it moved or was given up for them).
  // An ask this booking's booker answered (moved, gave up, agreed or said no) — and where it went after.
  const gaveTo = b.asks.find((x) => !!x.askOutcome && ['MOVED', 'GAVE_UP', 'AGREED', 'DECLINED'].includes(x.askOutcome) && x.status !== 'ASKING');
  const seeAsk = mine || approver || ctx.access.perms.has('hall.schedule.view');
  // Getting the hall ready: each thing's task, who looks after it, and how far it got. Things nobody looks after are
  // the in-charge's. Only whoever looks after a thing marks it (the in-charge, the things nobody looks after); the
  // in-charge and whoever approves the hall see every thing's progress.
  const myJobs = new Set(
    expandTeam(b.hall.team)
      .filter((m) => m.user.id === ctx.userId)
      .map((m) => m.role),
  );
  const duties =
    b.status === 'CONFIRMED'
      ? jobsFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date }).map((role) => {
          const row = b.duties.find((d) => d.role === role);
          const task = dutyOf(role, b, vocab.thingInfo(role));
          const people = told.filter((m) => m.role === role).map((m) => m.user.name);
          return {
            role,
            label: vocab.thingLabel(role),
            before: task.before,
            after: task.after,
            afterLabel: AFTER[role] ?? null,
            people,
            readyAt: row?.readyAt?.toISOString() ?? null,
            readyBy: row?.readyBy?.name ?? null,
            doneAt: row?.doneAt?.toISOString() ?? null,
            doneBy: row?.doneBy?.name ?? null,
            can: date >= now.date && (myJobs.has(role) || (!people.length && myJobs.has('INCHARGE'))),
            mine: myJobs.has(role) || (!people.length && myJobs.has('INCHARGE')),
          };
        })
      : [];
  return {
    id: b.id,
    code: b.code,
    date,
    dateLabel: dayLabel(date),
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    slotCount: b.slotCount,
    title: b.title,
    purpose: b.purpose,
    attendees: b.attendees,
    needs: b.needs,
    // "Mic ×2" when a count was asked for.
    needLabels: b.needs.map((n) => {
      const c = (b.needCounts as Record<string, number> | null)?.[n];
      return c ? `${vocab.needLabel(n)} ×${c}` : vocab.needLabel(n);
    }),
    needCounts: (b.needCounts ?? {}) as Record<string, number>,
    notes: b.notes,
    contactName: b.contactName,
    contactPhone: b.contactPhone,
    contacts: contactsOf(b),
    status: b.status,
    instant: b.instant,
    over,
    hall: {
      id: b.hall.id,
      name: b.hall.name,
      kind: b.hall.kind,
      building: b.hall.building,
      floor: b.hall.floor,
      capacity: b.hall.capacity,
      photoUrl: await photoUrl(b.hall.photoKey),
      department: b.hall.department?.code ?? null,
    },
    bookedBy: { id: b.bookedBy.id, name: b.bookedBy.name, designation: b.bookedBy.designation, department: b.bookedBy.department?.code ?? null },
    decidedBy: b.decidedBy?.name ?? null,
    decidedAt: b.decidedAt?.toISOString() ?? null,
    // Approval in steps: each step, and which one it waits on.
    approval: plan
      ? {
          current: b.status === 'PENDING' ? b.approvalStep : null,
          yourTurn: b.status === 'PENDING' && b.approverIds.includes(ctx.userId),
          steps: plan.map((x, i) => ({
            label: x.label,
            names: x.names,
            state: b.status === 'PENDING' && i === b.approvalStep ? 'CURRENT' : x.state,
            why: x.why ?? null,
            by: x.by ?? null,
            at: x.at ?? null,
            note: x.note ?? null,
          })),
        }
      : null,
    decisionNote: b.decisionNote,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelNote: b.cancelNote,
    remindedAt: b.remindedAt?.toISOString() ?? null,
    createdAt: b.createdAt.toISOString(),
    duties,
    readyTime: readyTime(b.startsAt),
    allReady: duties.length > 0 && duties.every((d) => !!d.readyAt),
    /** The in-charge or an approver: sees every job's progress (marks only their own). */
    oversees: myJobs.has('INCHARGE') || approver,
    told: told.map((m) => ({ role: m.role, roleLabel: vocab.thingLabel(m.role), name: m.user.name })),
    /** What's on in the college that day (holidays/events) — for the person booking and whoever approves. */
    calendar: await entriesOn(ctx.collegeId, date),
    // This booking is an ask to move someone else's.
    ask:
      b.askedBookingId || b.askOutcome
        ? {
            with: b.askedBooking ? person(b.askedBooking.bookedBy) : null,
            theirCode: b.askedBooking?.code ?? null,
            theirSpan: b.askedBooking ? span(b.askedBooking.startsAt, b.askedBooking.endsAt) : null,
            theirTitle: b.askedBooking && (mine || approver || ctx.access.perms.has('hall.schedule.view') || decides) ? b.askedBooking.title : null,
            theirStatus: b.askedBooking?.status ?? null,
            theirCancelledAt: b.askedBooking?.cancelledAt?.toISOString() ?? null,
            reason: b.askReason,
            outcome: b.askOutcome,
            reply: b.askReply,
            repliedAt: b.askRepliedAt?.toISOString() ?? null,
          }
        : null,
    // Someone is asking this booking's booker to move.
    askedBy:
      openAsk && seeAsk
        ? {
            id: openAsk.id,
            code: openAsk.code,
            by: person(openAsk.bookedBy),
            title: openAsk.title,
            attendees: openAsk.attendees,
            startsAt: openAsk.startsAt,
            endsAt: openAsk.endsAt,
            reason: openAsk.askReason,
            // Agreeing sends it to the hall's approver (your booking stays until they approve).
            special: true,
            createdAt: openAsk.createdAt.toISOString(),
          }
        : null,
    gaveTo: gaveTo && seeAsk
      ? { by: person(gaveTo.bookedBy), outcome: gaveTo.askOutcome, status: gaveTo.status, title: gaveTo.title, reason: gaveTo.askReason, reply: gaveTo.askReply, startsAt: gaveTo.startsAt, endsAt: gaveTo.endsAt, at: gaveTo.askRepliedAt?.toISOString() ?? null }
      : null,
    moved:
      b.movedAt && b.movedFromDate
        ? { at: b.movedAt.toISOString(), from: `${dayLabel(isoOf(b.movedFromDate))} · ${span(b.movedFromStartsAt ?? '', b.movedFromEndsAt ?? '')}`, note: b.moveNote }
        : null,
    mine,
    can: {
      cancel: LIVE.includes(b.status) && !over && ((mine && ctx.access.perms.has('hall.mybookings.delete')) || approver),
      decide: b.status === 'PENDING' && decides && !started,
      move: LIVE.includes(b.status) && mine && !started && ctx.access.perms.has('hall.mybookings.edit'),
      reply: !!openAsk && mine && !started,
      withdraw: b.status === 'ASKING' && mine && !started,
    },
  };
}

async function canSee(ctx: Ctx, b: BookingRow) {
  if (b.bookedById === ctx.userId || ctx.access.perms.has('hall.schedule.view')) return true;
  if (b.hall.team.some((m) => m.user.id === ctx.userId)) return true;
  if (b.approverIds.includes(ctx.userId) || b.deciderIds.includes(ctx.userId)) return true;
  return approves(ctx, b.hall, b.hall.team);
}

export async function bookingOf(ctx: Ctx, id: string) {
  const b = await prisma.hallBooking.findFirst({ where: { id, collegeId: ctx.collegeId }, include: BOOKING_INCLUDE });
  if (!b || !(await canSee(ctx, b))) throw errors.notFound('Booking');
  return present(ctx, b, localNow(await timezoneOf(ctx.collegeId)));
}

/** The person's own bookings: coming up (booked or waiting), or past and cancelled. */
export async function mine(ctx: Ctx, view: 'upcoming' | 'past') {
  const now = localNow(await timezoneOf(ctx.collegeId));
  const today = toDate(now.date);
  const rows = await prisma.hallBooking.findMany({
    where: {
      collegeId: ctx.collegeId,
      bookedById: ctx.userId,
      ...(view === 'upcoming' ? { status: { in: HOLD }, date: { gte: today } } : { OR: [{ date: { lt: today } }, { status: { notIn: HOLD } }] }),
    },
    include: BOOKING_INCLUDE,
    orderBy: view === 'upcoming' ? [{ date: 'asc' }, { startsAt: 'asc' }] : [{ date: 'desc' }, { startsAt: 'desc' }],
    take: 200,
  });
  const out = await Promise.all(rows.map((b) => present(ctx, b, now)));
  // A booking of today that's already over belongs to the past.
  return view === 'upcoming' ? out.filter((b) => !b.over) : [...out.filter((b) => b.over && HOLD.includes(b.status)), ...out.filter((b) => !(b.over && HOLD.includes(b.status)))];
}

/**
 * Your academic-calendar holds (My bookings): each hall an entry you added holds, from today on — like a booking of
 * yours. Holds of every hall (holidays …) aren't listed.
 */
export async function myHolds(ctx: Ctx) {
  const now = localNow(await timezoneOf(ctx.collegeId));
  const rows = await prisma.collegeCalendarEntry.findMany({
    where: { collegeId: ctx.collegeId, createdById: ctx.userId, blocks: true, toDate: { gte: toDate(now.date) }, NOT: { hallIds: { isEmpty: true } } },
    orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
  });
  const halls = await prisma.hall.findMany({ where: { collegeId: ctx.collegeId, id: { in: [...new Set(rows.flatMap((r) => r.hallIds))] } }, select: { id: true, name: true, kind: true, photoKey: true } });
  const byId = new Map(await Promise.all(halls.map(async (h) => [h.id, { id: h.id, name: h.name, kind: h.kind, photoUrl: await photoUrl(h.photoKey) }] as const)));
  return rows.flatMap((r) =>
    r.hallIds
      .filter((id) => byId.has(id))
      .map((id) => ({ entryId: r.id, title: r.title, type: r.type, fromDate: isoOf(r.fromDate), toDate: isoOf(r.toDate), slots: r.slots, hall: byId.get(id)! })),
  );
}

/**
 * Cancel a hold: the hall is let go from the calendar entry (the entry stays on the calendar; with no halls left it no
 * longer holds any). Ask requests waiting on you for it are approved — the slots are free now.
 */
export async function releaseHold(ctx: Ctx, entryId: string, hallId: string) {
  const e = await prisma.collegeCalendarEntry.findFirst({ where: { id: entryId, collegeId: ctx.collegeId } });
  if (!e || !e.blocks || !e.hallIds.includes(hallId)) throw errors.notFound('That hold is gone');
  if (e.createdById !== ctx.userId && !ctx.access.perms.has('core.calendar.edit')) throw errors.forbidden('Only whoever added it can cancel this hold');
  const left = e.hallIds.filter((id) => id !== hallId);
  await prisma.collegeCalendarEntry.update({ where: { id: e.id }, data: left.length ? { hallIds: left } : { blocks: false, hallIds: [], slots: [] } });
  const h = await prisma.hall.findFirst({ where: { id: hallId, collegeId: ctx.collegeId }, select: { name: true } });
  await audit(actor(ctx), { action: 'update', entityType: 'calendar', entityId: e.id, summary: `cancelled the hold of ${h?.name ?? 'a hall'} for “${e.title}”` });
  const waiting = await prisma.hallBooking.findMany({
    where: { collegeId: ctx.collegeId, hallId, status: 'PENDING', approverIds: { has: e.createdById ?? ctx.userId }, date: { gte: e.fromDate, lte: e.toDate } },
    select: { id: true, approvalPlan: true, approvalStep: true },
  });
  let approved = 0;
  for (const b of waiting) {
    const step = b.approvalStep !== null ? planOf(b.approvalPlan)?.[b.approvalStep] : undefined;
    if (step?.kind !== 'BLOCK') continue;
    try {
      await decide(ctx, b.id, { decision: 'APPROVE', note: `The hold for “${e.title}” was cancelled` });
      approved++;
    } catch {
      /* already decided, or its time has started */
    }
  }
  return { ok: true, approved };
}

/** Requests waiting for this person (their halls), what they decided lately, or the ones they turned down. */
export async function approvals(ctx: Ctx, view: 'waiting' | 'decided' | 'rejected') {
  const now = localNow(await timezoneOf(ctx.collegeId));
  const rows =
    view === 'waiting'
      ? await prisma.hallBooking.findMany({ where: { collegeId: ctx.collegeId, status: 'PENDING' }, include: BOOKING_INCLUDE, orderBy: [{ date: 'asc' }, { startsAt: 'asc' }], take: 300 })
      : view === 'rejected'
        ? await prisma.hallBooking.findMany({ where: { collegeId: ctx.collegeId, status: 'REJECTED', decidedById: ctx.userId }, include: BOOKING_INCLUDE, orderBy: { decidedAt: 'desc' }, take: 100 })
        : await prisma.hallBooking.findMany({
          where: { collegeId: ctx.collegeId, instant: false, OR: [{ decidedById: ctx.userId }, { deciderIds: { has: ctx.userId } }] },
          include: BOOKING_INCLUDE,
          orderBy: { updatedAt: 'desc' },
          take: 100,
        });
  const out = [];
  for (const b of rows) {
    // With steps: when it's their step (a Hall Manager sees them all); without: the halls they approve.
    const theirs = view !== 'waiting' || (b.approvalStep !== null ? b.approverIds.includes(ctx.userId) || (await managerOf(ctx, b.hall)) : await approves(ctx, b.hall, b.hall.team));
    if (theirs) out.push({ booking: b, item: await present(ctx, b, now) });
  }
  // The academic calendar's entries on each request's day — the approver sees what else is on, and whether it blocks
  // this hall, before deciding.
  const days = out.map((x) => x.booking.date.getTime());
  const entries = days.length
    ? await prisma.collegeCalendarEntry.findMany({
        where: { collegeId: ctx.collegeId, fromDate: { lte: new Date(Math.max(...days)) }, toDate: { gte: new Date(Math.min(...days)) } },
        orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
      })
    : [];
  return out.map(({ booking: b, item }) => ({
    ...item,
    events: entries
      .filter((e) => e.fromDate.getTime() <= b.date.getTime() && e.toDate.getTime() >= b.date.getTime())
      .map((e) => ({
        id: e.id,
        type: e.type,
        title: e.title,
        note: e.note,
        fromDate: isoOf(e.fromDate),
        toDate: isoOf(e.toDate),
        blocks: e.blocks,
        /** It blocks this booking: this hall (every hall, or this one among those chosen) at its time (or all day). */
        blocksThisHall: e.blocks && (!e.hallIds.length || e.hallIds.includes(b.hallId)) && holdsTime(e.slots, b),
        allHalls: !e.hallIds.length,
        slots: e.slots,
      })),
  }));
}

/**
 * For a hall's team — My duties: coming bookings in their halls they're told about (the in-charge sees all of them),
 * each with the tasks. Today's bookings that are over stay while an after-step of theirs is open (clean up, lock up).
 */
export async function duties(ctx: Ctx) {
  const vocab = await vocabOf(ctx.collegeId);
  const now = localNow(await timezoneOf(ctx.collegeId));
  const teams = await prisma.hallTeamMember.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId }, select: { hallId: true, role: true } });
  if (!teams.length) return { halls: [], items: [] };
  const hallIds = [...new Set(teams.map((t) => t.hallId))];
  const rows = await prisma.hallBooking.findMany({
    where: { collegeId: ctx.collegeId, hallId: { in: hallIds }, status: 'CONFIRMED', date: { gte: toDate(now.date), lte: toDate(addDays(now.date, 30)) } },
    include: BOOKING_INCLUDE,
    orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
  });
  const items = [];
  for (const b of rows) {
    // Who's told comes from the hall's whole team (an AC in-charge takes AC off electrical / AV).
    const myRoles = [
      ...new Set(
        teamFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: isoOf(b.date) })
          .filter((m) => m.user.id === ctx.userId)
          .map((m) => m.role),
      ),
    ];
    if (!myRoles.length) continue;
    const p = await present(ctx, b, now);
    const openAfter = p.duties.some((d) => (d.mine || myRoles.includes('INCHARGE')) && d.after && !d.doneAt);
    if (p.over && !openAfter) continue;
    items.push({ ...p, myRoles, myRoleLabels: myRoles.map((r) => vocab.thingLabel(r)) });
  }
  const halls = await prisma.hall.findMany({ where: { id: { in: hallIds } }, select: { id: true, name: true } });
  return { halls: halls.map((h) => ({ ...h, roles: teams.filter((t) => t.hallId === h.id).map((t) => vocab.thingLabel(t.role)) })), items };
}

/** What this person can do in Hall booking (the client hides what it can't). */
export async function me(ctx: Ctx) {
  const p = ctx.access.perms;
  // One flag per page and button (Roles & access → Hall booking).
  return {
    book: p.has('hall.book.create'),
    calendar: p.has('hall.calendar.view'),
    myBookings: p.has('hall.mybookings.view'),
    changeTime: p.has('hall.mybookings.edit'),
    cancelBookings: p.has('hall.mybookings.delete'),
    approve: p.has('hall.approvals.view'),
    decideAll: p.has('hall.approvals.approve'),
    reports: p.has('hall.reports.view'),
    exportReports: p.has('hall.reports.export'),
    duties: p.has('hall.duties.view'),
    markDuties: p.has('hall.duties.edit'),
    people: p.has('hall.people.view'),
    manage: p.has('hall.manage.view'),
    addHalls: p.has('hall.manage.create'),
    editHalls: p.has('hall.manage.edit'),
    removeHalls: p.has('hall.manage.delete'),
    seeAll: p.has('hall.schedule.view'),
  };
}
