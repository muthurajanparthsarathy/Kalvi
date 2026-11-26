/**
 * Placement Hub — drive workspace (requirements §9–10).
 *   Approve candidates · Student status · Round schedule · Update round results · View round results.
 * Student response (Pending / Accepted / Declined) and staff approval (Pending / Approved / Rejected) stay separate,
 * and both stay separate from round outcomes. Round 1 = accepted + approved candidates still in the pool;
 * later rounds = students selected in the previous round.
 */
import type { PlacementDrive, PlacementDriveCandidate, Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { pageMeta } from '../../lib/list.js';
import { sendDriveEmail } from '../../services/emails.js';
import { CATALOG } from './catalog.js';
import { driveCode, driveStatus, durationText, invite, labelsFor, roundSchema, scheduleSchema, type Round } from './drives.js';
import { evaluate, readCriteria, type Reason } from './eligibility.js';
import { identityOf, userInclude, type Ctx } from './hub.js';
import { readProfile } from './profile.js';
import { codingDetails, codingSummaries, type CodingSummary } from './coding.js';

/**
 * A student's result in one round. `result` is the latest saved mark (a draft until published); `notified` is what
 * the student was told when the round was published. Everything outside the marking page reads `notified`.
 */
/** `role` and `ctc` (package, lakhs per annum) are the offer — kept on a Selected result in the drive's last round. */
type Result = { result?: Decision; score?: string; remarks?: string; role?: string; ctc?: string; updatedAt: string; notified?: string };
/** A student's result in a round: Selected, Not selected, or Not attended (absent). */
type Decision = 'SELECTED' | 'NOT_SELECTED' | 'NOT_ATTENDED';
const DECISIONS: string[] = ['SELECTED', 'NOT_SELECTED', 'NOT_ATTENDED'];
type Results = Record<string, Result>;
type StoredRound = Round & { schedule: z.infer<typeof scheduleSchema>; resultsPublishedAt: string | null };

async function driveOr404(ctx: Ctx, id: string) {
  const d = await prisma.placementDrive.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!d) throw errors.notFound('Drive');
  return d;
}
export function roundsOf(d: PlacementDrive): StoredRound[] {
  const raw = Array.isArray(d.rounds) ? (d.rounds as Array<Record<string, unknown>>) : [];
  return raw
    .map((r) => {
      const p = roundSchema.safeParse(r);
      return p.success ? { ...p.data, schedule: scheduleSchema.parse(p.data.schedule ?? {}), resultsPublishedAt: (r.resultsPublishedAt as string | null | undefined) ?? null } : null;
    })
    .filter((r): r is StoredRound => !!r)
    .sort((a, b) => a.no - b.no);
}
const resultsOf = (c: Pick<PlacementDriveCandidate, 'results'>) => (c.results && typeof c.results === 'object' ? (c.results as Results) : {});
/** The published result for a round — drafts don't count until they're published. */
const publishedOf = (c: Pick<PlacementDriveCandidate, 'results'>, roundNo: number) => {
  const told = resultsOf(c)[String(roundNo)]?.notified;
  return told && DECISIONS.includes(told) ? (told as Decision) : undefined;
};

/** A drive's job roles (older drives kept a single comma-joined role). */
export const driveRoles = (d: Pick<PlacementDrive, 'roles' | 'role'>) => (d.roles.length ? d.roles : d.role ? d.role.split(',').map((x) => x.trim()).filter(Boolean) : []);

/** Who takes part in a round. */
function inRound(rounds: StoredRound[], c: PlacementDriveCandidate, roundNo: number): boolean {
  const idx = rounds.findIndex((r) => r.no === roundNo);
  if (idx < 0) return false;
  if (idx === 0) return c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
  // Later rounds take students whose selection in the round before has been published.
  return publishedOf(c, rounds[idx - 1]!.no) === 'SELECTED';
}
type Cell = Decision | 'NOT_UPDATED' | 'NOT_PARTICIPATED';
export function cell(rounds: StoredRound[], c: PlacementDriveCandidate, roundNo: number): Cell {
  const told = publishedOf(c, roundNo);
  if (told) return told;
  return inRound(rounds, c, roundNo) ? 'NOT_UPDATED' : 'NOT_PARTICIPATED';
}
export function finalOutcome(rounds: StoredRound[], c: PlacementDriveCandidate): 'FINAL_SELECTED' | 'NOT_SELECTED' | 'NOT_PARTICIPATED' | 'IN_PROGRESS' | '—' {
  if (!rounds.length) return '—';
  const cells = rounds.map((r) => cell(rounds, c, r.no));
  if (cells[cells.length - 1] === 'SELECTED') return 'FINAL_SELECTED';
  if (cells.includes('NOT_SELECTED') || cells.includes('NOT_ATTENDED')) return 'NOT_SELECTED';
  if (cells[0] === 'NOT_PARTICIPATED') return 'NOT_PARTICIPATED';
  return 'IN_PROGRESS';
}

