/**
 * Placement Hub — the student's own 4-step registration: draft, documents, submit.
 * Staff review lives in review.ts. Statuses:
 *   registration.reviewStatus  DRAFT → PENDING_VERIFICATION ⇄ CHANGES_REQUIRED → VERIFIED → APPROVED
 *   participation.status       INTERESTED → REGISTERED → VERIFIED → APPROVED (the drive pool)
 */
import type { PlacementDocument, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify, usersWithRoles } from '../../core/notifications.js';
import { inScope } from '../../core/permissions/scope.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import type { RequestContext } from '../../middleware/context.js';
import { storage, tenantKey } from '../../services/storage.js';
import { logger } from '../../lib/logger.js';
import { CATALOG } from './catalog.js';
import { handlesOf, sameHandles, syncHandles } from './coding.js';
import { activeSeason, changeStatus } from './engine.js';
import { STATUS_LABEL } from './labels.js';
import { completion, derived, eligibilityFingerprint, profileSchema, readProfile, slotsOf, validateProfile, withDerived, type Profile } from './profile.js';
import { notifyHolders } from './reviewers.js';
import { closedReason, requireOpen, windowOf } from './window.js';

export type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };

/** Participation statuses that may fill and edit a registration. */
const ACTIVE = ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'];

export const REVIEW_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_VERIFICATION: 'Pending verification',
  CHANGES_REQUIRED: 'Changes required',
  VERIFIED: 'Verified',
  APPROVED: 'Approved',
};

export const userInclude = { degree: { select: { name: true, shortName: true, level: true } }, department: { select: { name: true, code: true } }, section: { select: { name: true } }, batch: { select: { label: true } } } satisfies Prisma.UserInclude;
type UserWith = Prisma.UserGetPayload<{ include: typeof userInclude }>;

/** Account fields shown read-only in Step 1 — they come from People, not the form. */
export function identityOf(u: UserWith) {
  return {
    role: 'Student',
    name: u.name,
    initial: u.initial ?? '',
    email: u.email,
    alternateEmail: u.alternateEmail ?? '',
    phone: u.mobile ?? '',
    gender: u.gender ? u.gender.charAt(0) + u.gender.slice(1).toLowerCase() : '',
    roll: u.rollNumber ?? '',
    degree: u.degree?.name ?? '',
    degreeShort: u.degree?.shortName ?? '',
    level: u.degree?.level ?? 'UG',
    department: u.department?.name ?? '',
    departmentCode: u.department?.code ?? '',
    section: u.section?.name ?? '',
    batch: u.batch?.label ?? '',
    admissionYear: u.admissionYear ? String(u.admissionYear) : '',
  };
}

export function docShape(d: PlacementDocument) {
  return {
    id: d.id,
    field: d.field,
    label: d.label,
    section: d.section,
    name: d.name,
    size: d.size,
    contentType: d.contentType,
    status: d.status as 'PENDING' | 'APPROVED' | 'REJECTED',
    remarks: d.remarks,
    reviewedBy: d.reviewedByName,
    reviewedAt: d.reviewedAt?.toISOString() ?? null,
    uploadedAt: d.createdAt.toISOString(),
    supersededAt: d.supersededAt?.toISOString() ?? null,
  };
}

async function mine(ctx: Ctx) {
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.notFound('Active placement season');
  const p = await prisma.placementParticipation.findFirst({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId },
    include: { registration: { include: { documents: { where: { supersededAt: null }, orderBy: { createdAt: 'asc' } } } }, user: { include: userInclude } },
  });
  if (!p) throw errors.notFound('Placement participation');
  return p;
}
type Mine = Awaited<ReturnType<typeof mine>>;

const isPg = (u: UserWith) => u.degree?.level === 'PG';
const actorOf = (ctx: Ctx) => ({ id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent });

function requireActive(p: Mine) {
  if (!ACTIVE.includes(p.status)) throw errors.conflict('Choose Interested in placements before registering');
  // Start / edit / upload / submit only while the placement cell keeps the registration window open.
  requireOpen(p);
}

