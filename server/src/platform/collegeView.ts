import type { AuditLog, Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { moduleOfEntity, moduleWhere } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import { collectInsights, insightWindow } from '../core/modules/insights.js';
import { COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { clock } from '../lib/clock.js';
import { dayMonthYear } from '../lib/dates.js';
import { errors } from '../lib/errors.js';
import { SUB_INCLUDE, subQuote } from './metrics.js';
import { daysToRenewal } from './terms.js';
import { lastSignIns } from './signIns.js';
import { daysUntil } from '../lib/businessDate.js';

const fmtLong = (d: Date) => dayMonthYear(d, clock.timezone);

/**
 * One thing that needs a look at a college. `kind` says what it is about, so each reader points it at its own page —
 * the console at the college's tabs, the College Admin's Home at the college's own pages (college/overview.ts).
 */
export type OverviewAlert = { tone: 'danger' | 'warn'; text: string; kind: 'licence' | 'renewal' | 'trial' | 'moduleEmpty' | 'moduleQuiet' | 'admin' | 'signIns'; module?: string };

/**
 * One college, as the Super Admin needs to see it at a glance: the Overview tab of /platform/colleges/:id.
 * Its people, who used it this week, its licences, renewal and annual value; what needs attention; people signed in
 * day by day; every module — whether the college has it (active, on trial, trial ended, or not taken), its numbers
 * for this college, 30 days of activity and what it is used for most (from the module itself: `platformInsights`
 * with this college's id); its College Admin; and the last few things that happened there.
 */
export async function collegeOverview(id: string) {
  const now = clock.now();
  const since7 = clock.addDays(now, -7);
  const college = await prisma.college.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      stage: true,
      studentsLicensed: true,
      subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: SUB_INCLUDE },
      users: { where: { userRoles: { some: { role: { key: COLLEGE_ADMIN } } } }, select: { id: true, name: true, email: true, status: true }, orderBy: { createdAt: 'asc' }, take: 1 },
    },
  });
  if (!college) throw errors.notFound('College');
  const admin = college.users[0] ?? null;
  const { days, dayKey } = insightWindow(now);

  // Sign-ins from the sign-in log and "last active" (platform/signIns.ts) — the same source as the dashboard; session
  // rows go when someone signs out, so they can't say who signed in.
  const [people, active, recent, adminSeen, lastUser, signInDays, results] = await Promise.all([
    prisma.user.groupBy({ by: ['kind'], where: { collegeId: id, deletedAt: null }, _count: { _all: true } }),
    prisma.user.findMany({ where: { collegeId: id, deletedAt: null, lastActiveAt: { gte: since7 } }, select: { id: true } }),
    prisma.auditLog.findMany({ where: { collegeId: id }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, createdAt: true, actorName: true, action: true, summary: true, source: true } }),
    admin ? lastSignIns([admin.id]) : Promise.resolve(new Map<string, Date>()),
    prisma.user.findFirst({ where: { collegeId: id, lastActiveAt: { not: null } }, orderBy: { lastActiveAt: 'desc' }, select: { lastActiveAt: true } }),
    prisma.auditLog.findMany({ where: { collegeId: id, action: 'sign_in', createdAt: { gte: clock.addDays(now, -(days.length + 1)) } }, select: { createdAt: true, actorId: true } }),
    collectInsights({ now, days, dayKey, collegeName: () => college.name, collegeId: id }),
  ]);
  const adminLast = admin ? (adminSeen.get(admin.id) ?? null) : null;

  const count = (...kinds: string[]) => people.filter((p) => p.kind && kinds.includes(p.kind)).reduce((a, p) => a + p._count._all, 0);
  const students = count('STUDENT');
  const staff = count('FACULTY', 'STAFF');
  const sub = college.subscriptions[0] ?? null;
  const live = sub && sub.status !== 'DRAFT' && sub.status !== 'CANCELLED' ? sub : null;
  // Days to the renewal — the latest term's last day (a renewed next term counts), in IST calendar days.
  const renewsIn = live ? daysToRenewal(live) : null;
  // Annual value, as the Colleges list shows it.
  const acv = sub && sub.status !== 'DRAFT' && sub.status !== 'EXPIRED' ? subQuote(sub).total : null;

  // Every module: does the college have it, and what it holds there. The ones it has come first.
  const modules = results
    .map(({ module: m, insights, failed }) => {
      const item = (live?.items ?? []).find((i) => i.moduleKey === m.key && (i.status === 'ACTIVE' || i.status === 'TRIAL'));
      const trialEnds = item?.status === 'TRIAL' ? (item.trialEndsOn ?? null) : null;
      const status: 'active' | 'trial' | 'trialEnded' | 'off' = !item ? 'off' : item.status === 'ACTIVE' ? 'active' : trialEnds && trialEnds < now ? 'trialEnded' : 'trial';
      return { key: m.key, name: m.name, shortName: m.shortName, icon: m.icon, sortOrder: m.sortOrder, status, trialEndsOn: trialEnds?.toISOString() ?? null, insights, failed };
    })
    .sort((a, b) => Number(b.status !== 'off') - Number(a.status !== 'off') || Number(!!b.insights) - Number(!!a.insights) || a.sortOrder - b.sortOrder);

  // What needs the Super Admin's attention — only what is actually wrong. Problems first, then warnings.
  const alerts: OverviewAlert[] = [];
  const licensed = college.studentsLicensed;
  if (licensed > 0 && students > licensed) alerts.push({ tone: 'danger', kind: 'licence', text: `${students - licensed} students over the licence` });
  else if (licensed > 0 && students >= licensed * 0.9) alerts.push({ tone: 'warn', kind: 'licence', text: `${Math.round((students / licensed) * 100)}% of licences used` });
  if (renewsIn !== null && renewsIn < 0) alerts.push({ tone: 'danger', kind: 'renewal', text: `Subscription ended ${-renewsIn} days ago` });
  else if (renewsIn !== null && renewsIn <= 30) alerts.push({ tone: 'warn', kind: 'renewal', text: `Renewal in ${renewsIn} days` });
  for (const m of modules) {
    if (m.status === 'trialEnded') alerts.push({ tone: 'danger', kind: 'trial', module: m.key, text: `${m.name} trial ended ${fmtLong(new Date(m.trialEndsOn!))}` });
    else if (m.status === 'trial' && m.trialEndsOn) {
      const d = daysUntil(new Date(m.trialEndsOn));
      if (d <= 7) alerts.push({ tone: 'warn', kind: 'trial', module: m.key, text: `${m.name} trial ends in ${d} ${d === 1 ? 'day' : 'days'}` });
    }
    // A module the college has: nothing in it at all, or nothing done with it lately.
    if (m.status === 'off' || !m.insights) continue;
    const empty = m.insights.stats.every((s) => !s.value);
    const quiet = m.insights.activity.points.every((v) => v === 0);
    if (empty) alerts.push({ tone: 'warn', kind: 'moduleEmpty', module: m.key, text: `${m.name} is on but has nothing in it yet` });
    else if (quiet) alerts.push({ tone: 'warn', kind: 'moduleQuiet', module: m.key, text: `No ${m.name} activity in the last 30 days` });
  }
  if (admin && college.stage !== 'DRAFT') {
    const last = adminLast;
    if (!last) alerts.push({ tone: 'warn', kind: 'admin', text: 'College Admin has never signed in' });
    else if (clock.daysBetween(last, now) > 14) alerts.push({ tone: 'warn', kind: 'admin', text: `College Admin last signed in ${clock.daysBetween(last, now)} days ago` });
  }
  if (college.stage === 'LIVE' && active.length === 0) alerts.push({ tone: 'warn', kind: 'signIns', text: 'Nobody signed in this week' });
  alerts.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));

  // People who signed in, day by day.
  const signedIn = new Map<string, Set<string>>(days.map((k) => [k, new Set()]));
  for (const x of signInDays) if (x.actorId) signedIn.get(dayKey(x.createdAt))?.add(x.actorId);

  return {
    tiles: { students, staff, active7: active.length, licensed, renewsIn, acv },
    alerts,
    lastUsed: lastUser?.lastActiveAt?.toISOString() ?? null,
    admin: admin ? { name: admin.name, email: admin.email, status: admin.status, lastSignIn: adminLast?.toISOString() ?? null } : null,
    daily: days.map((k) => ({ date: k, signIns: signedIn.get(k)!.size })),
    modules: modules.map(({ sortOrder: _order, ...m }) => m),
    recent: recent.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), who: r.actorName ?? 'System', action: r.action, summary: r.summary ?? r.action, kalvi: r.source === 'platform' })),
  };
}

