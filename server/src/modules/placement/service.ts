import type { NotInterestedReason, ParticipationStatus, Prisma, ResponseSource } from '@prisma/client';
import { z } from 'zod';
import { forTenant, prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify, usersWithRoles } from '../../core/notifications.js';
import { registry } from '../../core/modules/registry.js';
import { inScope, userScopeWhere } from '../../core/permissions/scope.js';
import { positionOf } from '../../core/academic.js';
import { clock } from '../../lib/clock.js';
import { dayMonth } from '../../lib/dates.js';
import { errors } from '../../lib/errors.js';
import { pageMeta, paginate } from '../../lib/list.js';
import type { RequestContext } from '../../middleware/context.js';
import { storage } from '../../services/storage.js';
import { canSeeReason } from './directory.js';
import { activeSeason, changeStatus, ensureParticipation, remindNow, type Actor } from './engine.js';
import { REASON_LABEL, REASON_ORDER, SOURCE_LABEL, STATUS_COLOR, STATUS_LABEL, STEP } from './labels.js';
import { completion, readProfile } from './profile.js';
import { codingSummaries } from './coding.js';
import { closedReason, windowOf, windowWhere, whenText } from './window.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };
const actorOf = (ctx: Ctx): Actor => ({ id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent });
const viewer = (ctx: Ctx) => ({ userId: ctx.userId, perms: ctx.access.perms, anchors: ctx.access.anchors });
const REASONS = ['HIGHER_STUDIES', 'GOVT_EXAM', 'ENTREPRENEURSHIP', 'ALREADY_EMPLOYED', 'GOING_ABROAD', 'PERSONAL', 'OTHER'] as const;

async function seasonOrThrow(collegeId: string) {
  const s = await activeSeason(collegeId);
  if (!s) throw errors.notFound('Active placement season');
  return s;
}
const windowOpen = (s: { windowOpensAt: Date; windowClosesAt: Date }) => clock.nowMs() >= s.windowOpensAt.getTime() && clock.nowMs() <= s.windowClosesAt.getTime();

// ───────────────────────────── Student (self) ─────────────────────────────

export async function myPlacement(ctx: Ctx) {
  const season = await activeSeason(ctx.collegeId);
  const me = await prisma.user.findUniqueOrThrow({
    where: { id: ctx.userId },
    select: { id: true, name: true, rollNumber: true, kind: true, email: true, alternateEmail: true, degree: { select: { shortName: true, name: true, level: true } }, department: { select: { code: true, name: true, id: true } }, section: { select: { name: true } }, batch: { select: { label: true } }, moduleAccess: true },
  });
  // A student with Placement access outside the season's eligible batches still gets asked (in-app popup, no email).
  if (season && me.kind === 'STUDENT' && ctx.access.modules.includes('placement') && windowOpen(season)) {
    await prisma.placementParticipation
      .create({ data: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId, status: 'NOT_DECIDED', createdAt: clock.now() } })
      .catch((err: { code?: string }) => {
        if (err.code !== 'P2002') throw err; // already has a row for this season
      });
  }
  const p = season ? await prisma.placementParticipation.findFirst({ where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId }, include: { events: { orderBy: { createdAt: 'desc' } }, registration: { include: { documents: { where: { supersededAt: null }, select: { field: true } } } }, requests: { where: { status: 'PENDING' } } } }) : null;
  const others = ctx.access.modules.filter((k) => k !== 'placement').map((k) => registry.get(k)!).map((m) => ({ key: m.key, name: m.name, color: m.color, icon: m.icon }));
  // Opted-out students still see drives (view-only) — they just can't register or apply.
  const drives = p
    ? await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveDate: { gte: clock.now() }, status: { in: ['OPEN', 'DRAFT'] }, ...(me.department ? { departmentCodes: { has: me.department.code } } : {}) }, orderBy: { driveDate: 'asc' }, take: 4 })
    : [];
  return {
    season: season ? { name: season.name, opensAt: season.windowOpensAt.toISOString(), closesAt: season.windowClosesAt.toISOString(), open: windowOpen(season) } : null,
    student: { alternateEmail: me.alternateEmail ?? '', name: me.name, roll: me.rollNumber, programme: [me.degree?.shortName, me.department?.code, me.section ? `Section ${me.section.name}` : null].filter(Boolean).join(' · '), degreeName: me.degree?.name, departmentName: me.department?.name, section: me.section?.name ?? null, batch: me.batch?.label ?? null, email: me.email },
    participation: p
      ? {
          id: p.id,
          status: p.status,
          label: STATUS_LABEL[p.status],
          step: STEP[p.status],
          reason: p.reasonCode ? REASON_LABEL[p.reasonCode] : null,
          reasonCode: p.reasonCode,
          note: p.reasonNote,
          respondedAt: p.respondedAt?.toISOString() ?? null,
          source: p.responseSource ? SOURCE_LABEL[p.responseSource] : null,
          optedOut: p.status === 'NOT_INTERESTED',
          pendingRequest: p.requests[0] ? { to: p.requests[0].toStatus, at: p.requests[0].createdAt.toISOString() } : null,
          history: p.events.map((e) => ({
            id: e.id,
            type: e.type,
            label: e.toStatus ? `${STATUS_LABEL[e.toStatus]}${e.toStatus === 'NOT_INTERESTED' && e.reasonCode ? ` · ${REASON_LABEL[e.reasonCode]}` : ''}` : e.type === 'invited' ? 'Invited' : e.type === 'reminded' ? 'Reminded' : e.type === 'opened' ? 'Opened the invitation' : e.type === 'bounced' ? 'Invitation bounced' : e.type === 'registration_window' ? (e.note ?? 'Registration window changed') : e.type.replace(/_/g, ' '),
            meta: `${dayMonth(e.createdAt)}, ${new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: clock.timezone }).format(e.createdAt)}${e.source && e.source !== 'SYSTEM' ? ` · ${SOURCE_LABEL[e.source].toLowerCase()}` : ''}${e.actorName && e.source === 'STAFF_ON_BEHALF' ? ` · ${e.actorName} on behalf` : ''}`,
            at: e.createdAt.toISOString(),
          })),
          registrationAccess: { view: ctx.access.perms.has('placement.registration.view'), edit: ctx.access.perms.has('placement.registration.create') || ctx.access.perms.has('placement.registration.edit') },
          /** The placement cell opens registration for a set date and time; outside it the registration is read-only. */
          registrationWindow: { ...windowOf(p), open: !closedReason(p), reason: closedReason(p) },
          completion: completion(readProfile(p.registration?.profile, me.degree?.level === 'PG'), new Set(p.registration?.documents.map((d) => d.field) ?? []), me.alternateEmail, me.degree?.level === 'PG'),
          registration: p.registration && ctx.access.perms.has('placement.registration.view')
            ? {
                cgpa: p.registration.cgpa?.toString() ?? '',
                activeBacklogs: p.registration.activeBacklogs,
                tenthPct: p.registration.tenthPct?.toString() ?? '',
                twelfthPct: p.registration.twelfthPct?.toString() ?? '',
                preferredLocations: p.registration.preferredLocations,
                linkedin: p.registration.linkedin ?? '',
                portfolio: p.registration.portfolio ?? '',
                resumeName: p.registration.resumeName,
                hasResume: !!p.registration.resumeKey,
                confirmedAt: p.registration.confirmedAt?.toISOString() ?? null,
                reviewStatus: p.registration.reviewStatus,
                reviewNote: p.registration.reviewNote,
              }
            : null,
        }
      : null,
    stillActive: others,
    drives: drives.map((d) => ({ id: d.id, company: d.company, date: d.driveDate.toISOString(), status: d.status, applied: d.appliedCount, opensAt: d.opensAt?.toISOString() ?? null })),
  };
}

