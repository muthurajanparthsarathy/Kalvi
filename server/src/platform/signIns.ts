/**
 * When people last signed in, and who was active lately — the one source the platform dashboard, a college's page and
 * the stages board read, so "never signed in" means the same thing everywhere.
 *
 * A sign-in is the "sign_in" row auth/signInLog.ts writes every time a session is made (password, invite link, the dev
 * persona switcher). Unlike session rows — deleted on sign-out and when they expire — it stays. "Last active" is
 * stamped on every signed-in request (middleware/context.ts) and fills in for anyone from before the log.
 */
import { prisma } from '../db/prisma.js';

/** Each person's last sign-in (absent = never signed in). */
export async function lastSignIns(userIds: string[]): Promise<Map<string, Date>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const [logs, users] = await Promise.all([
    prisma.auditLog.groupBy({ by: ['actorId'], where: { action: 'sign_in', actorId: { in: ids } }, _max: { createdAt: true } }),
    prisma.user.findMany({ where: { id: { in: ids }, lastActiveAt: { not: null } }, select: { id: true, lastActiveAt: true } }),
  ]);
  const out = new Map<string, Date>();
  for (const l of logs) if (l.actorId && l._max.createdAt) out.set(l.actorId, l._max.createdAt);
  for (const u of users) if (!out.has(u.id)) out.set(u.id, u.lastActiveAt!);
  return out;
}

/** The colleges where someone was signed in and active since `since` ("Nobody signed in this week" is the rest). */
export async function collegesActiveSince(since: Date, collegeIds?: string[]): Promise<Set<string>> {
  const rows = await prisma.user.findMany({
    where: { ...(collegeIds ? { collegeId: { in: collegeIds } } : { collegeId: { not: null } }), deletedAt: null, lastActiveAt: { gte: since } },
    select: { collegeId: true },
    distinct: ['collegeId'],
  });
  return new Set(rows.map((r) => r.collegeId!));
}
