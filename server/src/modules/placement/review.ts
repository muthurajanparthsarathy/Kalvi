/**
 * Placement Hub — staff registration review (requirements §8–9).
 *   Registration Dashboard → student list → one student's full registration + documents.
 *   DPC.Verification  = department staff approve every submitted document and check the details → VERIFIED
 *   PC.Confirmation   = the Placement Coordinator confirms the verified registration → APPROVED (drive pool)
 * Who does each step comes from the DPC / PC reviewer assignments (reviewers.ts): the most specific assignment
 * covering the student's class, and the person must still hold the step's permission (Participation → Approve for
 * DPC, Registration → Approve for PC). DPC and PC are different people. The Placement Officer (the permission
 * college-wide) can do either step for anyone. Reviewers also see the students they cover outside their department.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { inScope, userScopeWhere } from '../../core/permissions/scope.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { pageMeta, paginate } from '../../lib/list.js';
import { sendParticipationConfirmation } from '../../services/emails.js';
import { CATALOG } from './catalog.js';
import { activeSeason, changeStatus } from './engine.js';
import { docShape, identityOf, REVIEW_LABEL, type Ctx } from './hub.js';
import { STATUS_LABEL } from './labels.js';
import { completion, derived, readProfile, slotsOf, withDerived } from './profile.js';
import { refreshStudent, studentView } from './coding.js';
import { onRegistrationApproved } from './drives.js';
import { assignmentsOf, covers, coverWhere, holdersOf, mayAct, notifyHolders, overrides, type Assignment, type Placed } from './reviewers.js';
import { openForCorrection, whenText, windowOf } from './window.js';

const VIEW = 'placement.registration.view';
const APPROVE = 'placement.participation.approve';
/** PC.Confirmation — Placement → Registration → Approve (Placement Coordinator / Officer). */
const CONFIRM = 'placement.registration.approve';
/** Students the viewer may see: their Registration → View scope, plus every class they review. */
const viewWhere = (ctx: Ctx, list: Assignment[]): Prisma.UserWhereInput => {
  const base = userScopeWhere(ctx, VIEW);
  const mine = coverWhere(list, ctx.userId);
  return mine ? { OR: [base, mine] } : base;
};
const names = (list: Assignment[]) => list.map((a) => a.name).join(', ');
/** Who holds the next step for this student, as words for the page (the Placement Officer when nobody is assigned). */
const pendingWith = (list: Assignment[], rs: string | undefined, u: Placed) =>
  rs === 'PENDING_VERIFICATION' ? names(holdersOf(list, 'DPC', u)) || 'Placement Officer' : rs === 'VERIFIED' ? names(holdersOf(list, 'PC', u)) || 'Placement Officer' : null;

async function seasonOrThrow(collegeId: string) {
  const s = await activeSeason(collegeId);
  if (!s) throw errors.notFound('Active placement season');
  return s;
}

const actorOf = (ctx: Ctx) => ({ id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent });
const auditActor = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' as const });

/** Registered = submitted at least once; verified/confirmed follow the review status. */
function stage(reg: { confirmedAt: Date | null; reviewStatus: string } | null) {
  const registered = !!reg?.confirmedAt;
  const verified = registered && (reg!.reviewStatus === 'VERIFIED' || reg!.reviewStatus === 'APPROVED');
  const confirmed = registered && reg!.reviewStatus === 'APPROVED';
  return { registered, verified, confirmed };
}

// ───────────────────────────── Dashboard ─────────────────────────────

const optionalFlag = z.preprocess((v) => (v === undefined || v === '' ? undefined : v === true || v === 'true' || v === '1'), z.boolean().optional());
/** Comma list → ids ("a,b" or repeated params). */
const ids = z.preprocess((v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []), z.array(z.string().trim().min(1).max(40)).max(200));
export const dashboardInput = z.object({
  /** Pick batches by id (current or passed out). Without any, every batch in the season counts. */
  batchIds: ids,
  degreeIds: ids,
  departmentIds: ids,
  sectionIds: ids,
  // Older callers: current / passed-out batches by status, and single ids.
  current: optionalFlag,
  passed: optionalFlag,
  degreeId: z.string().optional(),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
});