export const preferenceInput = z.object({
  to: z.enum(['INTERESTED', 'NOT_INTERESTED']),
  reason: z.enum(REASONS).optional(),
  note: z.string().trim().max(300).optional(),
  source: z.enum(['STUDENT_APP', 'WEB_PORTAL']).default('WEB_PORTAL'),
});

/** Student changes their own preference: free while the window is open, a request after. */
export async function changeMyPreference(ctx: Ctx, input: z.infer<typeof preferenceInput>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const p = await prisma.placementParticipation.findFirst({ where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId } });
  if (!p) throw errors.notFound('Placement participation');
  if (p.status === input.to) return myPlacement(ctx);
  if (input.to === 'NOT_INTERESTED' && !input.reason) throw errors.validation('Choose a reason', [{ path: 'reason', message: 'Choose a reason' }]);
  if (input.to === 'NOT_INTERESTED' && input.reason === 'OTHER' && !input.note) throw errors.validation('Tell us a little more', [{ path: 'note', message: 'Required for Other' }]);

  const fromApproved = p.status === 'APPROVED';
  if (windowOpen(season) && !fromApproved) {
    await changeStatus({ participationId: p.id, to: input.to, reason: input.reason ?? null, note: input.note, source: input.source as ResponseSource, actor: { id: ctx.userId, name: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent } });
    return myPlacement(ctx);
  }
  // Window closed (or already approved): becomes a request the Placement Officer decides.
  const existing = await prisma.preferenceRequest.findFirst({ where: { participationId: p.id, status: 'PENDING' } });
  if (existing) throw errors.conflict('You already have a pending request');
  const r = await prisma.preferenceRequest.create({ data: { collegeId: ctx.collegeId, participationId: p.id, toStatus: input.to, reasonCode: input.reason ?? null, note: input.note ?? null, createdAt: clock.now() } });
  await prisma.participationEvent.create({ data: { collegeId: ctx.collegeId, participationId: p.id, type: 'request_created', toStatus: input.to, reasonCode: input.reason ?? null, note: input.note ?? null, source: input.source as ResponseSource, actorId: ctx.userId, actorName: ctx.user.name, createdAt: clock.now() } });
  const pos = await usersWithRoles(ctx.collegeId, ['placement_officer']);
  await notify({ collegeId: ctx.collegeId, userIds: pos, moduleKey: 'placement', eventKey: 'placement.preference_request', title: `${ctx.user.name} asked to change their placement preference`, body: `To ${STATUS_LABEL[input.to]}${input.reason ? ` · ${REASON_LABEL[input.reason]}` : ''}`, href: `/placement/participation?person=${ctx.userId}` });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'student_app' }, { action: 'participation.request', entityType: 'preference_request', entityId: r.id, summary: `${ctx.user.name} requested a preference change to ${STATUS_LABEL[input.to]}` });
  return myPlacement(ctx);
}

async function myParticipation(ctx: Ctx) {
  const season = await seasonOrThrow(ctx.collegeId);
  const p = await prisma.placementParticipation.findFirst({ where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId }, include: { registration: true } });
  if (!p) throw errors.notFound('Placement participation');
  return { p, season };
}

export async function myResumeUrl(ctx: Ctx) {
  const { p } = await myParticipation(ctx);
  if (!p.registration?.resumeKey) throw errors.notFound('Resume');
  return { url: await storage.signedUrl(p.registration.resumeKey, 300, p.registration.resumeName ?? 'resume.pdf') };
}

// ───────────────────────────── Staff ─────────────────────────────

