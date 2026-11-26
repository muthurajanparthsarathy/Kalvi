import type { ParticipationStatus, Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import type { SearchItem, WidgetCtx, WidgetProvider } from '../../core/modules/types.js';
import { termsFor } from '../../core/terminology/terms.js';
import { clock } from '../../lib/clock.js';
import { dayMonth } from '../../lib/dates.js';
import { activeSeason } from './engine.js';

const n = (x: number) => x.toLocaleString('en-IN');
const BAG = 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2';

/** Participation rows visible to this person (department scope for HOD/coordinator). */
function scoped(ctx: WidgetCtx, seasonId: string, perm = 'placement.participation.view'): Prisma.PlacementParticipationWhereInput {
  const scope = ctx.perms.get(perm);
  return {
    collegeId: ctx.collegeId,
    seasonId,
    ...(scope === 'DEPARTMENT' || scope === 'SECTION' ? { user: { departmentId: { in: ctx.anchors.departmentIds } } } : scope === 'DEGREE' ? { user: { degreeId: { in: ctx.anchors.degreeIds } } } : {}),
  };
}

async function counts(where: Prisma.PlacementParticipationWhereInput) {
  const rows = await prisma.placementParticipation.groupBy({ by: ['status'], where, _count: { _all: true } });
  const c = (s: ParticipationStatus) => rows.find((r) => r.status === s)?._count._all ?? 0;
  const total = rows.reduce((a, r) => a + r._count._all, 0);
  return { c, total, interested: c('INTERESTED') + c('REGISTERED') + c('VERIFIED') + c('APPROVED') };
}

const isOfficer = (ctx: WidgetCtx) => ctx.perms.get('placement.participation.edit') === 'COLLEGE' && !ctx.isCollegeAdmin;
const deptScoped = (ctx: WidgetCtx) => ['DEPARTMENT', 'SECTION'].includes(ctx.perms.get('placement.participation.view') ?? '');

async function deptCode(ctx: WidgetCtx) {
  return (await prisma.department.findFirst({ where: { id: { in: ctx.anchors.departmentIds } }, select: { code: true } }))?.code ?? '';
}

export const placementWidgets: Record<string, WidgetProvider> = {
  async 'placement.tasks'(ctx) {
    if (ctx.kind === 'STUDENT') return {};
    const season = await activeSeason(ctx.collegeId);
    const t = await termsFor(ctx.collegeId);
    const tasks = [];
    if (!season) {
      if (ctx.perms.get('placement.participation.edit') === 'COLLEGE') tasks.push({ title: 'Set the Placement opt-in window', meta: `Last setup step before ${t('label.student', { plural: true, lower: true })} are asked`, action: 'Set window', href: '/placement/participation?settings=1', priority: 80 });
      return { tasks };
    }
    const where = scoped(ctx, season.id);
    const { c } = await counts(where);
    const approveScope = ctx.perms.get('placement.participation.approve');
    if (approveScope === 'COLLEGE' && c('VERIFIED') && !ctx.isCollegeAdmin) tasks.push({ title: `${n(c('VERIFIED'))} ${t('label.student', { plural: true, lower: true })} awaiting your approval`, meta: `Verified by ${t('label.hod', { plural: true })} and coordinators`, action: 'Approve', href: '/placement/participation?tab=int', priority: 95 });
    if (ctx.isCollegeAdmin && c('REGISTERED')) {
      const oldest = await prisma.placementParticipation.findFirst({ where: { ...where, status: 'REGISTERED' }, orderBy: { registeredAt: 'asc' }, select: { registeredAt: true } });
      const top = await prisma.placementParticipation.groupBy({ by: ['userId'], where: { ...where, status: 'REGISTERED' }, _count: true });
      const depts = await prisma.user.groupBy({ by: ['departmentId'], where: { id: { in: top.map((x) => x.userId) } }, _count: { _all: true }, orderBy: { _count: { departmentId: 'desc' } }, take: 1 });
      const code = depts[0]?.departmentId ? (await prisma.department.findUnique({ where: { id: depts[0].departmentId }, select: { code: true } }))?.code : null;
      tasks.push({ title: `${n(c('REGISTERED'))} verifications waiting on ${t('label.hod', { plural: true })}`, meta: `Oldest ${oldest?.registeredAt ? Math.max(0, clock.daysBetween(oldest.registeredAt, ctx.now)) : 0} days${code ? ` · mostly ${code}` : ''}`, action: 'Review', href: '/placement/participation?tab=int', priority: 75 });
    }
    if (approveScope && approveScope !== 'COLLEGE' && c('REGISTERED')) tasks.push({ title: `${n(c('REGISTERED'))} ${await deptCode(ctx)} ${t('label.student', { plural: true, lower: true })} to verify`, meta: 'Registered for Placement · resume uploaded', action: 'Verify', href: '/placement/participation?tab=int', priority: 90 });
    if (isOfficer(ctx) && c('NOT_DECIDED') && clock.nowMs() < season.windowClosesAt.getTime()) {
      const inv = await prisma.participationInvitation.findFirst({ where: { participation: where }, orderBy: { createdAt: 'asc' }, select: { sentAt: true } });
      const reminders = await prisma.participationInvitation.findFirst({ where: { participation: { ...where, status: 'NOT_DECIDED' } }, orderBy: { remindersSent: 'desc' }, select: { remindersSent: true } });
      tasks.push({ title: `${n(c('NOT_DECIDED'))} ${t('label.student', { plural: true, lower: true })} haven’t decided`, meta: `Invitation sent ${inv?.sentAt ? dayMonth(inv.sentAt) : '—'} · reminded ${reminders?.remindersSent === 2 ? 'twice' : `${reminders?.remindersSent ?? 0}×`} · closes ${dayMonth(season.windowClosesAt)}`, action: 'Remind', href: '/placement/participation?tab=nd', priority: 70 });
    }
    if (approveScope === 'COLLEGE') {
      const reqs = await prisma.preferenceRequest.count({ where: { collegeId: ctx.collegeId, status: 'PENDING' } });
      if (reqs) tasks.push({ title: `${n(reqs)} preference change request${reqs === 1 ? '' : 's'}`, meta: 'Asked after the window closed', action: 'Decide', href: '/placement/participation', priority: 85 });
    }
    if (isOfficer(ctx)) {
      const soon = await prisma.placementDrive.findFirst({ where: { collegeId: ctx.collegeId, status: 'OPEN', driveDate: { gte: ctx.now, lte: clock.addDays(ctx.now, 6) } }, orderBy: { driveDate: 'asc' } });
      if (soon) tasks.push({ title: `${soon.company} drive on ${dayMonth(soon.driveDate)}`, meta: `${n(soon.appliedCount)} applied${soon.venue ? ` · ${soon.venue}` : ''}`, action: 'Open drive', href: '/placement/drives', priority: 65 });
    }
    return { tasks };
  },

  async 'placement.metrics'(ctx) {
    if (ctx.kind === 'STUDENT') return {};
    const season = await activeSeason(ctx.collegeId);
    if (!season) return {};
    const t = await termsFor(ctx.collegeId);
    const { c, total, interested } = await counts(scoped(ctx, season.id));
    const batches = await prisma.batch.findMany({ where: { id: { in: season.eligibleBatchIds } }, select: { label: true } });
    const label = [...new Set(batches.map((b) => b.label))].join(', ');
    if (isOfficer(ctx)) {
      return {
        metrics: [
          { label: 'Eligible', value: n(total), note: `${t('label.batch')} ${label}`, priority: 60 },
          { label: 'Interested', value: n(interested), note: total ? `${Math.round((interested / total) * 100)}%` : '—', priority: 59 },
          { label: 'Approved', value: n(c('APPROVED')), note: c('VERIFIED') ? `${n(c('VERIFIED'))} awaiting you` : 'none waiting', priority: 58 },
          { label: 'Not decided', value: n(c('NOT_DECIDED')), note: `closes ${dayMonth(season.windowClosesAt)}`, priority: 57 },
        ],
      };
    }
    if (deptScoped(ctx)) return { metrics: [{ label: 'Final-year in Placement', value: n(interested), note: `of ${n(total)} eligible`, priority: 40 }] };
    return {};
  },

  async 'placement.section'(ctx) {
    if (ctx.kind === 'STUDENT') return {};
    const season = await activeSeason(ctx.collegeId);
    if (!season) return { section: { sub: 'No season yet', href: '/placement', empty: 'Set the eligible batches and the opt-in window to invite students.' } };
    const { c, total } = await counts(scoped(ctx, season.id));
    const approved = c('APPROVED');
    const verified = approved + c('VERIFIED');
    const registered = verified + c('REGISTERED');
    const interested = registered + c('INTERESTED');
    const batches = await prisma.batch.findMany({ where: { id: { in: season.eligibleBatchIds } }, select: { label: true } });
    const code = deptScoped(ctx) ? await deptCode(ctx) : null;
    const drives = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveDate: { gte: clock.addDays(ctx.now, -1) }, ...(code ? { departmentCodes: { has: code } } : {}) }, orderBy: { driveDate: 'asc' }, take: 3 });
    return {
      section: {
        sub: `${code ? `${code} · ` : ''}batch ${[...new Set(batches.map((b) => b.label))].join(', ')}`,
        href: '/placement',
        bars: [
          { label: 'Eligible', value: total, display: n(total), max: total },
          { label: 'Interested', value: interested, display: n(interested), max: total },
          { label: 'Registered', value: registered, display: n(registered), max: total },
          { label: 'Verified', value: verified, display: n(verified), max: total },
          { label: 'Approved', value: approved, display: n(approved), max: total, strong: true },
        ],
        listLabel: 'Next drives',
        list: drives.map((d) => ({ left: dayMonth(d.driveDate, undefined, true), title: d.company, meta: d.status === 'DRAFT' && d.opensAt ? `Opens ${dayMonth(d.opensAt)}` : `${n(d.appliedCount)} applied` })),
      },
    };
  },

  async 'placement.agenda'(ctx) {
    const season = await activeSeason(ctx.collegeId);
    const agenda = [];
    if (ctx.kind === 'STUDENT') {
      const p = season ? await prisma.placementParticipation.findFirst({ where: { seasonId: season.id, userId: ctx.userId }, select: { status: true } }) : null;
      if (!p || p.status === 'NOT_INTERESTED') return {};
      const me = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { department: { select: { code: true } } } });
      const drives = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveDate: { gte: ctx.now, lte: clock.addDays(ctx.now, 30) }, status: 'OPEN', ...(me?.department ? { departmentCodes: { has: me.department.code } } : {}) }, orderBy: { driveDate: 'asc' }, take: 3 });
      for (const d of drives) agenda.push({ at: d.driveDate, title: `${d.company} drive`, meta: d.venue ?? 'Placement' });
      if (season && p.status === 'NOT_DECIDED') agenda.push({ at: season.windowClosesAt, title: 'Placement opt-in closes', meta: 'Tell the placement cell if you’ll take part' });
      return { agenda };
    }
    const drives = await prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveDate: { gte: ctx.now, lte: clock.addDays(ctx.now, 30) } }, orderBy: { driveDate: 'asc' }, take: 3 });
    for (const d of drives) agenda.push({ at: d.driveDate, title: `${d.company} drive`, meta: d.status === 'DRAFT' ? 'Draft' : `${d.role ?? 'Drive'}${d.venue ? ` · ${d.venue}` : ''}` });
    if (season && season.windowClosesAt > ctx.now) {
      const { c } = await counts(scoped(ctx, season.id));
      agenda.push({ at: season.windowClosesAt, title: 'Opt-in closes', meta: `${n(c('NOT_DECIDED'))} students undecided` });
    }
    const headlineDrive = drives.find((d) => d.status === 'OPEN');
    const days = season ? clock.daysBetween(ctx.now, season.windowClosesAt) : null;
    return {
      agenda,
      headline: isOfficer(ctx) && headlineDrive ? `${headlineDrive.company} tests ${n(headlineDrive.appliedCount)} students on ${new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: clock.timezone }).format(headlineDrive.driveDate)}.` : days != null && days >= 0 ? `Placement opt-in closes in ${days} day${days === 1 ? '' : 's'}.` : null,
    };
  },
};

export async function placementSearch(ctx: WidgetCtx, q: string): Promise<SearchItem[]> {
  if (!ctx.perms.has('placement.participation.view') || ctx.kind === 'STUDENT') return [];
  const season = await activeSeason(ctx.collegeId);
  if (!season) return [];
  const ql = q.trim().toLowerCase();
  const depts = await prisma.department.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true, code: true } });
  const matches = depts.filter((d) => ql.includes(d.code.toLowerCase()) || d.code.toLowerCase().startsWith(ql));
  const out: SearchItem[] = [];
  for (const d of matches.slice(0, 2)) {
    const { total, interested, c } = await counts({ ...scoped(ctx, season.id), user: { departmentId: d.id } });
    if (!total) continue;
    out.push({ id: `pl-${d.id}`, group: 'Placement', label: `${d.code} participation`, sub: `${n(interested)} of ${n(total)} interested · ${n(c('APPROVED'))} approved`, icon: BAG, color: '#B5602A', href: '/placement/participation' });
  }
  if (!matches.length && 'placement participation reasons'.includes(ql)) out.push({ id: 'pl-all', group: 'Placement', label: 'Participation & reasons', sub: 'Placement', icon: BAG, color: '#B5602A', href: '/placement/participation' });
  return out;
}
