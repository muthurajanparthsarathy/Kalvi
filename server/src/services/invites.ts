import { randomUUID } from 'node:crypto';
import type { TokenPurpose } from '@prisma/client';
import { auth } from '../auth/auth.js';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { clock } from '../lib/clock.js';
import { hashToken, newToken } from '../lib/crypto.js';
import { errors } from '../lib/errors.js';
import { hashPassword } from 'better-auth/crypto';
import { sendAccountInviteEmail, sendCollegeAdminInviteEmail, sendDefaultPasswordEmail } from './emails.js';

export const INVITE_DAYS = 7;

/** Signed, single-use, expiring token. Revokes earlier unused tokens of the same purpose. */
export async function issueToken(userId: string, collegeId: string | null, purpose: TokenPurpose, days: number) {
  const token = newToken();
  const now = clock.now();
  const expiresAt = clock.addDays(now, days);
  await prisma.$transaction([
    prisma.actionToken.updateMany({ where: { userId, purpose, usedAt: null, revokedAt: null }, data: { revokedAt: now } }),
    prisma.actionToken.create({ data: { userId, collegeId, purpose, tokenHash: hashToken(token), expiresAt, createdAt: now } }),
  ]);
  return { token, expiresAt };
}

export function inviteUrl(token: string) {
  return `${env.appUrl}/accept-invite?token=${encodeURIComponent(token)}`;
}

/** Send (or resend) an account invite. Updates the person's account status. */
export async function sendInvite(collegeId: string, userId: string, actor: AuditActor, opts: { roleLabel?: string } = {}) {
  const user = await prisma.user.findFirst({
    where: { id: userId, collegeId },
    select: { id: true, name: true, email: true, status: true, kind: true, userRoles: { select: { role: { select: { name: true, key: true } } } } },
  });
  if (!user) throw errors.notFound('Person');
  if (user.status === 'ACTIVE') throw errors.conflict(`${user.name} already has an active account`);

  const isAdminInvite = user.userRoles.some((r) => r.role.key === 'college_admin');
  // Testing mode: activate now with the default password and email it (no set-password link).
  if (env.defaultPassword && !isAdminInvite) return activateWithDefaultPassword(collegeId, user, actor, opts.roleLabel ?? user.userRoles[0]?.role.name ?? (user.kind === 'STUDENT' ? 'Student' : 'Member'));
  const purpose: TokenPurpose = isAdminInvite ? 'COLLEGE_ADMIN_INVITE' : 'ACCOUNT_INVITE';
  const days = isAdminInvite ? 14 : INVITE_DAYS;
  const { token, expiresAt } = await issueToken(user.id, collegeId, purpose, days);
  const url = inviteUrl(token);
  const roleLabel = opts.roleLabel ?? user.userRoles[0]?.role.name ?? (user.kind === 'STUDENT' ? 'Student' : 'Member');

  let result;
  if (isAdminInvite) {
    const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { name: true } });
    const sub = await prisma.subscription.findFirst({ where: { collegeId }, orderBy: { createdAt: 'desc' }, select: { trialEndsOn: true } });
    const trialDays = sub?.trialEndsOn ? Math.max(0, clock.daysBetween(clock.now(), sub.trialEndsOn)) : 30;
    result = await sendCollegeAdminInviteEmail({ collegeId, userId: user.id, email: user.email, name: user.name, collegeName: college.name, url, expiresAt, trialDays });
  } else {
    result = await sendAccountInviteEmail({ collegeId, userId: user.id, email: user.email, name: user.name, roleLabel, url, expiresAt, invitedBy: actor.actorName });
  }

  const status = result.status === 'BOUNCED' || result.status === 'FAILED' ? 'BOUNCED' : 'INVITED';
  await prisma.user.update({ where: { id: user.id }, data: { status, invitedAt: clock.now() } });
  await audit(actor, { action: 'invite.sent', entityType: 'user', entityId: user.id, summary: `Invite sent to ${user.email}`, after: { status } });
  return { status, expiresAt };
}

/**
 * DEFAULT_PASSWORD (testing only, never in production): the person gets a credential account with the default
 * password, is activated straight away, and the email carries the sign-in link + password.
 */
async function activateWithDefaultPassword(collegeId: string, user: { id: string; name: string; email: string }, actor: AuditActor, roleLabel: string) {
  const hash = await hashPassword(env.defaultPassword);
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.account.findFirst({ where: { userId: user.id, providerId: 'credential' } });
    if (existing) await tx.account.update({ where: { id: existing.id }, data: { password: hash } });
    else await tx.account.create({ data: { id: randomUUID(), userId: user.id, accountId: user.id, providerId: 'credential', password: hash } });
    await tx.user.update({ where: { id: user.id }, data: { status: 'ACTIVE', emailVerified: true, invitedAt: now, activatedAt: now } });
  });
  const result = await sendDefaultPasswordEmail({ collegeId, userId: user.id, email: user.email, name: user.name, roleLabel, password: env.defaultPassword, signInUrl: `${env.appUrl}/sign-in`, invitedBy: actor.actorName });
  await audit(actor, { action: 'invite.sent', entityType: 'user', entityId: user.id, summary: `Account activated with the default password for ${user.email}`, after: { status: 'ACTIVE', email: result.status } });
  return { status: 'ACTIVE' as const, expiresAt: null };
}

