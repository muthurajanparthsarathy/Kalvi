/**
 * Registration window (per student). Students start, edit, upload and submit their placement registration only
 * while the placement cell keeps a window open for them — outside it the registration is read-only, so details
 * can't be changed at any time. Staff open it for selected students from Participation; a rejection
 * (“correct and resubmit”) opens it automatically for CATALOG.fixWindowDays.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { inScope } from '../../core/permissions/scope.js';
import { env } from '../../config/env.js';
import { clock } from '../../lib/clock.js';
import { dayMonth } from '../../lib/dates.js';
import { errors } from '../../lib/errors.js';
import type { RequestContext } from '../../middleware/context.js';
import { sendParticipationConfirmation } from '../../services/emails.js';
import { activeSeason } from './engine.js';
import { CATALOG } from './catalog.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };
type Windowed = { regOpensAt: Date | null; regClosesAt: Date | null; regWindowByName?: string | null; regWindowSetAt?: Date | null };

export type WindowState = 'OPEN' | 'SCHEDULED' | 'CLOSED' | 'NONE';
export const WINDOW_LABEL: Record<WindowState, string> = { OPEN: 'Open', SCHEDULED: 'Scheduled', CLOSED: 'Closed', NONE: 'Not enabled' };

/** "10 Oct, 6:00 PM" in the college's timezone. */
export function whenText(d: Date) {
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: clock.timezone }).format(d);
  return `${dayMonth(d, clock.timezone)}, ${time}`;
}

export function windowOf(p: Windowed) {
  const now = clock.nowMs();
  const state: WindowState = !p.regOpensAt || !p.regClosesAt ? 'NONE' : now < p.regOpensAt.getTime() ? 'SCHEDULED' : now > p.regClosesAt.getTime() ? 'CLOSED' : 'OPEN';
  return {
    state,
    label: WINDOW_LABEL[state],
    opensAt: p.regOpensAt?.toISOString() ?? null,
    closesAt: p.regClosesAt?.toISOString() ?? null,
    setBy: p.regWindowByName ?? null,
    setAt: p.regWindowSetAt?.toISOString() ?? null,
  };
}

/** Why the student can't change the registration right now (null = window open). */
export function closedReason(p: Windowed): string | null {
  const w = windowOf(p);
  if (w.state === 'OPEN') return null;
  if (w.state === 'SCHEDULED') return `Registration opens on ${whenText(p.regOpensAt!)} — you can fill it in from then until ${whenText(p.regClosesAt!)}.`;
  if (w.state === 'CLOSED') return `Registration closed on ${whenText(p.regClosesAt!)}. Ask the placement cell to open it again if you need to change something.`;
  return 'Registration isn’t open for you yet — the placement cell opens it for a set date and time.';
}

export function requireOpen(p: Windowed) {
  const why = closedReason(p);
  if (why) throw errors.conflict(why);
}

/** Prisma filter for the Participation list's “Registration window” filter. */
export function windowWhere(state: WindowState | undefined) {
  const now = clock.now();
  switch (state) {
    case 'OPEN':
      return { regOpensAt: { lte: now }, regClosesAt: { gte: now } };
    case 'SCHEDULED':
      return { regOpensAt: { gt: now } };
    case 'CLOSED':
      return { regClosesAt: { lt: now } };
    case 'NONE':
      return { regClosesAt: null };
    default:
      return {};
  }
}

/**
 * A rejection asks the student to correct and resubmit — make sure they can, until `until`
 * (default: CATALOG.fixWindowDays from now). An open window that already runs longer is kept.
 */
export async function openForCorrection(ctx: Ctx, participationId: string, until?: Date) {
  const p = await prisma.placementParticipation.findUniqueOrThrow({ where: { id: participationId }, select: { regOpensAt: true, regClosesAt: true, regWindowByName: true } });
  const now = clock.now();
  const end = until && until.getTime() > now.getTime() ? until : new Date(now.getTime() + CATALOG.fixWindowDays * 86_400_000);
  const w = windowOf(p);
  if (w.state === 'OPEN' && p.regClosesAt!.getTime() >= end.getTime()) return p.regClosesAt!;
  await prisma.placementParticipation.update({
    where: { id: participationId },
    data: { regOpensAt: w.state === 'OPEN' ? p.regOpensAt : now, regClosesAt: end, regWindowById: ctx.userId, regWindowByName: ctx.user.name, regWindowSetAt: now },
  });
  return end;
}

// ───────────────────────────── Staff: open / close for selected students ─────────────────────────────