const userSel = { id: true, name: true, image: true, email: true, alternateEmail: true, rollNumber: true, batchId: true, departmentId: true, degreeId: true, sectionId: true, degree: { select: { shortName: true, level: true } }, department: { select: { code: true, name: true } }, batch: { select: { label: true } }, section: { select: { name: true } } } satisfies Prisma.UserSelect;
type U = Prisma.UserGetPayload<{ select: typeof userSel }>;

async function candidatesWithUsers(ctx: Ctx, driveId: string, where: Prisma.PlacementDriveCandidateWhereInput = {}) {
  const rows = await prisma.placementDriveCandidate.findMany({ where: { driveId, ...where }, orderBy: { createdAt: 'asc' } });
  const users = await prisma.user.findMany({ where: { AND: [{ id: { in: rows.map((r) => r.userId) } }, userScopeWhere(ctx, 'placement.applications.view')] }, select: userSel });
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows.filter((r) => byId.has(r.userId)).map((r) => ({ c: r, u: byId.get(r.userId)! }));
}

/** A student as every workspace list shows them; `image` is their profile photo, if they have one. */
const person = (u: U) => ({ userId: u.id, name: u.name, image: u.image ?? null, roll: u.rollNumber, degree: u.degree?.shortName ?? '—', department: u.department?.name ?? '—', section: u.section?.name ?? '—', batch: u.batch?.label ?? '—' });

/** Drive email + inbox to one student (college address and alternate email). */
async function tell(d: PlacementDrive, u: U, subject: string, intro: string, facts: Array<[string, string]>, lines: string[] = []) {
  await notify({ collegeId: d.collegeId, userIds: [u.id], moduleKey: 'placement', eventKey: 'placement.drive_update', title: subject, body: intro, href: `/me/placement/drives/${d.id}` });
  const to = [u.email, ...(u.alternateEmail && u.alternateEmail.toLowerCase() !== u.email.toLowerCase() ? [u.alternateEmail] : [])];
  let ok = false;
  for (const addr of to) {
    const r = await sendDriveEmail({ collegeId: d.collegeId, userId: u.id, to: addr, name: u.name, subject, intro, facts, lines, cta: { label: 'Open the drive', url: `${env.appUrl}/me/placement/drives/${d.id}` }, template: 'placement_drive_update', driveId: d.id }).catch(() => null);
    ok ||= r?.status === 'SENT';
  }
  return ok;
}

// ───────────────────────────── Approve candidates / Student status ─────────────────────────────

/** Who is nearly eligible, from their marks now: saved results only say what was missed. Only `rows` can come out true. */
async function nearlyCheck(ctx: Ctx, d: PlacementDrive, rows: Array<{ c: PlacementDriveCandidate; u: U }>) {
  const [L, regs] = await Promise.all([
    labelsFor(ctx.collegeId),
    prisma.placementRegistration.findMany({ where: { participationId: { in: rows.map(({ c }) => c.participationId) } }, select: { participationId: true, profile: true } }),
  ]);
  const criteria = readCriteria(d.criteria);
  const profiles = new Map(regs.map((r) => [r.participationId, r.profile]));
  return (c: PlacementDriveCandidate, u: U, coding: CodingSummary | null) => {
    const pg = u.degree?.level === 'PG';
    return profiles.has(c.participationId) && evaluate({ batchId: u.batchId, degreeId: u.degreeId, departmentId: u.departmentId, pgStudent: pg }, readProfile(profiles.get(c.participationId), pg), criteria, L, coding).nearly;
  };
}

export const resumesInput = z.object({ userIds: z.array(z.string().min(1).max(40)).min(1, 'Select students first').max(500) });

/**
 * All candidates → Download resumes: the ticked students' registrations (on this drive, in the viewer's reach), for
 * resumes made in the browser in one template — every student's in the same design, for the company.
 */
export async function resumes(ctx: Ctx, driveId: string, input: z.infer<typeof resumesInput>) {
  const d = await driveOr404(ctx, driveId);
  const rows = await candidatesWithUsers(ctx, driveId, { userId: { in: [...new Set(input.userIds)] } });
  const [regs, users] = await Promise.all([
    prisma.placementRegistration.findMany({ where: { participationId: { in: rows.map((r) => r.c.participationId) } }, select: { participationId: true, profile: true } }),
    prisma.user.findMany({ where: { id: { in: rows.map((r) => r.u.id) } }, include: userInclude }),
  ]);
  const regOf = new Map(regs.map((r) => [r.participationId, r.profile]));
  const items = rows.map(({ c, u }) => {
    const full = users.find((x) => x.id === u.id)!;
    const raw = regOf.get(c.participationId);
    return { userId: u.id, roll: u.rollNumber, registered: raw !== undefined, identity: identityOf(full), profile: readProfile(raw, full.degree?.level === 'PG') };
  });
  await audit(
    { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, source: 'web' },
    { action: 'drive.resumes_downloaded', entityType: 'placement_drive', entityId: d.id, summary: `downloaded ${items.length} resume${items.length === 1 ? '' : 's'} for the ${d.company} drive` },
  );
  return { drive: { company: d.company, code: driveCode(d.id) }, gpaScale: CATALOG.gpaScale, items };
}

