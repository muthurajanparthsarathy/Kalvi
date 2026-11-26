import { prisma } from '../../db/prisma.js';
import type { JobHandler, ModuleHooks, ReadinessCheck } from '../../core/modules/types.js';
import { positionOf } from '../../core/academic.js';
import { dayMonth } from '../../lib/dates.js';
import { placementDirectoryHooks } from './directory.js';
import { ensureParticipation, runReminders } from './engine.js';

const fmtDay = (d: Date) => dayMonth(d);

/** Final-year batches (placement-eligible by default). */
async function finalYearBatches(collegeId: string) {
  const batches = await prisma.batch.findMany({ where: { collegeId, status: 'ACTIVE' }, include: { degree: { select: { durationYears: true, shortName: true } }, terms: true } });
  return batches.filter((b) => positionOf(b, b.degree.durationYears).isFinalYear);
}

async function activeSeason(collegeId: string) {
  return prisma.placementSeason.findFirst({ where: { collegeId, status: { in: ['ACTIVE', 'DRAFT'] } }, orderBy: { createdAt: 'desc' } });
}

export const placementSetupHooks: Pick<ModuleHooks, 'readiness' | 'setupState' | 'participationFor'> = {
  async readiness(collegeId): Promise<ReadinessCheck[]> {
    const finals = await finalYearBatches(collegeId);
    const season = await activeSeason(collegeId);
    const batchIds = season?.eligibleBatchIds.length ? season.eligibleBatchIds : finals.map((b) => b.id);
    const [students, po] = await Promise.all([
      prisma.user.count({ where: { collegeId, kind: 'STUDENT', deletedAt: null, batchId: { in: batchIds } } }),
      prisma.userRole.findFirst({ where: { collegeId, role: { key: 'placement_officer' } }, include: { user: { select: { name: true } } } }),
    ]);
    const labels = [...new Set(finals.map((b) => b.label))];
    return [
      { label: labels.length ? `Batch ${labels[0]} exists` : 'A final-year batch exists', ok: finals.length > 0, value: finals.length ? 'Ready' : 'Add in structure', tone: finals.length ? 'ok' : 'warn', href: '/structure' },
      { label: `${students.toLocaleString('en-IN')} students in ${batchIds.length > 1 ? 'those batches' : 'that batch'}`, ok: students > 0, value: students > 0 ? 'Ready' : 'Import people', tone: students > 0 ? 'ok' : 'warn', href: '/people' },
      { label: 'A Placement Officer', ok: !!po, value: po?.user.name ?? 'Assign in roles', tone: po ? 'ok' : 'warn', href: '/roles' },
      {
        label: 'Eligible batches and opt-in window',
        ok: !!season,
        value: season ? `${fmtDay(season.windowOpensAt)} – ${fmtDay(season.windowClosesAt)}` : 'Set in step 6',
        tone: season ? 'ok' : 'warn',
        href: '/placement/participation?settings=1',
      },
    ];
  },
  async setupState(collegeId) {
    const season = await activeSeason(collegeId);
    const invited = season ? await prisma.placementParticipation.count({ where: { collegeId, seasonId: season.id } }) : 0;
    return {
      configured: !!season,
      opened: !!season && season.status === 'ACTIVE' && invited > 0,
      configureHref: '/placement/participation?settings=1',
      configureDetail: season ? `Opt-in window ${fmtDay(season.windowOpensAt)} – ${fmtDay(season.windowClosesAt)}` : undefined,
      openDetail: season && invited ? `${invited.toLocaleString('en-IN')} students invited · window closes ${fmtDay(season.windowClosesAt)}` : undefined,
    };
  },
  async participationFor(collegeId, userId) {
    const p = await prisma.placementParticipation.findFirst({ where: { collegeId, userId, season: { status: 'ACTIVE' } }, orderBy: { createdAt: 'desc' }, select: { status: true } });
    if (!p) return null;
    // Not interested → Drives stay visible (view-only); every other Placement action is switched off.
    return { state: p.status, label: p.status, optedOut: p.status === 'NOT_INTERESTED', keep: ['placement.drives.view'] };
  },
};

export const placementHooks: ModuleHooks = {
  ...placementSetupHooks,
  ...placementDirectoryHooks,
  // A person was created/imported/re-mapped → invite them if their batch is eligible.
  async onUserCreated(ctx, userIds) {
    await ensureParticipation(ctx.collegeId, userIds);
  },
  // Placement just got enabled → invite every eligible student once.
  async onModuleEnabled(ctx) {
    await ensureParticipation(ctx.collegeId);
  },
  // A batch was added / became eligible → pick up its students.
  async onStructureChanged(ctx) {
    await ensureParticipation(ctx.collegeId);
  },
};

export const placementJobs: Record<string, JobHandler> = {
  'placement.reminders.scan': async () => {
    await runReminders();
  },
  // Coding analytics (loaded lazily — coding.ts reaches the job runner, which reaches the module registry).
  'placement.coding.scan': async () => {
    await (await import('./coding.js')).scanCoding();
  },
  'placement.coding.user': async (payload) => {
    if (typeof payload.userId === 'string') await (await import('./coding.js')).refreshUser(payload.userId);
  },
};
