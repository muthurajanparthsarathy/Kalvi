/**
 * The College Admin's Home: their college at a glance, read from the same numbers the Super Admin sees on the college's
 * Overview tab (platform/collegeView.ts `collegeOverview`), so the two always agree — people and who used Kalvi this
 * week, what needs attention, people signed in day by day and every module's numbers here. On top of that, what only
 * the college's own side needs: where to act on each alert (the college's own pages, or its Kalvi contact for the
 * subscription), each department's people and activity, the subscription term, the setup checklist and the latest
 * changes (without signing in and out, which stay in Logs). Modules that aren't released yet ("coming soon") are left
 * out unless the college has one.
 */
import { prisma } from '../db/prisma.js';
import { registry } from '../core/modules/registry.js';
import { clock } from '../lib/clock.js';
import { ymd } from '../lib/businessDate.js';
import { collegeOverview } from '../platform/collegeView.js';
import { termsOf } from '../platform/terms.js';
import { computeSetup } from './setup.js';

/** A module's own first page for staff — where its card and its alerts open. */
const moduleHref = (key: string) => registry.get(key)?.nav.find((n) => n.audience !== 'student')?.href ?? `/m/${key}`;
const n = (x: number) => x.toLocaleString('en-IN');

export type AdminAlert = { tone: 'danger' | 'warn'; text: string; action: string | null; href: string | null };

export async function adminOverview(collegeId: string) {
  const since7 = clock.addDays(clock.now(), -7);
  const [o, setup, college, departments, people, active, recent] = await Promise.all([
    collegeOverview(collegeId),
    computeSetup(collegeId),
    prisma.college.findUniqueOrThrow({
      where: { id: collegeId },
      select: { accountOwner: true, subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, startsOn: true, renewsOn: true, poNumber: true, nextStartsOn: true, nextRenewsOn: true, nextPoNumber: true } } },
    }),
    prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, name: true, degree: { select: { shortName: true } } }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.user.groupBy({ by: ['departmentId', 'kind', 'status'], where: { collegeId, deletedAt: null }, _count: { _all: true } }),
    prisma.user.groupBy({ by: ['departmentId'], where: { collegeId, deletedAt: null, lastActiveAt: { gte: since7 } }, _count: { _all: true } }),
    // The latest changes. Signing in and out stays in Logs — on the admin's own Home it was mostly "you signed in".
    prisma.auditLog.findMany({ where: { collegeId, action: { notIn: ['sign_in', 'sign_out'] } }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, createdAt: true, actorName: true, action: true, summary: true, source: true } }),
  ]);
  // The college's Kalvi account manager — whom to ask about licences, renewals and trials (the Setup page shows them too).
  const owner = college.accountOwner ? await prisma.user.findFirst({ where: { isPlatformAdmin: true, name: college.accountOwner }, select: { name: true, email: true } }) : null;
  const mail = owner?.email ? `mailto:${owner.email}` : null;

  // What needs a look, pointed at the college's own pages. "The College Admin hasn't signed in" is about the reader.
  const configureHref = (key: string) => setup.modules.find((m) => m.key === key)?.configureHref ?? moduleHref(key);
  const alerts: AdminAlert[] = [];
  for (const a of o.alerts) {
    const base = { tone: a.tone, text: a.text };
    if (a.kind === 'licence' || a.kind === 'renewal' || a.kind === 'trial') alerts.push({ ...base, action: mail ? 'Contact Kalvi' : null, href: mail });
    else if (a.kind === 'moduleEmpty') alerts.push({ ...base, action: 'Set up', href: configureHref(a.module!) });
    else if (a.kind === 'moduleQuiet') alerts.push({ ...base, action: 'Open', href: moduleHref(a.module!) });
    else if (a.kind === 'signIns') alerts.push({ ...base, action: 'View people', href: '/people' });
  }
  const withStatus = (status: string) => people.filter((p) => p.status === status).reduce((sum, p) => sum + p._count._all, 0);
  const notInvited = withStatus('NOT_INVITED');
  const invited = withStatus('INVITED');
  if (notInvited) alerts.push({ tone: 'warn', text: `${n(notInvited)} ${notInvited === 1 ? 'person' : 'people'} not invited yet`, action: 'View people', href: '/people' });
  if (invited) alerts.push({ tone: 'warn', text: `${n(invited)} ${invited === 1 ? 'invite' : 'invites'} not accepted yet`, action: 'View people', href: '/people' });
  alerts.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));

  // Each department: its students, faculty & staff, and how many of them used Kalvi in the last 7 days. People with no
  // department (the office, the admin) close the list.
  type Row = { students: number; staff: number; active7: number };
  const rowOf = new Map<string | null, Row>();
  const at = (id: string | null) => rowOf.get(id) ?? rowOf.set(id, { students: 0, staff: 0, active7: 0 }).get(id)!;
  for (const p of people) {
    if (p.kind === 'STUDENT') at(p.departmentId).students += p._count._all;
    else if (p.kind === 'FACULTY' || p.kind === 'STAFF') at(p.departmentId).staff += p._count._all;
  }
  for (const a of active) at(a.departmentId).active7 += a._count._all;
  const rows: Array<{ id: string | null; code: string; name: string; degree: string | null } & Row> = departments.map((d) => ({ id: d.id, code: d.code, name: d.name, degree: d.degree?.shortName ?? null, ...at(d.id) }));
  const none = rowOf.get(null);
  if (none && none.students + none.staff > 0) rows.push({ id: null, code: '', name: 'No department', degree: null, ...none });

  // The subscription as the college holds it: the term containing today, a renewed next term, and the renewal.
  const sub = college.subscriptions[0];
  const live = sub && sub.status !== 'DRAFT' && sub.status !== 'CANCELLED' ? sub : null;
  const terms = live ? termsOf(live) : null;
  const term = (t: { startsOn: Date; renewsOn: Date; months: number }) => ({ startsOn: ymd(t.startsOn), renewsOn: ymd(t.renewsOn), months: t.months });

  const modules = o.modules.filter((m) => m.status !== 'off' || registry.released(m.key)).map((m) => ({ ...m, href: moduleHref(m.key) }));
  const next = setup.steps.find((st) => !st.done);

  return {
    tiles: { students: o.tiles.students, staff: o.tiles.staff, licensed: o.tiles.licensed, active7: o.tiles.active7, modulesOn: modules.filter((m) => m.status !== 'off').length, modules: modules.length },
    alerts,
    daily: o.daily,
    modules,
    departments: rows,
    subscription: live && terms ? { status: live.status, current: term(terms.current), next: terms.next ? term(terms.next) : null, renewal: ymd(terms.renewal), renewsIn: o.tiles.renewsIn } : null,
    setup: { done: setup.done, total: setup.total, steps: setup.steps.map((st) => ({ key: st.key, title: st.title, done: st.done })), next: next ? { title: next.title, href: next.href ?? '/setup' } : null },
    contact: owner,
    recent: recent.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), who: r.actorName ?? 'System', action: r.action, summary: r.summary ?? r.action, kalvi: r.source === 'platform' })),
    lastUsed: o.lastUsed,
  };
}