export const candidatesInput = z.object({
  filter: z.enum(['all', 'eligible', 'ineligible', 'unable', 'accepted', 'declined', 'approved', 'rejected', 'flagged', 'status']).default('all'),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
});

const FILTER: Record<z.infer<typeof candidatesInput>['filter'], Prisma.PlacementDriveCandidateWhereInput> = {
  all: {},
  eligible: { eligibility: 'ELIGIBLE' },
  ineligible: { eligibility: 'INELIGIBLE' },
  unable: { eligibility: 'UNABLE_TO_ASSESS' },
  accepted: { response: 'ACCEPTED' },
  declined: { response: 'DECLINED' },
  approved: { staffStatus: 'APPROVED' },
  rejected: { staffStatus: 'REJECTED' },
  flagged: { flagged: true },
  // Student status: only students who accepted the invitation.
  status: { response: 'ACCEPTED' },
};

export async function candidates(ctx: Ctx, driveId: string, q: z.infer<typeof candidatesInput>) {
  const d = await driveOr404(ctx, driveId);
  const all = await candidatesWithUsers(ctx, driveId);
  const tabs = Object.fromEntries(
    (Object.keys(FILTER) as Array<keyof typeof FILTER>).map((k) => {
      const w = FILTER[k];
      return [k, all.filter(({ c }) => Object.entries(w).every(([key, v]) => (c as unknown as Record<string, unknown>)[key] === v)).length];
    }),
  );
  const w = FILTER[q.filter];
  let rows = all.filter(({ c }) => Object.entries(w).every(([key, v]) => (c as unknown as Record<string, unknown>)[key] === v));
  if (q.q) {
    const s = q.q.toLowerCase();
    rows = rows.filter(({ u }) => u.name.toLowerCase().includes(s) || (u.rollNumber ?? '').toLowerCase().includes(s));
  }
  rows.sort((a, b) => (a.u.rollNumber ?? a.u.name).localeCompare(b.u.rollNumber ?? b.u.name));
  const rounds = roundsOf(d);
  const page = rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  const [coding, detail, isNearly] = await Promise.all([
    codingSummaries(ctx.collegeId, page.map(({ u }) => u.id)),
    codingDetails(ctx.collegeId, page.filter(({ c }) => c.eligibility === 'ELIGIBLE').map(({ u }) => u.id)),
    nearlyCheck(ctx, d, page.filter(({ c }) => c.eligibility === 'INELIGIBLE')),
  ]);
  return {
    tabs,
    items: page.map(({ c, u }) => ({
      ...person(u),
      nearly: isNearly(c, u, coding.get(u.id) ?? null),
      markedAt: c.markedEligibleAt?.toISOString() ?? null,
      markedBy: c.markedEligibleBy,
      /** Coding analytics in one line per platform (null when the student added no coding username). */
      coding: coding.get(u.id) ?? null,
      /** Levels and problem types site by site, for the coding filters (eligible students only). */
      codingDetail: detail.get(u.id) ?? null,
      candidateId: c.id,
      eligibility: c.eligibility,
      reason: c.reason,
      reasons: (c.reasons ?? []) as unknown as Reason[],
      criteriaVersion: c.criteriaVersion,
      inviteStatus: c.inviteStatus,
      invitedAt: c.invitedAt?.toISOString() ?? null,
      response: c.response,
      respondedAt: c.respondedAt?.toISOString() ?? null,
      staffStatus: c.staffStatus,
      staffReason: c.staffReason,
      flagged: c.flagged,
      flagReason: c.flagReason,
      outcome: finalOutcome(rounds, c),
    })),
    ...pageMeta(q, rows.length),
  };
}

export const markEligibleInput = z.object({ userIds: z.array(z.string().min(1).max(40)).min(1, 'Select students first').max(500), marked: z.boolean() });

/**
 * Nearly eligible → Mark as eligible: the cell takes students who only just miss the criteria into the eligible list, and
 * from then on they're treated like anyone eligible. What they miss stays on record, so the list can still say why they
 * weren't eligible. `marked: false` puts a student back, as long as they haven't been sent the mail.
 */