/** Batch → Degree → Department → Section, with Registered / DPC.Verification / PC.Confirmation counts. */
export async function dashboard(ctx: Ctx, q: z.infer<typeof dashboardInput>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const byStatus = q.current !== undefined || q.passed !== undefined;
  const batchStatus = [...(q.current ? (['UPCOMING', 'ACTIVE'] as const) : []), ...(q.passed ? (['GRADUATED'] as const) : [])];
  const list = (many: string[], one?: string) => (many.length ? many : one ? [one] : []);
  const degreeIds = list(q.degreeIds, q.degreeId);
  const departmentIds = list(q.departmentIds, q.departmentId);
  const sectionIds = list(q.sectionIds, q.sectionId);
  const rows = await prisma.placementParticipation.findMany({
    where: {
      collegeId: ctx.collegeId,
      seasonId: season.id,
      status: { not: 'NOT_INTERESTED' },
      user: {
        AND: [
          viewWhere(ctx, await assignmentsOf(ctx.collegeId)),
          { deletedAt: null },
          ...(q.batchIds.length ? [{ batchId: { in: q.batchIds } }] : byStatus ? [{ batch: { status: { in: batchStatus.length ? batchStatus : ['ACTIVE' as const] } } }] : []),
          ...(degreeIds.length ? [{ degreeId: { in: degreeIds } }] : []),
          ...(departmentIds.length ? [{ departmentId: { in: departmentIds } }] : []),
          ...(sectionIds.length ? [{ sectionId: { in: sectionIds } }] : []),
        ],
      },
    },
    select: {
      registration: { select: { confirmedAt: true, reviewStatus: true } },
      user: { select: { batchId: true, degreeId: true, departmentId: true, sectionId: true, batch: { select: { label: true, status: true } }, degree: { select: { shortName: true } }, department: { select: { code: true, name: true } }, section: { select: { name: true } } } },
    },
  });
  type Group = { key: string; batchId: string | null; batch: string; batchStatus: string | null; degreeId: string | null; degree: string; departmentId: string | null; department: string; departmentName: string; sectionId: string | null; section: string; total: number; registered: number; notRegistered: number; verified: number; notVerified: number; confirmed: number; notConfirmed: number };
  const groups = new Map<string, Group>();
  const totals = { total: 0, registered: 0, notRegistered: 0, verified: 0, notVerified: 0, confirmed: 0, notConfirmed: 0 };
  for (const r of rows) {
    const u = r.user;
    const key = [u.batchId, u.degreeId, u.departmentId, u.sectionId].join('|');
    const g =
      groups.get(key) ??
      ({ key, batchId: u.batchId, batch: u.batch?.label ?? '—', batchStatus: u.batch?.status ?? null, degreeId: u.degreeId, degree: u.degree?.shortName ?? '—', departmentId: u.departmentId, department: u.department?.name ?? '—', departmentName: u.department?.name ?? '', sectionId: u.sectionId, section: u.section?.name ?? '—', total: 0, registered: 0, notRegistered: 0, verified: 0, notVerified: 0, confirmed: 0, notConfirmed: 0 } as Group);
    const s = stage(r.registration);
    for (const t of [g, totals]) {
      t.total++;
      if (s.registered) t.registered++;
      else t.notRegistered++;
      if (s.registered) {
        if (s.verified) t.verified++;
        else t.notVerified++;
        if (s.confirmed) t.confirmed++;
        else t.notConfirmed++;
      }
    }
    groups.set(key, g);
  }
  const items = [...groups.values()].sort((a, b) => b.batch.localeCompare(a.batch) || a.degree.localeCompare(b.degree) || a.department.localeCompare(b.department) || a.section.localeCompare(b.section));
  return { season: { name: season.name }, items, totals };
}

// ───────────────────────────── Student list ─────────────────────────────

export const listInput = z.object({
  page: z.coerce.number().int().min(1).default(1),
  /** Up to 500 a page — the Registrations page loads every student of the season and filters locally. */
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  q: z.string().trim().max(120).optional(),
  batchId: z.string().optional(),
  degreeId: z.string().optional(),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
  current: z.preprocess((v) => (v === undefined ? undefined : v === true || v === 'true' || v === '1'), z.boolean().optional()),
  passed: z.preprocess((v) => (v === undefined ? undefined : v === true || v === 'true' || v === '1'), z.boolean().optional()),
  /** registered | not_registered | verified | not_verified | confirmed | not_confirmed */
  stage: z.enum(['registered', 'not_registered', 'verified', 'not_verified', 'confirmed', 'not_confirmed']).optional(),
  review: z.enum(['DRAFT', 'PENDING_VERIFICATION', 'CHANGES_REQUIRED', 'VERIFIED', 'APPROVED']).optional(),
  /** Registrations → Reports: also how much of the form each student has filled (reads every profile). */
  detail: optionalFlag,
});

function stageWhere(s: z.infer<typeof listInput>['stage']): Prisma.PlacementParticipationWhereInput {
  const submitted = { confirmedAt: { not: null } } satisfies Prisma.PlacementRegistrationWhereInput;
  switch (s) {
    case 'registered':
      return { registration: { is: submitted } };
    case 'not_registered':
      return { OR: [{ registration: { is: null } }, { registration: { is: { confirmedAt: null } } }] };
    case 'verified':
      return { registration: { is: { ...submitted, reviewStatus: { in: ['VERIFIED', 'APPROVED'] } } } };
    case 'not_verified':
      return { registration: { is: { ...submitted, reviewStatus: { notIn: ['VERIFIED', 'APPROVED'] } } } };
    case 'confirmed':
      return { registration: { is: { ...submitted, reviewStatus: 'APPROVED' } } };
    case 'not_confirmed':
      return { registration: { is: { ...submitted, reviewStatus: { not: 'APPROVED' } } } };
    default:
      return {};
  }
}

