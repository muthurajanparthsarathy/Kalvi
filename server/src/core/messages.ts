/**
 * Staff → people: a message typed on any people list (Placement → Registrations, Participation, People …) and sent to
 * the ticked people — to their inbox (with the live toast), by email, or both. Only staff send; students can't.
 * Emails go out in the background after the inbox notices are saved (each one is logged in email_messages).
 */
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { errors } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { sendSimpleEmail } from '../services/emails.js';
import { audit, type AuditActor } from './audit.js';
import { notify } from './notifications.js';

type Ctx = { collegeId: string; userId: string; user: { name: string; kind: string | null; designation: string | null } };

export const sendInput = z
  .object({
    userIds: z.array(z.string().min(1).max(40)).min(1, 'Pick at least one person').max(1000, 'Send to up to 1,000 people at a time'),
    inbox: z.boolean().default(true),
    email: z.boolean().default(false),
    title: z.string().trim().min(3, 'Add a title of at least 3 letters').max(120, 'Keep the title under 120 letters'),
    message: z.string().trim().min(1, 'Type a message').max(2000, 'Keep the message under 2,000 letters'),
    /** Where the notice (and the email's button) opens in the app, e.g. /me/placement. */
    href: z.string().trim().max(200).regex(/^\/[A-Za-z0-9/_\-?=&.%]*$/, 'A path in the app, starting with /').optional(),
    /** The list it was sent from, for the audit log (e.g. "Placement → Registrations"). */
    from: z.string().trim().max(80).optional(),
  })
  .refine((v) => v.inbox || v.email, { message: 'Pick Inbox, Email or both', path: ['inbox'] });

/** Emails a few at a time, so a long list doesn't hold the request (or the mail provider) up. */
async function emailAll(jobs: Array<() => Promise<unknown>>, width = 4) {
  let next = 0;
  const run = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      await job().catch((err) => logger.error({ err }, 'staff message email failed'));
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, run));
}

export async function sendMessage(ctx: Ctx, input: z.infer<typeof sendInput>, actor: AuditActor) {
  if (ctx.user.kind === 'STUDENT') throw errors.forbidden('Only staff can send notifications');
  const people = await prisma.user.findMany({
    where: { collegeId: ctx.collegeId, id: { in: [...new Set(input.userIds)] }, deletedAt: null, status: { not: 'DISABLED' } },
    select: { id: true, name: true, email: true },
  });
  if (!people.length) throw errors.validation('None of these people can get messages', [{ path: 'userIds', message: 'They were removed or made inactive — reload and pick again' }]);
  const sender = `${ctx.user.name}${ctx.user.designation ? `, ${ctx.user.designation}` : ''}`;

  if (input.inbox) {
    await notify({ collegeId: ctx.collegeId, userIds: people.map((p) => p.id), moduleKey: 'core', eventKey: 'core.message', title: input.title, body: `${input.message}\n— ${sender}`, href: input.href });
  }
  const mailed = input.email ? people.filter((p) => p.email?.trim()) : [];
  if (mailed.length) {
    const lines = [...input.message.split(/\n\s*\n/).map((l) => l.trim()).filter(Boolean), `— ${sender}`];
    const cta = { label: 'Open in Kalvi', url: `${env.appUrl}${input.href ?? '/inbox'}` };
    void emailAll(mailed.map((p) => () => sendSimpleEmail({ collegeId: ctx.collegeId, userId: p.id, to: p.email, name: p.name, subject: input.title, lines, cta, template: 'staff_message' })));
  }

  const via = [input.inbox && 'inbox', input.email && 'email'].filter(Boolean).join(' and ');
  await audit(actor, {
    action: 'message.send',
    entityType: 'message',
    summary: `sent “${input.title}” to ${people.length} ${people.length === 1 ? 'person' : 'people'} by ${via}${input.from ? ` from ${input.from}` : ''}`,
    after: { title: input.title, message: input.message, href: input.href ?? null, inbox: input.inbox, email: input.email, to: people.map((p) => p.name) },
  });
  return { sent: people.length, inbox: input.inbox ? people.length : 0, email: mailed.length, noEmail: input.email ? people.length - mailed.length : 0, skipped: input.userIds.length - people.length };
}