export async function markEligible(ctx: Ctx, driveId: string, input: z.infer<typeof markEligibleInput>) {
  const d = await driveOr404(ctx, driveId);
  if (driveStatus(d) === 'COMPLETED') throw errors.conflict('This drive has finished');
  const rows = await candidatesWithUsers(ctx, driveId, { userId: { in: [...new Set(input.userIds)] } });
  const [coding, isNearly] = await Promise.all([codingSummaries(ctx.collegeId, rows.map(({ u }) => u.id)), nearlyCheck(ctx, d, rows)]);
  const near = (x: (typeof rows)[number]) => isNearly(x.c, x.u, coding.get(x.u.id) ?? null);
  const now = clock.now();
  const skipped: string[] = [];
  const updated: Array<{ userId: string; eligibility: string; nearly: boolean; markedAt: string | null; markedBy: string | null }> = [];
  for (const x of rows) {
    const { c, u } = x;
    if (input.marked) {
      if (c.eligibility !== 'INELIGIBLE' || !near(x)) {
        skipped.push(`${u.name}: not nearly eligible`);
        continue;
      }
      updated.push({ userId: u.id, eligibility: 'ELIGIBLE', nearly: false, markedAt: now.toISOString(), markedBy: ctx.user.name });
      continue;
    }
    if (!c.markedEligibleAt || c.inviteStatus !== 'NOT_INVITED') {
      skipped.push(`${u.name}: ${c.markedEligibleAt ? 'already has the mail' : 'wasn’t marked eligible'}`);
      continue;
    }
    const reasons = c.reasons as unknown as Reason[];
    const eligibility = reasons.some((r) => r.status === 'fail') ? 'INELIGIBLE' : reasons.some((r) => r.status === 'unknown') ? 'UNABLE_TO_ASSESS' : 'ELIGIBLE';
    updated.push({ userId: u.id, eligibility, nearly: eligibility === 'INELIGIBLE' && near(x), markedAt: null, markedBy: null });
  }
  await Promise.all(
    updated.map((x) => prisma.placementDriveCandidate.updateMany({ where: { driveId, userId: x.userId }, data: { eligibility: x.eligibility, markedEligibleAt: input.marked ? now : null, markedEligibleBy: x.markedBy } })),
  );
  if (updated.length) {
    const students = `${updated.length} student${updated.length === 1 ? '' : 's'}`;
    await audit(
      { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: input.userIds.length > 1 ? 'bulk' : 'web' },
      { action: input.marked ? 'drive.marked_eligible' : 'drive.unmarked_eligible', entityType: 'placement_drive', entityId: d.id, summary: input.marked ? `marked ${students} eligible for the ${d.company} drive` : `moved ${students} back to not eligible for the ${d.company} drive` },
    );
  }
  return { updated, skipped };
}

export const sendMailInput = z.object({ userIds: z.array(z.string().min(1).max(40)).min(1, 'Select students first').max(100), resend: z.boolean().default(false) });

/**
 * All candidates → Send mail: the drive invitation, with Accept / Decline, to the students the cell filtered and
 * chose. From then on they're the drive's finalized candidates. Anyone who already has it is left out, so sending
 * twice is harmless; a student whose email failed can be sent it again. `resend` is the cell asking for that: it goes
 * again to students who have it, unless they've replied.
 */
export async function sendMail(ctx: Ctx, driveId: string, input: z.infer<typeof sendMailInput>) {
  const d = await driveOr404(ctx, driveId);
  if (driveStatus(d) === 'COMPLETED') throw errors.conflict('This drive has finished');
  const [rows, L] = await Promise.all([candidatesWithUsers(ctx, driveId, { userId: { in: input.userIds } }), labelsFor(ctx.collegeId)]);
  let sent = 0;
  let failed = 0;
  const skipped: string[] = [];
  for (const { c, u } of rows) {
    const replied = c.response !== 'PENDING' || c.staffStatus !== 'PENDING';
    const stop = c.inviteStatus === 'SENT' && !input.resend ? 'already has the mail' : c.inviteStatus === 'SENT' && replied ? 'already replied' : c.eligibility !== 'ELIGIBLE' ? 'not eligible' : c.flagged ? 'flagged for review' : null;
    if (stop) {
      skipped.push(`${u.name}: ${stop}`);
      continue;
    }
    if (await invite(d, c.id, u, L)) sent++;
    else failed++;
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: input.userIds.length > 1 ? 'bulk' : 'web' }, { action: 'drive.mail_sent', entityType: 'placement_drive', entityId: driveId, summary: `${input.resend ? 'sent again' : 'sent'} the ${d.company} drive mail to ${sent} student${sent === 1 ? '' : 's'}${failed ? ` (${failed} failed)` : ''}`, after: { userIds: input.userIds } });
  return { sent, failed, skipped };
}

export const decideInput = z.object({ userIds: z.array(z.string()).min(1).max(1000), decision: z.enum(['APPROVED', 'REJECTED', 'PENDING']), reason: z.string().trim().max(300).optional() });