export async function list(ctx: Ctx, q: z.infer<typeof listInput>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const batchStatus = q.current === undefined && q.passed === undefined ? null : [...(q.current ? (['UPCOMING', 'ACTIVE'] as const) : []), ...(q.passed ? (['GRADUATED'] as const) : [])];
  const reviewers = await assignmentsOf(ctx.collegeId);
  const where: Prisma.PlacementParticipationWhereInput = {
    AND: [
      { collegeId: ctx.collegeId, seasonId: season.id, status: { not: 'NOT_INTERESTED' } },
      {
        user: {
          AND: [
            viewWhere(ctx, reviewers),
            { deletedAt: null },
            ...(q.batchId ? [{ batchId: q.batchId }] : []),
            ...(q.degreeId ? [{ degreeId: q.degreeId }] : []),
            ...(q.departmentId ? [{ departmentId: q.departmentId }] : []),
            ...(q.sectionId ? [{ sectionId: q.sectionId }] : []),
            ...(batchStatus ? [{ batch: { status: { in: batchStatus.length ? batchStatus : ['ACTIVE' as const] } } }] : []),
            ...(q.q ? [{ OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { rollNumber: { contains: q.q, mode: 'insensitive' as const } }, { email: { contains: q.q, mode: 'insensitive' as const } }] }] : []),
          ],
        },
      },
      stageWhere(q.stage),
      ...(q.review ? [{ registration: { is: { reviewStatus: q.review } } }] : []),
    ],
  };
  const [total, rows] = await Promise.all([
    prisma.placementParticipation.count({ where }),
    prisma.placementParticipation.findMany({
      where,
      orderBy: [{ user: { rollNumber: 'asc' } }, { user: { name: 'asc' } }],
      ...paginate(q),
      select: {
        status: true,
        registration: {
          select: {
            id: true,
            confirmedAt: true,
            reviewStatus: true,
            reviewNote: true,
            updatedAt: true,
            verifiedAt: true,
            verifiedById: true,
            approvedAt: true,
            approvedById: true,
            cgpa: true,
            activeBacklogs: true,
            documents: { where: { supersededAt: null }, select: { status: true } },
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            image: true,
            rollNumber: true,
            email: true,
            mobile: true,
            alternateEmail: true,
            batchId: true,
            departmentId: true,
            degreeId: true,
            sectionId: true,
            degree: { select: { shortName: true, level: true } },
            department: { select: { code: true, name: true } },
            section: { select: { name: true } },
            batch: { select: { label: true, status: true } },
          },
        },
      },
    }),
  ]);
  // Who verified (DPC) and who confirmed (PC), by name.
  const actorIds = [...new Set(rows.flatMap((r) => [r.registration?.verifiedById, r.registration?.approvedById]).filter((x): x is string => !!x))];
  const actors = new Map((actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  // Registrations → Reports: how much of the form each student has filled (the same checklist the student sees).
  const filled = new Map<string, number>();
  if (q.detail) {
    const regIds = rows.map((r) => r.registration?.id).filter((x): x is string => !!x);
    const profiles = regIds.length ? await prisma.placementRegistration.findMany({ where: { id: { in: regIds } }, select: { id: true, profile: true, documents: { where: { supersededAt: null }, select: { field: true } } } }) : [];
    const byId = new Map(profiles.map((x) => [x.id, x]));
    for (const r of rows) {
      const reg = r.registration && byId.get(r.registration.id);
      const pg = r.user.degree?.level === 'PG';
      filled.set(r.user.id, completion(readProfile(reg?.profile, pg), new Set(reg?.documents.map((d) => d.field) ?? []), r.user.alternateEmail, pg).percent);
    }
  }
  return {
    items: rows.map((r) => {
      const reg = r.registration;
      const docs = reg?.documents ?? [];
      const n = (s: string) => docs.filter((d) => d.status === s).length;
      const s = stage(reg);
      return {
        userId: r.user.id,
        name: r.user.name,
        image: r.user.image ?? null,
        roll: r.user.rollNumber,
        degree: r.user.degree?.shortName ?? '—',
        department: r.user.department?.name ?? '—',
        departmentName: r.user.department?.name ?? '',
        section: r.user.section?.name ?? '—',
        batch: r.user.batch?.label ?? '—',
        batchStatus: r.user.batch?.status ?? null,
        // Ids, so the Registrations page filters the list the same way as its class table.
        batchId: r.user.batchId,
        degreeId: r.user.degreeId,
        departmentId: r.user.departmentId,
        sectionId: r.user.sectionId,
        registration: !reg ? 'Not started' : reg.confirmedAt ? 'Submitted' : 'Draft',
        submitted: s.registered,
        documents: { total: docs.length, approved: n('APPROVED'), rejected: n('REJECTED'), pending: n('PENDING') },
        verification: s.verified ? 'Verified' : 'Not verified',
        approval: s.registered ? (REVIEW_LABEL[reg!.reviewStatus] ?? reg!.reviewStatus) : 'Not submitted',
        reviewStatus: reg?.reviewStatus ?? 'DRAFT',
        /** This viewer has the next step: DPC.Verification on pending, PC.Confirmation on verified (not by whoever verified). */
        canAct:
          (reg?.reviewStatus === 'PENDING_VERIFICATION' && mayAct(ctx, reviewers, 'DPC', r.user)) ||
          (reg?.reviewStatus === 'VERIFIED' && mayAct(ctx, reviewers, 'PC', r.user) && (reg.verifiedById !== ctx.userId || overrides(ctx, reviewers, 'PC'))),
        /**
         * "Edit approval", step by step: until PC confirmation the DPC (review documents; once verified, change it or send
         * it back); once confirmed only the PC (send it back) — the same rules as the review page.
         */
        canEdit:
          !!reg?.confirmedAt &&
          reg.reviewStatus !== 'DRAFT' &&
          (reg.reviewStatus === 'APPROVED'
            ? mayAct(ctx, reviewers, 'PC', r.user) && (reg.verifiedById !== ctx.userId || overrides(ctx, reviewers, 'PC'))
            : mayAct(ctx, reviewers, 'DPC', r.user)),
        /** Who the next step waits for (the class's DPC or PC reviewers). */
        pendingWith: pendingWith(reviewers, reg?.reviewStatus, r.user),
        updatedAt: reg?.updatedAt.toISOString() ?? null,
        email: r.user.email,
        mobile: r.user.mobile ?? null,
        /** Submitted (latest), DPC verified and PC confirmed — when and by whom. */
        submittedAt: reg?.confirmedAt?.toISOString() ?? null,
        verifiedAt: s.verified ? (reg?.verifiedAt?.toISOString() ?? null) : null,
        verifiedBy: s.verified && reg?.verifiedById ? (actors.get(reg.verifiedById) ?? null) : null,
        confirmedAt: s.confirmed ? (reg?.approvedAt?.toISOString() ?? null) : null,
        confirmedBy: s.confirmed && reg?.approvedById ? (actors.get(reg.approvedById) ?? null) : null,
        /** Why it was sent back (changes required). */
        reviewNote: reg?.reviewStatus === 'CHANGES_REQUIRED' ? (reg.reviewNote ?? null) : null,
        /** The class's assigned reviewers (blank = nobody assigned; the Placement Officer covers it). */
        dpcReviewers: names(holdersOf(reviewers, 'DPC', r.user)) || null,
        pcReviewers: names(holdersOf(reviewers, 'PC', r.user)) || null,
        cgpa: reg?.cgpa != null ? Number(reg.cgpa) : null,
        backlogs: reg ? reg.activeBacklogs : null,
        /** With `detail`: % of the registration form filled. */
        ...(q.detail ? { completion: filled.get(r.user.id) ?? 0 } : {}),
      };
    }),
    ...pageMeta(q, total),
  };
}

// ───────────────────────────── One student ─────────────────────────────

async function load(ctx: Ctx, userId: string) {
  const season = await seasonOrThrow(ctx.collegeId);
  const p = await prisma.placementParticipation.findFirst({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId },
    include: {
      user: { include: { degree: { select: { name: true, shortName: true, level: true } }, department: { select: { name: true, code: true } }, section: { select: { name: true } }, batch: { select: { label: true } } } },
      registration: { include: { documents: { orderBy: { createdAt: 'desc' } } } },
      events: { orderBy: { createdAt: 'desc' }, take: 30 },
    },
  });
  const reviewers = await assignmentsOf(ctx.collegeId);
  if (!p || !(inScope(ctx, VIEW, p.user) || covers(reviewers, ctx.userId, p.user))) throw errors.notFound('Student');
  return Object.assign(p, { reviewers });
}
type Loaded = Awaited<ReturnType<typeof load>>;

