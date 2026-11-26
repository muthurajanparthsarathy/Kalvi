/**
 * Placement → Coding platforms: every student of the chosen batches (default: every batch with placement data), in the
 * viewer's scope, with their coding numbers and nothing else: one line per site, solved by level and problem type,
 * recent activity and the skills their profiles show. The page's Dashboard and Report tabs both slice this one dataset.
 */
import type { z } from 'zod';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';
import { ACTIVITY_WEEKS, codingDetails, codingPulse, codingSummaries } from './coding.js';
import { dayKey } from './codingPlatforms.js';
import { sampleCoding, sampleCodingOn } from './codingSample.js';
import type { Ctx } from './hub.js';
import { reportsOptions, type datasetInput } from './reports.js';

const DAY = 86_400_000;

export async function codingInsights(ctx: Ctx, q: z.infer<typeof datasetInput>) {
  const scope = userScopeWhere(ctx, 'placement.reports.view');
  const batchIds = q.batchIds.length ? q.batchIds : (await reportsOptions(ctx)).batches.map((b) => b.id);
  const users = await prisma.user.findMany({
    where: { AND: [{ collegeId: ctx.collegeId, kind: 'STUDENT', deletedAt: null, batchId: { in: batchIds } }, scope] },
    select: {
      id: true,
      name: true,
      image: true,
      rollNumber: true,
      email: true,
      mobile: true,
      degree: { select: { id: true, shortName: true } },
      department: { select: { id: true, name: true } },
      section: { select: { id: true, name: true } },
      batch: { select: { id: true, label: true } },
    },
    orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
  });
  const ids = users.map((u) => u.id);
  const [summaries, details, pulses] = await Promise.all([codingSummaries(ctx.collegeId, ids), codingDetails(ctx.collegeId, ids), codingPulse(ctx.collegeId, ids)]);
  const now = clock.nowMs();
  return {
    generatedAt: new Date(now).toISOString(),
    // The first day of each charted week, oldest first.
    weekStarts: Array.from({ length: ACTIVITY_WEEKS }, (_, i) => dayKey(now - ((ACTIVITY_WEEKS - 1 - i) * 7 + 6) * DAY)),
    students: users.map((u) => {
      // A real profile always wins; sample numbers stand in for students with none.
      const sample = sampleCodingOn && !summaries.has(u.id) ? sampleCoding(u.id, u.department?.name ?? '', now) : null;
      return {
        userId: u.id,
        name: u.name,
        image: u.image ?? null,
        roll: u.rollNumber ?? '',
        email: u.email,
        phone: u.mobile ?? '',
        batchId: u.batch?.id ?? '',
        batch: u.batch?.label ?? '—',
        degreeId: u.degree?.id ?? '',
        degree: u.degree?.shortName ?? '—',
        departmentId: u.department?.id ?? '',
        department: u.department?.name ?? '—',
        sectionId: u.section?.id ?? '',
        section: u.section?.name ?? '—',
        coding: summaries.get(u.id) ?? sample?.coding ?? null,
        codingDetail: details.get(u.id) ?? sample?.detail ?? null,
        pulse: pulses.get(u.id)?.pulse ?? sample?.pulse ?? {},
        skills: pulses.get(u.id)?.skills ?? sample?.skills ?? [],
      };
    }),
  };
}