const STATUSES = ['NOT_DECIDED', 'INTERESTED', 'NOT_INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'] as const;
const SOURCES = ['EMAIL_LINK', 'STUDENT_APP', 'WEB_PORTAL', 'STAFF_ON_BEHALF', 'BULK_UPDATE', 'SYSTEM'] as const;
const REGS = ['none', 'draft', 'submitted'] as const;
const WINDOWS = ['OPEN', 'SCHEDULED', 'CLOSED', 'NONE'] as const;
/** "a,b,c" in a query string → a list (a filter matches any of its values). */
const anyOf = <T extends z.ZodType>(item: T) => z.preprocess((v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v), z.array(item).max(500)).optional();

export const listQuery = z.object({
  tab: z.enum(['all', 'nd', 'int', 'not']).default('all'),
  status: z.enum(STATUSES).optional(),
  reason: z.enum(REASONS).optional(),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
  source: z.enum(SOURCES).optional(),
  degreeId: z.string().optional(),
  /** Registration progress: not started · draft (in progress) · submitted. */
  reg: z.enum(REGS).optional(),
  /** Registration window state. */
  window: z.enum(WINDOWS).optional(),
  // Multi-select filters (comma lists): any value within a filter, every filter across.
  statuses: anyOf(z.enum(STATUSES)),
  reasons: anyOf(z.enum(REASONS)),
  sources: anyOf(z.enum(SOURCES)),
  regs: anyOf(z.enum(REGS)),
  windows: anyOf(z.enum(WINDOWS)),
  batchIds: anyOf(z.string()),
  degreeIds: anyOf(z.string()),
  departmentIds: anyOf(z.string()),
  sectionIds: anyOf(z.string()),
  rolls: anyOf(z.string()),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.enum(['recent', 'name', 'roll']).default('recent'),
});

const TAB_STATUSES: Record<string, ParticipationStatus[] | undefined> = {
  all: undefined,
  nd: ['NOT_DECIDED'],
  int: ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'],
  not: ['NOT_INTERESTED'],
};

const regWhere = (reg: (typeof REGS)[number]): Prisma.PlacementParticipationWhereInput =>
  reg === 'none' ? { registration: { is: null } } : reg === 'draft' ? { registration: { is: { confirmedAt: null } } } : { registration: { is: { confirmedAt: { not: null } } } };
/** A single value and the matching list both narrow the rows (old links pass one value). */
const both = <T,>(one: T | undefined, many: T[] | undefined) => [...(one ? [one] : []), ...(many ?? [])];

async function baseWhere(ctx: Ctx, seasonId: string, f: Partial<z.infer<typeof listQuery>>): Promise<Prisma.PlacementParticipationWhereInput> {
  const tabStatuses = TAB_STATUSES[f.tab ?? 'all'];
  const picked = both(f.status, f.statuses);
  const statuses = picked.length ? picked.filter((s) => !tabStatuses || tabStatuses.includes(s)) : tabStatuses;
  const showReason = ctx.access.perms.has('placement.reasons.view');
  const reasons = showReason ? both(f.reason, f.reasons) : [];
  const sources = both(f.source, f.sources);
  const regs = both(f.reg, f.regs);
  const windows = both(f.window, f.windows);
  const degreeIds = both(f.degreeId, f.degreeIds);
  const departmentIds = both(f.departmentId, f.departmentIds);
  const sectionIds = both(f.sectionId, f.sectionIds);
  const batchIds = f.batchIds ?? [];
  return {
    collegeId: ctx.collegeId,
    seasonId,
    AND: [
      ...(statuses ? [{ status: { in: statuses } }] : []),
      ...(reasons.length ? [{ reasonCode: { in: reasons }, status: 'NOT_INTERESTED' as const }] : []),
      ...(sources.length ? [{ responseSource: { in: sources } }] : []),
      ...(regs.length ? [{ OR: regs.map(regWhere) }] : []),
      ...(windows.length ? [{ OR: windows.map((w) => windowWhere(w)) }] : []),
    ],
    user: {
      AND: [
        userScopeWhere(ctx, 'placement.participation.view'),
        { deletedAt: null },
        ...(batchIds.length ? [{ batchId: { in: batchIds } }] : []),
        ...(degreeIds.length ? [{ degreeId: { in: degreeIds } }] : []),
        ...(departmentIds.length ? [{ departmentId: { in: departmentIds } }] : []),
        ...(sectionIds.length ? [{ sectionId: { in: sectionIds } }] : []),
        ...(f.rolls?.length ? [{ rollNumber: { in: f.rolls } }] : []),
        ...(f.q ? [{ OR: [{ name: { contains: f.q, mode: 'insensitive' as const } }, { rollNumber: { contains: f.q, mode: 'insensitive' as const } }] }] : []),
      ],
    },
  };
}