/** The Activity tab's filters (the list adds a page; the report takes every match). */
export type ActivityFilters = {
  q?: string;
  module?: string;
  action?: string;
  actorId?: string;
  who?: 'kalvi' | 'college';
  from?: Date;
  to?: Date;
};
export type ActivityQuery = ActivityFilters & { page: number; pageSize: number };

/** The most entries one Activity report holds. */
export const ACTIVITY_REPORT_MAX = 5000;

function activityWhere(id: string, q: ActivityFilters): Prisma.AuditLogWhereInput {
  return {
    collegeId: id,
    ...(q.action ? { action: q.action } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.who === 'kalvi' ? { source: 'platform' } : q.who === 'college' ? { source: { not: 'platform' } } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    AND: [
      ...(q.module ? [moduleWhere(q.module)] : []),
      ...(q.q ? [{ OR: [{ summary: { contains: q.q, mode: 'insensitive' as const } }, { actorName: { contains: q.q, mode: 'insensitive' as const } }] }] : []),
    ],
  };
}

/** Each row as the Activity tab shows it: who did it, in what role, what and when. */
async function activityItems(rows: AuditLog[]) {
  const ids = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true, isPlatformAdmin: true, userRoles: { select: { role: { select: { key: true } } } } } }) : [];
  const roleOf = new Map(
    users.map((u) => [u.id, u.isPlatformAdmin ? 'Kalvi team' : u.userRoles.some((r) => r.role.key === COLLEGE_ADMIN) ? 'College Admin' : u.kind === 'STUDENT' ? 'Student' : u.kind === 'FACULTY' ? 'Faculty' : u.kind === 'STAFF' ? 'Staff' : null]),
  );
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    who: r.actorName ?? 'System',
    role: r.source === 'platform' ? 'Kalvi team' : r.actorId ? (roleOf.get(r.actorId) ?? null) : null,
    action: r.action,
    summary: r.summary ?? r.action,
    entityType: r.entityType,
    module: moduleOfEntity(r.entityType),
    source: r.source,
    ip: r.ip,
  }));
}