/** Staff approve / reject students for this drive (after they accept). Students are told, and the email is logged. */
export async function decide(ctx: Ctx, driveId: string, input: z.infer<typeof decideInput>) {
  const d = await driveOr404(ctx, driveId);
  if (input.decision === 'REJECTED' && !input.reason) throw errors.validation('Say why they’re not approved', [{ path: 'reason', message: 'The student sees this reason' }]);
  const rows = (await candidatesWithUsers(ctx, driveId, { userId: { in: input.userIds } }));
  let updated = 0;
  const skipped: string[] = [];
  for (const { c, u } of rows) {
    // A student who was never mailed knows nothing of this drive, so there's nothing to tell them yet.
    if (input.decision !== 'PENDING' && c.inviteStatus === 'NOT_INVITED') {
      skipped.push(`${u.name}: hasn’t been sent the mail`);
      continue;
    }
    if (input.decision === 'APPROVED' && (c.response !== 'ACCEPTED' || c.flagged || c.eligibility !== 'ELIGIBLE')) {
      skipped.push(`${u.name}: ${c.flagged ? 'flagged for review' : c.response !== 'ACCEPTED' ? 'hasn’t accepted' : 'not eligible'}`);
      continue;
    }
    if (c.staffStatus === input.decision) continue;
    await prisma.placementDriveCandidate.update({ where: { id: c.id }, data: { staffStatus: input.decision, staffReason: input.decision === 'REJECTED' ? input.reason : null, reviewedAt: clock.now(), reviewedById: ctx.userId } });
    if (input.decision !== 'PENDING') {
      await tell(
        d,
        u,
        input.decision === 'APPROVED' ? `You’re approved for the ${d.company} drive` : `${d.company} drive — not approved`,
        input.decision === 'APPROVED' ? 'The placement cell approved your participation. Round schedules will follow.' : `The placement cell did not approve your participation: ${input.reason}`,
        [['Company', d.company], ['Dates', durationText(d)], ['Location', d.venue ?? '']],
      );
    }
    updated++;
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: input.userIds.length > 1 ? 'bulk' : 'web' }, { action: `drive.candidate.${input.decision.toLowerCase()}`, entityType: 'placement_drive', entityId: driveId, summary: `${input.decision === 'APPROVED' ? 'approved' : input.decision === 'REJECTED' ? 'rejected' : 'reset'} ${updated} candidate${updated === 1 ? '' : 's'} for ${d.company}`, after: { userIds: input.userIds, reason: input.reason ?? null } });
  return { updated, skipped };
}

// ───────────────────────────── Round schedule ─────────────────────────────

/**
 * Where each round stands: its participants, how many have a published Selected / Not selected, and whether it's
 * finished (everyone has one). A round opens for results once the round before is finished (the first is always open).
 * Counts every candidate of the drive, whatever the viewer's scope — a round is finished for everyone or no one.
 */
function progressOf(rs: StoredRound[], cands: PlacementDriveCandidate[]) {
  const out = rs.map((r) => {
    const cells = cands.map((c) => cell(rs, c, r.no)).filter((x) => x !== 'NOT_PARTICIPATED');
    const decided = cells.filter((x) => DECISIONS.includes(x)).length;
    return { no: r.no, name: r.name, participants: cells.length, decided, complete: cells.length > 0 && decided === cells.length, open: true };
  });
  out.forEach((r, i) => (r.open = i === 0 || out[i - 1]!.complete));
  return out;
}

export async function rounds(ctx: Ctx, driveId: string) {
  const d = await driveOr404(ctx, driveId);
  const rs = roundsOf(d);
  const cands = await prisma.placementDriveCandidate.findMany({ where: { driveId } });
  const progress = progressOf(rs, cands);
  return { rounds: rs.map((r, i) => ({ ...r, participants: progress[i]!.participants, decided: progress[i]!.decided, complete: progress[i]!.complete, open: progress[i]!.open })) };
}

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** "HH:MM" from minutes (past midnight runs on as 24:xx, which still sorts after the day's times). */
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** When a round ends: its end time, or an hour after it starts. */
const endOf = (s: { startTime: string; endTime: string }) => s.endTime || fromMin(toMin(s.startTime) + 60);
/** "14:30" → "2:30 PM". */
const time12 = (t: string) => {
  const m = toMin(t) % (24 * 60);
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const dayOf = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : null);
/** 2026-10-08 → 8 Oct 2026. */
const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** A full http(s) link with a host, e.g. https://meet.google.com/abc. */
const validLink = (v: string) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
};

export const scheduleInput = scheduleSchema.pick({ date: true, startTime: true, endTime: true, mode: true, venue: true, link: true, instructions: true }).extend({ notify: z.boolean().default(true) });