export async function summary(ctx: Ctx, f: { departmentId?: string; sectionId?: string }) {
  const season = await seasonOrThrow(ctx.collegeId);
  const where = await baseWhere(ctx, season.id, { ...f, tab: 'all' });
  const [byStatus, byReason, invs, people] = await Promise.all([
    prisma.placementParticipation.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.placementParticipation.groupBy({ by: ['reasonCode'], where: { ...where, status: 'NOT_INTERESTED' }, _count: { _all: true } }),
    prisma.participationInvitation.findMany({ where: { participation: where }, select: { participationId: true, state: true, sentAt: true, deliveredAt: true, openedAt: true, bouncedAt: true } }),
    prisma.placementParticipation.findMany({ where: { ...where, status: 'NOT_INTERESTED' }, select: { userId: true } }),
  ]);
  const count = (s: ParticipationStatus) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const total = byStatus.reduce((a, b) => a + b._count._all, 0);
  const per = new Map<string, { sent: boolean; delivered: boolean; opened: boolean; bounced: boolean }>();
  for (const i of invs) {
    const x = per.get(i.participationId) ?? { sent: false, delivered: false, opened: false, bounced: true };
    x.sent ||= !!i.sentAt;
    x.delivered ||= !!i.deliveredAt;
    x.opened ||= !!i.openedAt;
    x.bounced &&= !!i.bouncedAt;
    per.set(i.participationId, x);
  }
  const inv = [...per.values()];
  const showReasons = ctx.access.perms.has('placement.reasons.view');
  // Opted-out students keep every other module.
  const optedIds = people.map((p) => p.userId);
  const stillActive = [];
  for (const k of ctx.access.modules.filter((x) => x !== 'placement')) {
    const off = await prisma.moduleAccess.count({ where: { collegeId: ctx.collegeId, moduleKey: k, enabled: false, userId: { in: optedIds } } });
    stillActive.push({ key: k, name: registry.get(k)?.name ?? k, count: optedIds.length - off });
  }
  const now = clock.nowMs();
  const span = season.windowClosesAt.getTime() - season.windowOpensAt.getTime();
  const daysLeft = Math.max(0, Math.ceil((season.windowClosesAt.getTime() - now) / 86_400_000));
  const interested = count('INTERESTED') + count('REGISTERED') + count('VERIFIED') + count('APPROVED');
  const lastReminder = await prisma.participationEvent.findFirst({ where: { collegeId: ctx.collegeId, type: 'reminded', participation: where }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  return {
    season: { id: season.id, name: season.name, opensAt: season.windowOpensAt.toISOString(), closesAt: season.windowClosesAt.toISOString(), open: windowOpen(season), progress: Math.min(1, Math.max(0, (now - season.windowOpensAt.getTime()) / span)), daysLeft, batches: await prisma.batch.findMany({ where: { id: { in: season.eligibleBatchIds } }, select: { id: true, label: true } }) },
    invitation: { sent: inv.filter((x) => x.sent).length, delivered: inv.filter((x) => x.delivered).length, opened: inv.filter((x) => x.opened).length, bounced: inv.filter((x) => x.bounced && x.sent).length, responded: total - count('NOT_DECIDED') },
    total,
    counts: Object.fromEntries((Object.keys(STATUS_LABEL) as ParticipationStatus[]).map((s) => [s, count(s)])) as Record<ParticipationStatus, number>,
    interested,
    notInterested: count('NOT_INTERESTED'),
    notDecided: count('NOT_DECIDED'),
    lastReminderAt: lastReminder?.createdAt.toISOString() ?? null,
    stack: (['APPROVED', 'VERIFIED', 'REGISTERED', 'INTERESTED', 'NOT_INTERESTED', 'NOT_DECIDED'] as ParticipationStatus[]).map((s) => ({ status: s, label: STATUS_LABEL[s], count: count(s), color: s === 'NOT_INTERESTED' ? '#9A9893' : s === 'NOT_DECIDED' ? '#E4E2DD' : STATUS_COLOR[s] })),
    reasons: showReasons ? REASON_ORDER.map((r) => ({ code: r, label: REASON_LABEL[r], count: byReason.find((b) => b.reasonCode === r)?._count._all ?? 0 })) : null,
    stillActive,
  };
}

export async function list(ctx: Ctx, q: z.infer<typeof listQuery>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const where = await baseWhere(ctx, season.id, q);
  const orderBy: Prisma.PlacementParticipationOrderByWithRelationInput[] = q.sort === 'name' ? [{ user: { name: 'asc' } }] : q.sort === 'roll' ? [{ user: { rollNumber: 'asc' } }] : [{ updatedAt: 'desc' }];
  const [total, rows, tabCounts] = await Promise.all([
    prisma.placementParticipation.count({ where }),
    prisma.placementParticipation.findMany({
      where,
      orderBy,
      ...paginate(q),
      include: {
        user: { select: { id: true, name: true, image: true, rollNumber: true, alternateEmail: true, degreeId: true, departmentId: true, sectionId: true, batchId: true, degree: { select: { shortName: true, level: true } }, department: { select: { code: true, name: true } }, section: { select: { name: true } }, batch: { select: { label: true, status: true } } } },
        invitations: { select: { sentAt: true, deliveredAt: true, openedAt: true, bouncedAt: true }, orderBy: { createdAt: 'desc' } },
        registration: { select: { profile: true, confirmedAt: true, reviewStatus: true, documents: { where: { supersededAt: null }, select: { field: true } } } },
        requests: { where: { status: 'PENDING' }, select: { toStatus: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
    Promise.all((['all', 'nd', 'int', 'not'] as const).map(async (t) => [t, await prisma.placementParticipation.count({ where: await baseWhere(ctx, season.id, { ...q, tab: t, status: undefined, statuses: undefined, reason: t === 'not' ? q.reason : undefined, reasons: t === 'not' ? q.reasons : undefined }) })] as const)),
  ]);
  return {
    items: rows.map((r) => {
      const showReason = canSeeReason(viewer(ctx), r.user);
      // The invitation email across every send: delivered / opened if any copy was; bounced only if every copy bounced.
      const sent = r.invitations.some((i) => i.sentAt);
      const bounced = sent && r.invitations.every((i) => i.bouncedAt);
      const openedAt = r.invitations.find((i) => i.openedAt)?.openedAt;
      const request = r.requests[0];
      return {
        userId: r.user.id,
        name: r.user.name,
        image: r.user.image ?? null,
        roll: r.user.rollNumber,
        dept: r.user.department?.name ?? '—',
        departmentName: r.user.department?.name ?? null,
        sec: r.user.section?.name ?? '—',
        batch: r.user.batch?.label ?? '—',
        batchPassedOut: r.user.batch?.status === 'GRADUATED',
        degreeId: r.user.degreeId,
        departmentId: r.user.departmentId,
        sectionId: r.user.sectionId,
        batchId: r.user.batchId,
        status: r.status,
        label: STATUS_LABEL[r.status],
        color: STATUS_COLOR[r.status],
        reason: r.status === 'NOT_INTERESTED' ? (showReason ? (r.reasonCode === 'OTHER' && r.reasonNote ? `Other — ${r.reasonNote}` : r.reasonCode ? REASON_LABEL[r.reasonCode] : '—') : 'Hidden') : '—',
        reasonCode: r.status === 'NOT_INTERESTED' && showReason ? r.reasonCode : null,
        date: r.respondedAt?.toISOString() ?? null,
        source: r.responseSource ? SOURCE_LABEL[r.responseSource] : bounced ? 'Email bounced' : openedAt ? `Opened ${dayMonth(openedAt)}` : sent ? 'Not opened' : 'Not invited yet',
        sourceCode: r.responseSource,
        invite: { sent, delivered: r.invitations.some((i) => i.deliveredAt), opened: !!openedAt, bounced },
        request: request ? { to: request.toStatus, label: STATUS_LABEL[request.toStatus], at: request.createdAt.toISOString() } : null,
        updatedAt: r.updatedAt.toISOString(),
        degree: r.user.degree?.shortName ?? '—',
        registration: !r.registration ? ('NOT_STARTED' as const) : r.registration.confirmedAt ? ('SUBMITTED' as const) : ('DRAFT' as const),
        submittedAt: r.registration?.confirmedAt?.toISOString() ?? null,
        completion: completion(readProfile(r.registration?.profile, r.user.degree?.level === 'PG'), new Set(r.registration?.documents.map((d) => d.field) ?? []), r.user.alternateEmail, r.user.degree?.level === 'PG').percent,
        window: windowOf(r),
      };
    }),
    tabs: Object.fromEntries(tabCounts),
    ...pageMeta(q, total),
  };
}

export async function detail(ctx: Ctx, userId: string) {
  const season = await seasonOrThrow(ctx.collegeId);
  const p = await prisma.placementParticipation.findFirst({
    where: { collegeId: ctx.collegeId, seasonId: season.id, userId },
    include: {
      user: { select: { id: true, name: true, rollNumber: true, alternateEmail: true, departmentId: true, degreeId: true, sectionId: true, degree: { select: { shortName: true, level: true } }, department: { select: { code: true } }, section: { select: { name: true } }, moduleAccess: true, batch: { select: { label: true } } } },
      events: { orderBy: { createdAt: 'desc' } },
      registration: { include: { documents: { where: { supersededAt: null }, select: { field: true } } } },
      requests: { where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!p || !inScope(ctx, 'placement.participation.view', p.user)) throw errors.notFound('Participation');
  const showReason = canSeeReason(viewer(ctx), p.user);
  const approveScope = ctx.access.perms.get('placement.participation.approve');
  const coding = (await codingSummaries(ctx.collegeId, [p.user.id])).get(p.user.id) ?? null;
  return {
    userId: p.user.id,
    name: p.user.name,
    roll: p.user.rollNumber,
    programme: `${p.user.degree?.shortName ?? ''} ${p.user.department?.code ?? ''} · ${p.user.section?.name ?? '—'}`.trim(),
    batch: p.user.batch?.label ?? null,
    status: p.status,
    label: STATUS_LABEL[p.status],
    color: STATUS_COLOR[p.status],
    reason: p.status === 'NOT_INTERESTED' ? (showReason ? (p.reasonCode === 'OTHER' && p.reasonNote ? `Other — ${p.reasonNote}` : p.reasonCode ? REASON_LABEL[p.reasonCode] : '—') : 'Visible to the Placement Officer, Principal and HOD') : '—',
    respondedAt: p.respondedAt?.toISOString() ?? null,
    source: p.responseSource ? SOURCE_LABEL[p.responseSource] : '—',
    otherModules: ctx.access.modules.filter((k) => k !== 'placement').map((k) => ({ key: k, name: registry.get(k)?.name ?? k, active: p.user.moduleAccess.find((a) => a.moduleKey === k)?.enabled !== false })),
    registration: p.registration ? { cgpa: p.registration.cgpa?.toString() ?? null, backlogs: p.registration.activeBacklogs, hasResume: !!p.registration.resumeKey, resumeName: p.registration.resumeName, locations: p.registration.preferredLocations } : null,
    registrationState: !p.registration ? 'NOT_STARTED' : p.registration.confirmedAt ? 'SUBMITTED' : 'DRAFT',
    /** Coding analytics in one line per platform (null when the student added no coding username). */
    coding,
    completion: completion(readProfile(p.registration?.profile, p.user.degree?.level === 'PG'), new Set(p.registration?.documents.map((d) => d.field) ?? []), p.user.alternateEmail, p.user.degree?.level === 'PG'),
    window: windowOf(p),
    pendingRequest: p.requests[0] ? { id: p.requests[0].id, to: p.requests[0].toStatus, label: STATUS_LABEL[p.requests[0].toStatus], reason: p.requests[0].reasonCode && showReason ? REASON_LABEL[p.requests[0].reasonCode] : null, note: p.requests[0].note, at: p.requests[0].createdAt.toISOString() } : null,
    history: p.events.map((e) => ({
      id: e.id,
      kind: e.toStatus === 'NOT_INTERESTED' ? 'n' : e.source === 'STAFF_ON_BEHALF' || e.source === 'BULK_UPDATE' ? 's' : e.toStatus ? 'a' : '',
      title: e.toStatus ? `${STATUS_LABEL[e.toStatus]}${e.toStatus === 'NOT_INTERESTED' && e.reasonCode && showReason ? ` · ${REASON_LABEL[e.reasonCode]}` : ''}` : e.type === 'registration_window' ? 'Registration window' : e.type === 'invited' ? 'Invited' : e.type === 'reminded' ? 'Reminded' : e.type === 'opened' ? 'Opened' : e.type === 'bounced' ? 'Email bounced' : e.type === 'request_created' ? `Requested ${e.toStatus ? STATUS_LABEL[e.toStatus] : 'a change'}` : e.type.replace(/_/g, ' '),
      meta: `${dayMonth(e.createdAt)}${e.source && e.source !== 'SYSTEM' ? ` · ${SOURCE_LABEL[e.source].toLowerCase()}` : ''}${e.actorName ? ` · ${e.actorName}${e.source === 'STAFF_ON_BEHALF' ? ' on behalf' : ''}` : ''}${e.note && (showReason || e.toStatus !== 'NOT_INTERESTED') ? ` — ${e.note}` : ''}`,
    })),
    can: {
      change: ctx.access.perms.has('placement.participation.edit') && inScope(ctx, 'placement.participation.edit', p.user),
      remind: ctx.access.perms.has('placement.participation.edit') && (p.status === 'NOT_DECIDED' || p.status === 'INTERESTED'),
      decideRequest: approveScope === 'COLLEGE',
      window: ctx.user.kind !== 'STUDENT' && ctx.access.perms.has('placement.registration.edit') && inScope(ctx, 'placement.registration.edit', p.user) && p.status !== 'NOT_INTERESTED',
    },
  };
}

export const changeInput = z.object({
  to: z.enum(['INTERESTED', 'NOT_INTERESTED']),
  reason: z.enum(REASONS).optional(),
  note: z.string().trim().min(5, 'Add a short note (at least 5 characters)').max(300),
});

/** Staff change on behalf — mandatory note, source "Staff on behalf", student notified. */
export async function changeOnBehalf(ctx: Ctx, userId: string, input: z.infer<typeof changeInput>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const p = await prisma.placementParticipation.findFirst({ where: { collegeId: ctx.collegeId, seasonId: season.id, userId }, include: { user: { select: { id: true, departmentId: true, degreeId: true, sectionId: true } } } });
  if (!p || !inScope(ctx, 'placement.participation.edit', p.user)) throw errors.notFound('Participation');
  if (p.status === input.to) throw errors.conflict(`Already ${STATUS_LABEL[input.to]}`);
  await changeStatus({ participationId: p.id, to: input.to, reason: input.reason ?? null, note: input.note, source: 'STAFF_ON_BEHALF', actor: actorOf(ctx), notifyStudent: true });
  await prisma.preferenceRequest.updateMany({ where: { participationId: p.id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: ctx.userId, decidedAt: clock.now() } });
  return detail(ctx, userId);
}

/** Verify / approve aren't here: they happen in the registration review (documents checked, DPC before PC, assigned reviewers). */
export const bulkInput = z.object({
  action: z.enum(['remind', 'interested', 'not_interested']),
  ids: z.array(z.string()).min(1).max(2000), // user ids
  reason: z.enum(REASONS).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function bulk(ctx: Ctx, input: z.infer<typeof bulkInput>) {
  const season = await seasonOrThrow(ctx.collegeId);
  const rows = await prisma.placementParticipation.findMany({ where: { collegeId: ctx.collegeId, seasonId: season.id, userId: { in: input.ids } }, include: { user: { select: { id: true, departmentId: true, degreeId: true, sectionId: true } } } });
  const need = (perm: string) => {
    if (!ctx.access.perms.has(perm)) throw errors.forbidden('You don’t have access to this', { permission: perm });
  };
  let updated = 0;
  if (input.action === 'remind') {
    need('placement.participation.edit');
    const r = await remindNow(ctx.collegeId, rows.filter((x) => inScope(ctx, 'placement.participation.edit', x.user)).map((x) => x.id), actorOf(ctx));
    return { updated: r.sent, skipped: input.ids.length - r.sent };
  }
  for (const r of rows) {
    {
      need('placement.participation.edit');
      if (!inScope(ctx, 'placement.participation.edit', r.user)) continue;
      const to = input.action === 'interested' ? 'INTERESTED' : 'NOT_INTERESTED';
      if (r.status === to) continue;
      if (to === 'NOT_INTERESTED' && !input.reason) throw errors.validation('Choose a reason', [{ path: 'reason', message: 'Choose a reason' }]);
      await changeStatus({ participationId: r.id, to, reason: input.reason ?? null, note: input.note ?? 'Bulk update', source: 'BULK_UPDATE', actor: actorOf(ctx), notifyStudent: true });
    }
    updated++;
  }
  return { updated, skipped: input.ids.length - updated };
}

export const inUseQuery = z.object({
  for: z.enum(['participation', 'registration']).default('participation'),
  // The page's current filters — each option is counted against all the OTHER filters (faceted counts).
  tab: z.enum(['all', 'nd', 'int', 'not']).optional(),
  degreeId: z.string().optional(),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
  batchId: z.string().optional(),
  reg: z.string().optional(),
  window: z.string().optional(),
  source: z.string().optional(),
  reason: z.string().optional(),
  q: z.string().trim().max(80).optional(),
});

/**
 * Filter options that exist in the data: only the degrees, departments, batches and sections that have
 * students in this season (and in the viewer's scope). `present` lists every value in use; `counts` are
 * faceted — each option counts the students matching every OTHER active filter (and the tab / search),
 * so the numbers change as filters are picked.
 */
export async function optionsInUse(ctx: Ctx, query: z.infer<typeof inUseQuery>) {
  const kind = query.for;
  const season = await activeSeason(ctx.collegeId);
  const keys = ['degree', 'department', 'batch', 'section', 'registration', 'window', 'source', 'reason'] as const;
  type Key = (typeof keys)[number];
  const blank = () => Object.fromEntries(keys.map((k) => [k, {}])) as Record<Key, Record<string, number>>;
  if (!season) return { degrees: [], departments: [], batches: [], sections: [], present: Object.fromEntries(keys.map((k) => [k, [] as string[]])) as Record<Key, string[]>, counts: blank() };
  const perm = kind === 'registration' ? 'placement.registration.view' : 'placement.participation.view';
  const rows = await prisma.placementParticipation.findMany({
    where: { collegeId: ctx.collegeId, seasonId: season.id, ...(kind === 'registration' ? { status: { not: 'NOT_INTERESTED' as const } } : {}), user: { AND: [userScopeWhere(ctx, perm), { deletedAt: null }] } },
    select: { status: true, reasonCode: true, responseSource: true, regOpensAt: true, regClosesAt: true, registration: { select: { confirmedAt: true } }, user: { select: { name: true, rollNumber: true, degreeId: true, departmentId: true, batchId: true, sectionId: true } } },
  });
  type Row = (typeof rows)[number];
  const showReason = ctx.access.perms.has('placement.reasons.view');
  const get: Record<Key, (r: Row) => string | null> = {
    degree: (r) => r.user.degreeId,
    department: (r) => r.user.departmentId,
    batch: (r) => r.user.batchId,
    section: (r) => r.user.sectionId,
    registration: (r) => (!r.registration ? 'none' : r.registration.confirmedAt ? 'submitted' : 'draft'),
    window: (r) => windowOf(r).state,
    source: (r) => r.responseSource,
    reason: (r) => (showReason && r.status === 'NOT_INTERESTED' ? r.reasonCode : null),
  };
  const chosen: Partial<Record<Key, string>> = { degree: query.degreeId, department: query.departmentId, batch: query.batchId, section: query.sectionId, registration: query.reg, window: query.window, source: query.source, reason: query.reason };
  const statuses = query.tab ? TAB_STATUSES[query.tab] : undefined;
  const t = query.q?.toLowerCase();
  const base = rows.filter((r) => (!statuses || statuses.includes(r.status)) && (!t || r.user.name.toLowerCase().includes(t) || (r.user.rollNumber ?? '').toLowerCase().includes(t)));
  const passes = (r: Row, skip: Key) => keys.every((k) => k === skip || !chosen[k] || get[k](r) === chosen[k]);
  const counts = blank();
  const present = Object.fromEntries(keys.map((k) => [k, new Set<string>()])) as Record<Key, Set<string>>;
  for (const r of rows) for (const k of keys) {
    const v = get[k](r);
    if (v) present[k].add(v);
  }
  for (const k of keys) for (const r of base) {
    if (!passes(r, k)) continue;
    const v = get[k](r);
    if (v) counts[k][v] = (counts[k][v] ?? 0) + 1;
  }
  const [degrees, departments, batches, sections] = await Promise.all([
    prisma.degree.findMany({ where: { collegeId: ctx.collegeId, id: { in: [...present.degree] } }, select: { id: true, shortName: true, name: true, level: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.department.findMany({ where: { collegeId: ctx.collegeId, id: { in: [...present.department] } }, select: { id: true, degreeId: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.batch.findMany({ where: { collegeId: ctx.collegeId, id: { in: [...present.batch] } }, select: { id: true, degreeId: true, label: true, status: true, admissionYear: true }, orderBy: { admissionYear: 'desc' } }),
    prisma.section.findMany({ where: { collegeId: ctx.collegeId, id: { in: [...present.section] } }, select: { id: true, departmentId: true, batchId: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { degrees, departments, batches, sections, present: Object.fromEntries(keys.map((k) => [k, [...present[k]]])) as Record<Key, string[]>, counts };
}

export async function remindUndecided(ctx: Ctx) {
  const season = await seasonOrThrow(ctx.collegeId);
  const where = await baseWhere(ctx, season.id, { tab: 'nd' });
  const rows = await prisma.placementParticipation.findMany({ where, select: { id: true } });
  return remindNow(ctx.collegeId, rows.map((r) => r.id), actorOf(ctx));
}

export async function decideRequest(ctx: Ctx, requestId: string, decision: 'approve' | 'decline', note?: string) {
  if (ctx.access.perms.get('placement.participation.approve') !== 'COLLEGE') throw errors.forbidden('Only the Placement Officer decides preference requests');
  const r = await prisma.preferenceRequest.findFirst({ where: { id: requestId, collegeId: ctx.collegeId, status: 'PENDING' }, include: { participation: { include: { user: { select: { id: true, name: true } } } } } });
  if (!r) throw errors.notFound('Request');
  await prisma.preferenceRequest.update({ where: { id: r.id }, data: { status: decision === 'approve' ? 'APPROVED' : 'DECLINED', decidedById: ctx.userId, decidedAt: clock.now() } });
  if (decision === 'approve') {
    await changeStatus({ participationId: r.participationId, to: r.toStatus, reason: r.reasonCode, note: note || r.note || 'Request approved', source: 'STAFF_ON_BEHALF', actor: actorOf(ctx), notifyStudent: true });
  } else {
    await prisma.participationEvent.create({ data: { collegeId: ctx.collegeId, participationId: r.participationId, type: 'request_declined', note: note ?? null, actorId: ctx.userId, actorName: ctx.user.name, createdAt: clock.now() } });
    await notify({ collegeId: ctx.collegeId, userIds: [r.participation.user.id], moduleKey: 'placement', eventKey: 'placement.status_changed', title: 'Your placement preference request was declined', body: note ?? 'Talk to the placement cell for details.', href: '/me' });
  }
  return detail(ctx, r.participation.user.id);
}

export async function resumeUrl(ctx: Ctx, userId: string) {
  const d = await detail(ctx, userId);
  const p = await prisma.placementParticipation.findFirst({ where: { collegeId: ctx.collegeId, userId }, include: { registration: true }, orderBy: { createdAt: 'desc' } });
  if (!p?.registration?.resumeKey) throw errors.notFound('Resume');
  return { url: await storage.signedUrl(p.registration.resumeKey, 300, p.registration.resumeName ?? `${d.roll ?? 'resume'}.pdf`) };
}

export async function exportCsv(ctx: Ctx, q: z.infer<typeof listQuery>) {
  const all = await list(ctx, { ...q, page: 1, pageSize: 200 });
  const pages = [all.items];
  for (let p = 2; p <= all.pageCount; p++) pages.push((await list(ctx, { ...q, page: p, pageSize: 200 })).items);
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Roll', 'Name', 'Degree', 'Department', 'Section', 'Status', 'Reason', 'Responded', 'Source', 'Registration', 'Completion %', 'Registration window', 'Opens', 'Closes'];
  const at = (iso: string | null) => (iso ? whenText(new Date(iso)) : '');
  const lines = pages.flat().map((r) => [r.roll, r.name, r.degree, r.dept, r.sec, r.label, r.reason, r.date?.slice(0, 10) ?? '', r.source, r.registration === 'NOT_STARTED' ? 'Not started' : r.registration === 'DRAFT' ? 'In progress' : 'Completed', r.completion, r.window.label, at(r.window.opensAt), at(r.window.closesAt)].map(esc).join(','));
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'export', entityType: 'placement_participation', summary: `exported ${lines.length} participation rows` });
  return [head.join(','), ...lines].join('\n');
}

// ───────────────────────────── Season settings ─────────────────────────────

export const seasonInput = z
  .object({
    name: z.string().trim().min(2).max(20),
    eligibleBatchIds: z.array(z.string()).min(1, 'Pick at least one batch'),
    windowOpensAt: z.coerce.date(),
    windowClosesAt: z.coerce.date(),
    reminderDays: z.array(z.coerce.number().int().min(1).max(60)).max(5).default([3, 7]),
    reminderBeforeClose: z.coerce.number().int().min(0).max(14).default(2),
    open: z.boolean().default(true),
  })
  .refine((v) => v.windowClosesAt > v.windowOpensAt, { path: ['windowClosesAt'], message: 'Closes after it opens' });

export async function getSeasonSettings(ctx: Ctx) {
  const season = await prisma.placementSeason.findFirst({ where: { collegeId: ctx.collegeId, status: { in: ['ACTIVE', 'DRAFT'] } }, orderBy: { createdAt: 'desc' } });
  const batches = await forTenant(ctx.collegeId).batch.findMany({ where: { status: 'ACTIVE' }, include: { degree: { select: { shortName: true, durationYears: true } }, terms: true }, orderBy: [{ degreeId: 'asc' }, { admissionYear: 'asc' }] });
  return {
    season: season ? { id: season.id, name: season.name, eligibleBatchIds: season.eligibleBatchIds, windowOpensAt: season.windowOpensAt.toISOString(), windowClosesAt: season.windowClosesAt.toISOString(), reminderDays: season.reminderDays, reminderBeforeClose: season.reminderBeforeClose, status: season.status } : null,
    batches: await Promise.all(
      batches.map(async (b) => ({
        id: b.id,
        label: b.label,
        degree: b.degree.shortName,
        finalYear: positionOf(b, b.degree.durationYears).isFinalYear,
        students: await prisma.user.count({ where: { collegeId: ctx.collegeId, batchId: b.id, kind: 'STUDENT', deletedAt: null } }),
      })),
    ),
  };
}

export async function saveSeason(ctx: Ctx, input: z.infer<typeof seasonInput>) {
  if (ctx.access.perms.get('placement.participation.edit') !== 'COLLEGE') throw errors.forbidden('Only the Placement Officer sets the season');
  const db = forTenant(ctx.collegeId);
  const valid = await db.batch.findMany({ where: { id: { in: input.eligibleBatchIds } }, select: { id: true } });
  if (valid.length !== input.eligibleBatchIds.length) throw errors.badRequest('Pick batches from the structure');
  const existing = await prisma.placementSeason.findFirst({ where: { collegeId: ctx.collegeId, status: { in: ['ACTIVE', 'DRAFT'] } }, orderBy: { createdAt: 'desc' } });
  const data = { name: input.name, eligibleBatchIds: input.eligibleBatchIds, windowOpensAt: input.windowOpensAt, windowClosesAt: input.windowClosesAt, reminderDays: input.reminderDays, reminderBeforeClose: input.reminderBeforeClose, status: input.open ? 'ACTIVE' : 'DRAFT' };
  const season = existing ? await prisma.placementSeason.update({ where: { id: existing.id }, data }) : await prisma.placementSeason.create({ data: { collegeId: ctx.collegeId, ...data, createdAt: clock.now() } });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: existing ? 'update' : 'create', entityType: 'placement_season', entityId: season.id, summary: `${input.open ? 'opened' : 'saved'} placement season ${season.name}`, before: existing ?? undefined, after: data });
  const r = input.open ? await ensureParticipation(ctx.collegeId) : { created: 0 };
  return { ...(await getSeasonSettings(ctx)), invited: r.created };
}

export type { NotInterestedReason };

// ───────────────────────────── Drives (minimal) ─────────────────────────────

