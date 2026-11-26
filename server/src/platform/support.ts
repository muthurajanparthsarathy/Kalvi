/**
 * Platform → Support sessions: who is signed in to Kalvi, where and on what — every college and the Kalvi team — so a
 * support call can see a person's sign-ins and end one (that device is signed out at once and must sign in again; it
 * is logged). "Signed in" = a session that hasn't expired, of an account that can still sign in; "Last 30 days" adds
 * the expired ones. Session tokens are never sent. Server: GET /platform/support/sessions(/report),
 * POST /platform/support/sessions/:id/end.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';

export type SessionFilters = { q?: string; collegeId?: string; state?: 'active' | 'recent' };

/**
 * Better Auth stamps sessions and refuses an expired one by the real clock, so sessions are judged by the real clock
 * here too — the business clock (lib/clock.ts) may be running on a demo date.
 */
const authNow = () => new Date();

/**
 * Accounts whose sign-ins still work. A deactivated or deleted account is refused on every request
 * (middleware/context.ts), so its sessions are as good as ended: they're neither listed nor counted.
 */
const USABLE: Prisma.UserWhereInput = { status: { not: 'DISABLED' }, deletedAt: null };

/** "Chrome on Windows" from a user agent. */
function deviceOf(ua: string | null) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl|node|axios|python/i.test(ua) ? 'Script' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function whereOf(q: SessionFilters, now: Date): Prisma.SessionWhereInput {
  return {
    ...(q.state === 'recent' ? { updatedAt: { gte: clock.addDays(now, -30) } } : { expiresAt: { gt: now } }),
    user: {
      ...USABLE,
      ...(q.collegeId === 'kalvi' ? { isPlatformAdmin: true } : q.collegeId ? { collegeId: q.collegeId } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] } : {}),
    },
  };
}

const SELECT = {
  id: true,
  createdAt: true,
  updatedAt: true,
  expiresAt: true,
  ipAddress: true,
  userAgent: true,
  userId: true,
  user: { select: { name: true, email: true, kind: true, isPlatformAdmin: true, lastActiveAt: true, college: { select: { id: true, name: true } } } },
} satisfies Prisma.SessionSelect;
type Row = Prisma.SessionGetPayload<{ select: typeof SELECT }>;

const KIND: Record<string, string> = { STUDENT: 'Student', FACULTY: 'Faculty', STAFF: 'Staff' };
/**
 * `you`: one of the viewer's own sign-ins, which can't be ended here (Sign out does that). The server can't tell from
 * here which of them the viewer's browser is using, so the page asks Better Auth for its session and marks that row.
 */
function rowOf(s: Row, viewerId: string | null, now: Date) {
  return {
    id: s.id,
    userId: s.userId,
    name: s.user.name,
    email: s.user.email,
    role: s.user.isPlatformAdmin ? 'Kalvi team' : s.user.kind ? (KIND[s.user.kind] ?? null) : null,
    collegeId: s.user.college?.id ?? null,
    college: s.user.isPlatformAdmin ? 'Kalvi team' : (s.user.college?.name ?? '—'),
    device: deviceOf(s.userAgent),
    ip: s.ipAddress,
    signedInAt: s.createdAt.toISOString(),
    lastSeenAt: (s.user.lastActiveAt && s.user.lastActiveAt > s.updatedAt ? s.user.lastActiveAt : s.updatedAt).toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    active: s.expiresAt > now,
    you: !!viewerId && s.userId === viewerId,
  };
}

export async function listSessions(q: SessionFilters & { page: number; pageSize: number }, viewerId: string | null) {
  const now = authNow();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const where = whereOf(q, now);
  // The tiles count what "Signed in" lists, whatever the filters: unexpired sessions of accounts that still work.
  const live: Prisma.SessionWhereInput = { expiresAt: { gt: now }, user: USABLE };
  const [rows, total, activeCount, people, todayCount, recent] = await Promise.all([
    prisma.session.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: SELECT }),
    prisma.session.count({ where }),
    prisma.session.count({ where: live }),
    prisma.session.findMany({ where: live, select: { userId: true, user: { select: { collegeId: true } } }, distinct: ['userId'] }),
    prisma.session.count({ where: { createdAt: { gte: today }, user: USABLE } }),
    // The colleges anyone signed in from lately — for the College filter.
    prisma.user.findMany({ where: { ...USABLE, collegeId: { not: null }, sessions: { some: { updatedAt: { gte: clock.addDays(now, -30) } } } }, select: { college: { select: { id: true, name: true } } }, distinct: ['collegeId'] }),
  ]);
  const colleges = recent.flatMap((u) => (u.college ? [u.college] : [])).sort((a, b) => a.name.localeCompare(b.name));
  return {
    items: rows.map((s) => rowOf(s, viewerId, now)),
    total,
    page: q.page,
    pageSize: q.pageSize,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
    summary: { signedIn: activeCount, people: people.length, colleges: new Set(people.map((p) => p.user.collegeId).filter(Boolean)).size, today: todayCount },
    colleges,
  };
}

export async function sessionsReport(q: SessionFilters, viewerId: string | null) {
  const now = authNow();
  const rows = await prisma.session.findMany({ where: whereOf(q, now), orderBy: { updatedAt: 'desc' }, take: 5000, select: SELECT });
  return { items: rows.map((s) => rowOf(s, viewerId, now)) };
}

/** End one sign-in: that device is signed out at once. Logged at the person's college (or as a Kalvi team change). */
export async function endSession(id: string, actor: AuditActor & { actorId?: string | null }) {
  const s = await prisma.session.findUnique({ where: { id }, select: { id: true, userId: true, user: { select: { name: true, collegeId: true } } } });
  if (!s) throw errors.notFound('Session');
  if (actor.actorId && s.userId === actor.actorId) throw errors.conflict('That is your own sign-in — use Sign out instead');
  await prisma.session.delete({ where: { id } });
  await audit({ ...actor, collegeId: s.user.collegeId }, { action: 'session.ended', entityType: 'session', entityId: id, summary: `ended ${s.user.name}'s sign-in (support)` });
  return { ok: true };
}
