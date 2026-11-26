/**
 * Placement on the platform Overview (super admin) — across every college, or one college's Overview tab: drives,
 * companies, offers and students placed; students' answers to drive invitations per day; the companies that made the
 * most offers; and per college its drives and offers. An offer is a student selected in a drive's last round, counted
 * the way the placement overview counts it (only students who accepted the invitation and were approved, and whose
 * results are published).
 */
import type { PlacementDrive, PlacementDriveCandidate } from '@prisma/client';
import { perDay, totalOf } from '../../core/modules/insights.js';
import type { PlatformInsights, PlatformInsightsQuery } from '../../core/modules/types.js';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';
import { finalOutcome, roundsOf } from './workspace.js';

export async function placementInsights(q: PlatformInsightsQuery): Promise<PlatformInsights> {
  const from = clock.addDays(q.now, -(q.days.length + 1));
  const scope = q.collegeId ? { collegeId: q.collegeId } : {};
  const [drives, companies, attending, responses] = await Promise.all([
    prisma.placementDrive.findMany({ where: scope, select: { id: true, collegeId: true, company: true, rounds: true } }),
    prisma.placementCompany.count({ where: scope }),
    prisma.placementDriveCandidate.findMany({
      where: { ...scope, response: 'ACCEPTED', staffStatus: 'APPROVED', flagged: false },
      select: { driveId: true, participationId: true, collegeId: true, response: true, staffStatus: true, flagged: true, results: true },
    }),
    prisma.placementDriveCandidate.findMany({ where: { ...scope, respondedAt: { gte: from } }, select: { respondedAt: true } }),
  ]);
  const driveOf = new Map(drives.map((d) => [d.id, d]));
  const roundsBy = new Map(drives.map((d) => [d.id, roundsOf(d as PlacementDrive)]));
  const companyKey = (d: { collegeId: string; company: string }) => `${d.collegeId}|${d.company.trim().toLowerCase()}`;
  const drivesBy: Record<string, number> = {};
  const drivesOfCompany = new Map<string, number>();
  for (const d of drives) {
    drivesBy[d.collegeId] = (drivesBy[d.collegeId] ?? 0) + 1;
    drivesOfCompany.set(companyKey(d), (drivesOfCompany.get(companyKey(d)) ?? 0) + 1);
  }
  const offersBy: Record<string, number> = {};
  const placed = new Set<string>();
  const recruiters = new Map<string, { name: string; collegeId: string; offers: number }>();
  for (const c of attending) {
    if (finalOutcome(roundsBy.get(c.driveId) ?? [], c as PlacementDriveCandidate) !== 'FINAL_SELECTED') continue;
    offersBy[c.collegeId] = (offersBy[c.collegeId] ?? 0) + 1;
    placed.add(c.participationId);
    const d = driveOf.get(c.driveId);
    if (!d) continue;
    const key = companyKey(d);
    const r = recruiters.get(key) ?? { name: d.company.trim(), collegeId: d.collegeId, offers: 0 };
    r.offers++;
    recruiters.set(key, r);
  }
  const top = [...recruiters.entries()]
    .sort(([, a], [, b]) => b.offers - a.offers || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map(([key, r]) => {
      const n = drivesOfCompany.get(key) ?? 0;
      return { id: key, name: r.name, sub: q.collegeId ? `${n} ${n === 1 ? 'drive' : 'drives'}` : q.collegeName(r.collegeId), value: r.offers, collegeId: r.collegeId };
    });
  return {
    stats: [
      { label: 'Drives', value: drives.length },
      { label: 'Companies', value: companies },
      { label: 'Offers', value: totalOf(offersBy) },
      { label: 'Students placed', value: placed.size },
    ],
    activity: { label: 'Drive responses', unit: ['response', 'responses'], points: perDay(q, responses.flatMap((r) => (r.respondedAt ? [r.respondedAt] : []))) },
    top: top.length ? { title: 'Top recruiters', kind: 'company', unit: ['offer', 'offers'], rows: top } : null,
    columns: [
      { label: 'Drives', values: drivesBy },
      { label: 'Offers', values: offersBy },
    ],
  };
}
