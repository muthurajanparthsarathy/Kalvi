/**
 * Placement Reports (Placement → Reports → View / Export). One dataset, in the viewer's scope, that the
 * Reports page slices into: student-wise, company-wise, grouped summaries and strong / weak students.
 *   Students: participation, registration → verification → confirmation, academics, every drive they were
 *             invited to (response, cell approval, round results, final outcome), placement status, strength.
 *   Drives:   company, role, rounds — counts are worked out on the client from the (filtered) students.
 * Staff see saved round results, published or not.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { activeSeason } from './engine.js';
import { codingSummaries } from './coding.js';
import { shapeDrive } from './drives.js';
/** A drive's package when it's one figure (min = max), else null. */
const fixedPackage = (d: { ctcMin: { toNumber(): number } | null; ctcMax: { toNumber(): number } | null }) => (d.ctcMin != null && (d.ctcMax == null || d.ctcMax.toNumber() === d.ctcMin.toNumber()) ? d.ctcMin.toNumber() : null);
import type { Ctx } from './hub.js';
import { REVIEW_LABEL } from './hub.js';
import { REASON_LABEL, STATUS_LABEL } from './labels.js';
import { cell, driveRoles, finalOutcome, roundsOf } from './workspace.js';

const ENGAGED = ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'];
const num = (v: { toString(): string } | null | undefined) => (v == null ? null : Number(v.toString()));

/**
 * Strong: two or more selections, or a selection while clearing most rounds.
 * Weak (needs support): attended drives but mostly not selected, or clears few rounds.
 */
function strengthOf(s: { attended: number; selected: number; notSelected: number; roundsAttended: number; roundsCleared: number; dropRound: string | null }) {
  const rate = s.roundsAttended ? s.roundsCleared / s.roundsAttended : null;
  const pct = rate == null ? null : Math.round(rate * 100);
  const drop = s.dropRound ? ` · mostly out at ${s.dropRound}` : '';
  if (!s.attended || rate == null) return { strength: 'Not enough data' as const, note: s.attended ? 'Rounds not updated yet' : 'Hasn’t attended a drive yet' };
  if (s.selected >= 2 || (s.selected >= 1 && rate >= 0.6)) return { strength: 'Strong' as const, note: `${s.selected} selection${s.selected === 1 ? '' : 's'} · clears ${pct}% of rounds` };
  if ((s.selected === 0 && s.notSelected >= 2) || (rate < 0.35 && s.roundsAttended >= 2)) return { strength: 'Weak' as const, note: `${s.notSelected} drive${s.notSelected === 1 ? '' : 's'} not selected · clears ${pct}% of rounds${drop}` };
  return { strength: 'Average' as const, note: `Clears ${pct}% of rounds${s.selected ? ` · ${s.selected} selection` : ''}${drop}` };
}