/** Everything the registration page needs. */
export async function myProfile(ctx: Ctx) {
  const p = await mine(ctx);
  const reg = p.registration;
  const docs = reg?.documents ?? [];
  const files = new Set(docs.map((d) => d.field));
  const profile = withDerived(readProfile(reg?.profile, isPg(p.user)), files);
  const reviewStatus = reg?.reviewStatus ?? 'DRAFT';
  return {
    participation: { status: p.status, label: STATUS_LABEL[p.status] },
    identity: identityOf(p.user),
    registration: {
      state: !reg ? ('NOT_STARTED' as const) : reg.confirmedAt ? ('SUBMITTED' as const) : ('DRAFT' as const),
      reviewStatus,
      reviewLabel: REVIEW_LABEL[reviewStatus] ?? reviewStatus,
      reviewNote: reg?.reviewNote ?? null,
      step: reg?.step ?? 1,
      submittedAt: reg?.confirmedAt?.toISOString() ?? null,
      savedAt: reg?.updatedAt.toISOString() ?? null, createdAt: reg?.createdAt.toISOString() ?? null,
    },
    profile,
    documents: docs.map(docShape),
    slots: slotsOf(profile),
    issues: validateProfile(profile, files),
    derived: derived(profile, isPg(p.user)),
    completion: completion(profile, files, p.user.alternateEmail, isPg(p.user)),
    /** Registration window — set by the placement cell; editing only while it's open. */
    window: windowOf(p),
    closedReason: closedReason(p),
    canEdit: ACTIVE.includes(p.status) && !closedReason(p) && (ctx.access.perms.has('placement.registration.create') || ctx.access.perms.has('placement.registration.edit')),
    catalog: CATALOG,
  };
}

/**
 * Send an approved/verified registration back to review (student changed eligibility details or documents).
 * Drive participation that already started is flagged for staff — never deleted (requirements §9).
 */
async function backToReview(ctx: Ctx, p: Mine, reason: string) {
  const reg = p.registration;
  if (!reg) return;
  await prisma.placementRegistration.update({ where: { id: reg.id }, data: { reviewStatus: 'PENDING_VERIFICATION', approvedAt: null, approvedById: null, detailsReviewedAt: null, detailsReviewedById: null } });
  await notifyReviewers(ctx, p, `${p.user.name} updated their placement registration`, `Changed: ${reason}. Review and approve it again.`);
  if (p.status === 'VERIFIED' || p.status === 'APPROVED') {
    await changeStatus({ participationId: p.id, to: 'REGISTERED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: reason });
    await prisma.placementDriveCandidate.updateMany({
      where: { participationId: p.id, OR: [{ inviteStatus: 'SENT' }, { response: { not: 'PENDING' } }, { staffStatus: { not: 'PENDING' } }] },
      data: { flagged: true, flagReason: `Registration back in review — ${reason}` },
    });
  }
}

/** The student's DPC reviewers verify changes (the Placement Officers when nobody is assigned). */
async function notifyReviewers(ctx: Ctx, p: Mine, title: string, body: string) {
  await notifyHolders(ctx.collegeId, 'DPC', p.user, title, body, `/placement/registrations/${p.userId}`);
}

export const saveInput = z.object({ profile: profileSchema, step: z.coerce.number().int().min(1).max(5).default(1) });

/** Save draft (also used after submission — then eligibility changes return an approved registration to review). */
export async function saveProfile(ctx: Ctx, input: z.infer<typeof saveInput>) {
  const p = await mine(ctx);
  requireActive(p);
  const reg = p.registration;
  const before = readProfile(reg?.profile, isPg(p.user));
  // Semester status is derived from GPA + marksheet, whatever the client sent.
  const profile: Profile = withDerived(input.profile, new Set((reg?.documents ?? []).map((x) => x.field)));
  const d = derived(profile, isPg(p.user));
  const columns = {
    profile: profile as unknown as Prisma.InputJsonValue,
    step: input.step,
    cgpa: d.overallCgpa,
    activeBacklogs: d.arrears.current,
    tenthPct: d.sslcPct,
    twelfthPct: d.hslcPct,
    linkedin: profile.certifications.links.linkedin || null,
    portfolio: profile.certifications.links.portfolio || profile.certifications.links.github || null,
  };
  const saved = await prisma.placementRegistration.upsert({ where: { participationId: p.id }, create: { collegeId: ctx.collegeId, participationId: p.id, ...columns }, update: columns });

  // Coding usernames: keep their stats rows in step; a changed username has to be checked by staff again.
  const handles = handlesOf(profile);
  await syncHandles(ctx.collegeId, ctx.userId, handles).catch((err) => logger.warn({ err }, 'coding handles sync failed'));
  if (saved.codingReviewedAt && !sameHandles(handlesOf(before), handles)) await prisma.placementRegistration.update({ where: { id: saved.id }, data: { codingReviewedAt: null, codingReviewedById: null } });

  // Files whose entry was removed (or section switched off) leave the registration.
  const slots = new Set(slotsOf(profile).map((s) => s.field));
  const orphans = (reg?.documents ?? []).filter((x) => !slots.has(x.field));
  if (orphans.length) await prisma.placementDocument.updateMany({ where: { id: { in: orphans.map((x) => x.id) } }, data: { supersededAt: clock.now() } });

  const relevantChange = eligibilityFingerprint(before) !== eligibilityFingerprint(profile) || orphans.some((x) => x.status === 'APPROVED');
  if (saved.confirmedAt && relevantChange) {
    if (saved.reviewStatus === 'VERIFIED' || saved.reviewStatus === 'APPROVED') await backToReview(ctx, { ...p, registration: { ...saved, documents: [] } }, 'academic details changed after approval');
    else await prisma.placementRegistration.update({ where: { id: saved.id }, data: { detailsReviewedAt: null, detailsReviewedById: null } });
  }
  return myProfile(ctx);
}

export const alternateInput = z.object({ email: z.email('Enter a valid email').max(200) });

/** Alternate email — asked when the student says they're interested; required before submitting. */
export async function saveAlternate(ctx: Ctx, email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { email: true } });
  if (u.email.trim().toLowerCase() === email.trim().toLowerCase()) throw errors.validation('Use an email different from your college email', [{ path: 'email', message: 'Must differ from your college email' }]);
  await prisma.user.update({ where: { id: ctx.userId }, data: { alternateEmail: email.trim() } });
  return { alternateEmail: email.trim() };
}

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
};