export const windowInput = z
  .object({
    action: z.enum(['open', 'close']),
    ids: z.array(z.string().min(1)).min(1, 'Select students first').max(2000), // user ids
    opensAt: z.coerce.date().optional(),
    closesAt: z.coerce.date().optional(),
    notify: z.boolean().default(true),
  })
  .superRefine((v, c) => {
    if (v.action !== 'open') return;
    if (!v.closesAt) c.addIssue({ code: 'custom', path: ['closesAt'], message: 'Choose when registration closes' });
    else if (v.closesAt.getTime() <= clock.nowMs()) c.addIssue({ code: 'custom', path: ['closesAt'], message: 'The closing date and time is in the past' });
    else if (v.opensAt && v.closesAt.getTime() <= v.opensAt.getTime()) c.addIssue({ code: 'custom', path: ['closesAt'], message: 'Closing time must be after the opening time' });
  });

/** Open (or close) the registration window for the selected students. Needs Registration → Edit in their scope. */
export async function setWindow(ctx: Ctx, input: z.infer<typeof windowInput>) {
  const perm = 'placement.registration.edit';
  if (!ctx.access.perms.has(perm)) throw errors.forbidden('Opening registration needs Placement → Registration → Edit', { permission: perm });
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.notFound('Active placement season');
  const rows = await prisma.placementParticipation.findMany({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId: { in: input.ids } },
    include: { user: { select: { id: true, name: true, email: true, departmentId: true, degreeId: true, sectionId: true } } },
  });
  const now = clock.now();
  const skipped: string[] = [];
  const done: typeof rows = [];
  for (const r of rows) {
    if (!inScope(ctx, perm, r.user)) {
      skipped.push(`${r.user.name}: not in your scope`);
      continue;
    }
    if (input.action === 'open') {
      if (r.status === 'NOT_INTERESTED') {
        skipped.push(`${r.user.name}: not interested in placements`);
        continue;
      }
      await prisma.placementParticipation.update({
        where: { id: r.id },
        data: { regOpensAt: input.opensAt && input.opensAt.getTime() > now.getTime() ? input.opensAt : now, regClosesAt: input.closesAt!, regWindowById: ctx.userId, regWindowByName: ctx.user.name, regWindowSetAt: now },
      });
    } else {
      const w = windowOf(r);
      if (w.state === 'NONE' || w.state === 'CLOSED') {
        skipped.push(`${r.user.name}: already closed`);
        continue;
      }
      await prisma.placementParticipation.update({
        where: { id: r.id },
        data: { regOpensAt: w.state === 'SCHEDULED' ? now : r.regOpensAt, regClosesAt: now, regWindowById: ctx.userId, regWindowByName: ctx.user.name, regWindowSetAt: now },
      });
    }
    done.push(r);
  }
  if (input.ids.length > rows.length) skipped.push(`${input.ids.length - rows.length} not in this placement season`);

  const opens = input.opensAt && input.opensAt.getTime() > now.getTime() ? input.opensAt : now;
  const note = input.action === 'open' ? `Registration open ${whenText(opens)} → ${whenText(input.closesAt!)}` : `Registration closed ${whenText(now)}`;
  if (done.length) {
    await prisma.participationEvent.createMany({ data: done.map((r) => ({ collegeId: ctx.collegeId, participationId: r.id, type: 'registration_window', note, actorId: ctx.userId, actorName: ctx.user.name, createdAt: now })) });
    if (input.notify) {
      const title =
        input.action === 'open'
          ? opens.getTime() > now.getTime()
            ? `Your placement registration opens on ${whenText(opens)}`
            : `Your placement registration is open until ${whenText(input.closesAt!)}`
          : 'Your placement registration is closed for changes';
      const body =
        input.action === 'open'
          ? `Fill in or update your registration between ${whenText(opens)} and ${whenText(input.closesAt!)}. After that it’s read-only.`
          : 'The placement cell closed registration changes. Ask them if you need to change something.';
      await notify({ collegeId: ctx.collegeId, userIds: done.map((r) => r.userId), moduleKey: 'placement', eventKey: 'placement.status_changed', title, body, href: input.action === 'open' ? '/me/placement/register' : '/me/placement' });
      for (const r of done) {
        await sendParticipationConfirmation({ collegeId: ctx.collegeId, userId: r.user.id, email: r.user.email, name: r.user.name, headline: title, detail: body, ctaLabel: input.action === 'open' ? 'Open my registration' : 'Open My placement', ctaUrl: `${env.appUrl}${input.action === 'open' ? '/me/placement/register' : '/me/placement'}` }).catch(() => undefined);
      }
    }
    await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: `registration.window_${input.action}`, entityType: 'placement_participation', summary: `${input.action === 'open' ? 'opened' : 'closed'} placement registration for ${done.length} student${done.length === 1 ? '' : 's'} (${note})` });
  }
  return { updated: done.length, skipped };
}
