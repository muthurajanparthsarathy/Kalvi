/**
 * Platform → Team & access: the Kalvi team — everyone who can use the platform console. Each member's title, when they
 * last signed in, the colleges they own (account owner) and what they did in the last 30 days. Add a member with a
 * temporary password (they choose their own at first sign-in, as a College Admin does), change a title, or remove
 * access (their sign-ins end at once). You can't remove yourself, or the last member. Every change is in Platform audit.
 * Server: GET/POST /platform/team, PATCH /platform/team/:id, POST /platform/team/:id/remove.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';

export async function listTeam(viewerId: string | null) {
  const now = clock.now();
  const members = await prisma.user.findMany({ where: { isPlatformAdmin: true, deletedAt: null }, select: { id: true, name: true, email: true, platformTitle: true, status: true, createdAt: true, lastActiveAt: true, mustChangePassword: true }, orderBy: { name: 'asc' } });
  const ids = members.map((m) => m.id);
  const [signIns, owned, actions] = await Promise.all([
    ids.length ? prisma.session.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { createdAt: true } }) : Promise.resolve([]),
    prisma.college.groupBy({ by: ['accountOwner'], where: { accountOwner: { not: null } }, _count: { _all: true } }),
    ids.length ? prisma.auditLog.groupBy({ by: ['actorId'], where: { actorId: { in: ids }, source: 'platform', createdAt: { gte: clock.addDays(now, -30) } }, _count: { _all: true } }) : Promise.resolve([]),
  ]);
  const lastSignIn = new Map(signIns.map((s) => [s.userId, s._max.createdAt]));
  const ownedBy = new Map(owned.map((o) => [o.accountOwner, o._count._all]));
  const actionsBy = new Map(actions.map((a) => [a.actorId, a._count._all]));
  return {
    items: members.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      title: m.platformTitle ?? 'Platform team',
      status: m.mustChangePassword ? 'TEMPORARY_PASSWORD' : m.status,
      lastSignIn: lastSignIn.get(m.id)?.toISOString() ?? null,
      colleges: ownedBy.get(m.name) ?? 0,
      actions30: actionsBy.get(m.id) ?? 0,
      addedOn: m.createdAt.toISOString(),
      you: m.id === viewerId,
    })),
  };
}

export async function addMember(input: { name: string; email: string; title?: string; password: string }, actor: AuditActor) {
  const email = input.email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) throw errors.conflict('That email already has a Kalvi account', { field: 'email' });
  const now = clock.now();
  const hash = await hashPassword(input.password);
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { name: input.name.trim(), email, isPlatformAdmin: true, platformTitle: input.title?.trim() || 'Platform team', status: 'ACTIVE', emailVerified: true, mustChangePassword: true, activatedAt: now } });
    await tx.account.create({ data: { id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash } });
    await audit({ ...actor, collegeId: null }, { action: 'team.added', entityType: 'user', entityId: u.id, summary: `added ${u.name} to the Kalvi team`, after: { email, title: u.platformTitle } }, tx);
    return u;
  });
  return { id: user.id };
}

export async function updateMember(id: string, input: { title: string }, actor: AuditActor) {
  const m = await prisma.user.findFirst({ where: { id, isPlatformAdmin: true }, select: { name: true, platformTitle: true } });
  if (!m) throw errors.notFound('Team member');
  await prisma.user.update({ where: { id }, data: { platformTitle: input.title.trim() } });
  await audit({ ...actor, collegeId: null }, { action: 'team.updated', entityType: 'user', entityId: id, summary: `changed ${m.name}'s title to ${input.title.trim()}`, before: { title: m.platformTitle }, after: { title: input.title.trim() } });
  return { ok: true };
}

export async function removeMember(id: string, actor: AuditActor & { actorId?: string | null }) {
  if (actor.actorId === id) throw errors.conflict('You can’t remove your own access');
  const m = await prisma.user.findFirst({ where: { id, isPlatformAdmin: true }, select: { name: true } });
  if (!m) throw errors.notFound('Team member');
  if ((await prisma.user.count({ where: { isPlatformAdmin: true, deletedAt: null } })) <= 1) throw errors.conflict('The Kalvi team needs at least one member');
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { isPlatformAdmin: false } });
    await tx.session.deleteMany({ where: { userId: id } });
    await audit({ ...actor, collegeId: null }, { action: 'team.removed', entityType: 'user', entityId: id, summary: `removed ${m.name}'s access to the platform console` }, tx);
  });
  return { ok: true };
}