function can(ctx: Ctx, p: Loaded) {
  const reg = p.registration;
  const submitted = !!reg?.confirmedAt;
  // DPC: the class's DPC reviewer (or the Placement Officer). PC: the class's PC reviewer (or the Placement Officer) —
  // never the person who verified it, so the two steps are done by different people (the Placement Officer excepted).
  const review = mayAct(ctx, p.reviewers, 'DPC', p.user);
  const confirmer = mayAct(ctx, p.reviewers, 'PC', p.user) && (reg?.verifiedById !== ctx.userId || overrides(ctx, p.reviewers, 'PC'));
  const current = reg?.documents.filter((d) => !d.supersededAt) ?? [];
  const allApproved = current.every((d) => d.status === 'APPROVED');
  const rs = reg?.reviewStatus ?? 'DRAFT';
  const rejected = current.some((d) => d.status === 'REJECTED');
  // Step by step: until PC confirmation the registration is the DPC's (verify or reject, review documents — and after
  // verifying, change it or send it back while the PC hasn't confirmed). Once confirmed it's the PC's: only the PC can
  // send it back.
  const dpcStep = rs !== 'APPROVED';
  return {
    review: review && submitted && rs !== 'DRAFT' && dpcStep,
    verify: review && submitted && rs === 'PENDING_VERIFICATION' && allApproved && !!reg?.detailsReviewedAt,
    confirm: confirmer && submitted && rs === 'VERIFIED' && allApproved,
    /** One stage per click: Pending → DPC.Verification (Participation → Approve); Verified → PC.Confirmation (Registration → Approve). */
    approve: submitted && ((review && rs === 'PENDING_VERIFICATION' && !rejected) || (confirmer && rs === 'VERIFIED' && allApproved)),
    stage: (rs === 'VERIFIED' ? 'confirmation' : 'verification') as 'confirmation' | 'verification',
    approveLabel: rs === 'VERIFIED' ? 'Confirm · PC.Confirmation' : 'Approve · DPC.Verification',
    rejectLabel: rs === 'VERIFIED' ? 'Not confirm' : 'Reject',
    requestChanges: submitted && rs !== 'CHANGES_REQUIRED' && rs !== 'DRAFT' && (dpcStep ? review || (confirmer && rs === 'VERIFIED') : confirmer),
    delete: !!reg && ctx.access.perms.has('placement.registration.delete') && inScope(ctx, 'placement.registration.delete', p.user),
  };
}

