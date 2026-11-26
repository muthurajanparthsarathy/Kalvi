import cron from 'node-cron';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import { registry } from '../core/modules/registry.js';
import type { JobHandler } from '../core/modules/types.js';

/**
 * Scheduled jobs without Redis: a `jobs` table + node-cron.
 * - `enqueue()` inserts a row (optionally de-duplicated by key).
 * - Every 30 s the runner claims due rows with an optimistic status flip and
 *   executes the handler registered by the core or a module manifest.
 * - Module manifests may declare recurring `schedules`, which simply enqueue.
 */
const coreHandlers: Record<string, JobHandler> = {};

export function registerJob(type: string, handler: JobHandler) {
  coreHandlers[type] = handler;
}

function handlerFor(type: string): JobHandler | undefined {
  if (coreHandlers[type]) return coreHandlers[type];
  for (const m of registry.all()) if (m.jobs?.[type]) return m.jobs[type];
  return undefined;
}

export async function enqueue(input: {
  type: string;
  payload?: Record<string, unknown>;
  runAt?: Date;
  collegeId?: string | null;
  dedupeKey?: string;
}): Promise<void> {
  const data: Prisma.JobCreateInput = {
    type: input.type,
    payload: (input.payload ?? {}) as Prisma.InputJsonValue,
    runAt: input.runAt ?? clock.now(),
    collegeId: input.collegeId ?? null,
    dedupeKey: input.dedupeKey ?? null,
    createdAt: clock.now(),
  };
  if (input.dedupeKey) {
    await prisma.job.upsert({ where: { dedupeKey: input.dedupeKey }, create: data, update: {} });
  } else {
    await prisma.job.create({ data });
  }
}

let running = false;

export async function runDueJobs(limit = 25): Promise<number> {
  if (running) return 0;
  running = true;
  let done = 0;
  try {
    const now = clock.now();
    // Recover jobs stuck in RUNNING for > 10 minutes (process crashed).
    await prisma.job.updateMany({
      where: { status: 'RUNNING', lockedAt: { lt: clock.addHours(now, -1 / 6) } },
      data: { status: 'PENDING', lockedAt: null },
    });
    const due = await prisma.job.findMany({
      where: { status: 'PENDING', runAt: { lte: now } },
      orderBy: { runAt: 'asc' },
      take: limit,
    });
    for (const job of due) {
      const claimed = await prisma.job.updateMany({
        where: { id: job.id, status: 'PENDING' },
        data: { status: 'RUNNING', lockedAt: clock.now(), attempts: { increment: 1 } },
      });
      if (claimed.count === 0) continue;
      const handler = handlerFor(job.type);
      try {
        if (!handler) throw new Error(`No handler for job type ${job.type}`);
        await handler(job.payload as Record<string, unknown>, { id: job.id, collegeId: job.collegeId });
        await prisma.job.update({ where: { id: job.id }, data: { status: 'DONE', completedAt: clock.now(), lockedAt: null } });
        done++;
      } catch (err) {
        const attempts = job.attempts + 1;
        const failed = attempts >= job.maxAttempts;
        logger.error({ err, job: job.type, id: job.id, attempts }, 'job failed');
        await prisma.job.update({
          where: { id: job.id },
          data: {
            status: failed ? 'FAILED' : 'PENDING',
            lockedAt: null,
            lastError: err instanceof Error ? err.message.slice(0, 1000) : String(err),
            runAt: failed ? job.runAt : clock.addHours(clock.now(), (attempts * attempts) / 60), // 1, 4, 9 min back-off
          },
        });
      }
    }
  } finally {
    running = false;
  }
  return done;
}

export function startScheduler(): void {
  cron.schedule('*/30 * * * * *', () => {
    runDueJobs().catch((err) => logger.error({ err }, 'job runner tick failed'));
  });
  // Core recurring jobs.
  cron.schedule('15 2 * * *', () => {
    enqueue({ type: 'platform.rollups' }).catch((err) => logger.error({ err }, 'rollup enqueue failed'));
  });
  cron.schedule('30 2 * * *', () => {
    enqueue({ type: 'regulations.check' }).catch((err) => logger.error({ err }, 'curriculum check enqueue failed'));
  });
  // Invoices that fell due today (platform/invoices.ts).
  cron.schedule('0 6 * * *', () => {
    enqueue({ type: 'platform.invoices' }).catch((err) => logger.error({ err }, 'invoice enqueue failed'));
  });
  for (const m of registry.all()) {
    for (const s of m.schedules ?? []) {
      cron.schedule(s.cron, () => {
        enqueue({ type: s.type }).catch((err) => logger.error({ err, type: s.type }, 'schedule enqueue failed'));
      });
    }
  }
  logger.info('scheduler started');
}
