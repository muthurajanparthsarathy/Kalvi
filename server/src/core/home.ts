import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { dayMonth } from '../lib/dates.js';
import { logger } from '../lib/logger.js';
import type { RequestContext } from '../middleware/context.js';
import { registry } from './modules/registry.js';
import type { AgendaItem, HomeMetric, HomeSection, HomeTask, SearchItem, WidgetCtx, WidgetResult } from './modules/types.js';
import { userScopeWhere } from './permissions/scope.js';
import { termsFor } from './terminology/terms.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };

export function widgetCtx(ctx: Ctx): WidgetCtx {
  return {
    collegeId: ctx.collegeId,
    userId: ctx.userId,
    userName: ctx.user.name,
    kind: ctx.user.kind,
    isCollegeAdmin: ctx.access.isCollegeAdmin,
    perms: ctx.access.perms,
    anchors: ctx.access.anchors,
    modules: ctx.access.modules,
    now: clock.now(),
  };
}

/**
 * Assemble Home from the widget registry: only enabled + permitted (+ not opted-out) modules contribute. The widgets
 * only read, so they all run at once — one after another, a College Admin's Home took ~11 s, when the slowest widget
 * alone takes ~3.5 s. Their results are folded in registry order, so Home reads exactly as before.
 */
async function collect(ctx: Ctx) {
  const w = widgetCtx(ctx);
  const opted = await Promise.all(
    registry.modules().map(async (m) => (ctx.access.modules.includes(m.key) && m.hooks?.participationFor && (await m.hooks.participationFor(ctx.collegeId, ctx.userId))?.optedOut ? m.key : null)),
  );
  const optedOut = new Set(opted.filter((k): k is string => !!k));
  const runs: Array<{ module: string; result: Promise<WidgetResult | null> }> = [];
  for (const m of registry.all()) {
    if (!m.core && (!ctx.access.modules.includes(m.key) || optedOut.has(m.key))) continue;
    for (const def of m.widgets) {
      if (!ctx.access.perms.has(def.permission)) continue;
      const provider = m.widgetProviders?.[def.id];
      if (!provider) continue;
      const result = Promise.resolve()
        .then(() => provider(w))
        .catch((err: unknown) => {
          logger.error({ err, widget: def.id }, 'widget provider failed');
          return null;
        });
      runs.push({ module: m.key, result });
    }
  }
  const results = await Promise.all(runs.map((r) => r.result));
  const tasks: Array<HomeTask & { module: string }> = [];
  const metrics: Array<HomeMetric & { module: string }> = [];
  const sections: Array<HomeSection & { module: string }> = [];
  const agenda: Array<AgendaItem & { module: string }> = [];
  const headlines: string[] = [];
  results.forEach((r, i) => {
    if (!r) return;
    const module = runs[i]!.module;
    r.tasks?.forEach((t) => tasks.push({ ...t, module }));
    r.metrics?.forEach((x) => metrics.push({ ...x, module }));
    if (r.section) sections.push({ ...r.section, module });
    r.agenda?.forEach((a) => agenda.push({ ...a, module }));
    if (r.headline) headlines.push(r.headline);
  });
  return { tasks, metrics, sections, agenda, headlines };
}

const moduleMeta = (key: string) => {
  const m = registry.get(key);
  return m ? { color: m.color, icon: m.icon, name: m.name } : { color: '#17181B', icon: '', name: key };
};

function agendaOut(items: Array<AgendaItem & { module: string }>, now: Date, limit = 6) {
  return items
    .filter((a) => a.at.getTime() >= now.getTime() - 86_400_000)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit)
    .map((a, i) => {
      const d = dayMonth(a.at).split(' ');
      return { id: `${a.module}-${i}`, day: d[0]!.padStart(2, '0'), mon: d[1]!, title: a.title, meta: a.meta, color: moduleMeta(a.module).color };
    });
}

async function recent(ctx: Ctx) {
  const where: Prisma.AuditLogWhereInput = { collegeId: ctx.collegeId };
  if (!ctx.access.isCollegeAdmin) {
    const scopeUsers = ctx.access.perms.has('core.people.view') ? await prisma.user.findMany({ where: { AND: [{ collegeId: ctx.collegeId }, userScopeWhere(ctx, 'core.people.view')] }, select: { id: true }, take: 2000 }) : [];
    const ids = [ctx.userId, ...scopeUsers.map((u) => u.id)];
    where.OR = [{ actorId: { in: ids } }, ...(ctx.access.perms.get('placement.participation.view') === 'COLLEGE' ? [{ entityType: { startsWith: 'placement' } }] : [])];
  }
  const rows = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, actorId: true, actorName: true, summary: true, action: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, t: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: clock.timezone }).format(r.createdAt), text: r.actorId === ctx.userId ? `You ${r.summary ?? r.action}` : `${r.actorName ?? 'System'} ${r.summary ?? r.action}` }));
}