export async function reportData(ctx: Ctx) {
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.notFound('Active placement season');
  const parts = await prisma.placementParticipation.findMany({
    where: { collegeId: ctx.collegeId, seasonId: season.id, user: { AND: [userScopeWhere(ctx, 'placement.reports.view'), { deletedAt: null }] } },
    select: {
      status: true,
      respondedAt: true,
      registration: { select: { confirmedAt: true, reviewStatus: true, cgpa: true, tenthPct: true, twelfthPct: true, activeBacklogs: true, resumeKey: true } },
      user: {
        select: {
          id: true,
          name: true,
          rollNumber: true,
          email: true,
          mobile: true,
          gender: true,
          degree: { select: { id: true, shortName: true } },
          department: { select: { id: true, code: true, name: true } },
          section: { select: { id: true, name: true } },
          batch: { select: { id: true, label: true } },
        },
      },
    },
    orderBy: [{ user: { rollNumber: 'asc' } }, { user: { name: 'asc' } }],
  });
  const userIds = parts.map((p) => p.user.id);
  const [driveRows, cands] = await Promise.all([
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, orderBy: { driveDate: 'desc' } }),
    prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId, userId: { in: userIds } } }),
  ]);
  // Every drive counts (company-wise “drives held”), including older ones with no candidates.
  const drives = driveRows;
  const roundsBy = new Map(drives.map((d) => [d.id, roundsOf(d)]));
  const byUser = new Map<string, typeof cands>();
  for (const c of cands) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
  const driveName = new Map(drives.map((d) => [d.id, d.company]));

  const students = parts.map((p) => {
    const u = p.user;
    const reg = p.registration;
    const submitted = !!reg?.confirmedAt;
    const rs = reg?.reviewStatus ?? 'DRAFT';
    const mine = (byUser.get(u.id) ?? []).filter((c) => roundsBy.has(c.driveId));
    const entries = mine.map((c) => {
      const rounds = roundsBy.get(c.driveId)!;
      const cells = rounds.map((r) => cell(rounds, c, r.no));
      const attended = c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
      const outcome = finalOutcome(rounds, c);
      const failedAt = rounds.find((r, i) => cells[i] === 'NOT_SELECTED' || cells[i] === 'NOT_ATTENDED');
      return {
        driveId: c.driveId,
        eligibility: c.eligibility,
        invited: c.inviteStatus !== 'NOT_INVITED',
        response: c.response,
        staffStatus: c.staffStatus,
        attended,
        cells,
        outcome: attended ? outcome : '—',
        failedAt: attended && failedAt ? failedAt.name : null,
      };
    });
    const attendedEntries = entries.filter((e) => e.attended);
    const roundsAttended = attendedEntries.reduce((a, e) => a + e.cells.filter((x) => x === 'SELECTED' || x === 'NOT_SELECTED').length, 0);
    const roundsCleared = attendedEntries.reduce((a, e) => a + e.cells.filter((x) => x === 'SELECTED').length, 0);
    const selectedIn = attendedEntries.filter((e) => e.outcome === 'FINAL_SELECTED');
    const notSelected = attendedEntries.filter((e) => e.outcome === 'NOT_SELECTED').length;
    const inProgress = attendedEntries.filter((e) => e.outcome === 'IN_PROGRESS').length;
    const drops = new Map<string, number>();
    for (const e of attendedEntries) if (e.failedAt) drops.set(e.failedAt, (drops.get(e.failedAt) ?? 0) + 1);
    const dropRound = [...drops.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const engaged = ENGAGED.includes(p.status);
    const placement = selectedIn.length ? 'Placed' : inProgress ? 'In progress' : attendedEntries.length ? 'Not placed' : engaged ? 'Not attended' : 'Not participating';
    const st = strengthOf({ attended: attendedEntries.length, selected: selectedIn.length, notSelected, roundsAttended, roundsCleared, dropRound });
    return {
      userId: u.id,
      roll: u.rollNumber ?? '',
      name: u.name,
      email: u.email,
      phone: u.mobile ?? '',
      gender: u.gender ? u.gender.charAt(0) + u.gender.slice(1).toLowerCase() : '',
      degreeId: u.degree?.id ?? '',
      degree: u.degree?.shortName ?? '—',
      departmentId: u.department?.id ?? '',
      department: u.department?.name ?? '—',
      departmentName: u.department?.name ?? '',
      sectionId: u.section?.id ?? '',
      section: u.section?.name ?? '—',
      batchId: u.batch?.id ?? '',
      batch: u.batch?.label ?? '—',
      participation: STATUS_LABEL[p.status],
      participationKey: p.status,
      interested: engaged,
      respondedAt: p.respondedAt?.toISOString() ?? null,
      registration: !reg ? 'Not started' : submitted ? 'Submitted' : 'In progress',
      review: submitted ? (REVIEW_LABEL[rs] ?? rs) : '—',
      verified: submitted ? (rs === 'VERIFIED' || rs === 'APPROVED' ? 'Verified' : 'Not verified') : '—',
      confirmed: submitted ? (rs === 'APPROVED' ? 'Confirmed' : 'Not confirmed') : '—',
      cgpa: num(reg?.cgpa),
      sslc: num(reg?.tenthPct),
      hslc: num(reg?.twelfthPct),
      arrears: reg?.activeBacklogs ?? null,
      resume: reg?.resumeKey ? 'Yes' : 'No',
      eligible: entries.filter((e) => e.eligibility === 'ELIGIBLE').length,
      invited: entries.filter((e) => e.invited).length,
      accepted: entries.filter((e) => e.response === 'ACCEPTED').length,
      declined: entries.filter((e) => e.response === 'DECLINED').length,
      approved: entries.filter((e) => e.staffStatus === 'APPROVED').length,
      attended: attendedEntries.length,
      roundsAttended,
      roundsCleared,
      clearRate: roundsAttended ? Math.round((roundsCleared / roundsAttended) * 100) : null,
      selected: selectedIn.length,
      selectedCompanies: selectedIn.map((e) => driveName.get(e.driveId) ?? ''),
      notSelected,
      inProgress,
      dropRound,
      placement,
      strength: st.strength,
      strengthNote: st.note,
      drives: entries,
    };
  });

  return {
    season: { name: season.name },
    generatedAt: clock.now().toISOString(),
    canExport: ctx.access.perms.has('placement.reports.export'),
    students,
    drives: drives.map((d) => ({ ...shapeDrive(d), rounds: roundsBy.get(d.id)!.map((r) => ({ no: r.no, name: r.name })) })),
  };
}