/** Check type (by content, not just the name) and size against a catalog rule. */
export function checkFile(file: { buffer: Buffer; mimetype: string; size: number }, rule: { maxMB: number; types: readonly string[]; label: string }) {
  if (!rule.types.includes(file.mimetype) || file.size > rule.maxMB * 1024 * 1024) throw errors.badRequest(`Upload ${rule.label}`);
  if (!MAGIC[file.mimetype]?.(file.buffer)) throw errors.badRequest('The file doesn’t match its type — export it again as PDF, JPG or PNG');
}

/** Upload (or replace) the file for one slot. The previous file is kept as history. */
export async function uploadDocument(ctx: Ctx, field: string, file: { buffer: Buffer; originalname: string; mimetype: string; size: number }) {
  const p = await mine(ctx);
  requireActive(p);
  const profile = readProfile(p.registration?.profile, isPg(p.user));
  const slot = slotsOf(profile).find((s) => s.field === field);
  if (!slot) throw errors.badRequest('Save this entry first, then upload its file');
  checkFile(file, slot.resume ? CATALOG.resume : CATALOG.upload);

  const reg = p.registration ?? (await prisma.placementRegistration.create({ data: { collegeId: ctx.collegeId, participationId: p.id, profile: profile as unknown as Prisma.InputJsonValue } }));
  const previous = (p.registration?.documents ?? []).find((x) => x.field === field);
  const key = tenantKey(ctx.collegeId, 'placement', `${ctx.userId}-${field}-${file.originalname}`);
  await storage.put(key, file.buffer, file.mimetype);
  const now = clock.now();
  await prisma.$transaction([
    ...(previous ? [prisma.placementDocument.update({ where: { id: previous.id }, data: { supersededAt: now } })] : []),
    prisma.placementDocument.create({ data: { collegeId: ctx.collegeId, registrationId: reg.id, field, name: file.originalname.slice(-120), label: slot.label, section: slot.section, storageKey: key, contentType: file.mimetype, size: file.size, createdAt: now } }),
    ...(slot.resume ? [prisma.placementRegistration.update({ where: { id: reg.id }, data: { resumeKey: key, resumeName: file.originalname.slice(-120) } })] : []),
  ]);
  // A new file needs review. Replacing a file on an approved registration sends it back to review.
  if (reg.confirmedAt && (reg.reviewStatus === 'VERIFIED' || reg.reviewStatus === 'APPROVED')) await backToReview(ctx, p, `${slot.label} replaced`);
  return myProfile(ctx);
}