/** Odd term ≈ 24 Jun – 25 Nov, even term ≈ 16 Dec – 18 May (22 weeks each). */
function termLine(now: Date) {
  const month = clock.month(undefined, now);
  const year = clock.year(undefined, now);
  const odd = month >= 6 && month <= 11;
  const start = odd ? Date.UTC(year, 5, 24) : Date.UTC(month === 12 ? year : year - 1, 11, 16);
  const week = Math.max(1, Math.min(22, Math.floor((now.getTime() - start) / (7 * 86_400_000)) + 1));
  return `${odd ? 'Odd' : 'Even'} semester, week ${week} of 22`;
}

export async function home(ctx: Ctx) {
  const now = clock.now();
  const deptId = ctx.access.perms.get('core.people.view') === 'DEPARTMENT' ? ctx.access.anchors.departmentIds[0] : undefined;
  const [{ tasks, metrics, sections, agenda, headlines }, dept, unread, recentItems] = await Promise.all([
    collect(ctx),
    deptId ? prisma.department.findUnique({ where: { id: deptId }, select: { name: true } }) : null,
    prisma.notification.count({ where: { collegeId: ctx.collegeId, userId: ctx.userId, readAt: null } }),
    recent(ctx),
  ]);
  const sortedTasks = tasks.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)).slice(0, 6);
  const band = metrics.sort((a, b) => b.priority - a.priority).slice(0, 4);
  const headline = [...headlines, sortedTasks.length ? `${sortedTasks.length} thing${sortedTasks.length === 1 ? '' : 's'} need${sortedTasks.length === 1 ? 's' : ''} you.` : 'Nothing needs you right now.'].join(' ');
  return {
    now: now.toISOString(),
    dateLine: `${new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: clock.timezone }).format(now)}, ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: clock.timezone }).format(now)} · ${termLine(now)}`,
    headline,
    scopeLabel: dept?.name ?? null,
    tasks: sortedTasks.map((t) => ({ ...t, ...moduleMeta(t.module) })),
    band: band.map(({ label, value, note }) => ({ label, value, note })),
    sections: sections
      .sort((a, b) => (registry.get(a.module)?.sortOrder ?? 0) - (registry.get(b.module)?.sortOrder ?? 0))
      .map((s) => ({ ...s, key: s.module, ...moduleMeta(s.module) })),
    agenda: agendaOut(agenda, now),
    recent: recentItems,
    unread,
  };
}

export async function agendaOnly(ctx: Ctx) {
  const { agenda } = await collect(ctx);
  return { items: agendaOut(agenda, clock.now(), 8) };
}

// ───────────────────────────── ⌘K search ─────────────────────────────

const ICON = {
  tree: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  person: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  view: 'M3 6h18M6 12h12M10 18h4',
  plus: 'M12 5v14M5 12h14',
  mail: 'M4 4h16v16H4zM22 6l-10 7L2 6',
  up: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
};