// ───────────────────────────── Reports page (any batches) ─────────────────────────────

/** Where a student ended up — one status, most advanced first. */
const PLACEMENT = {
  PLACED: 'Placed',
  IN_PROGRESS: 'In drives now',
  NOT_PLACED: 'Attended, not placed',
  NO_DRIVE: 'Confirmed, no drive attended',
  REGISTRATION: 'Registration pending',
  NOT_INTERESTED: 'Not interested',
  NO_RESPONSE: 'No response',
  NOT_IN_SEASON: 'Not in a season',
} as const;
export type PlacementCode = keyof typeof PLACEMENT;

const idList = z.preprocess((v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []), z.array(z.string().trim().min(1).max(40)).max(60));
export const datasetInput = z.object({ batchIds: idList });

/** Batches with placement data (in the viewer's scope), companies and job roles — for the Reports filters. */
export async function reportsOptions(ctx: Ctx) {
  const scope = userScopeWhere(ctx, 'placement.reports.view');
  const [withData, companies, drives] = await Promise.all([
    prisma.user.groupBy({ by: ['batchId'], where: { AND: [{ collegeId: ctx.collegeId, kind: 'STUDENT', deletedAt: null, participations: { some: {} } }, scope] }, _count: { _all: true } }),
    prisma.placementCompany.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, select: { roles: true, role: true } }),
  ]);
  const roles = new Set<string>();
  for (const d of drives) for (const r of driveRoles(d)) roles.add(r);
  return {
    batches: withData.filter((b) => b.batchId).map((b) => ({ id: b.batchId!, students: b._count._all })),
    companies,
    roles: [...roles].sort((a, b) => a.localeCompare(b)),
    canExport: ctx.access.perms.has('placement.reports.export'),
  };
}

/**
 * Every student of the chosen batches (default: every batch with placement data), in the viewer's scope, with where
 * they stand — interest, registration, the drives they took part in (round by round, where they went out) and their
 * offers (company, role, package) — plus every drive with its rounds. The Reports page slices this many ways.
 */
