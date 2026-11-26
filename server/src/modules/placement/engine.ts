import type { NotInterestedReason, ParticipationStatus, Prisma, ResponseSource } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify, usersWithRoles } from '../../core/notifications.js';
import { enabledModules } from '../../core/permissions/access.js';
import { termsFor } from '../../core/terminology/terms.js';
import { clock } from '../../lib/clock.js';
import { hashToken, newToken } from '../../lib/crypto.js';
import { dayMonth } from '../../lib/dates.js';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { sendParticipationConfirmation, sendParticipationEmail } from '../../services/emails.js';
import { REASON_LABEL, SOURCE_LABEL, STATUS_LABEL } from './labels.js';

export type Actor = { id: string | null; name: string | null; ip?: string | null; userAgent?: string | null };

const SYSTEM: Actor = { id: null, name: null };
const sourceToAudit = (s: ResponseSource) =>
  ({ EMAIL_LINK: 'email_link', STUDENT_APP: 'student_app', WEB_PORTAL: 'web', STAFF_ON_BEHALF: 'staff_on_behalf', BULK_UPDATE: 'bulk', SYSTEM: 'system' })[s] as 'email_link' | 'student_app' | 'web' | 'staff_on_behalf' | 'bulk' | 'system';

export async function activeSeason(collegeId: string) {
  return prisma.placementSeason.findFirst({ where: { collegeId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
}

export const linkFor = (token: string, choice: 'willing' | 'not') => `${env.appUrl}/p/${token}?choice=${choice}`;

/** Create a fresh invitation (new single-use token) and send the email. */
async function sendInvitation(participationId: string, reminder = 0) {
  const p = await prisma.placementParticipation.findUniqueOrThrow({
    where: { id: participationId },
    include: { season: true, user: { select: { id: true, name: true, email: true, batch: { select: { label: true } } } } },
  });
  const token = newToken();
  const now = clock.now();
  const inv = await prisma.placementParticipation.update({
    where: { id: p.id },
    data: {
      invitations: { create: { collegeId: p.collegeId, tokenHash: hashToken(token), state: 'QUEUED', expiresAt: p.season.windowClosesAt, createdAt: now } },
    },
    select: { invitations: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true } } },
  });
  const invitationId = inv.invitations[0]!.id;
  const t = await termsFor(p.collegeId);
  const firstDrive = await prisma.placementDrive.findFirst({ where: { collegeId: p.collegeId, driveDate: { gte: now }, status: 'OPEN' }, orderBy: { driveDate: 'asc' }, select: { driveDate: true } });
  const res = await sendParticipationEmail({
    collegeId: p.collegeId,
    userId: p.user.id,
    email: p.user.email,
    name: p.user.name,
    seasonName: p.season.name,
    batchLabel: p.user.batch?.label ?? '',
    startsOn: firstDrive?.driveDate ?? null,
    closesAt: p.season.windowClosesAt,
    willingUrl: linkFor(token, 'willing'),
    notWillingUrl: linkFor(token, 'not'),
    invitationId,
    reminder,
    studentLabel: t('label.student', { lower: true }),
  });
  const bounced = res.status === 'BOUNCED' || res.status === 'FAILED';
  await prisma.participationInvitation.update({
    where: { id: invitationId },
    data: { state: bounced ? 'BOUNCED' : 'DELIVERED', sentAt: now, deliveredAt: bounced ? null : now, bouncedAt: bounced ? now : null },
  });
  await prisma.participationEvent.create({
    data: {
      collegeId: p.collegeId,
      participationId: p.id,
      type: bounced ? 'bounced' : reminder ? 'reminded' : 'invited',
      note: bounced ? 'Email bounced' : reminder ? `Reminder ${reminder} · email${p.user ? ' and app' : ''}` : 'Participation email sent',
      source: 'SYSTEM',
      createdAt: now,
    },
  });
  await notify({
    collegeId: p.collegeId,
    userIds: [p.user.id],
    moduleKey: 'placement',
    eventKey: reminder ? 'placement.reminder' : 'placement.invitation',
    title: reminder ? `Reminder: will you take part in placements ${p.season.name}?` : `Campus placements ${p.season.name} — will you take part?`,
    body: `Respond by ${dayMonth(p.season.windowClosesAt)}. Only Placement is affected.`,
    href: '/me',
  });
  return { bounced };
}

/**
 * Ensure every eligible student has a participation row (Not decided) and
 * exactly ONE invitation email. Eligible = Placement enabled for the college,
 * an ACTIVE season, the student's batch is eligible, and their Placement access is on.
 * Idempotent: safe to call on user create/import, module enable, or season changes.
 */
export async function ensureParticipation(collegeId: string, userIds?: string[]) {
  if (!(await enabledModules(collegeId)).includes('placement')) return { created: 0 };
  const season = await activeSeason(collegeId);
  if (!season || clock.nowMs() > season.windowClosesAt.getTime()) return { created: 0 };
  const candidates = await prisma.user.findMany({
    where: {
      collegeId,
      kind: 'STUDENT',
      deletedAt: null,
      status: { not: 'DISABLED' },
      batchId: { in: season.eligibleBatchIds },
      ...(userIds ? { id: { in: userIds } } : {}),
      participations: { none: { seasonId: season.id } },
      NOT: { moduleAccess: { some: { moduleKey: 'placement', enabled: false } } },
    },
    select: { id: true },
  });
  let created = 0;
  for (const u of candidates) {
    try {
      const p = await prisma.placementParticipation.create({ data: { collegeId, seasonId: season.id, userId: u.id, status: 'NOT_DECIDED', createdAt: clock.now() } });
      created++;
      await sendInvitation(p.id, 0);
    } catch (err) {
      // Unique (season, user) — another worker got there first. Anything else is logged.
      if ((err as { code?: string }).code !== 'P2002') logger.error({ err, userId: u.id }, 'participation invite failed');
    }
  }
  if (created) logger.info({ collegeId, created }, 'placement invitations sent');
  return { created };
}

type Change = {
  participationId: string;
  to: ParticipationStatus;
  source: ResponseSource;
  actor: Actor;
  reason?: NotInterestedReason | null;
  note?: string | null;
  notifyStudent?: boolean;
};

/** The single place a participation status changes: row + append-only event + audit (+ notification). */
export async function changeStatus(c: Change) {
  const now = clock.now();
  const before = await prisma.placementParticipation.findUniqueOrThrow({ where: { id: c.participationId }, include: { user: { select: { id: true, name: true, email: true, status: true } }, season: true } });
  if (c.to === 'NOT_INTERESTED' && !c.reason) throw errors.validation('Choose a reason', [{ path: 'reason', message: 'Choose a reason' }]);
  if (c.to === 'NOT_INTERESTED' && c.reason === 'OTHER' && !(c.note ?? '').trim()) throw errors.validation('Tell us a little more', [{ path: 'note', message: 'Required for Other' }]);
  const isResponse = c.to === 'INTERESTED' || c.to === 'NOT_INTERESTED';
  const data: Prisma.PlacementParticipationUpdateInput = {
    status: c.to,
    actorId: c.actor.id,
    reasonCode: c.to === 'NOT_INTERESTED' ? c.reason : null,
    reasonNote: c.to === 'NOT_INTERESTED' ? (c.note?.trim() || null) : null,
    ...(isResponse ? { respondedAt: now, responseSource: c.source } : {}),
    ...(c.to === 'REGISTERED' ? { registeredAt: now } : {}),
    ...(c.to === 'VERIFIED' ? { verifiedAt: now, verifiedById: c.actor.id } : {}),
    ...(c.to === 'APPROVED' ? { approvedAt: now, approvedById: c.actor.id } : {}),
    ...(c.to === 'INTERESTED' || c.to === 'NOT_INTERESTED' ? { verifiedAt: null, verifiedById: null, approvedAt: null, approvedById: null } : {}),
  };
  const after = await prisma.$transaction(async (tx) => {
    const p = await tx.placementParticipation.update({ where: { id: c.participationId }, data });
    await tx.participationEvent.create({
      data: { collegeId: p.collegeId, participationId: p.id, type: 'status_changed', fromStatus: before.status, toStatus: c.to, reasonCode: c.to === 'NOT_INTERESTED' ? c.reason ?? null : null, note: c.note?.trim() || null, source: c.source, actorId: c.actor.id, actorName: c.actor.name, createdAt: now },
    });
    if (isResponse) await tx.participationInvitation.updateMany({ where: { participationId: p.id, answeredAt: null }, data: { state: 'ANSWERED', answeredAt: now } });
    await audit(
      { collegeId: p.collegeId, actorId: c.actor.id, actorName: c.actor.name ?? before.user.name, ip: c.actor.ip, userAgent: c.actor.userAgent, source: sourceToAudit(c.source) },
      {
        action: 'participation.change',
        entityType: 'placement_participation',
        entityId: p.id,
        summary:
          c.actor.id && c.actor.id !== before.user.id
            ? `${c.source === 'STAFF_ON_BEHALF' ? 'changed' : 'moved'} ${before.user.name} to ${STATUS_LABEL[c.to]}${c.source === 'STAFF_ON_BEHALF' ? ' on behalf' : c.source === 'BULK_UPDATE' ? ' (bulk)' : ''}`
            : `chose ${STATUS_LABEL[c.to]}${c.source === 'EMAIL_LINK' ? ' from the email' : ''}`,
        before: { status: before.status, reasonCode: before.reasonCode, reasonNote: before.reasonNote },
        after: { status: c.to, reasonCode: data.reasonCode ?? null, reasonNote: data.reasonNote ?? null, source: c.source, note: c.note ?? null },
      },
      tx,
    );
    return p;
  });

  if (c.notifyStudent) {
    const headline = c.to === 'NOT_INTERESTED' ? 'Your placement preference was updated: Not interested' : `Your placement status: ${STATUS_LABEL[c.to]}`;
    const detail =
      c.source === 'STAFF_ON_BEHALF'
        ? `${c.actor.name} updated it on your behalf${c.note ? ` — “${c.note}”` : ''}. Only Placement is affected.`
        : c.to === 'VERIFIED'
          ? 'Your details were verified. The Placement Coordinator confirms you for drives next.'
          : c.to === 'APPROVED'
            ? 'You’re approved for drives — you’ll get alerts for companies you’re eligible for.'
            : 'Only Placement is affected.';
    await notify({ collegeId: after.collegeId, userIds: [before.user.id], moduleKey: 'placement', eventKey: 'placement.status_changed', title: headline, body: detail, href: '/me' });
    await sendParticipationConfirmation({ collegeId: after.collegeId, userId: before.user.id, email: before.user.email, name: before.user.name, headline, detail, ctaLabel: 'Open Kalvi', ctaUrl: `${env.appUrl}/me` }).catch(() => undefined);
  }
  if (c.to === 'REGISTERED') {
    // The student's DPC (most specific assignment for their class) verifies next; the Placement Officers when nobody is assigned.
    const u = await prisma.user.findUniqueOrThrow({ where: { id: before.user.id }, select: { departmentId: true, batchId: true, sectionId: true, name: true } });
    const { notifyHolders } = await import('./reviewers.js');
    await notifyHolders(after.collegeId, 'DPC', u, `${u.name} registered for placement`, 'Check their documents and details — DPC verification.', `/placement/registrations/${before.user.id}`);
  }
  return after;
}

// ───────────────────────────── Email-link (public) flow ─────────────────────────────

export type TokenState = 'valid' | 'expired' | 'answered' | 'invalid';

export async function inspectToken(token: string) {
  const inv = await prisma.participationInvitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      participation: {
        include: {
          season: true,
          user: { select: { id: true, name: true, rollNumber: true, status: true, batch: { select: { label: true } }, college: { select: { name: true, brandColor: true, shortName: true } } } },
        },
      },
    },
  });
  if (!inv) return { state: 'invalid' as TokenState };
  const p = inv.participation;
  const now = clock.nowMs();
  const lastResponse = await prisma.participationEvent.findFirst({ where: { participationId: p.id, toStatus: { in: ['INTERESTED', 'NOT_INTERESTED'] } }, orderBy: { createdAt: 'desc' } });
  const state: TokenState = p.status !== 'NOT_DECIDED' ? 'answered' : now > inv.expiresAt.getTime() || now > p.season.windowClosesAt.getTime() || p.season.status !== 'ACTIVE' ? 'expired' : 'valid';
  if (!inv.openedAt && state === 'valid') {
    await prisma.participationInvitation.update({ where: { id: inv.id }, data: { openedAt: clock.now(), state: inv.state === 'DELIVERED' || inv.state === 'QUEUED' ? 'OPENED' : inv.state } });
    const opened = await prisma.participationEvent.findFirst({ where: { participationId: p.id, type: 'opened' } });
    if (!opened) await prisma.participationEvent.create({ data: { collegeId: p.collegeId, participationId: p.id, type: 'opened', source: 'EMAIL_LINK', createdAt: clock.now() } });
  }
  return {
    state,
    invitationId: inv.id,
    participationId: p.id,
    college: { name: p.user.college?.name ?? '', shortName: p.user.college?.shortName ?? '', brandColor: p.user.college?.brandColor ?? '#1F3B6E' },
    season: { name: p.season.name, closesAt: p.season.windowClosesAt.toISOString() },
    student: { name: p.user.name, roll: p.user.rollNumber, batch: p.user.batch?.label ?? '', hasAccount: p.user.status === 'ACTIVE' },
    status: p.status,
    statusLabel: STATUS_LABEL[p.status],
    reason: p.reasonCode ? REASON_LABEL[p.reasonCode] : null,
    respondedAt: (lastResponse?.createdAt ?? p.respondedAt)?.toISOString() ?? null,
    source: p.responseSource ? SOURCE_LABEL[p.responseSource] : null,
  };
}