/** Schedule a round (venue or meeting link) and tell its participants. Clashes for the same student are refused. */
export async function scheduleRound(ctx: Ctx, driveId: string, roundNo: number, input: z.infer<typeof scheduleInput>) {
  const d = await driveOr404(ctx, driveId);
  const rs = roundsOf(d);
  const round = rs.find((r) => r.no === roundNo);
  if (!round) throw errors.notFound('Round');
  const issues: Array<{ path: string; message: string }> = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) issues.push({ path: 'date', message: 'Choose the date' });
  if (!/^\d{2}:\d{2}$/.test(input.startTime)) issues.push({ path: 'startTime', message: 'Choose the start time' });
  if (input.endTime && (!/^\d{2}:\d{2}$/.test(input.endTime) || toMin(input.endTime) <= toMin(input.startTime))) issues.push({ path: 'endTime', message: 'End time is after the start time' });
  if (!input.mode) issues.push({ path: 'mode', message: 'Choose the mode' });
  if (/online/i.test(input.mode) ? !input.link : !input.venue) issues.push({ path: /online/i.test(input.mode) ? 'link' : 'venue', message: /online/i.test(input.mode) ? 'Add the meeting link' : 'Add the venue' });
  if (input.link && !validLink(input.link)) issues.push({ path: 'link', message: 'Enter a full link, e.g. https://meet.google.com/abc-defg-hij' });
  if (!issues.length) {
    // Inside the drive's dates.
    const from = dayOf(d.driveDate);
    const until = dayOf(d.heldUntil) ?? from;
    if (from && until && (input.date < from || input.date > until)) issues.push({ path: 'date', message: `The drive runs ${durationText(d)} — pick a date in that range` });
    // In order with the drive's other scheduled rounds: it starts once every earlier round has ended (the same day is
    // fine) and ends before any later round starts. A round without an end time counts as an hour long.
    const start = `${input.date} ${input.startTime}`;
    const end = `${input.date} ${endOf(input)}`;
    for (const r of rs) {
      const s = r.schedule;
      if (r.no === roundNo || s.status !== 'SCHEDULED' || !s.date || !s.startTime) continue;
      const name = `Round ${r.no} · ${r.name}`;
      if (r.no < roundNo && start < `${s.date} ${endOf(s)}`) {
        issues.push(
          input.date < s.date
            ? { path: 'date', message: `${name} is on ${dayText(s.date)} — pick that day or a later one` }
            : { path: 'startTime', message: `${name} ends at ${time12(endOf(s))} on ${dayText(s.date)} — start this round at ${time12(endOf(s))} or later` },
        );
      } else if (r.no > roundNo && end > `${s.date} ${s.startTime}`) {
        issues.push(
          input.date > s.date
            ? { path: 'date', message: `${name} is on ${dayText(s.date)} — pick that day or an earlier one` }
            : input.startTime >= s.startTime
              ? { path: 'startTime', message: `${name} starts at ${time12(s.startTime)} on ${dayText(s.date)} — this round has to finish before it` }
              : { path: input.endTime ? 'endTime' : 'startTime', message: `${name} starts at ${time12(s.startTime)} — end this round by then${input.endTime ? '' : ' (add an end time, or start earlier)'}` },
        );
      }
    }
  }
  if (issues.length) throw errors.validation(issues[0]!.message, issues);

  // Clash check: the same student in another scheduled round (any drive) that overlaps.
  const cands = await prisma.placementDriveCandidate.findMany({ where: { driveId } });
  const mine = new Set(cands.filter((c) => inRound(rs, c, roundNo)).map((c) => c.userId));
  const a0 = toMin(input.startTime);
  const a1 = input.endTime ? toMin(input.endTime) : a0 + 60;
  const others = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveMode: { not: null } } });
  const clashes: string[] = [];
  for (const o of others) {
    const ors = roundsOf(o);
    const oc = o.id === driveId ? cands : await prisma.placementDriveCandidate.findMany({ where: { driveId: o.id, userId: { in: [...mine] } } });
    for (const r of ors) {
      if (o.id === driveId && r.no === roundNo) continue;
      const s = r.schedule;
      if (s.status !== 'SCHEDULED' || s.date !== input.date || !s.startTime) continue;
      const b0 = toMin(s.startTime);
      const b1 = s.endTime ? toMin(s.endTime) : b0 + 60;
      if (!(a0 < b1 && b0 < a1)) continue;
      const n = oc.filter((c) => mine.has(c.userId) && inRound(ors, c, r.no)).length;
      if (n) clashes.push(`${n} student${n === 1 ? '' : 's'} also in ${o.company} · ${r.name} (${time12(s.startTime)}${s.endTime ? ` – ${time12(s.endTime)}` : ''})`);
    }
  }
  if (clashes.length) throw errors.conflict(`Time clash: ${clashes[0]}`, { clashes });

  const now = clock.now().toISOString();
  const changed = round.schedule.status === 'SCHEDULED';
  const { notify: doNotify, ...fields } = input;
  const schedule = { ...fields, status: 'SCHEDULED' as const, notifiedAt: doNotify ? now : round.schedule.notifiedAt };
  const next = rs.map((r) => (r.no === roundNo ? { ...r, schedule } : r));
  await prisma.placementDrive.update({ where: { id: driveId }, data: { rounds: next as unknown as Prisma.InputJsonValue } });
  let notified = 0;
  if (doNotify && mine.size) {
    const users = await prisma.user.findMany({ where: { id: { in: [...mine] } }, select: userSel });
    for (const u of users) {
      await tell(d, u, `${changed ? 'Updated schedule' : 'Scheduled'}: ${d.company} · ${round.name}`, `${round.name} (round ${round.no}) is ${changed ? 'rescheduled' : 'scheduled'}.`, [
        ['Date', dayText(input.date)],
        ['Time', `${time12(input.startTime)}${input.endTime ? ` – ${time12(input.endTime)}` : ''}`],
        ['Mode', input.mode],
        [/online/i.test(input.mode) ? 'Meeting link' : 'Venue', /online/i.test(input.mode) ? input.link : input.venue],
        ['Instructions', input.instructions],
      ]);
      notified++;
    }
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'drive.round.schedule', entityType: 'placement_drive', entityId: driveId, summary: `${changed ? 'rescheduled' : 'scheduled'} ${round.name} of ${d.company}`, before: changed ? round.schedule : undefined, after: schedule });
  return { ...(await rounds(ctx, driveId)), notified };
}

