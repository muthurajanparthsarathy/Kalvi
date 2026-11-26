import { Router } from 'express';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { errors } from '../lib/errors.js';
import { z } from 'zod';
import { issueSession } from '../auth/auth.js';
import { buildMe } from '../core/session.js';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { clientIp, h, parse } from '../lib/http.js';
import { actorOf, requireAuth, requireCollege, tenant } from '../middleware/guards.js';
import { sendInput, sendMessage } from '../core/messages.js';
import { acceptInvite, inspectInvite } from '../services/invites.js';
import { openStream } from '../core/live.js';

export const sessionRouter = Router();

sessionRouter.get(
  '/me',
  requireAuth,
  h(async (req) => buildMe(req.ctx!)),
);

/** Change one's own password — required first thing after signing in with a temporary one. */
sessionRouter.post(
  '/me/password',
  requireAuth,
  h(async (req) => {
    const v = parse(z.object({ current: z.string().min(1, 'Enter your current password').max(200), next: z.string().min(8, 'At least 8 characters').max(72) }), req.body);
    if (v.next === v.current) throw errors.validation('Choose a new password, not the temporary one', [{ path: 'next', message: 'Same as the current one' }]);
    const acct = await prisma.account.findFirst({ where: { userId: req.ctx!.userId, providerId: 'credential' } });
    if (!acct?.password || !(await verifyPassword({ hash: acct.password, password: v.current }))) throw errors.validation('That isn’t your current password', [{ path: 'current', message: 'Not your current password' }]);
    await prisma.account.update({ where: { id: acct.id }, data: { password: await hashPassword(v.next) } });
    await prisma.user.update({ where: { id: req.ctx!.userId }, data: { mustChangePassword: false } });
    return { ok: true };
  }),
);

/** The signed-in person's own account details (student profile page). Read-only — People is where they're changed. */
sessionRouter.get(
  '/me/details',
  requireAuth,
  requireCollege,
  h(async (req) => {
    const ctx = tenant(req);
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: {
        name: true,
        initial: true,
        email: true,
        alternateEmail: true,
        mobile: true,
        gender: true,
        kind: true,
        rollNumber: true,
        employeeId: true,
        designation: true,
        admissionYear: true,
        degree: { select: { name: true, shortName: true } },
        department: { select: { name: true, code: true } },
        section: { select: { name: true } },
        batch: { select: { label: true } },
      },
    });
    return {
      name: u.name,
      initial: u.initial ?? '',
      email: u.email,
      alternateEmail: u.alternateEmail ?? '',
      phone: u.mobile ?? '',
      gender: u.gender ? u.gender.charAt(0) + u.gender.slice(1).toLowerCase() : '',
      kind: u.kind,
      registerNo: u.kind === 'STUDENT' ? u.rollNumber ?? '' : u.employeeId ?? '',
      designation: u.designation ?? '',
      degree: u.degree?.name ?? '',
      degreeShort: u.degree?.shortName ?? '',
      department: u.department?.name ?? '',
      departmentCode: u.department?.code ?? '',
      section: u.section?.name ?? '',
      batch: u.batch?.label ?? '',
      admissionYear: u.admissionYear ? String(u.admissionYear) : '',
    };
  }),
);

// ── Invites (public, token-based) ──
const tokenSchema = z.object({ token: z.string().min(20).max(200) });

sessionRouter.get(
  '/invites/inspect',
  h(async (req) => {
    const { token } = parse(tokenSchema, req.query);
    return inspectInvite(token);
  }),
);

sessionRouter.post(
  '/invites/accept',
  h(async (req, res) => {
    const body = parse(
      tokenSchema.extend({
        password: z
          .string()
          .min(8, 'Use at least 8 characters')
          .max(128)
          .regex(/[A-Za-z]/, 'Include at least one letter')
          .regex(/[0-9]/, 'Include at least one number'),
      }),
      req.body,
    );
    const userId = await acceptInvite(body.token, body.password, { ip: clientIp(req), userAgent: req.get('user-agent') });
    const cookies = await issueSession(userId);
    for (const c of cookies) res.append('Set-Cookie', c);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { isPlatformAdmin: true, collegeId: true } });
    return { ok: true, redirect: user.collegeId ? '/home' : '/platform' };
  }),
);

// ── Notifications (core) ──
sessionRouter.get(
  '/notifications',
  requireCollege,
  h(async (req) => {
    const ctx = tenant(req);
    const q = parse(z.object({ unread: z.coerce.boolean().optional(), take: z.coerce.number().int().min(1).max(100).default(30) }), req.query);
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { collegeId: ctx.collegeId, userId: ctx.userId, ...(q.unread ? { readAt: null } : {}) },
        orderBy: { createdAt: 'desc' },
        take: q.take,
      }),
      prisma.notification.count({ where: { collegeId: ctx.collegeId, userId: ctx.userId, readAt: null } }),
    ]);
    return { items, unread };
  }),
);

// Live notices (Server-Sent Events): the tab keeps this open; each new notice arrives as an event the moment it's made.
sessionRouter.get('/notifications/stream', requireCollege, (req, res) => {
  const ctx = tenant(req);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  const close = openStream(ctx.userId, res);
  // A comment line now and then keeps proxies from closing a quiet stream.
  const beat = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(beat);
    close();
  });
});

/** Staff send a message to the people ticked on a list — to their inbox, by email, or both. */
sessionRouter.post(
  '/notifications/send',
  requireCollege,
  h(async (req) => {
    const ctx = tenant(req);
    return sendMessage(ctx, parse(sendInput, req.body), actorOf(ctx));
  }),
);

sessionRouter.post(
  '/notifications/read',
  requireCollege,
  h(async (req) => {
    const ctx = tenant(req);
    const { ids } = parse(z.object({ ids: z.array(z.string()).max(200).optional() }), req.body);
    await prisma.notification.updateMany({
      where: { collegeId: ctx.collegeId, userId: ctx.userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
      data: { readAt: clock.now() },
    });
    return { ok: true };
  }),
);

sessionRouter.get('/health', (_req, res) => {
  res.json({ ok: true, now: clock.now().toISOString(), demo: clock.isDemo });
});
