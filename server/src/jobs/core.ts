import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import { sendInvite } from '../services/invites.js';
import { nightlyCheck } from '../college/regulations.js';
import { registerJob } from './runner.js';
import { generateDueInvoices } from '../platform/invoices.js';

/** Core job handlers (modules register theirs through their manifest). */
export function registerCoreJobs() {
  registerJob('people.invites.send', async (payload) => {
    const { collegeId, userIds, actorId, actorName } = payload as { collegeId: string; userIds: string[]; actorId?: string; actorName?: string };
    let sent = 0;
    for (const id of userIds) {
      const u = await prisma.user.findFirst({ where: { id, collegeId }, select: { status: true } });
      if (!u || u.status === 'ACTIVE' || u.status === 'DISABLED') continue;
      try {
        await sendInvite(collegeId, id, { collegeId, actorId: actorId ?? null, actorName: actorName ?? null, source: 'bulk' });
        sent++;
      } catch (err) {
        logger.warn({ err, userId: id }, 'invite failed');
      }
    }
    logger.info({ collegeId, sent }, 'bulk invites sent');
  });

  /** 15 minutes after a delete that wasn't undone: the sign-in details of the people still deleted go for good. */
  registerJob('people.delete.finalize', async (payload) => {
    const { userIds } = payload as { userIds: string[] };
    const still = await prisma.user.findMany({ where: { id: { in: userIds }, deletedAt: { not: null } }, select: { id: true } });
    const r = await prisma.account.deleteMany({ where: { userId: { in: still.map((u) => u.id) } } });
    logger.info({ removed: r.count }, 'deleted people: sign-in details removed');
  });

  /** Nightly: has Anna University changed a curriculum a college follows, or published a new regulation? */
  registerJob('regulations.check', async () => {
    await nightlyCheck();
  });

  /** Every morning: issue the invoices that fell due (platform/invoices.ts — never the same period twice). */
  registerJob('platform.invoices', async () => {
    const r = await generateDueInvoices(null);
    if (r.created) logger.info({ created: r.created }, 'invoices issued');
    else if ('skipped' in r && r.skipped) logger.warn('invoices not issued — set KALVI_GSTIN, KALVI_ADDRESS and KALVI_STATE');
  });

  /** Nightly usage rollups the platform console reads (weekly active, enrolled students). */
  registerJob('platform.rollups', async () => {
    const since = clock.addDays(clock.now(), -7);
    const colleges = await prisma.college.findMany({ where: { users: { some: { kind: 'STUDENT' } } }, select: { id: true } });
    for (const c of colleges) {
      const [active, students] = await Promise.all([
        prisma.user.count({ where: { collegeId: c.id, status: 'ACTIVE', lastActiveAt: { gte: since } } }),
        prisma.user.count({ where: { collegeId: c.id, kind: 'STUDENT', deletedAt: null } }),
      ]);
      await prisma.college.update({ where: { id: c.id }, data: { activeUsers7d: active, enrolledStudents: students } });
    }
    logger.info({ colleges: colleges.length }, 'platform rollups refreshed');
  });
}