async function requireValidToken(token: string) {
  const info = await inspectToken(token);
  if (info.state === 'invalid') throw errors.notFound('Invitation');
  if (info.state === 'expired') throw errors.gone('This link has expired', { state: 'expired' });
  if (info.state === 'answered') throw errors.gone('You’ve already answered', { state: 'answered' });
  return info as typeof info & { participationId: string };
}

export async function respondByEmail(token: string, choice: 'willing' | 'not', input: { reason?: NotInterestedReason; note?: string }, meta: { ip?: string; userAgent?: string }) {
  const info = await requireValidToken(token);
  await changeStatus({
    participationId: info.participationId,
    to: choice === 'willing' ? 'INTERESTED' : 'NOT_INTERESTED',
    reason: choice === 'not' ? input.reason : null,
    note: input.note,
    source: 'EMAIL_LINK',
    actor: { id: null, name: null, ip: meta.ip, userAgent: meta.userAgent },
  });
  return inspectToken(token);
}

/** "Continue registration" without an active account: send the account invite (or say "sign in"). */
export async function accountForToken(token: string) {
  const inv = await prisma.participationInvitation.findUnique({ where: { tokenHash: hashToken(token) }, include: { participation: { include: { user: true } } } });
  if (!inv) throw errors.notFound('Invitation');
  const u = inv.participation.user;
  if (u.status === 'ACTIVE') return { status: 'active' as const };
  const { sendInvite } = await import('../../services/invites.js');
  await sendInvite(u.collegeId!, u.id, { collegeId: u.collegeId, actorId: null, actorName: null, source: 'email_link' });
  return { status: 'invited' as const, email: u.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2') };
}

// ───────────────────────────── Reminders ─────────────────────────────

/** Day 3, day 7 and N days before close. Runs every 15 minutes; each reminder is sent once. */
export async function runReminders() {
  const now = clock.now();
  const seasons = await prisma.placementSeason.findMany({ where: { status: 'ACTIVE', windowOpensAt: { lte: now }, windowClosesAt: { gt: now } } });
  let sent = 0;
  for (const s of seasons) {
    if (!(await enabledModules(s.collegeId)).includes('placement')) continue;
    const undecided = await prisma.placementParticipation.findMany({
      where: { seasonId: s.id, status: 'NOT_DECIDED' },
      include: { invitations: { orderBy: { createdAt: 'asc' } }, user: { select: { status: true, deletedAt: true } } },
    });
    const closeReminderAt = clock.addDays(s.windowClosesAt, -s.reminderBeforeClose);
    for (const p of undecided) {
      if (p.user.deletedAt || p.user.status === 'DISABLED') continue;
      const first = p.invitations[0];
      if (!first?.sentAt) continue;
      if (p.invitations.every((i) => i.state === 'BOUNCED')) continue; // nothing deliverable
      const done = p.invitations.length - 1; // reminders already sent
      const schedule = [...s.reminderDays.map((d) => clock.addDays(first.sentAt!, d)), closeReminderAt].sort((a, b) => a.getTime() - b.getTime());
      const due = schedule.filter((d) => d <= now).length;
      if (due > done && done < schedule.length) {
        await sendInvitation(p.id, done + 1);
        await prisma.participationInvitation.update({ where: { id: first.id }, data: { remindersSent: done + 1, lastRemindedAt: now } });
        sent++;
      }
    }
  }
  if (sent) logger.info({ sent }, 'placement reminders sent');
  return { sent };
}

/** Manual "Remind N undecided" from the staff screen (one reminder each, now). */
export async function remindNow(collegeId: string, participationIds: string[], actor: Actor) {
  const rows = await prisma.placementParticipation.findMany({ where: { collegeId, id: { in: participationIds }, status: { in: ['NOT_DECIDED', 'INTERESTED'] } }, include: { invitations: { orderBy: { createdAt: 'asc' } } } });
  let sent = 0;
  for (const p of rows) {
    if (p.status === 'NOT_DECIDED') {
      await sendInvitation(p.id, p.invitations.length || 1);
      if (p.invitations[0]) await prisma.participationInvitation.update({ where: { id: p.invitations[0].id }, data: { remindersSent: { increment: 1 }, lastRemindedAt: clock.now() } });
    } else {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { id: true, name: true, email: true } });
      await notify({ collegeId, userIds: [u.id], moduleKey: 'placement', eventKey: 'placement.reminder', title: 'Finish your placement registration', body: 'Complete the four steps and submit — your draft is saved.', href: '/me/placement/register' });
      await sendParticipationConfirmation({ collegeId, userId: u.id, email: u.email, name: u.name, headline: 'Finish your placement registration', detail: 'Your details are already filled in from college records. Add a resume and confirm — about 5 minutes.', ctaLabel: 'Continue registration', ctaUrl: `${env.appUrl}/me/placement/register` });
      await prisma.participationEvent.create({ data: { collegeId, participationId: p.id, type: 'reminded', note: 'Reminded to register', source: 'SYSTEM', actorId: actor.id, actorName: actor.name, createdAt: clock.now() } });
    }
    sent++;
  }
  await audit({ collegeId, actorId: actor.id, actorName: actor.name, source: 'bulk' }, { action: 'participation.reminded', entityType: 'placement_participation', summary: `sent ${sent} placement reminder${sent === 1 ? '' : 's'}` });
  return { sent };
}

export { SYSTEM };