export async function search(ctx: Ctx, q: string): Promise<{ items: SearchItem[] }> {
  const t = await termsFor(ctx.collegeId);
  const ql = q.trim().toLowerCase();
  const items: SearchItem[] = [];
  const canStructure = ctx.access.perms.has('core.structure.view');
  const canPeople = ctx.access.perms.has('core.people.view');

  if (canStructure) {
    const [depts, batches] = await Promise.all([
      prisma.department.findMany({ where: { collegeId: ctx.collegeId, OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] }, include: { degree: { select: { shortName: true } }, _count: { select: { sections: true } } }, take: 3 }),
      prisma.batch.findMany({ where: { collegeId: ctx.collegeId, label: { contains: q.replace(/-/g, '–'), mode: 'insensitive' } }, include: { degree: { select: { shortName: true } } }, take: 2 }),
    ]);
    for (const d of depts) items.push({ id: `dept-${d.id}`, group: 'Structure', label: d.name, sub: `${d.degree ? `${d.degree.shortName} · ` : ''}${t('label.department', { lower: true })} · ${d._count.sections} ${t('label.section', { plural: true, lower: true })}`, icon: ICON.tree, href: '/structure' });
    // "CSE 7B" → section
    const m = /^([a-z]{2,6})\s*(\d{1,2})\s*([a-z])$/i.exec(q.trim());
    if (m) {
      const dept = await prisma.department.findFirst({ where: { collegeId: ctx.collegeId, code: m[1]!.toUpperCase() }, include: { degree: true } });
      if (dept) {
        const sem = Number(m[2]);
        const month = clock.month();
        const ay = month >= 6 ? clock.year() : clock.year() - 1;
        const admission = ay - Math.ceil(sem / 2) + 1;
        // The batch in that semester this year; its section of that name (sections don't change by semester).
        const sec = await prisma.section.findFirst({ where: { collegeId: ctx.collegeId, departmentId: dept.id, name: m[3]!.toUpperCase(), batch: { admissionYear: admission } }, include: { batch: true, _count: { select: { students: true } } } });
        if (sec) items.push({ id: `sec-${sec.id}`, group: 'Structure', label: `${dept.code} ${sem}${sec.name}`, sub: `${t('label.section')} · ${t('label.batch', { lower: true })} ${sec.batch.label} · ${sec._count.students} ${t('label.student', { plural: true, lower: true })}`, icon: ICON.tree, href: `/people?section=${sec.id}` });
      }
    }
    for (const b of batches) {
      const count = await prisma.user.count({ where: { collegeId: ctx.collegeId, batchId: b.id, kind: 'STUDENT' } });
      items.push({ id: `batch-${b.id}`, group: 'Structure', label: `${t('label.batch')} ${b.label}`, sub: `${b.degree.shortName} · ${count} ${t('label.student', { plural: true, lower: true })}`, icon: ICON.tree, href: '/structure' });
    }
  }

  if (canPeople) {
    const people = await prisma.user.findMany({
      where: {
        AND: [
          { collegeId: ctx.collegeId, deletedAt: null },
          userScopeWhere(ctx, 'core.people.view'),
          { OR: [{ name: { contains: q, mode: 'insensitive' } }, { rollNumber: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { employeeId: { contains: q, mode: 'insensitive' } }] },
        ],
      },
      select: { id: true, name: true, rollNumber: true, designation: true, kind: true, department: { select: { code: true, name: true } }, section: { select: { name: true } } },
      take: 5,
      orderBy: { name: 'asc' },
    });
    for (const p of people) items.push({ id: `p-${p.id}`, group: 'People', label: p.name, sub: p.kind === 'STUDENT' ? `${p.rollNumber ?? ''} · ${p.department?.code ?? ''} ${p.section?.name ?? ''}`.trim() : `${p.designation ?? 'Staff'}${p.department ? ` · ${p.department.name}` : ''}`, icon: ICON.person, href: `/people?person=${p.id}` });
    const views = await prisma.savedView.findMany({ where: { collegeId: ctx.collegeId, resource: 'people', name: { contains: q, mode: 'insensitive' }, OR: [{ userId: null }, { userId: ctx.userId }] }, take: 2 });
    for (const v of views) items.push({ id: `v-${v.id}`, group: 'People', label: v.name, sub: 'Saved view', icon: ICON.view, href: `/people?view=${v.id}` });
  }

  if (ctx.access.perms.has('core.people.create')) {
    const dept = await prisma.department.findFirst({ where: { collegeId: ctx.collegeId, code: { equals: ql.split(/\s+/).find((w) => w.length >= 2) ?? '', mode: 'insensitive' } } });
    if (dept || /add|new|create/.test(ql)) items.push({ id: 'a-add', group: 'Actions', label: dept ? `Add a ${t('label.student', { lower: true })} to ${dept.code}` : 'Add a person', sub: dept ? `Opens Add person with ${dept.code} pre-filled` : 'Opens Add person', icon: ICON.plus, href: '/people?add=1' });
    if (dept) {
      const notInvited = await prisma.user.count({ where: { collegeId: ctx.collegeId, kind: 'FACULTY', departmentId: dept.id, status: 'NOT_INVITED' } });
      if (notInvited) items.push({ id: 'a-inv', group: 'Actions', label: `Invite ${dept.code} faculty`, sub: `${notInvited} faculty not yet invited`, icon: ICON.mail, href: `/people?view=faculty&status=NOT_INVITED` });
    }
    if (/imp|upl|sheet/.test(ql)) items.push({ id: 'a-imp', group: 'Actions', label: 'Bulk upload people', sub: 'From an Excel, CSV or PDF list', icon: ICON.up, href: '/people/import' });
  }

  const w = widgetCtx(ctx);
  for (const m of registry.modules()) {
    if (!ctx.access.modules.includes(m.key) || !m.search) continue;
    try {
      items.push(...(await m.search(w, q)));
    } catch (err) {
      logger.warn({ err, module: m.key }, 'module search failed');
    }
  }
  return { items };
}