// ───────────────────────────── Round results ─────────────────────────────

/** Participants of one round with their current result. */
export async function roundParticipants(ctx: Ctx, driveId: string, roundNo: number) {
  const d = await driveOr404(ctx, driveId);
  const rs = roundsOf(d);
  const round = rs.find((r) => r.no === roundNo);
  if (!round) throw errors.notFound('Round');
  const [all, every] = await Promise.all([candidatesWithUsers(ctx, driveId), prisma.placementDriveCandidate.findMany({ where: { driveId } })]);
  const progress = progressOf(rs, every);
  const at = progress.findIndex((p) => p.no === roundNo);
  const before = at > 0 ? progress[at - 1]! : null;
  const items = all
    .filter(({ c }) => inRound(rs, c, roundNo))
    .map(({ c, u }) => {
      const r = resultsOf(c)[String(roundNo)];
      return { ...person(u), result: (r?.result ?? 'NOT_UPDATED') as Cell, score: r?.score ?? '', remarks: r?.remarks ?? '', role: r?.role ?? '', ctc: r?.ctc ?? '', notified: !!r?.notified && r.notified === r.result };
    })
    .sort((a, b) => (a.roll ?? a.name).localeCompare(b.roll ?? b.name));
  return {
    round: { no: round.no, name: round.name, publishedAt: round.resultsPublishedAt ?? null, complete: progress[at]!.complete, open: progress[at]!.open, last: at === rs.length - 1, roles: driveRoles(d) },
    /** The round before: until it's finished, this one stays closed. */
    previous: before ? { no: before.no, name: before.name, participants: before.participants, decided: before.decided, complete: before.complete } : null,
    items,
  };
}

export const resultsInput = z.object({
  entries: z
    .array(
      z.object({
        userId: z.string(),
        result: z.enum(['SELECTED', 'NOT_SELECTED', 'NOT_ATTENDED', 'NOT_UPDATED']),
        score: z.string().trim().max(10).default(''),
        remarks: z.string().trim().max(300).default(''),
        /** Last round, Selected: the offered role and the package in lakhs per annum. */
        role: z.string().trim().max(80).default(''),
        ctc: z.string().trim().max(8).regex(/^(\d{1,3}(\.\d{1,2})?)?$/, 'Enter the package in lakhs a year, e.g. 4.5').default(''),
      }),
    )
    .max(2000),
  publish: z.boolean().default(false),
});

/**
 * Save Selected / Not selected per participant (Not updated until entered). Publishing tells each student once
 * per result — unchanged results aren't sent again. Earlier rounds are never touched.
 */