/** The complete four-step registration with every document, for review. */
export async function detail(ctx: Ctx, userId: string) {
  const p = await load(ctx, userId);
  const reg = p.registration;
  const pg = p.user.degree?.level === 'PG';
  const docs = reg?.documents ?? [];
  const current = docs.filter((d) => !d.supersededAt);
  const profile = withDerived(readProfile(reg?.profile, pg), new Set(current.map((d) => d.field)));
  const reviewer = reg?.detailsReviewedById ? await prisma.user.findUnique({ where: { id: reg.detailsReviewedById }, select: { name: true } }) : null;
  const codingReviewer = reg?.codingReviewedById ? await prisma.user.findUnique({ where: { id: reg.codingReviewedById }, select: { name: true } }) : null;
  const c = can(ctx, p);
  const blockers: string[] = [];
  if (reg?.confirmedAt && reg.reviewStatus === 'PENDING_VERIFICATION') {
    const pending = current.filter((d) => d.status === 'PENDING').length;
    const rejected = current.filter((d) => d.status === 'REJECTED').length;
    if (pending) blockers.push(`${pending} document${pending === 1 ? '' : 's'} still to review`);
    if (rejected) blockers.push(`${rejected} document${rejected === 1 ? ' is' : 's are'} rejected — the student has to replace ${rejected === 1 ? 'it' : 'them'}`);
    if (!reg.detailsReviewedAt) blockers.push('Tick “Details and marks checked”');
  }
  // Who each step belongs to, and what this viewer is waiting for.
  const dpc = holdersOf(p.reviewers, 'DPC', p.user);
  const pc = holdersOf(p.reviewers, 'PC', p.user);
  const rs = reg?.reviewStatus;
  const verifier = reg?.verifiedById ? await prisma.user.findUnique({ where: { id: reg.verifiedById }, select: { name: true } }) : null;
  const waiting =
    rs === 'PENDING_VERIFICATION' && !c.review
      ? `Waiting for DPC verification${dpc.length ? ` by ${names(dpc)}` : ' — no DPC is assigned for this class yet, so the Placement Officer verifies'}`
      : rs === 'VERIFIED' && !c.confirm
        ? reg?.verifiedById === ctx.userId && mayAct(ctx, p.reviewers, 'PC', p.user)
          ? 'You verified this registration — PC confirmation has to be done by someone else'
          : `Waiting for PC confirmation${pc.length ? ` by ${names(pc)}` : ' — no PC is assigned for this class yet, so the Placement Officer confirms'}`
        : null;
  return {
    userId: p.user.id,
    participation: { status: p.status, label: STATUS_LABEL[p.status] },
    identity: identityOf(p.user),
    registration: {
      state: !reg ? 'NOT_STARTED' : reg.confirmedAt ? 'SUBMITTED' : 'DRAFT',
      reviewStatus: reg?.reviewStatus ?? 'DRAFT',
      reviewLabel: REVIEW_LABEL[reg?.reviewStatus ?? 'DRAFT'],
      reviewNote: reg?.reviewNote ?? null,
      submittedAt: reg?.confirmedAt?.toISOString() ?? null,
      savedAt: reg?.updatedAt.toISOString() ?? null, createdAt: reg?.createdAt.toISOString() ?? null,
      detailsReviewedAt: reg?.detailsReviewedAt?.toISOString() ?? null,
      detailsReviewedBy: reviewer?.name ?? null,
      codingReviewedAt: reg?.codingReviewedAt?.toISOString() ?? null,
      codingReviewedBy: codingReviewer?.name ?? null,
      approvedAt: reg?.approvedAt?.toISOString() ?? null,
      verifiedAt: reg?.verifiedAt?.toISOString() ?? null,
      verifiedBy: verifier?.name ?? null,
    },
    /** The class's DPC and PC reviewers (most specific assignment), and what this viewer waits for. */
    reviewers: { dpc: dpc.map((a) => ({ userId: a.userId, name: a.name })), pc: pc.map((a) => ({ userId: a.userId, name: a.name })) },
    waiting,
    window: windowOf(p),
    profile,
    slots: slotsOf(profile),
    derived: derived(profile, pg),
    documents: current.map(docShape),
    previousDocuments: docs.filter((d) => d.supersededAt).map(docShape),
    history: p.events.map((e) => ({ id: e.id, label: e.toStatus ? `${STATUS_LABEL[e.toStatus]}${e.note ? ` — ${e.note}` : ''}` : e.type.replace(/_/g, ' '), by: e.actorName, at: e.createdAt.toISOString() })),
    blockers,
    can: c,
    catalog: CATALOG,
  };
}

async function tellStudent(ctx: Ctx, p: Loaded, headline: string, detailText: string, href = '/me/placement/register', ctaLabel = 'Open my registration') {
  await notify({ collegeId: ctx.collegeId, userIds: [p.user.id], moduleKey: 'placement', eventKey: 'placement.status_changed', title: headline, body: detailText, href });
  await sendParticipationConfirmation({ collegeId: ctx.collegeId, userId: p.user.id, email: p.user.email, name: p.user.name, headline, detail: detailText, ctaLabel, ctaUrl: `${env.appUrl}${href}` }).catch(() => undefined);
}

