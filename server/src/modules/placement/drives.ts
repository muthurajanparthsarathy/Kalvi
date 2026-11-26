/**
 * Placement Hub — drives (requirements §7–9).
 *   Drive form in three steps: basic details · eligibility · rounds.
 *   Saving evaluates only the approved pool (registration approved + every submitted document approved),
 *   invites newly eligible students once (inbox + email), and flags — never deletes — students who stop matching.
 *   Students accept or decline; staff approval, rounds and results live in workspace.ts.
 */
import { Prisma, type PlacementDrive } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { sign, verifySignature } from '../../lib/crypto.js';
import { errors } from '../../lib/errors.js';
import { loadAccess } from '../../core/permissions/access.js';
import { logger } from '../../lib/logger.js';
import { pageMeta, paginate } from '../../lib/list.js';
import { sendDriveEmail } from '../../services/emails.js';
import { storage, tenantKey } from '../../services/storage.js';
import { CATALOG } from './catalog.js';
import { criteriaIssues, criteriaLines, criteriaSchema, evaluate, headline, readCriteria, usesCodingProfiles, type Criteria, type Labels, type Reason } from './eligibility.js';
import { codingSummaries, type CodingSummary } from './coding.js';
import { activeSeason } from './engine.js';
import { checkFile, type Ctx } from './hub.js';
import { readProfile } from './profile.js';
import { skillKey } from '../../lib/skills.js';
import { rememberOption } from '../../college/fields.js';

// ───────────────────────────── Dates & status ─────────────────────────────

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone }).format(clock.now());
const dayIso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const asDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export type DriveStatus = 'UPCOMING' | 'ONGOING' | 'COMPLETED';