export async function saveResults(ctx: Ctx, driveId: string, roundNo: number, input: z.infer<typeof resultsInput>) {
  const d = await driveOr404(ctx, driveId);
  const rs = roundsOf(d);
  const round = rs.find((r) => r.no === roundNo);
  if (!round) throw errors.notFound('Round');
  const isLast = rs[rs.length - 1]!.no === roundNo;
  // A round opens once the round before is finished — every student there has a published result.
  const every = await prisma.placementDriveCandidate.findMany({ where: { driveId } });
  const progress = progressOf(rs, every);
  const at = progress.findIndex((p) => p.no === roundNo);
  if (!progress[at]!.open) {
    const before = progress[at - 1]!;
    const left = before.participants - before.decided;
    throw errors.badRequest(
      before.participants
        ? `Round ${before.no} · ${before.name} isn’t finished — publish a result for all its students first (${left} still to do)`
        : `Round ${before.no} · ${before.name} has no students yet — finish it before this round`,
    );
  }
  // Last round: the offer keeps the drive's role (its only role, or one recorded earlier). Nobody is asked for a role or a
  // package any more (user: score and remarks are enough) — reports use the drive's roles and its package.
  const roles = driveRoles(d);
  // Publishing tells every student their result, so everyone needs one: Selected, Not selected or Not attended.
  if (input.publish) {
    const given = new Map(input.entries.map((e) => [e.userId, e.result]));
    const open = every.filter((c) => inRound(rs, c, roundNo)).filter((c) => {
      const r = given.get(c.userId) ?? resultsOf(c)[String(roundNo)]?.result ?? 'NOT_UPDATED';
      return !DECISIONS.includes(r);
    }).length;
    if (open) throw errors.badRequest(`Mark every student Selected, Not selected or Not attended before publishing — ${open} ${open === 1 ? 'student is' : 'students are'} still not updated`);
  }
  const all = await candidatesWithUsers(ctx, driveId, { userId: { in: input.entries.map((e) => e.userId) } });
  const now = clock.now().toISOString();
  let saved = 0;
  let notified = 0;
  for (const e of input.entries) {
    const row = all.find((x) => x.c.userId === e.userId);
    if (!row || !inRound(rs, row.c, roundNo)) continue;
    const res = { ...resultsOf(row.c) };
    const key = String(roundNo);
    const prev = res[key];
    if (e.result === 'NOT_UPDATED') {
      // A draft keeps what the student was already told; publishing "Not updated" clears it quietly.
      if (prev?.notified && !input.publish) res[key] = { notified: prev.notified, updatedAt: now };
      else delete res[key];
    } else {
      // The offer (last round, Selected): the picked role — or the drive's only role — and the package.
      const offer = isLast && e.result === 'SELECTED' ? { role: (roles.includes(e.role) ? e.role : roles.length === 1 ? roles[0] : e.role) || undefined, ctc: e.ctc || undefined } : {};
      res[key] = { result: e.result, score: e.score || undefined, remarks: e.remarks || undefined, ...offer, updatedAt: now, notified: prev?.notified };
    }
    if (input.publish && res[key]?.result && res[key]!.notified !== res[key]!.result) {
      const got = res[key]!.result;
      const sel = got === 'SELECTED';
      const absent = got === 'NOT_ATTENDED';
      await tell(
        d,
        row.u,
        sel ? (isLast ? `Congratulations — selected by ${d.company}` : `${d.company}: you cleared ${round.name}`) : absent ? `${d.company}: ${round.name} — marked not attended` : `${d.company}: ${round.name} result`,
        sel
          ? isLast ? `You are selected in the final round of the ${d.company} drive.` : `You are selected in ${round.name}. Watch for the next round’s schedule.`
          : absent ? `You were marked as not attending ${round.name}, so you don’t go on to the next round. If this is wrong, contact the placement cell.` : `You were not selected in ${round.name}. Thank you for taking part.`,
        [['Company', d.company], ['Round', `${round.no} · ${round.name}`], ['Result', sel ? 'Selected' : absent ? 'Not attended' : 'Not selected'], ['Remarks', e.remarks]],
      );
      res[key] = { ...res[key]!, notified: res[key]!.result };
      notified++;
    }
    await prisma.placementDriveCandidate.update({ where: { id: row.c.id }, data: { results: res as unknown as Prisma.InputJsonValue } });
    saved++;
  }
  if (input.publish) {
    const next = rs.map((r) => (r.no === roundNo ? { ...r, resultsPublishedAt: now } : r));
    await prisma.placementDrive.update({ where: { id: driveId }, data: { rounds: next as unknown as Prisma.InputJsonValue } });
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: input.publish ? 'drive.results.publish' : 'drive.results.save', entityType: 'placement_drive', entityId: driveId, summary: `${input.publish ? 'published' : 'saved'} ${round.name} results for ${d.company} (${saved})` });
  return { saved, notified, ...(await roundParticipants(ctx, driveId, roundNo)) };
}

/** Student × round matrix with the final outcome. */
export async function resultsMatrix(ctx: Ctx, driveId: string) {
  const d = await driveOr404(ctx, driveId);
  const rs = roundsOf(d);
  const all = await candidatesWithUsers(ctx, driveId, { response: 'ACCEPTED' });
  return {
    rounds: rs.map((r) => ({ no: r.no, name: r.name, publishedAt: r.resultsPublishedAt ?? null })),
    items: all
      .map(({ c, u }) => ({ ...person(u), staffStatus: c.staffStatus, cells: Object.fromEntries(rs.map((r) => [String(r.no), cell(rs, c, r.no)])), outcome: finalOutcome(rs, c) }))
      .sort((a, b) => (a.roll ?? a.name).localeCompare(b.roll ?? b.name)),
  };
}