/** Leaving VERIFIED/APPROVED (a rejection or change request) withdraws drive eligibility; started drive rows are flagged. */
async function withdraw(ctx: Ctx, p: Loaded, reason: string) {
  if (p.status === 'VERIFIED' || p.status === 'APPROVED') {
    await changeStatus({ participationId: p.id, to: 'REGISTERED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: reason });
    await prisma.placementDriveCandidate.updateMany({
      where: { participationId: p.id, OR: [{ inviteStatus: 'SENT' }, { response: { not: 'PENDING' } }, { staffStatus: { not: 'PENDING' } }] },
      data: { flagged: true, flagReason: `Registration approval withdrawn — ${reason}` },
    });
  }
}

export const docReviewInput = z.object({ status: z.enum(['APPROVED', 'REJECTED']), remarks: z.string().trim().max(500).optional() });

/** Approve or reject one document. A rejection needs a reason the student can see. */
export async function reviewDocument(ctx: Ctx, docId: string, input: z.infer<typeof docReviewInput>) {
  const d = await prisma.placementDocument.findFirst({ where: { id: docId, collegeId: ctx.collegeId, supersededAt: null }, include: { registration: { include: { participation: { select: { userId: true } } } } } });
  if (!d) throw errors.notFound('Document');
  const p = await load(ctx, d.registration.participation.userId);
  if (!can(ctx, p).review) throw errors.forbidden('You can’t review this registration');
  if (input.status === 'REJECTED' && !input.remarks) throw errors.validation('Say why it’s rejected', [{ path: 'remarks', message: 'The student sees this reason' }]);
  await prisma.placementDocument.update({ where: { id: d.id }, data: { status: input.status, remarks: input.status === 'REJECTED' ? input.remarks : input.remarks || null, reviewedById: ctx.userId, reviewedByName: ctx.user.name, reviewedAt: clock.now() } });
  const reg = p.registration!;
  if (input.status === 'REJECTED') {
    await prisma.placementRegistration.update({ where: { id: reg.id }, data: { reviewStatus: 'CHANGES_REQUIRED', approvedAt: null, approvedById: null } });
    await withdraw(ctx, p, `${d.label} rejected`);
    // The student must be able to replace it: the registration opens for correction.
    const until = await openForCorrection(ctx, p.id);
    await tellStudent(ctx, p, `Please replace your ${d.label}`, `${d.label} was not accepted: ${input.remarks}. Upload a corrected file and resubmit your registration by ${whenText(until)}.`);
  } else if (reg.reviewStatus === 'CHANGES_REQUIRED' && !reg.reviewNote) {
    const stillRejected = await prisma.placementDocument.count({ where: { registrationId: reg.id, supersededAt: null, status: 'REJECTED', id: { not: d.id } } });
    if (!stillRejected) await prisma.placementRegistration.update({ where: { id: reg.id }, data: { reviewStatus: 'PENDING_VERIFICATION' } });
  }
  await audit(auditActor(ctx), { action: `registration.document.${input.status.toLowerCase()}`, entityType: 'placement_document', entityId: d.id, summary: `${input.status === 'APPROVED' ? 'approved' : 'rejected'} ${d.label} of ${p.user.name}`, after: { remarks: input.remarks ?? null } });
  return detail(ctx, p.user.id);
}

/** Staff confirm they checked the details and marks (needed even when nothing was uploaded). */
export async function setDetailsReviewed(ctx: Ctx, userId: string, reviewed: boolean) {
  const p = await load(ctx, userId);
  if (!can(ctx, p).review) throw errors.forbidden('You can’t review this registration');
  await prisma.placementRegistration.update({ where: { id: p.registration!.id }, data: reviewed ? { detailsReviewedAt: clock.now(), detailsReviewedById: ctx.userId } : { detailsReviewedAt: null, detailsReviewedById: null } });
  return detail(ctx, userId);
}

/** Staff confirm each coding username opens a profile in this student's name (cleared when the student changes one). */
export async function setCodingReviewed(ctx: Ctx, userId: string, reviewed: boolean) {
  const p = await load(ctx, userId);
  if (!can(ctx, p).review) throw errors.forbidden('You can’t review this registration');
  await prisma.placementRegistration.update({ where: { id: p.registration!.id }, data: reviewed ? { codingReviewedAt: clock.now(), codingReviewedById: ctx.userId } : { codingReviewedAt: null, codingReviewedById: null } });
  return detail(ctx, userId);
}

/** The student's coding profile beside their registration — the same access as the registration itself. */
export async function coding(ctx: Ctx, userId: string, refresh = false) {
  const p = await load(ctx, userId);
  const reg = p.registration;
  const profile = readProfile(reg?.profile, p.user.degree?.level === 'PG');
  const v = refresh ? await refreshStudent(ctx.collegeId, p.user.id, profile) : await studentView(ctx.collegeId, p.user.id, profile);
  const by = reg?.codingReviewedById ? await prisma.user.findUnique({ where: { id: reg.codingReviewedById }, select: { name: true } }) : null;
  return { ...v, checkedAt: reg?.codingReviewedAt?.toISOString() ?? null, checkedBy: by?.name ?? null, canCheck: can(ctx, p).review };
}

export const changesInput = z.object({
  note: z.string().trim().min(5, 'Tell the student what to change (at least 5 characters)').max(500),
  /** The student can correct and resubmit until then (default: CATALOG.fixWindowDays from now). */
  until: z.coerce.date().optional(),
});

/** Send the registration back to the student with a note. */
export async function requestChanges(ctx: Ctx, userId: string, input: z.infer<typeof changesInput>) {
  await sendBack(ctx, userId, input);
  return detail(ctx, userId);
}

async function sendBack(ctx: Ctx, userId: string, input: z.infer<typeof changesInput>) {
  const { note } = input;
  if (input.until && input.until.getTime() <= clock.nowMs()) throw errors.validation('Choose a time in the future', [{ path: 'until', message: 'Choose a time in the future' }]);
  const p = await load(ctx, userId);
  if (!can(ctx, p).requestChanges) {
    if (!p.registration?.confirmedAt) throw errors.conflict('Hasn’t submitted the registration yet');
    if (p.registration.reviewStatus === 'CHANGES_REQUIRED') throw errors.conflict('Already sent back — waiting for the student to resubmit');
    if (p.registration.reviewStatus === 'APPROVED') throw errors.forbidden('Confirmed — only the PC can send it back now');
    throw errors.forbidden('You can’t review this registration');
  }
  await prisma.placementRegistration.update({ where: { id: p.registration!.id }, data: { reviewStatus: 'CHANGES_REQUIRED', reviewNote: note, approvedAt: null, approvedById: null } });
  await withdraw(ctx, p, 'changes requested');
  // Rejected → the registration opens for correction and the student's inbox links straight to it.
  const until = await openForCorrection(ctx, p.id, input.until);
  const stageWord = p.registration!.reviewStatus === 'VERIFIED' || p.registration!.reviewStatus === 'APPROVED' ? 'was not confirmed' : 'was rejected';
  await tellStudent(ctx, p, `Your placement registration ${stageWord} — please correct and resubmit`, `${note}\n\nYou can correct and resubmit it until ${whenText(until)}.`, '/me/placement/register', 'Correct and resubmit');
  await audit(auditActor(ctx), { action: 'registration.changes_requested', entityType: 'placement_registration', entityId: p.registration!.id, summary: `asked ${p.user.name} to change their placement registration`, after: { note } });
}

/** Verified → the class's PC reviewers confirm next (the Placement Officers when nobody is assigned). */
async function askPc(ctx: Ctx, p: Loaded) {
  await notifyHolders(ctx.collegeId, 'PC', p.user, `${p.user.name}’s placement registration is verified`, `${ctx.user.name} verified the documents and details. Confirm it — PC confirmation.`, `/placement/registrations/${p.user.id}`).catch(() => undefined);
}

/** DPC.Verification — every submitted document approved and the details checked. */
export async function verify(ctx: Ctx, userId: string) {
  const p = await load(ctx, userId);
  const c = can(ctx, p);
  if (!c.verify) {
    const d = await detail(ctx, userId);
    throw errors.conflict(d.blockers[0] ?? 'This registration can’t be verified yet', { blockers: d.blockers });
  }
  await prisma.placementRegistration.update({ where: { id: p.registration!.id }, data: { reviewStatus: 'VERIFIED', verifiedAt: clock.now(), verifiedById: ctx.userId } });
  if (p.status === 'REGISTERED') await changeStatus({ participationId: p.id, to: 'VERIFIED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: 'Documents and details verified', notifyStudent: true });
  await askPc(ctx, p);
  await audit(auditActor(ctx), { action: 'registration.verify', entityType: 'placement_registration', entityId: p.registration!.id, summary: `verified the placement registration of ${p.user.name}` });
  return detail(ctx, userId);
}

/** PC.Confirmation — final registration approval; the student enters the drive pool. */
export async function confirm(ctx: Ctx, userId: string) {
  const p = await load(ctx, userId);
  if (!can(ctx, p).confirm) {
    if (p.registration?.reviewStatus !== 'VERIFIED') throw errors.conflict('Waiting for DPC verification — the department verifies the documents and details first');
    if (p.registration.verifiedById === ctx.userId && mayAct(ctx, p.reviewers, 'PC', p.user)) throw errors.forbidden('You verified this registration — PC confirmation has to be done by someone else');
    const pc = holdersOf(p.reviewers, 'PC', p.user);
    throw errors.forbidden(pc.length ? `Only ${names(pc)} (PC for this class) or the Placement Officer can confirm` : 'No PC is assigned for this class — the Placement Officer confirms');
  }
  await prisma.placementRegistration.update({ where: { id: p.registration!.id }, data: { reviewStatus: 'APPROVED', approvedAt: clock.now(), approvedById: ctx.userId } });
  if (p.status !== 'APPROVED') await changeStatus({ participationId: p.id, to: 'APPROVED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: 'Registration approved', notifyStudent: true });
  await audit(auditActor(ctx), { action: 'registration.approve', entityType: 'placement_registration', entityId: p.registration!.id, summary: `approved the placement registration of ${p.user.name}` });
  // Now in the pool: check them against drives that are still open, and invite where eligible.
  await onRegistrationApproved(ctx.collegeId, p.id).catch(() => undefined);
  return detail(ctx, userId);
}

/**
 * One-click Approve from the review page — one stage per click:
 *   Pending verification → DPC.Verification (Department Placement Coordinator / HOD: Participation → Approve):
 *     every pending document approved, details marked checked → VERIFIED.
 *   Verified → PC.Confirmation (Placement Coordinator / Officer: Registration → Approve) → APPROVED, drive pool.
 * The student gets an inbox message (and email) at each stage.
 */
export async function approveAll(ctx: Ctx, userId: string) {
  await approveStage(ctx, userId);
  return detail(ctx, userId);
}

async function approveStage(ctx: Ctx, userId: string): Promise<'verified' | 'confirmed' | 'already'> {
  const p = await load(ctx, userId);
  const c = can(ctx, p);
  const reg = p.registration;
  if (!reg?.confirmedAt) throw errors.conflict('The student hasn’t submitted the registration yet');
  if (reg.reviewStatus === 'CHANGES_REQUIRED') throw errors.conflict('Rejected — waiting for the student to correct and resubmit');
  if (reg.reviewStatus === 'APPROVED') return 'already';
  if (!c.approve) {
    const rejected = reg.documents.filter((d) => !d.supersededAt && d.status === 'REJECTED');
    if (rejected.length) throw errors.conflict(`${rejected[0]!.label} is rejected — the student has to replace it first`);
    const d = await detail(ctx, userId);
    throw errors.forbidden(d.waiting ?? (reg.reviewStatus === 'VERIFIED' ? 'Verified — waiting for PC confirmation' : 'Waiting for DPC verification'));
  }
  const now = clock.now();
  if (reg.reviewStatus === 'PENDING_VERIFICATION') {
    await prisma.$transaction([
      prisma.placementDocument.updateMany({ where: { registrationId: reg.id, supersededAt: null, status: 'PENDING' }, data: { status: 'APPROVED', reviewedById: ctx.userId, reviewedByName: ctx.user.name, reviewedAt: now } }),
      prisma.placementRegistration.update({ where: { id: reg.id }, data: { reviewStatus: 'VERIFIED', verifiedAt: now, verifiedById: ctx.userId, detailsReviewedAt: reg.detailsReviewedAt ?? now, detailsReviewedById: reg.detailsReviewedById ?? ctx.userId } }),
    ]);
    await askPc(ctx, p);
    if (p.status === 'REGISTERED') await changeStatus({ participationId: p.id, to: 'VERIFIED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: 'Documents and details verified (DPC)' });
    await tellStudent(ctx, p, 'Your placement registration is verified by your department', 'Your documents and marks are verified. The Placement Coordinator confirms your registration next.', '/me/placement', 'Open My placement');
    await audit(auditActor(ctx), { action: 'registration.verify', entityType: 'placement_registration', entityId: reg.id, summary: `verified the placement registration of ${p.user.name} (DPC.Verification, all documents)` });
    return 'verified';
  }
  await prisma.placementRegistration.update({ where: { id: reg.id }, data: { reviewStatus: 'APPROVED', approvedAt: now, approvedById: ctx.userId } });
  await changeStatus({ participationId: p.id, to: 'APPROVED', source: 'WEB_PORTAL', actor: actorOf(ctx), note: 'Registration confirmed (PC)' });
  await onRegistrationApproved(ctx.collegeId, p.id).catch(() => undefined);
  await tellStudent(ctx, p, 'Your placement registration is confirmed', 'You’re in the drive pool now — invitations for drives you’re eligible for will arrive in your inbox.', '/placement/drives', 'See drives');
  await audit(auditActor(ctx), { action: 'registration.approve', entityType: 'placement_registration', entityId: reg.id, summary: `confirmed the placement registration of ${p.user.name} (PC.Confirmation)` });
  return 'confirmed';
}

export const bulkInput = z
  .object({
    userIds: z.array(z.string().min(1).max(40)).min(1, 'Pick at least one student').max(200, 'Up to 200 students at a time'),
    /** approve = one stage each (DPC verification, or PC confirmation once verified); changes = send back with a note. */
    action: z.enum(['approve', 'changes']),
    note: z.string().trim().max(500).optional(),
    until: z.coerce.date().optional(),
  })
  .superRefine((v, c) => {
    if (v.action === 'changes' && (v.note ?? '').length < 5) c.addIssue({ code: 'custom', path: ['note'], message: 'Tell the students what to change (at least 5 characters)' });
  });

/**
 * The student list's bottom bar: approve or send back the ticked registrations in one go. Each goes through the same
 * checks as on its own page (whose step it is, documents, who verified it); those that can't be done are skipped, with why.
 */
export async function bulk(ctx: Ctx, input: z.infer<typeof bulkInput>) {
  const ids = [...new Set(input.userIds)];
  const people = new Map((await prisma.user.findMany({ where: { collegeId: ctx.collegeId, id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const done = { verified: 0, confirmed: 0, returned: 0 };
  const skipped: Array<{ name: string; why: string }> = [];
  for (const id of ids) {
    try {
      if (input.action === 'changes') {
        await sendBack(ctx, id, { note: input.note!, until: input.until });
        done.returned++;
      } else {
        const r = await approveStage(ctx, id);
        if (r === 'already') skipped.push({ name: people.get(id) ?? 'A student', why: 'Already confirmed' });
        else done[r]++;
      }
    } catch (err) {
      // Not found = outside the viewer's classes (their scope), not missing.
      const why = (err as { status?: number }).status === 404 ? 'Not in your classes' : err instanceof Error ? err.message : 'Couldn’t be done';
      skipped.push({ name: people.get(id) ?? 'A student', why });
    }
  }
  return { ...done, skipped };
}