/** Remove an uploaded file (kept as history for reviewers). */
export async function removeDocument(ctx: Ctx, id: string) {
  const p = await mine(ctx);
  requireActive(p);
  const doc = (p.registration?.documents ?? []).find((x) => x.id === id);
  if (!doc || !p.registration) throw errors.notFound('Document');
  await prisma.placementDocument.update({ where: { id }, data: { supersededAt: clock.now() } });
  if (doc.field === 'resume') await prisma.placementRegistration.update({ where: { id: p.registration.id }, data: { resumeKey: null, resumeName: null } });
  const reg = p.registration;
  if (reg.confirmedAt && doc.status === 'APPROVED' && (reg.reviewStatus === 'VERIFIED' || reg.reviewStatus === 'APPROVED')) await backToReview(ctx, p, `${doc.label} removed`);
  return myProfile(ctx);
}

/** Final submission (or resubmission after “Changes required”). */
export async function submitProfile(ctx: Ctx) {
  const p = await mine(ctx);
  requireActive(p);
  if (!p.user.alternateEmail) throw errors.validation('Add your alternate email first', [{ path: 'alternateEmail', message: 'Add an alternate email' }]);
  const profile = readProfile(p.registration?.profile, isPg(p.user));
  const issues = validateProfile(profile, new Set((p.registration?.documents ?? []).map((d) => d.field)));
  if (issues.length) throw errors.validation(issues.length === 1 ? issues[0]!.message : `Fix ${issues.length} details before submitting`, issues);

  const reg = p.registration ?? (await prisma.placementRegistration.create({ data: { collegeId: ctx.collegeId, participationId: p.id, profile: profile as unknown as Prisma.InputJsonValue } }));
  const first = !reg.confirmedAt;
  const now = clock.now();
  if (first) {
    await prisma.placementRegistration.update({ where: { id: reg.id }, data: { confirmedAt: now, reviewStatus: 'PENDING_VERIFICATION', reviewNote: null, step: 4 } });
    // INTERESTED → REGISTERED notifies the HOD and placement coordinators of the department.
    if (p.status === 'INTERESTED') await changeStatus({ participationId: p.id, to: 'REGISTERED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: 'Placement registration submitted' });
  } else if (reg.reviewStatus === 'CHANGES_REQUIRED' || reg.reviewStatus === 'DRAFT') {
    await prisma.placementRegistration.update({ where: { id: reg.id }, data: { confirmedAt: now, reviewStatus: 'PENDING_VERIFICATION', reviewNote: null } });
    await notifyReviewers(ctx, p, `${p.user.name} resubmitted their placement registration`, 'Review the corrected details and documents.');
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'student_app' }, { action: first ? 'registration.submit' : 'registration.resubmit', entityType: 'placement_registration', entityId: reg.id, summary: `${first ? 'submitted' : 'resubmitted'} the placement registration` });
  return myProfile(ctx);
}

/** A short-lived link to a document — the student's own, or a student in the reviewer's scope. */
export async function documentUrl(ctx: Ctx, id: string) {
  const d = await prisma.placementDocument.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { registration: { include: { participation: { include: { user: { select: { id: true, departmentId: true, degreeId: true, sectionId: true } } } } } } } });
  if (!d) throw errors.notFound('Document');
  const own = d.registration.participation.userId === ctx.userId;
  if (!own && !(ctx.access.perms.has('placement.registration.view') && inScope(ctx, 'placement.registration.view', d.registration.participation.user))) throw errors.notFound('Document');
  return { url: await storage.signedUrl(d.storageKey, 300), download: await storage.signedUrl(d.storageKey, 300, d.name), name: d.name, contentType: d.contentType };
}