export async function reportsDataset(ctx: Ctx, q: z.infer<typeof datasetInput>) {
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
      gender: true,
      degree: { select: { id: true, shortName: true, durationYears: true } },
      department: { select: { id: true, code: true, name: true } },
      section: { select: { id: true, name: true } },
      batch: { select: { id: true, label: true, status: true, admissionYear: true } },
    },
    orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
  });
  const ids = users.map((u) => u.id);
  const [parts, driveRows] = await Promise.all([
    prisma.placementParticipation.findMany({
      where: { collegeId: ctx.collegeId, userId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userId: true, status: true, reasonCode: true, registration: { select: { confirmedAt: true, reviewStatus: true, cgpa: true, activeBacklogs: true } } },
    }),
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, orderBy: { driveDate: 'desc' } }),
  ]);
  // A student's latest season is the one that counts.
  const partOf = new Map<string, (typeof parts)[number]>();
  for (const p of parts) if (!partOf.has(p.userId)) partOf.set(p.userId, p);
  const cands = await prisma.placementDriveCandidate.findMany({ where: { participationId: { in: [...partOf.values()].map((p) => p.id) } } });
  const byUser = new Map<string, typeof cands>();
  for (const c of cands) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
  const driveOf = new Map(driveRows.map((d) => [d.id, d]));
  const roundsBy = new Map(driveRows.map((d) => [d.id, roundsOf(d)]));
  const coding = await codingSummaries(ctx.collegeId, ids);

  const students = users.map((u) => {
    const p = partOf.get(u.id);
    const reg = p?.registration;
    const submitted = !!reg?.confirmedAt;
    const verified = submitted && (reg!.reviewStatus === 'VERIFIED' || reg!.reviewStatus === 'APPROVED');
    const confirmed = submitted && reg!.reviewStatus === 'APPROVED';
    const drives = (byUser.get(u.id) ?? [])
      .filter((c) => driveOf.has(c.driveId))
      .map((c) => {
        const d = driveOf.get(c.driveId)!;
        const rounds = roundsBy.get(c.driveId)!;
        const cells = rounds.map((r) => cell(rounds, c, r.no));
        const attended = c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
        const outcome = attended ? finalOutcome(rounds, c) : '—';
        const outAt = rounds.findIndex((_, i) => cells[i] === 'NOT_SELECTED' || cells[i] === 'NOT_ATTENDED');
        const last = rounds[rounds.length - 1];
        const offer = last ? (c.results as Record<string, { role?: string; ctc?: string }> | null)?.[String(last.no)] : undefined;
        const roles = driveRoles(d);
        return {
          driveId: c.driveId,
          eligible: c.eligibility === 'ELIGIBLE',
          // Why not eligible (the first criterion missed), why the staff turned them down, and kept out (flagged).
          reason: c.eligibility === 'ELIGIBLE' ? null : (c.reason ?? (c.eligibility === 'UNABLE_TO_ASSESS' ? 'Couldn’t be checked — details missing' : null)),
          staffReason: c.staffStatus === 'REJECTED' ? (c.staffReason ?? null) : null,
          flagged: !!c.flagged,
          invited: c.inviteStatus !== 'NOT_INVITED',
          response: c.response,
          approval: c.staffStatus,
          attended,
          cells,
          outcome,
          out: attended && outAt >= 0 ? { no: rounds[outAt]!.no, name: rounds[outAt]!.name, absent: cells[outAt] === 'NOT_ATTENDED' } : null,
          // The package recorded with the offer; else the drive's own package when it's one fixed figure.
          offer: outcome === 'FINAL_SELECTED' ? { role: offer?.role || (roles.length === 1 ? roles[0]! : roles.join(' / ')), roleRecorded: !!offer?.role || roles.length === 1, ctc: offer?.ctc ? Number(offer.ctc) : fixedPackage(d) } : null,
        };
      });
    const went = drives.filter((x) => x.attended);
    const offers = went.filter((x) => x.offer).map((x) => ({ driveId: x.driveId, ...x.offer! }));
    const inProgress = went.some((x) => x.outcome === 'IN_PROGRESS');
    const status: PlacementCode = !p
      ? 'NOT_IN_SEASON'
      : offers.length
        ? 'PLACED'
        : inProgress
          ? 'IN_PROGRESS'
          : went.length
            ? 'NOT_PLACED'
            : p.status === 'NOT_INTERESTED'
              ? 'NOT_INTERESTED'
              : p.status === 'NOT_DECIDED'
                ? 'NO_RESPONSE'
                : confirmed
                  ? 'NO_DRIVE'
                  : 'REGISTRATION';
    const roundsAttended = went.reduce((a, x) => a + x.cells.filter((v) => v === 'SELECTED' || v === 'NOT_SELECTED').length, 0);
    const roundsCleared = went.reduce((a, x) => a + x.cells.filter((v) => v === 'SELECTED').length, 0);
    const drops = new Map<string, number>();
    for (const x of went) if (x.out) drops.set(x.out.name, (drops.get(x.out.name) ?? 0) + 1);
    const dropRound = [...drops.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const st = strengthOf({ attended: went.length, selected: offers.length, notSelected: went.filter((x) => x.outcome === 'NOT_SELECTED').length, roundsAttended, roundsCleared, dropRound });
    return {
      userId: u.id,
      name: u.name,
      image: u.image ?? null,
      roll: u.rollNumber ?? '',
      email: u.email,
      phone: u.mobile ?? '',
      gender: u.gender ? u.gender.charAt(0) + u.gender.slice(1).toLowerCase() : '',
      batchId: u.batch?.id ?? '',
      batch: u.batch?.label ?? '—',
      passedOut: u.batch?.status === 'GRADUATED',
      degreeId: u.degree?.id ?? '',
      degree: u.degree?.shortName ?? '—',
      departmentId: u.department?.id ?? '',
      department: u.department?.name ?? '—',
      departmentName: u.department?.name ?? '',
      sectionId: u.section?.id ?? '',
      section: u.section?.name ?? '—',
      interest: !p ? 'NOT_IN_SEASON' : p.status === 'NOT_INTERESTED' ? 'NOT_INTERESTED' : p.status === 'NOT_DECIDED' ? 'NO_RESPONSE' : 'INTERESTED',
      reason: p?.status === 'NOT_INTERESTED' && p.reasonCode ? REASON_LABEL[p.reasonCode] : null,
      registered: submitted,
      verified,
      confirmed,
      cgpa: num(reg?.cgpa),
      arrears: reg?.activeBacklogs ?? null,
      status,
      statusLabel: PLACEMENT[status],
      drives,
      offers,
      roundsAttended,
      roundsCleared,
      strength: st.strength,
      /** Coding analytics in one line per platform (null when the student added no coding username). */
      coding: coding.get(u.id) ?? null,
    };
  });

  return {
    generatedAt: clock.now().toISOString(),
    canExport: ctx.access.perms.has('placement.reports.export'),
    statuses: PLACEMENT,
    students,
    drives: driveRows.map((d) => ({ ...shapeDrive(d), roles: driveRoles(d), rounds: roundsBy.get(d.id)!.map((r) => ({ no: r.no, name: r.name })) })),
  };
}