/**
 * Everything logged at one college — the Activity tab. The same rows the college's own Logs page reads, plus what the
 * Kalvi team did to it (source `platform`), with who did it and in what role.
 */
export async function collegeActivity(id: string, q: ActivityQuery) {
  const exists = await prisma.college.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw errors.notFound('College');
  const base: Prisma.AuditLogWhereInput = { collegeId: id };
  const where = activityWhere(id, q);
  const [rows, total, actions, actors, types] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['action'], where: base, _count: { _all: true }, orderBy: { _count: { action: 'desc' } }, take: 40 }),
    prisma.auditLog.groupBy({ by: ['actorId', 'actorName'], where: { ...base, actorId: { not: null } }, _count: { _all: true }, orderBy: { _count: { actorId: 'desc' } }, take: 60 }),
    prisma.auditLog.groupBy({ by: ['entityType'], where: base, _count: { _all: true } }),
  ]);
  const modules = [...new Set(types.map((t) => moduleOfEntity(t.entityType)))].map((key) => ({ key, label: key === 'core' ? 'Institution' : (registry.get(key)?.name ?? key) }));
  const items = await activityItems(rows);

  return {
    items: items.map((it, i) => ({ ...it, before: rows[i]!.before, after: rows[i]!.after })),
    total,
    page: q.page,
    pageSize: q.pageSize,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
    modules,
    actions: actions.map((a) => ({ value: a.action, count: a._count._all })),
    actors: actors.map((a) => ({ id: a.actorId!, name: a.actorName ?? 'Someone', count: a._count._all })),
  };
}

/** The Activity tab's Report: every entry matching its filters (newest first, up to ACTIVITY_REPORT_MAX), for Preview & print. */
export async function collegeActivityReport(id: string, q: ActivityFilters) {
  const college = await prisma.college.findUnique({ where: { id }, select: { name: true, shortName: true, code: true } });
  if (!college) throw errors.notFound('College');
  const where = activityWhere(id, q);
  const [rows, total] = await Promise.all([prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: ACTIVITY_REPORT_MAX }), prisma.auditLog.count({ where })]);
  return { college, total, items: await activityItems(rows) };
}