/**
 * DEFAULT_PASSWORD (testing only, never in production): people added without an invite are active straight away with
 * the default password — no email (for dummy addresses). Returns how many were activated.
 */
export async function activateQuietly(userIds: string[], actor: AuditActor) {
  if (!env.defaultPassword || !userIds.length) return 0;
  const hash = await hashPassword(env.defaultPassword);
  const now = clock.now();
  const users = await prisma.user.findMany({ where: { id: { in: userIds }, deletedAt: null }, select: { id: true, email: true, accounts: { where: { providerId: 'credential' }, select: { id: true } } } });
  if (!users.length) return 0;
  // Everyone at once (a bulk upload of hundreds stays quick on a slow database).
  const ids = users.map((u) => u.id);
  await prisma.$transaction([
    prisma.account.updateMany({ where: { userId: { in: ids }, providerId: 'credential' }, data: { password: hash } }),
    prisma.account.createMany({ data: users.filter((u) => !u.accounts[0]).map((u) => ({ id: randomUUID(), userId: u.id, accountId: u.id, providerId: 'credential', password: hash })) }),
    prisma.user.updateMany({ where: { id: { in: ids } }, data: { status: 'ACTIVE', emailVerified: true, activatedAt: now } }),
  ]);
  const one = users.length === 1 ? users[0]! : null;
  await audit(actor, {
    action: 'account.activated',
    entityType: 'user',
    entityId: one?.id,
    summary: one ? `Account activated with the default password for ${one.email} (no email)` : `${users.length} accounts activated with the default password (no email)`,
    after: { status: 'ACTIVE', emails: users.map((u) => u.email) },
  });
  return users.length;
}

type InviteState = 'valid' | 'expired' | 'used' | 'invalid';

async function findToken(token: string) {
  const row = await prisma.actionToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || (row.purpose !== 'ACCOUNT_INVITE' && row.purpose !== 'COLLEGE_ADMIN_INVITE')) return { state: 'invalid' as InviteState, row: null };
  if (row.usedAt) return { state: 'used' as InviteState, row };
  if (row.revokedAt) return { state: 'invalid' as InviteState, row };
  if (row.expiresAt.getTime() < clock.nowMs()) return { state: 'expired' as InviteState, row };
  return { state: 'valid' as InviteState, row };
}

export async function inspectInvite(token: string) {
  const { state, row } = await findToken(token);
  if (!row) return { state };
  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { name: true, email: true, college: { select: { name: true, brandColor: true } } },
  });
  return {
    state,
    expiresAt: row.expiresAt.toISOString(),
    user: user ? { name: user.name, email: user.email } : null,
    college: user?.college ? { name: user.college.name, brandColor: user.college.brandColor } : null,
  };
}

/** Accept an invite: set the password, activate, burn the token. Returns the user id. */
export async function acceptInvite(token: string, password: string, meta: { ip?: string; userAgent?: string }) {
  const { state, row } = await findToken(token);
  if (state === 'expired') throw errors.gone('This invite has expired. Ask your administrator to resend it.', { state });
  if (state === 'used') throw errors.gone('This invite was already used. Sign in instead.', { state });
  if (state !== 'valid' || !row) throw errors.badRequest('This invite link is not valid');

  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  const now = clock.now();

  const user = await prisma.$transaction(async (tx) => {
    const burned = await tx.actionToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    if (burned.count === 0) throw errors.gone('This invite was already used. Sign in instead.', { state: 'used' });
    const existing = await tx.account.findFirst({ where: { userId: row.userId, providerId: 'credential' } });
    if (existing) {
      await tx.account.update({ where: { id: existing.id }, data: { password: hash } });
    } else {
      await tx.account.create({ data: { id: randomUUID(), userId: row.userId, accountId: row.userId, providerId: 'credential', password: hash } });
    }
    const u = await tx.user.update({
      where: { id: row.userId },
      data: { status: 'ACTIVE', emailVerified: true, activatedAt: now },
      select: { id: true, name: true, email: true, collegeId: true },
    });
    if (u.collegeId && row.purpose === 'COLLEGE_ADMIN_INVITE') {
      await tx.college.updateMany({
        where: { id: u.collegeId, stage: { in: ['INVITED', 'INVITE_EXPIRED'] } },
        data: { stage: 'SETTING_UP', stageChangedAt: now },
      });
    }
    await audit(
      { collegeId: u.collegeId, actorId: u.id, actorName: u.name, ip: meta.ip, userAgent: meta.userAgent, source: 'web' },
      { action: 'invite.accepted', entityType: 'user', entityId: u.id, summary: `${u.name} activated their account`, after: { status: 'ACTIVE' } },
      tx,
    );
    return u;
  });
  return user.id;
}