export function driveStatus(d: Pick<PlacementDrive, 'driveDate' | 'heldUntil' | 'status'>): DriveStatus {
  if (d.status === 'CLOSED') return 'COMPLETED';
  const t = todayIso();
  const from = dayIso(d.driveDate)!;
  const until = dayIso(d.heldUntil) ?? from;
  if (t < from) return 'UPCOMING';
  if (t > until) return 'COMPLETED';
  return 'ONGOING';
}
const fmtDay = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(asDay(iso));
export function durationText(d: Pick<PlacementDrive, 'driveDate' | 'heldUntil'>) {
  const from = dayIso(d.driveDate)!;
  const until = dayIso(d.heldUntil) ?? from;
  return from === until ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(until)}`;
}
export const driveCode = (id: string) => `DRV-${id.slice(-6).toUpperCase()}`;

/** Drives made with the Placement Hub form (older drives have no criteria and are never auto-matched). */
const isHubDrive = (d: Pick<PlacementDrive, 'driveMode'>) => !!d.driveMode;

// ───────────────────────────── Input ─────────────────────────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
export const scheduleSchema = z.object({
  date: z.string().max(10).default(''),
  startTime: z.string().max(5).default(''),
  endTime: z.string().max(5).default(''),
  mode: z.string().max(60).default(''),
  venue: z.string().trim().max(200).default(''),
  link: z.string().trim().max(400).default(''),
  instructions: z.string().trim().max(1000).default(''),
  status: z.enum(['NOT_SCHEDULED', 'SCHEDULED']).default('NOT_SCHEDULED'),
  notifiedAt: z.string().nullable().default(null),
});
/** A drive has at most this many selection rounds, numbered 1 to this. */
export const MAX_ROUNDS = 20;
export const roundSchema = z.object({
  no: z.coerce.number().int().min(1, 'Round number starts at 1').max(MAX_ROUNDS, `Round numbers go up to ${MAX_ROUNDS}`),
  name: z.string().trim().min(1, 'Add the round name').max(80),
  description: z.string().trim().min(1, 'Add a short description').max(500),
  duration: z.string().trim().min(1, 'Add the duration').max(40),
  schedule: scheduleSchema.optional(),
});
export type Round = z.infer<typeof roundSchema>;

/** A package in LPA (lakhs per annum): blank = not disclosed. */
const lpa = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.coerce.number({ message: 'Enter the package in LPA, for example 4 or 4.5' }).min(0.1, 'Enter a package above 0 LPA').max(500, 'Enter the package in lakhs per annum (LPA), for example 4.5').nullable(),
);
/** "4 LPA" · "4 – 6 LPA" · null (not disclosed). */
export function packageText(min: number | null, max: number | null) {
  if (min == null) return null;
  const n = (v: number) => String(Number(v.toFixed(2)));
  return max != null && max !== min ? `${n(min)} – ${n(max)} LPA` : `${n(min)} LPA`;
}
const lpaOf = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));

export const driveInput = z
  .object({
    basic: z.object({
      /** Every drive belongs to a company from Placement → Companies. */
      companyId: z.string().trim().min(1, 'Choose the company'),
      /** Ignored — the company's name is taken from the company record. */
      company: z.string().trim().max(120).default(''),
      /** Job roles (Dynamic fields → Job roles, or custom). */
      roles: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.string().trim().min(1).max(80)).max(10, 'Up to 10 job roles')).transform((a) => a.filter((x, i) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)),
      role: z.string().trim().max(400).default(''),
      /** Skills the drive needs (Dynamic fields → Skills, or new) — the form fills them from the job roles' skill sets. */
      skills: z
        .preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.string().trim().min(1).max(60)).max(40, 'Up to 40 skills'))
        .transform((a) => a.filter((x, i) => a.findIndex((y) => skillKey(y) === skillKey(x)) === i)),
      driveMode: z.enum(CATALOG.driveModes as unknown as [string, ...string[]], { message: 'Choose the drive mode' }),
      driveType: z.enum(CATALOG.driveTypes as unknown as [string, ...string[]], { message: 'Choose the drive type' }),
      location: z.string().trim().min(2, 'Add the drive location').max(160),
      heldFrom: isoDate,
      heldUntil: isoDate,
      about: z.string().trim().max(3000).default(''),
      /** Package (LPA): a fixed value (ctcMax blank or the same) or a range from ctcMin to ctcMax. */
      ctcMin: lpa.optional().default(null),
      ctcMax: lpa.optional().default(null),
    }),
    criteria: criteriaSchema,
    rounds: z.array(roundSchema).min(1, 'Add at least one round').max(MAX_ROUNDS, `Up to ${MAX_ROUNDS} rounds`),
    targetCount: z.coerce.number().int().min(1).max(10000).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.basic.heldUntil < v.basic.heldFrom) ctx.addIssue({ code: 'custom', path: ['basic', 'heldUntil'], message: 'Held until is on or after held from' });
    if (v.basic.ctcMax != null && v.basic.ctcMin == null) ctx.addIssue({ code: 'custom', path: ['basic', 'ctcMin'], message: 'Add the lower end of the package range, for example 4 to 6 LPA' });
    if (v.basic.ctcMin != null && v.basic.ctcMax != null && v.basic.ctcMax < v.basic.ctcMin) ctx.addIssue({ code: 'custom', path: ['basic', 'ctcMax'], message: 'The upper end of the package is the same as or above the lower end' });
    const seen = new Set<number>();
    v.rounds.forEach((r, i) => {
      if (seen.has(r.no)) ctx.addIssue({ code: 'custom', path: ['rounds', i, 'no'], message: `Round ${r.no} is used twice` });
      seen.add(r.no);
    });
    for (const x of criteriaIssues(v.criteria)) ctx.addIssue({ code: 'custom', path: x.path.split('.'), message: x.message });
  });
export type DriveInput = z.infer<typeof driveInput>;

// ───────────────────────────── Labels & pool ─────────────────────────────

export async function labelsFor(collegeId: string): Promise<Labels & { maps: { batches: Map<string, string>; degrees: Map<string, string>; departments: Map<string, { code: string; name: string }> } }> {
  const [b, g, d] = await Promise.all([
    prisma.batch.findMany({ where: { collegeId }, select: { id: true, label: true, degree: { select: { shortName: true } } } }),
    prisma.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true } }),
    prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, name: true } }),
  ]);
  const batches = new Map(b.map((x) => [x.id, x.label]));
  const degrees = new Map(g.map((x) => [x.id, x.shortName]));
  const departments = new Map(d.map((x) => [x.id, { code: x.code, name: x.name }]));
  return {
    batch: (id) => batches.get(id) ?? 'Unknown batch',
    degree: (id) => degrees.get(id) ?? 'Unknown degree',
    department: (id) => departments.get(id)?.name ?? 'Unknown department',
    maps: { batches, degrees, departments },
  };
}

const poolUser = { id: true, name: true, email: true, alternateEmail: true, rollNumber: true, batchId: true, degreeId: true, departmentId: true, sectionId: true, degree: { select: { level: true } } } satisfies Prisma.UserSelect;

/**
 * The drive candidate pool: registration finally approved (PC.Confirmation) and every submitted document approved.
 * Draft, submitted, pending, changes-required and unapproved registrations never enter it.
 */
async function pool(collegeId: string, only?: string[]) {
  const season = await activeSeason(collegeId);
  if (!season) return [];
  const rows = await prisma.placementParticipation.findMany({
    where: { collegeId, seasonId: season.id, status: 'APPROVED', registration: { is: { reviewStatus: 'APPROVED' } }, user: { deletedAt: null, status: { not: 'DISABLED' } }, ...(only ? { id: { in: only } } : {}) },
    select: { id: true, user: { select: poolUser }, registration: { select: { profile: true, documents: { where: { supersededAt: null }, select: { status: true } } } } },
  });
  return rows.filter((r) => r.registration!.documents.every((d) => d.status === 'APPROVED'));
}
type PoolRow = Awaited<ReturnType<typeof pool>>[number];

function evaluateRow(r: PoolRow, c: Criteria, L: Labels, coding?: Map<string, CodingSummary>) {
  const u = r.user;
  return evaluate({ batchId: u.batchId, degreeId: u.degreeId, departmentId: u.departmentId, pgStudent: u.degree?.level === 'PG' }, readProfile(r.registration!.profile, u.degree?.level === 'PG'), c, L, coding?.get(u.id) ?? null);
}

/** To compare reasons: the database doesn't keep the order of each reason's fields. */
const reasonsKey = (reasons: unknown) => JSON.stringify((reasons as Reason[]).map((r) => [r.criterion, r.status, r.text]));

/** Coding profiles for the pool — only loaded when a test names a coding platform. */
const codingFor = async (collegeId: string, c: Criteria, rows: PoolRow[]) => (usesCodingProfiles(c) ? codingSummaries(collegeId, rows.map((r) => r.user.id)) : undefined);

// ───────────────────────────── Invitations ─────────────────────────────

const driveUrl = (id: string) => `${env.appUrl}/me/placement/drives/${id}`;

// ───────────────────────────── One-click Accept / Decline links (email) ─────────────────────────────

/**
 * Signed, expiring link token for one candidate: base64url("<candidateId>.<expires>") + "." + HMAC.
 * No sign-in needed; the page records the answer with a client-side POST (email scanners only fetch with GET).
 */
export function driveToken(candidateId: string, expires: Date): string {
  const payload = `${candidateId}.${Math.floor(expires.getTime() / 1000)}`;
  return `${Buffer.from(payload).toString('base64url')}.${sign(`drive:${payload}`)}`;
}
function readDriveToken(token: string): { candidateId: string; expired: boolean } | null {
  const [p, sig] = token.split('.');
  if (!p || !sig) return null;
  const payload = Buffer.from(p, 'base64url').toString('utf8');
  if (!verifySignature(`drive:${payload}`, sig)) return null;
  const [candidateId, exp] = payload.split('.');
  if (!candidateId || !exp) return null;
  return { candidateId, expired: Number(exp) * 1000 < clock.nowMs() };
}
/** Links stay valid until the day after the drive ends (or 30 days for an open-ended drive). */
const linkExpiry = (d: Pick<PlacementDrive, 'heldUntil' | 'driveDate'>) => new Date((d.heldUntil ?? d.driveDate).getTime() + 2 * 86_400_000);
const responseLinks = (d: PlacementDrive, candidateId: string) => {
  const t = driveToken(candidateId, linkExpiry(d));
  return { accept: `${env.appUrl}/d/${t}?choice=accept`, decline: `${env.appUrl}/d/${t}?choice=decline` };
};

/**
 * Inbox notification + email (college address and, if saved, the alternate email), with Accept / Decline. The cell
 * sends it from All candidates; it returns whether an email went out.
 */
export async function invite(drive: PlacementDrive, candidateId: string, u: Pick<PoolRow['user'], 'id' | 'name' | 'email' | 'alternateEmail'>, L: Labels) {
  const c = readCriteria(drive.criteria);
  const title = `Drive invitation: ${drive.company}${drive.driveType ? ` (${drive.driveType})` : ''}`;
  await notify({ collegeId: drive.collegeId, userIds: [u.id], moduleKey: 'placement', eventKey: 'placement.drive_invitation', title, body: `You’re eligible · ${durationText(drive)} · ${drive.venue ?? ''}. Accept or decline in Placement.`, href: `/me/placement/drives/${drive.id}` });
  const facts: Array<[string, string]> = [
    ['Company', drive.company],
    ['Role', drive.role ?? ''],
    ['Package', packageText(lpaOf(drive.ctcMin), lpaOf(drive.ctcMax ?? drive.ctcMin)) ?? ''],
    ['Drive type', drive.driveType ?? ''],
    ['Mode', drive.driveMode ?? ''],
    ['Location', drive.venue ?? ''],
    ['Dates', durationText(drive)],
    ['About', drive.about ?? ''],
    ['Eligibility', criteriaLines(c, L).join('\n') || 'Open to all approved students'],
  ];
  const to = [u.email, ...(u.alternateEmail && u.alternateEmail.toLowerCase() !== u.email.toLowerCase() ? [u.alternateEmail] : [])];
  let ok = false;
  for (const addr of to) {
    const links = responseLinks(drive, candidateId);
    const r = await sendDriveEmail({
      collegeId: drive.collegeId,
      userId: u.id,
      to: addr,
      name: u.name,
      subject: title,
      intro: `You are eligible for the ${drive.company} placement drive. Review the details and accept or decline the invitation.`,
      facts,
      actions: [
        { label: 'Accept', url: links.accept, primary: true },
        { label: 'Decline', url: links.decline },
      ],
      lines: [`Or open the drive in Kalvi: ${driveUrl(drive.id)}`],
      template: 'placement_drive_invitation',
      driveId: drive.id,
    }).catch((err) => {
      logger.error({ err, driveId: drive.id }, 'drive invitation email failed');
      return null;
    });
    ok ||= r?.status === 'SENT';
  }
  await prisma.placementDriveCandidate.update({ where: { id: candidateId }, data: { inviteStatus: ok ? 'SENT' : 'FAILED', invitedAt: clock.now() } });
  return ok;
}

/** Raw SQL names its schema: behind the transaction pooler a connection's search_path can't be relied on. */
const CANDIDATES_TABLE = Prisma.raw(`"${new URL(process.env.DATABASE_URL ?? 'postgres://x').searchParams.get('schema') ?? 'public'}"."placement_drive_candidates"`);
const RESULTS_PER_WRITE = 500;
type NewResult = { id: string; eligibility: string; reason: string | null; reasons: Reason[]; flagged: boolean; flag_reason: string | null };

/** Many students' new results in one statement. */
async function writeResults(results: NewResult[], criteriaVersion: number, now: Date) {
  const at = now.toISOString();
  for (let i = 0; i < results.length; i += RESULTS_PER_WRITE) {
    await prisma.$executeRaw`
      UPDATE ${CANDIDATES_TABLE} AS c
      SET eligibility = v.eligibility, reason = v.reason, reasons = v.reasons, flagged = v.flagged, flag_reason = v.flag_reason,
        criteria_version = ${criteriaVersion}, evaluated_at = ${at}::timestamp, updated_at = ${at}::timestamp
      FROM jsonb_to_recordset(${JSON.stringify(results.slice(i, i + RESULTS_PER_WRITE))}::jsonb)
        AS v(id text, eligibility text, reason text, reasons jsonb, flagged boolean, flag_reason text)
      WHERE c.id = v.id`;
  }
}

/**
 * Evaluate the approved pool against a drive. Nobody is mailed here: the cell filters the eligible students and sends
 * the mail itself. A student who no longer matches, or whose approval was withdrawn, is flagged for staff if they had
 * already engaged — history is kept. Someone is waiting on this when they save a drive and every write is a trip to a
 * distant database, so the writes go together: one student at a time took minutes.
 */
export async function refreshDrive(driveId: string, opts: { only?: string[] } = {}) {
  const drive = await prisma.placementDrive.findUniqueOrThrow({ where: { id: driveId } });
  const sum = { evaluated: 0, eligible: 0, ineligible: 0, unable: 0, flagged: 0 };
  if (!isHubDrive(drive)) return sum;
  const c = readCriteria(drive.criteria);
  const [L, rows, saved] = await Promise.all([
    labelsFor(drive.collegeId),
    pool(drive.collegeId, opts.only),
    prisma.placementDriveCandidate.findMany({
      where: { driveId, ...(opts.only ? { participationId: { in: opts.only } } : {}) },
      select: { id: true, participationId: true, eligibility: true, reason: true, reasons: true, flagged: true, flagReason: true, inviteStatus: true, response: true, staffStatus: true, markedEligibleAt: true },
    }),
  ]);
  const existing = new Map(saved.map((x) => [x.participationId, x]));
  const now = clock.now();
  const coding = await codingFor(drive.collegeId, c, rows);
  const added: Prisma.PlacementDriveCandidateCreateManyInput[] = [];
  const changed: NewResult[] = [];
  const unchanged: string[] = [];
  for (const r of rows) {
    const ev = evaluateRow(r, c, L, coding);
    const prev = existing.get(r.id);
    existing.delete(r.id);
    // Marked eligible by the cell: they stay eligible, with what they miss kept on record.
    const result = prev?.markedEligibleAt ? 'ELIGIBLE' : ev.result;
    sum.evaluated++;
    if (result === 'ELIGIBLE') sum.eligible++;
    else if (result === 'INELIGIBLE') sum.ineligible++;
    else sum.unable++;
    const engaged = !!prev && (prev.inviteStatus === 'SENT' || prev.response !== 'PENDING' || prev.staffStatus !== 'PENDING');
    let flagged = prev?.flagged ?? false;
    let flagReason = prev?.flagReason ?? null;
    if (result !== 'ELIGIBLE' && engaged && prev!.eligibility === 'ELIGIBLE') {
      flagged = true;
      flagReason = 'No longer matches the revised criteria';
      sum.flagged++;
    } else if (result === 'ELIGIBLE' && flagged && /criteria|withdrawn|review/i.test(flagReason ?? '')) {
      flagged = false;
      flagReason = null;
    }
    const reason = headline(ev.reasons);
    if (!prev) added.push({ collegeId: drive.collegeId, driveId, participationId: r.id, userId: r.user.id, eligibility: result, reasons: ev.reasons as unknown as Prisma.InputJsonValue, reason, criteriaVersion: drive.criteriaVersion, evaluatedAt: now, flagged, flagReason });
    else if (prev.eligibility === result && prev.reason === reason && prev.flagged === flagged && prev.flagReason === flagReason && reasonsKey(prev.reasons) === reasonsKey(ev.reasons)) unchanged.push(prev.id);
    else changed.push({ id: prev.id, eligibility: result, reason, reasons: ev.reasons, flagged, flag_reason: flagReason });
  }
  // Left the pool (approval withdrawn): flag anyone who had engaged, keep the row.
  const left = [...existing.values()].filter((prev) => !prev.flagged && (prev.inviteStatus === 'SENT' || prev.response !== 'PENDING' || prev.staffStatus !== 'PENDING')).map((prev) => prev.id);
  sum.flagged += left.length;
  if (added.length) await prisma.placementDriveCandidate.createMany({ data: added, skipDuplicates: true });
  if (changed.length) await writeResults(changed, drive.criteriaVersion, now);
  if (unchanged.length) await prisma.placementDriveCandidate.updateMany({ where: { id: { in: unchanged } }, data: { criteriaVersion: drive.criteriaVersion, evaluatedAt: now } });
  if (left.length) await prisma.placementDriveCandidate.updateMany({ where: { id: { in: left } }, data: { flagged: true, flagReason: 'Registration approval withdrawn' } });
  return sum;
}

/** A registration was just approved: check the student against every open drive. */
export async function onRegistrationApproved(collegeId: string, participationId: string): Promise<void> {
  const drives = await prisma.placementDrive.findMany({ where: { collegeId, driveMode: { not: null } } });
  for (const d of drives) if (driveStatus(d) !== 'COMPLETED') await refreshDrive(d.id, { only: [participationId] });
}

// ───────────────────────────── Staff: dashboard, list, detail ─────────────────────────────

export async function summary(ctx: Ctx) {
  const drives = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, select: { driveDate: true, heldUntil: true, status: true } });
  const c = { UPCOMING: 0, ONGOING: 0, COMPLETED: 0 };
  for (const d of drives) c[driveStatus(d)]++;
  return { upcoming: c.UPCOMING, ongoing: c.ONGOING, completed: c.COMPLETED, total: drives.length };
}

export const listInput = z.object({
  view: z.enum(['recent', 'all']).default('all'),
  q: z.string().trim().max(80).optional(),
  status: z.enum(['UPCOMING', 'ONGOING', 'COMPLETED']).optional(),
  mode: z.string().max(40).optional(),
  type: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});

async function counts(driveIds: string[]) {
  const [byElig, byInvite, byResp, byStaff, flagged] = await Promise.all([
    prisma.placementDriveCandidate.groupBy({ by: ['driveId', 'eligibility'], where: { driveId: { in: driveIds } }, _count: { _all: true } }),
    prisma.placementDriveCandidate.groupBy({ by: ['driveId', 'inviteStatus'], where: { driveId: { in: driveIds } }, _count: { _all: true } }),
    prisma.placementDriveCandidate.groupBy({ by: ['driveId', 'response'], where: { driveId: { in: driveIds } }, _count: { _all: true } }),
    prisma.placementDriveCandidate.groupBy({ by: ['driveId', 'staffStatus'], where: { driveId: { in: driveIds } }, _count: { _all: true } }),
    prisma.placementDriveCandidate.groupBy({ by: ['driveId'], where: { driveId: { in: driveIds }, flagged: true }, _count: { _all: true } }),
  ]);
  const get = <T extends { driveId: string; _count: { _all: number } }>(rows: T[], id: string, pred: (r: T) => boolean) => rows.filter((r) => r.driveId === id && pred(r)).reduce((a, r) => a + r._count._all, 0);
  return (id: string) => ({
    evaluated: get(byElig, id, () => true),
    eligible: get(byElig, id, (r) => r.eligibility === 'ELIGIBLE'),
    ineligible: get(byElig, id, (r) => r.eligibility === 'INELIGIBLE'),
    unable: get(byElig, id, (r) => r.eligibility === 'UNABLE_TO_ASSESS'),
    /** Students the cell has sent the mail to. */
    finalized: get(byInvite, id, (r) => r.inviteStatus !== 'NOT_INVITED'),
    accepted: get(byResp, id, (r) => r.response === 'ACCEPTED'),
    declined: get(byResp, id, (r) => r.response === 'DECLINED'),
    approved: get(byStaff, id, (r) => r.staffStatus === 'APPROVED'),
    rejected: get(byStaff, id, (r) => r.staffStatus === 'REJECTED'),
    flagged: get(flagged, id, () => true),
  });
}

export function shapeDrive(d: PlacementDrive) {
  return {
    id: d.id,
    code: driveCode(d.id),
    company: d.company,
    companyId: d.companyId,
    roles: d.roles.length ? d.roles : d.role ? [d.role] : [],
    role: d.role,
    skills: d.skills,
    mode: d.driveMode,
    type: d.driveType,
    location: d.venue,
    heldFrom: dayIso(d.driveDate)!,
    heldUntil: dayIso(d.heldUntil) ?? dayIso(d.driveDate)!,
    duration: durationText(d),
    status: driveStatus(d),
    /** Package in LPA (ctcMin = ctcMax for a fixed one); `package` reads "4 LPA" or "4 – 6 LPA". */
    ctcMin: lpaOf(d.ctcMin),
    ctcMax: lpaOf(d.ctcMax ?? d.ctcMin),
    package: packageText(lpaOf(d.ctcMin), lpaOf(d.ctcMax ?? d.ctcMin)),
    hub: isHubDrive(d),
    hasJd: !!d.jdKey,
    jdName: d.jdName,
    createdAt: d.createdAt.toISOString(),
  };
}

export async function list(ctx: Ctx, q: z.infer<typeof listInput>) {
  const where: Prisma.PlacementDriveWhereInput = {
    collegeId: ctx.collegeId,
    ...(q.q ? { OR: [{ company: { contains: q.q, mode: 'insensitive' } }, { venue: { contains: q.q, mode: 'insensitive' } }, { role: { contains: q.q, mode: 'insensitive' } }] } : {}),
    ...(q.mode ? { driveMode: q.mode } : {}),
    ...(q.type ? { driveType: q.type } : {}),
  };
  // Recent = most recently created (proposed behaviour); All = by drive date, with filters and pages.
  let rows = await prisma.placementDrive.findMany({ where, orderBy: q.view === 'recent' ? { createdAt: 'desc' } : { driveDate: 'desc' } });
  if (q.status) rows = rows.filter((d) => driveStatus(d) === q.status);
  const total = q.view === 'recent' ? Math.min(rows.length, 10) : rows.length;
  const pageRows = q.view === 'recent' ? rows.slice(0, 10) : rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  const count = await counts(pageRows.map((d) => d.id));
  return { items: pageRows.map((d) => ({ ...shapeDrive(d), counts: count(d.id) })), ...pageMeta(q.view === 'recent' ? { page: 1, pageSize: 10 } : q, total) };
}

async function driveOr404(ctx: Ctx, id: string) {
  const d = await prisma.placementDrive.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!d) throw errors.notFound('Drive');
  return d;
}

export async function detail(ctx: Ctx, id: string) {
  const d = await driveOr404(ctx, id);
  const L = await labelsFor(ctx.collegeId);
  const c = readCriteria(d.criteria);
  const rounds = (Array.isArray(d.rounds) ? (d.rounds as unknown[]) : []).map((r) => roundSchema.safeParse(r)).filter((r) => r.success).map((r) => ({ ...r.data, schedule: scheduleSchema.parse(r.data.schedule ?? {}) }));
  const p = ctx.access.perms;
  const company = d.companyId ? await prisma.placementCompany.findFirst({ where: { id: d.companyId, collegeId: ctx.collegeId }, select: { logoKey: true } }) : null;
  return {
    ...shapeDrive(d),
    logoUrl: company?.logoKey ? await storage.signedUrl(company.logoKey, 12 * 3600).catch(() => null) : null,
    about: d.about ?? '',
    targetCount: d.targetCount,
    criteria: c,
    criteriaVersion: d.criteriaVersion,
    criteriaLines: criteriaLines(c, L),
    rounds: rounds.sort((a, b) => a.no - b.no),
    counts: (await counts([d.id]))(d.id),
    can: { edit: p.has('placement.drives.edit'), delete: p.has('placement.drives.delete'), approve: p.has('placement.applications.approve'), manage: p.has('placement.applications.edit') },
  };
}

export async function jdUrl(ctx: Ctx, id: string) {
  const d = await driveOr404(ctx, id);
  if (!d.jdKey) throw errors.notFound('Job description');
  return { url: await storage.signedUrl(d.jdKey, 300), download: await storage.signedUrl(d.jdKey, 300, d.jdName ?? 'job-description.pdf'), name: d.jdName };
}

// ───────────────────────────── Staff: create, edit, preview, delete ─────────────────────────────

type Upload = { buffer: Buffer; originalname: string; mimetype: string; size: number };

/** The drive's company — must be one of this college's companies. */
async function companyFor(ctx: Ctx, input: DriveInput) {
  const co = await prisma.placementCompany.findFirst({ where: { id: input.basic.companyId, collegeId: ctx.collegeId }, select: { id: true, name: true } });
  if (!co) throw errors.validation('Choose the company', [{ path: 'basic.companyId', message: 'Choose the company — add it in Placement → Companies first' }]);
  return co;
}

function columnsFrom(input: DriveInput, L: Awaited<ReturnType<typeof labelsFor>>, co: { id: string; name: string }) {
  return {
    company: co.name,
    companyId: co.id,
    roles: input.basic.roles,
    role: input.basic.roles.join(', ') || null,
    skills: input.basic.skills,
    driveMode: input.basic.driveMode,
    driveType: input.basic.driveType,
    venue: input.basic.location,
    driveDate: asDay(input.basic.heldFrom),
    heldUntil: asDay(input.basic.heldUntil),
    about: input.basic.about || null,
    criteria: input.criteria as unknown as Prisma.InputJsonValue,
    rounds: input.rounds.map((r) => ({ ...r, schedule: scheduleSchema.parse(r.schedule ?? {}) })) as unknown as Prisma.InputJsonValue,
    targetCount: input.targetCount ?? null,
    ctcMin: input.basic.ctcMin ?? null,
    ctcMax: input.basic.ctcMin == null ? null : (input.basic.ctcMax ?? input.basic.ctcMin),
    // Older screens filter drives by department code.
    departmentCodes: input.criteria.departmentIds.map((id) => L.maps.departments.get(id)?.code).filter((x): x is string => !!x),
  };
}

async function storeJd(ctx: Ctx, file: Upload) {
  checkFile(file, CATALOG.jd);
  const key = tenantKey(ctx.collegeId, 'placement', `jd-${file.originalname}`);
  await storage.put(key, file.buffer, file.mimetype);
  return { jdKey: key, jdName: file.originalname.slice(-120) };
}

export async function create(ctx: Ctx, input: DriveInput, jd?: Upload) {
  if (!jd) throw errors.validation('Upload the job description PDF', [{ path: 'basic.jd', message: 'Job description PDF is required' }]);
  const co = await companyFor(ctx, input);
  const L = await labelsFor(ctx.collegeId);
  const file = await storeJd(ctx, jd);
  const d = await prisma.placementDrive.create({ data: { collegeId: ctx.collegeId, ...columnsFrom(input, L, co), ...file, status: 'OPEN', criteriaVersion: 1, createdById: ctx.userId } });
  // Skill names typed in join Settings → Dynamic fields → Skills.
  for (const s of input.basic.skills) await rememberOption(ctx.collegeId, 'skill', s);
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'drive.create', entityType: 'placement_drive', entityId: d.id, summary: `created the ${d.company} drive`, after: input });
  const result = await refreshDrive(d.id);
  return { drive: await detail(ctx, d.id), result };
}

export async function update(ctx: Ctx, id: string, input: DriveInput, jd?: Upload) {
  const before = await driveOr404(ctx, id);
  const co = await companyFor(ctx, input);
  const L = await labelsFor(ctx.collegeId);
  const file = jd ? await storeJd(ctx, jd) : null;
  if (!file && !before.jdKey) throw errors.validation('Upload the job description PDF', [{ path: 'basic.jd', message: 'Job description PDF is required' }]);
  const criteriaChanged = JSON.stringify(readCriteria(before.criteria)) !== JSON.stringify(input.criteria);
  // Keep schedules already set on rounds that still exist.
  const oldRounds = new Map((Array.isArray(before.rounds) ? (before.rounds as Array<{ no: number; schedule?: unknown }>) : []).map((r) => [r.no, r.schedule]));
  const cols = columnsFrom({ ...input, rounds: input.rounds.map((r) => ({ ...r, schedule: (r.schedule ?? oldRounds.get(r.no)) as Round['schedule'] })) }, L, co);
  await prisma.placementDrive.update({ where: { id }, data: { ...cols, ...(file ?? {}), ...(criteriaChanged ? { criteriaVersion: { increment: 1 } } : {}) } });
  for (const s of input.basic.skills) await rememberOption(ctx.collegeId, 'skill', s);
  if (file && before.jdKey) await storage.remove(before.jdKey).catch(() => undefined);
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'drive.update', entityType: 'placement_drive', entityId: id, summary: `updated the ${co.name} drive${criteriaChanged ? ' (eligibility changed)' : ''}`, after: input });
  // Criteria changed → re-evaluate the approved pool and flag who no longer matches.
  const result = await refreshDrive(id);
  return { drive: await detail(ctx, id), result, criteriaChanged };
}

export const eligibilityInput = z.object({ criteria: criteriaSchema, targetCount: z.coerce.number().int().min(1).max(10000).nullable().optional() }).superRefine((v, ctx) => {
  for (const x of criteriaIssues(v.criteria)) ctx.addIssue({ code: 'custom', path: x.path.split('.'), message: x.message });
});

/** Edit eligibility: the criteria and the target alone, so nothing else about the drive has to be complete to save them. */
export async function updateEligibility(ctx: Ctx, id: string, input: z.infer<typeof eligibilityInput>) {
  const before = await driveOr404(ctx, id);
  const L = await labelsFor(ctx.collegeId);
  const criteriaChanged = JSON.stringify(readCriteria(before.criteria)) !== JSON.stringify(input.criteria);
  await prisma.placementDrive.update({
    where: { id },
    data: {
      criteria: input.criteria as unknown as Prisma.InputJsonValue,
      targetCount: input.targetCount ?? null,
      departmentCodes: input.criteria.departmentIds.map((d) => L.maps.departments.get(d)?.code).filter((x): x is string => !!x),
      ...(criteriaChanged ? { criteriaVersion: { increment: 1 } } : {}),
    },
  });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'drive.update', entityType: 'placement_drive', entityId: id, summary: `updated the eligibility of the ${before.company} drive`, after: input });
  const result = await refreshDrive(id);
  return { drive: await detail(ctx, id), result, criteriaChanged };
}

export const previewInput = z.object({ criteria: criteriaSchema, targetCount: z.coerce.number().int().min(1).max(10000).nullable().optional(), driveId: z.string().optional() });

/**
 * Count preview before saving: pool, eligible, ineligible, unable to assess — and the shortfall against a target. With a
 * drive, `changes` lists the students whose saved result would differ, so its candidate list can show them while editing.
 */
export async function preview(ctx: Ctx, input: z.infer<typeof previewInput>) {
  const [L, rows, saved] = await Promise.all([
    labelsFor(ctx.collegeId),
    pool(ctx.collegeId),
    input.driveId ? prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId, driveId: input.driveId }, select: { participationId: true, eligibility: true, reasons: true, markedEligibleAt: true } }) : null,
  ]);
  const out = { pool: rows.length, eligible: 0, ineligible: 0, unable: 0, newlyEligible: 0, noLongerEligible: 0 };
  const prev = saved && new Map(saved.map((x) => [x.participationId, x]));
  const coding = await codingFor(ctx.collegeId, input.criteria, rows);
  // The candidate list needs Applications → View, so naming students here does too.
  const namesStudents = ctx.access.perms.has('placement.applications.view');
  const changes: Array<{ userId: string; eligibility: string; reason: string | null; reasons: unknown; nearly: boolean }> = [];
  for (const r of rows) {
    const ev = evaluateRow(r, input.criteria, L, coding);
    const was = prev?.get(r.id);
    // A student the cell marked eligible stays eligible.
    const result = was?.markedEligibleAt ? 'ELIGIBLE' : ev.result;
    if (result === 'ELIGIBLE') out.eligible++;
    else if (result === 'INELIGIBLE') out.ineligible++;
    else out.unable++;
    if (prev) {
      if (result === 'ELIGIBLE' && was?.eligibility !== 'ELIGIBLE') out.newlyEligible++;
      if (result !== 'ELIGIBLE' && was?.eligibility === 'ELIGIBLE') out.noLongerEligible++;
      if (namesStudents && was && (was.eligibility !== result || reasonsKey(was.reasons) !== reasonsKey(ev.reasons))) changes.push({ userId: r.user.id, eligibility: result, reason: headline(ev.reasons), reasons: ev.reasons, nearly: ev.nearly && result !== 'ELIGIBLE' });
    }
  }
  // A student who left the pool stays on the drive's list as they were (flagged), so the counts match that list.
  const inPool = new Set(rows.map((r) => r.id));
  for (const [id, c] of prev ?? []) {
    if (inPool.has(id)) continue;
    if (c.eligibility === 'ELIGIBLE') out.eligible++;
    else if (c.eligibility === 'INELIGIBLE') out.ineligible++;
    else out.unable++;
  }
  return { ...out, changes, target: input.targetCount ?? null, shortfall: input.targetCount ? Math.max(0, input.targetCount - out.eligible) : 0 };
}

export async function remove(ctx: Ctx, id: string) {
  const d = await driveOr404(ctx, id);
  const engaged = await prisma.placementDriveCandidate.count({ where: { driveId: id, OR: [{ response: 'ACCEPTED' }, { staffStatus: 'APPROVED' }] } });
  if (engaged) throw errors.conflict(`${engaged} student${engaged === 1 ? ' has' : 's have'} accepted or been approved — this drive can’t be deleted`);
  await prisma.placementDrive.delete({ where: { id } });
  if (d.jdKey) await storage.remove(d.jdKey).catch(() => undefined);
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'drive.delete', entityType: 'placement_drive', entityId: id, summary: `deleted the ${d.company} drive` });
  return { ok: true };
}

// ───────────────────────────── Student ─────────────────────────────

const RESP_LABEL: Record<string, string> = { PENDING: 'Awaiting your response', ACCEPTED: 'Accepted', DECLINED: 'Declined' };

/** My drive invitations + every other drive I may see (view-only). */
export async function myDrives(ctx: Ctx) {
  const mine = await prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId, inviteStatus: { not: 'NOT_INVITED' } }, include: { drive: true }, orderBy: { drive: { driveDate: 'desc' } } });
  const invitedIds = new Set(mine.map((m) => m.driveId));
  const dept = ctx.user.departmentId ? await prisma.department.findUnique({ where: { id: ctx.user.departmentId }, select: { code: true } }) : null;
  const others = await prisma.placementDrive.findMany({
    where: { collegeId: ctx.collegeId, id: { notIn: [...invitedIds] }, OR: [{ departmentCodes: { isEmpty: true } }, ...(dept ? [{ departmentCodes: { has: dept.code } }] : [])] },
    orderBy: { driveDate: 'desc' },
    take: 50,
  });
  const canRespond = ctx.access.perms.has('placement.applications.create');
  return {
    canRespond,
    invitations: mine.map((m) => ({ ...shapeDrive(m.drive), response: m.response, responseLabel: RESP_LABEL[m.response], staffStatus: m.staffStatus, flagged: m.flagged, invitedAt: m.invitedAt?.toISOString() ?? null })),
    others: others.map(shapeDrive),
  };
}

export async function myDrive(ctx: Ctx, id: string) {
  const d = await driveOr404(ctx, id);
  const cand = await prisma.placementDriveCandidate.findFirst({ where: { driveId: id, userId: ctx.userId } });
  const invited = !!cand && cand.inviteStatus !== 'NOT_INVITED';
  const L = await labelsFor(ctx.collegeId);
  const det = await detail(ctx, id);
  const approved = invited && cand!.response === 'ACCEPTED' && cand!.staffStatus === 'APPROVED';
  const results = (cand?.results ?? {}) as Record<string, { result: string; published?: boolean }>;
  const published = (Array.isArray(d.rounds) ? (d.rounds as Array<{ no: number; resultsPublishedAt?: string }>) : []).filter((r) => r.resultsPublishedAt).map((r) => r.no);
  return {
    drive: { ...shapeDrive(d), about: d.about ?? '', criteriaLines: criteriaLines(readCriteria(d.criteria), L) },
    // Round schedules are shown to approved participants; everyone else sees the round outline.
    rounds: det.rounds.map((r) => ({ no: r.no, name: r.name, description: r.description, duration: r.duration, schedule: approved && r.schedule?.status === 'SCHEDULED' ? r.schedule : null, result: approved && published.includes(r.no) ? results[String(r.no)]?.result ?? null : null })),
    me: invited
      ? { eligibility: cand!.eligibility, response: cand!.response, responseLabel: RESP_LABEL[cand!.response], respondedAt: cand!.respondedAt?.toISOString() ?? null, staffStatus: cand!.staffStatus, staffReason: cand!.staffStatus === 'REJECTED' ? cand!.staffReason : null, flagged: cand!.flagged, reasons: cand!.markedEligibleAt ? (cand!.reasons as unknown as Reason[]).filter((r) => r.status === 'pass') : cand!.reasons }
      : null,
    canRespond: invited && !cand!.flagged && ctx.access.perms.has('placement.applications.create') && driveStatus(d) !== 'COMPLETED' && cand!.staffStatus === 'PENDING',
  };
}

export const respondInput = z.object({ response: z.enum(['ACCEPTED', 'DECLINED']) });

type Candidate = Prisma.PlacementDriveCandidateGetPayload<object>;

/** Why this candidate can't answer right now (null = they can). Same rules in the app, the inbox and the email link. */
export function blockedReason(d: PlacementDrive, cand: Candidate | null): string | null {
  if (!cand || cand.inviteStatus === 'NOT_INVITED') return 'You weren’t invited to this drive';
  if (cand.flagged) return 'Your registration is being reviewed again — you can respond once it’s approved';
  if (driveStatus(d) === 'COMPLETED') return 'This drive has finished';
  if (cand.staffStatus !== 'PENDING') return 'The placement cell has already decided on your participation';
  return null;
}

async function recordResponse(d: PlacementDrive, cand: Candidate, response: 'ACCEPTED' | 'DECLINED', actor: { id: string; name: string; ip?: string | null; userAgent?: string | null; source: 'student_app' | 'email_link' }) {
  if (cand.response === response) return;
  await prisma.placementDriveCandidate.update({ where: { id: cand.id }, data: { response, respondedAt: clock.now() } });
  const accepted = await prisma.placementDriveCandidate.count({ where: { driveId: d.id, response: 'ACCEPTED' } });
  await prisma.placementDrive.update({ where: { id: d.id }, data: { appliedCount: accepted } });
  await audit({ collegeId: d.collegeId, actorId: actor.id, actorName: actor.name, ip: actor.ip, userAgent: actor.userAgent, source: actor.source }, { action: `drive.${response.toLowerCase()}`, entityType: 'placement_drive', entityId: d.id, summary: `${response === 'ACCEPTED' ? 'accepted' : 'declined'} the ${d.company} drive invitation${actor.source === 'email_link' ? ' from the email' : ''}` });
}

/** Accept or decline an invitation (student's own decision — staff approval is separate). */
export async function respond(ctx: Ctx, id: string, response: 'ACCEPTED' | 'DECLINED') {
  const d = await driveOr404(ctx, id);
  const cand = await prisma.placementDriveCandidate.findFirst({ where: { driveId: id, userId: ctx.userId } });
  const blocked = blockedReason(d, cand);
  if (blocked) throw !cand || cand.inviteStatus === 'NOT_INVITED' ? errors.forbidden(blocked) : errors.conflict(blocked);
  await recordResponse(d, cand!, response, { id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'student_app' });
  return myDrive(ctx, id);
}

/** Public: what the email link shows (no session — the signed token is the credential). */
export async function inspectDriveToken(token: string) {
  const t = readDriveToken(token);
  if (!t) return { state: 'invalid' as const };
  const cand = await prisma.placementDriveCandidate.findUnique({ where: { id: t.candidateId }, include: { drive: true } });
  if (!cand) return { state: 'invalid' as const };
  const d = cand.drive;
  const [u, college] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: cand.userId }, select: { id: true, name: true, status: true, departmentId: true, degreeId: true, sectionId: true } }),
    prisma.college.findUniqueOrThrow({ where: { id: d.collegeId }, select: { name: true, shortName: true, brandColor: true } }),
  ]);
  const L = await labelsFor(d.collegeId);
  let blocked = t.expired ? 'This link has expired — open the drive in Kalvi to respond' : blockedReason(d, cand);
  if (!blocked) {
    // Same permission as in the app: Placement → Applications → Create.
    const access = await loadAccess(d.collegeId, u);
    if (!access.perms.has('placement.applications.create')) blocked = 'Accepting drives isn’t enabled for your account — ask the placement cell';
  }
  return {
    state: t.expired ? ('expired' as const) : ('valid' as const),
    college,
    student: { name: u.name, hasAccount: u.status === 'ACTIVE' },
    drive: { ...shapeDrive(d), about: d.about ?? '', criteriaLines: criteriaLines(readCriteria(d.criteria), L) },
    response: cand.response as 'PENDING' | 'ACCEPTED' | 'DECLINED',
    staffStatus: cand.staffStatus as 'PENDING' | 'APPROVED' | 'REJECTED',
    respondedAt: cand.respondedAt?.toISOString() ?? null,
    canRespond: !blocked,
    blocked,
  };
}

/** Public: Accept / Decline from the email link. */
export async function respondByToken(token: string, response: 'ACCEPTED' | 'DECLINED', meta: { ip?: string; userAgent?: string }) {
  const info = await inspectDriveToken(token);
  if (info.state !== 'valid') throw errors.gone(info.state === 'expired' ? 'This link has expired — open the drive in Kalvi to respond' : 'This link is not valid', { state: info.state });
  if (!info.canRespond) throw errors.conflict(info.blocked ?? 'You can’t respond to this drive');
  const t = readDriveToken(token)!;
  const cand = await prisma.placementDriveCandidate.findUniqueOrThrow({ where: { id: t.candidateId }, include: { drive: true } });
  await recordResponse(cand.drive, cand, response, { id: cand.userId, name: info.student.name, ip: meta.ip, userAgent: meta.userAgent, source: 'email_link' });
  return inspectDriveToken(token);
}

/** Degrees, departments, batches and sections for Placement pickers and filters (no Structure permission needed). */
export async function options(ctx: Ctx) {
  const [degrees, departments, batches, sections] = await Promise.all([
    prisma.degree.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, shortName: true, name: true, level: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.department.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, degreeId: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.batch.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, degreeId: true, label: true, status: true, admissionYear: true }, orderBy: { admissionYear: 'desc' } }),
    // Sections that have students.
    prisma.section.findMany({ where: { collegeId: ctx.collegeId, students: { some: { deletedAt: null } } }, select: { id: true, departmentId: true, batchId: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { degrees, departments, batches, sections };
}
