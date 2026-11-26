import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { clock } from './lib/clock.js';
import { prisma } from './db/prisma.js';
import { loadModules } from './core/modules/registry.js';
import { backfillNewModuleGrants, convertRenamedPermissions, grantNewPermissions, syncPermissionCatalog } from './core/permissions/engine.js';
import { syncModuleCatalog } from './core/modules/catalog.js';
import { startScheduler } from './jobs/runner.js';
import { registerCoreJobs } from './jobs/core.js';
import { registerRoutes } from './routes/index.js';
import { createApp } from './app.js';
import { startRenderQueue, stopRenderQueue } from './animation/render/queue.js';

/** Retry the first connection — a hosted database can take a few seconds to answer (network blip, pooler waking up). */
async function waitForDatabase(attempts = 20) {
  for (let i = 1; ; i++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      const delay = Math.min(2000 * i, 10_000);
      logger.warn({ attempt: i, retryInMs: delay, reason: (err as Error).message.split('\n').filter(Boolean).pop() }, 'database not reachable yet, retrying');
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

async function main() {
  await waitForDatabase();
  await loadModules();
  const newPermissions = await syncPermissionCatalog();
  await convertRenamedPermissions();
  await backfillNewModuleGrants();
  await grantNewPermissions(newPermissions);
  await syncModuleCatalog();
  registerRoutes();
  registerCoreJobs();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, demoClock: clock.isDemo ? clock.now().toISOString() : false, mail: env.mailMode, mailFrom: env.mailMode === 'console' ? undefined : env.mailFrom, mailAllowlist: env.isProd ? 'all' : env.mailAllowlist.length, storage: env.storageMode, personaSwitcher: env.personaSwitcher },
      'Kalvi API ready',
    );
  });
  startScheduler();
  // Video exports for the animation studio — worked in child processes, one at a time by default.
  startRenderQueue();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    stopRenderQueue();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
