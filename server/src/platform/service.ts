import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { hashPassword } from 'better-auth/crypto';
import type { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { estimateQuantity, inrShort, prorate } from '../core/billing.js';
import { registry } from '../core/modules/registry.js';
import { collectInsights, insightWindow } from '../core/modules/insights.js';
import { notify, usersWithRoles } from '../core/notifications.js';
import { expandLevel, permissionIds, COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { clock } from '../lib/clock.js';
import { dayMonth, dayMonthYear } from '../lib/dates.js';
import { errors } from '../lib/errors.js';
import { pageMeta, paginate } from '../lib/list.js';
import { sendInvite } from '../services/invites.js';
import { sendSimpleEmail } from '../services/emails.js';
import { computeSetup, moduleChecklist, moduleReadiness } from '../college/setup.js';
import { DISCOUNT_LIMIT, availability, institutionOf, type collegeSection } from './onboarding.js';
import { effectiveStages, liveModules, setupNote, stageColor, stageLabel, SUB_INCLUDE, subQuote } from './metrics.js';
import { rollTerms, termsOf } from './terms.js';
import { lastSignIns } from './signIns.js';
import { addDays, daysUntil, termEnd, today as businessToday } from '../lib/businessDate.js';

const fmtDay = (d: Date) => dayMonth(d, clock.timezone, true);
const fmtLong = (d: Date) => dayMonthYear(d, clock.timezone);

export async function loadColleges(where: Prisma.CollegeWhereInput = {}) {
  const colleges = await prisma.college.findMany({
    where,
    include: {
      subscriptions: { include: SUB_INCLUDE, orderBy: { createdAt: 'desc' }, take: 1 },
      users: {
        where: { userRoles: { some: { role: { key: COLLEGE_ADMIN } } } },
        select: { id: true, name: true, status: true, email: true },
        orderBy: { createdAt: 'asc' },
        take: 2,
      },
    },
  });
  const stages = await effectiveStages(colleges);
  return colleges.map((c) => {
    const sub = c.subscriptions[0] ?? null;
    const q = sub ? subQuote(sub) : null;
    const stage = stages.get(c.id) ?? c.stage;
    // Its terms (the one containing today, a renewed next one) and the renewal — the latest term's last day — with
    // the days to it in IST calendar days: what every page shows (platform/terms.ts).
    const terms = sub && sub.status !== 'DRAFT' ? termsOf(sub) : null;
    return { ...c, stage, sub, terms, renewal: terms?.renewal ?? null, renewIn: terms ? daysUntil(terms.renewal) : null, acv: sub && sub.status !== 'DRAFT' && sub.status !== 'EXPIRED' ? q!.total : null, mods: liveModules(sub), quote: q, admin: c.users[0] ?? null };
  });
}
type LoadedCollege = Awaited<ReturnType<typeof loadColleges>>[number];

const isOnboarding = (stage: string) => ['DRAFT', 'INVITED', 'INVITE_EXPIRED', 'SETTING_UP', 'READY'].includes(stage);

// ───────────────────────────── Overview ─────────────────────────────

/**
 * The super admin's dashboard — what is happening inside the colleges, not just the contracts:
 * how many colleges are at each stage; people signed in day by day; every module's insights across all colleges — its
 * headline numbers, activity per day, what it is used for most and its columns per college, from the module itself
 * (`platformInsights` on its manifest; a module without it shows "No data yet"); for each college its people, who was
 * active this week and the last sign-in; recent sign-ins; and the money (annual value, renewals due, trials).
 * Information only.
 */
export async function overview() {
  const now = clock.now();
  const since7 = clock.addDays(now, -7);
  const all = await loadColleges();
  const activated = all.filter((c) => c.stage !== 'DRAFT');
  const inUse = (status: string) => status === 'ACTIVE' || status === 'TRIAL';
  const nameOf = new Map(all.map((c) => [c.id, c.name]));

  // The window the charts read: the last 30 days, day by day (the dashboard shows the last 7, 14 or 30).
  const { days, dayKey } = insightWindow(now);
  const query = { now, days, dayKey, collegeName: (id: string) => nameOf.get(id) ?? '—' };

  // Sign-ins from the sign-in log, activity from "last active" (platform/signIns.ts) — session rows are deleted when
  // people sign out, so they can't say who signed in.
  const signInLog = { action: 'sign_in', collegeId: { not: null } } satisfies Prisma.AuditLogWhereInput;
  const [people, courseTotal, active, recentLog, lastByCollege, signInDays, insights] = await Promise.all([
    prisma.user.groupBy({ by: ['collegeId', 'kind'], where: { deletedAt: null, collegeId: { not: null } }, _count: { _all: true } }),
    prisma.lmsCourse.count(),
    // People active in the last 7 days.
    prisma.user.findMany({ where: { deletedAt: null, collegeId: { not: null }, lastActiveAt: { gte: since7 } }, select: { id: true, collegeId: true } }),
    // The latest sign-ins; each person once.
    prisma.auditLog.findMany({ where: signInLog, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, createdAt: true, actorId: true, actorName: true, collegeId: true } }),
    prisma.auditLog.groupBy({ by: ['collegeId'], where: signInLog, _max: { createdAt: true } }),
    prisma.auditLog.findMany({ where: { ...signInLog, createdAt: { gte: clock.addDays(now, -(days.length + 1)) } }, select: { createdAt: true, actorId: true } }),
    // Each module's own numbers (one that fails is marked failed; the others still load).
    collectInsights(query),
  ]);
  const seen = new Set<string>();
  const recentSignIns = recentLog.filter((x) => x.actorId && !seen.has(x.actorId) && seen.add(x.actorId)).slice(0, 8);
  const kinds = new Map((await prisma.user.findMany({ where: { id: { in: recentSignIns.map((x) => x.actorId!) } }, select: { id: true, kind: true } })).map((u) => [u.id, u.kind]));
  const lastSignIn = new Map(lastByCollege.map((r) => [r.collegeId, r._max.createdAt]));

  const students = new Map<string, number>();
  const staff = new Map<string, number>();
  for (const r of people) {
    if (!r.collegeId) continue;
    const into = r.kind === 'STUDENT' ? students : r.kind === 'FACULTY' || r.kind === 'STAFF' ? staff : null;
    into?.set(r.collegeId, (into.get(r.collegeId) ?? 0) + r._count._all);
  }
  const activeCount = new Map<string, number>();
  for (const a of active) if (a.collegeId) activeCount.set(a.collegeId, (activeCount.get(a.collegeId) ?? 0) + 1);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

  // Each college: its people and how active they are (the modules add their own columns).
  const colleges = all
    .map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      city: c.city,
      stage: c.stage,
      stageLabel: stageLabel(c.stage),
      students: students.get(c.id) ?? 0,
      staff: staff.get(c.id) ?? 0,
      active7: activeCount.get(c.id) ?? 0,
      lastSignIn: lastSignIn.get(c.id)?.toISOString() ?? null,
    }))
    .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));

  // Each module: activated colleges that have it on, and its insights — the ones with data first.
  const modules = insights
    .map(({ module: m, insights: ins, failed }) => ({
      key: m.key,
      name: m.name,
      shortName: m.shortName,
      icon: m.icon,
      built: m.built,
      sortOrder: m.sortOrder,
      colleges: activated.filter((c) => (c.sub?.items ?? []).some((it) => it.moduleKey === m.key && inUse(it.status))).length,
      insights: ins,
      failed,
    }))
    .sort((a, b) => Number(!!b.insights) - Number(!!a.insights) || b.colleges - a.colleges || a.sortOrder - b.sortOrder);

  // Money: annual value, renewals due in 60 days, colleges on trial.
  const renewals = activated
    .filter((c) => c.sub && c.sub.status !== 'DRAFT' && c.sub.status !== 'CANCELLED')
    .map((c) => ({ id: c.id, name: c.name, date: c.renewal!, acv: c.acv ?? 0, days: c.renewIn! }))
    .filter((r) => r.days >= 0 && r.days <= 60)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const trials = activated
    .flatMap((c) => {
      const items = (c.sub?.items ?? []).filter((i) => i.status === 'TRIAL');
      if (!items.length) return [];
      const ends = items.map((i) => i.trialEndsOn).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      return [{ id: c.id, name: c.name, modules: items.map((i) => registry.get(i.moduleKey)?.name ?? i.moduleKey), endsOn: ends?.toISOString() ?? null, ended: !!ends && ends < now }];
    })
    .sort((a, b) => (a.endsOn ?? '9999').localeCompare(b.endsOn ?? '9999'));

  // People who signed in, day by day.
  const signedIn = new Map<string, Set<string>>(days.map((k) => [k, new Set()]));
  for (const x of signInDays) if (x.actorId) signedIn.get(dayKey(x.createdAt))?.add(x.actorId);
  const daily = days.map((k) => ({ date: k, signIns: signedIn.get(k)!.size }));

  return {
    now: now.toISOString(),
    daily,
    stages: {
      total: all.length,
      live: all.filter((c) => c.stage === 'LIVE').length,
      onboarding: all.filter((c) => stageLabel(c.stage) === 'Onboarding').length,
      draft: all.filter((c) => c.stage === 'DRAFT').length,
      suspended: all.filter((c) => c.stage === 'SUSPENDED').length,
    },
    totals: { students: sum(students), staff: sum(staff), courses: courseTotal, active7: active.length },
    colleges,
    modules,
    signIns: recentSignIns.map((x) => ({ id: x.id, at: x.createdAt.toISOString(), name: x.actorName ?? '—', kind: kinds.get(x.actorId!) ?? null, collegeId: x.collegeId, college: x.collegeId ? (nameOf.get(x.collegeId) ?? '—') : '—' })),
    money: {
      acv: all.reduce((a, c) => a + (c.acv ?? 0), 0),
      renewals: renewals.map((r) => ({ ...r, date: r.date.toISOString() })),
      trials,
    },
  };
}

/** Older colleges kept "Autonomous" in the affiliation text; read it as the status (display only — nothing is rewritten). */
const legacyAutonomous = (a: string | null) => /^\s*autonomous\s*$/i.test(a ?? '');
const kindOf = (c: { draft: Prisma.JsonValue | null; affiliation: string | null }) => institutionOf(c.draft) ?? (legacyAutonomous(c.affiliation) ? 'AUTONOMOUS' : null);

const plural = (unit: string) => (unit === 'person' ? 'people' : `${unit}s`);

// ───────────────────────────── Colleges list ─────────────────────────────

export type CollegeListQuery = {
  view: 'all' | 'live' | 'onboarding' | 'renewing';
  q?: string;
  /** Comma lists — any of them matches. */
  module?: string;
  stage?: string;
  /** AUTONOMOUS | AFFILIATED | UNIVERSITY | NONE (not configured). */
  kind?: string;
  /** none = 0/8 · progress = 1–6/8 · ready = 7/8 · done = 8/8 */
  setup?: 'none' | 'progress' | 'ready' | 'done';
  /** Next 30/60/90 days, already past, or no renewal date. */
  renewal?: '30' | '60' | '90' | 'expired' | 'none';
  usersMin?: number;
  usersMax?: number;
  acvMin?: number;
  acvMax?: number;
  owner?: string;
  /** Created in this calendar year, e.g. "2026". */
  year?: string;
  sort?: string;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
};

function row(c: LoadedCollege) {
  const now = clock.now();
  const renewDays = c.renewIn;
  return {
    id: c.id,
    code: c.code,
    slug: c.slug,
    name: c.name,
    city: c.city,
    institution: kindOf(c),
    stage: c.stage,
    stageLabel: stageLabel(c.stage),
    stageColor: stageColor(c.stage),
    modules: c.mods.length ? c.mods : ((c.draft as { modules?: Array<{ key: string; on: boolean }> } | null)?.modules ?? []).filter((m) => m.on).map((m) => m.key),
    students: c.studentsLicensed,
    acv: c.acv,
    // The renewal: the last day of the latest term (a renewed next term's, once agreed).
    renewsOn: c.renewal ? c.renewal.toISOString() : null,
    renewIn: renewDays,
    renewSoon: renewDays != null && renewDays >= 0 && renewDays <= 60,
    lastActivity: c.updatedAt.toISOString(),
    createdAt: c.createdAt.toISOString(),
    setupDone: c.setupDone,
    daysInStage: clock.daysBetween(c.stageChangedAt, now),
    accountOwner: c.accountOwner,
  };
}

export async function listColleges(q: CollegeListQuery) {
  const all = await loadColleges();
  const renewing = (c: LoadedCollege) => c.stage === 'LIVE' && c.renewIn != null && c.renewIn >= 0 && c.renewIn <= 60;
  const inView = (c: LoadedCollege) => (q.view === 'live' ? c.stage === 'LIVE' : q.view === 'onboarding' ? isOnboarding(c.stage) : q.view === 'renewing' ? renewing(c) : true);
  const counts = {
    all: all.length,
    live: all.filter((c) => c.stage === 'LIVE').length,
    onboarding: all.filter((c) => isOnboarding(c.stage)).length,
    renewing: all.filter(renewing).length,
  };
  const list = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const text = q.q?.toLowerCase();
  const modules = list(q.module);
  const stages = list(q.stage);
  const kinds = list(q.kind);
  const owners = [...new Set(all.map((c) => c.accountOwner).filter((o): o is string => !!o))].sort((a, b) => a.localeCompare(b));
  const years = [...new Set(all.map((c) => String(c.createdAt.getUTCFullYear())))].sort((a, b) => b.localeCompare(a));
  let rows = all.filter(inView).map(row);
  if (text) rows = rows.filter((r) => `${r.name} ${r.code} ${r.city ?? ''} ${r.slug} ${r.slug}.kalvi.app`.toLowerCase().includes(text));
  if (modules.length) rows = rows.filter((r) => r.modules.some((m) => modules.includes(m)));
  if (stages.length) rows = rows.filter((r) => stages.includes(r.stage));
  if (kinds.length) rows = rows.filter((r) => kinds.includes(r.institution ?? 'NONE'));
  if (q.setup) {
    const inBand = { none: (n: number) => n === 0, progress: (n: number) => n >= 1 && n <= 6, ready: (n: number) => n === 7, done: (n: number) => n >= 8 }[q.setup];
    rows = rows.filter((r) => inBand(r.setupDone));
  }
  if (q.renewal) {
    const days = (r: ReturnType<typeof row>) => r.renewIn;
    rows = rows.filter((r) => {
      const d = days(r);
      if (q.renewal === 'none') return d == null;
      if (q.renewal === 'expired') return d != null && d < 0;
      return d != null && d >= 0 && d <= Number(q.renewal);
    });
  }
  if (q.usersMin != null) rows = rows.filter((r) => r.students >= q.usersMin!);
  if (q.usersMax != null) rows = rows.filter((r) => r.students <= q.usersMax!);
  if (q.acvMin != null) rows = rows.filter((r) => r.acv != null && r.acv >= q.acvMin!);
  if (q.acvMax != null) rows = rows.filter((r) => r.acv != null && r.acv <= q.acvMax!);
  if (q.owner) rows = rows.filter((r) => r.accountOwner === q.owner);
  if (q.year) rows = rows.filter((r) => r.createdAt.slice(0, 4) === q.year);

  const dir = q.dir === 'asc' ? 1 : -1;
  /** Missing values (no ACV, no renewal date) always sort last, whichever way. */
  const by = <T extends string | number>(get: (r: ReturnType<typeof row>) => T | null) => (a: ReturnType<typeof row>, b: ReturnType<typeof row>) => {
    const x = get(a);
    const y = get(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    return (typeof x === 'number' ? x - (y as number) : x.localeCompare(y as string)) * dir;
  };
  const sorters: Record<string, (a: ReturnType<typeof row>, b: ReturnType<typeof row>) => number> = {
    activity: by((r) => r.lastActivity),
    created: by((r) => r.createdAt),
    name: by((r) => r.name.toLowerCase()),
    students: by((r) => r.students || null),
    acv: by((r) => r.acv || null),
    renewal: by((r) => r.renewsOn),
    setup: by((r) => r.setupDone),
    inStage: by((r) => r.daysInStage),
  };
  rows.sort(sorters[q.sort ?? 'activity'] ?? sorters.activity!);
  const total = rows.length;
  const { skip, take } = paginate(q);
  return { items: rows.slice(skip, skip + take), counts, owners, years, ...pageMeta(q, total), withModule: modules.length ? total : null };
}

/**
 * People holding the main role of one of the college's modules — its college-wide system role (Placement Officer,
 * LMS Manager, Hall Manager, Hostel Warden), or its own system role when it has no college-wide one (Event
 * Coordinator). Custom roles made from those templates count too.
 */
async function moduleAdminCount(collegeId: string, moduleKeys: string[]) {
  const keys = moduleKeys.flatMap((k) => {
    const ts = registry.get(k)?.roleTemplates ?? [];
    const main = ts.find((t) => t.system && t.scope === 'COLLEGE') ?? ts.find((t) => t.system && t.scope && t.scope !== 'OWN');
    return main ? [main.key] : [];
  });
  if (!keys.length) return 0;
  const rows = await prisma.userRole.findMany({
    where: { collegeId, user: { deletedAt: null }, role: { OR: [{ key: { in: keys } }, { templateKey: { in: keys } }] } },
    select: { userId: true },
    distinct: ['userId'],
  });
  return rows.length;
}

export async function collegeDetail(id: string) {
  // The 8 setup steps, from the college's real data (this also refreshes the setupDone rollup), and each module's own
  // checks for the Setup tab's Modules block — side by side; the college is read after, with the stage setup may move.
  const [setup, checks] = await Promise.all([computeSetup(id).catch(() => null), moduleReadiness(id).catch(() => [])]);
  const readiness = setup ? checks : [];
  const [c] = await loadColleges({ id });
  if (!c) throw errors.notFound('College');
  const requests = (c.sub?.items ?? []).filter((i) => i.status === 'REQUESTED');
  const requester = requests.length
    ? await prisma.user.findMany({ where: { id: { in: requests.map((r) => r.requestedById).filter((x): x is string => !!x) } }, select: { id: true, name: true } })
    : [];
  const adminActive = c.admin ? c.admin.status === 'ACTIVE' : null;
  const moduleAdmins = await moduleAdminCount(id, (c.sub?.items ?? []).filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL').map((i) => i.moduleKey));
  const admins = await adminLogins(id);
  // The invoice already issued for the period running now — a price change leaves it as it is (Edit → Pricing says so).
  const today = businessToday();
  const currentInvoice = c.sub
    ? await prisma.invoice.findFirst({ where: { collegeId: id, subscriptionId: c.sub.id, kind: 'PERIOD', status: { not: 'VOID' }, periodStart: { lte: today }, periodEnd: { gte: today } }, orderBy: { issuedOn: 'desc' }, select: { number: true } })
    : null;
  return {
    ...row(c),
    workspace: `${c.slug}.kalvi.app`,
    type: c.type,
    shortName: c.shortName,
    affiliation: legacyAutonomous(c.affiliation) ? null : c.affiliation,
    state: c.state,
    emailDomain: c.emailDomain,
    setupDone: c.setupDone,
    setupNote: setupNote(c, c.mods, adminActive),
    setupSteps: (setup?.steps ?? []).map((st) => ({ n: st.n, key: st.key, title: st.title, detail: st.detail, done: st.done, progress: st.progress ?? null, left: st.left ?? null })),
    setupPhases: setup?.phases ?? [],
    setupModules: (setup?.modules ?? []).map((m) => ({
      ...moduleChecklist(m, readiness.find((r) => r.key === m.key)?.checks),
      color: registry.get(m.key)?.color ?? '#A3A6AC',
      icon: registry.get(m.key)?.icon ?? '',
    })),
    acvFull: c.acv,
    renewal: c.renewal ? fmtLong(c.renewal) : '—',
    // The College Admin (the first one) and any backup admins — where each login stands, and what can be done.
    admin: admins[0] ?? null,
    backupAdmins: admins.slice(1),
    currentInvoice: currentInvoice?.number ?? null,
    accountOwner: c.accountOwner,
    moduleItems: (c.sub?.items ?? [])
      .filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL')
      .map((i) => {
        const m = registry.get(i.moduleKey);
        return {
          key: i.moduleKey,
          name: m?.name ?? i.moduleKey,
          description: m?.description ?? '',
          built: m?.built ?? true,
          color: m?.color ?? '#A3A6AC',
          icon: m?.icon ?? '',
          price: priceLabel(i.pricingModel, i.unitPrice, m?.pricing.unitLabel),
          trial: i.status === 'TRIAL' ? (i.trialEndsOn?.toISOString() ?? null) : null,
          // Its features (the module's resources), each on — or switched off for this college (gone for everyone there).
          features: (m?.resources ?? []).map((r) => ({ key: r.key, label: r.label, hint: r.hint ?? '', on: !i.disabledFeatures.includes(r.key) })),
        };
      }),
    requests: requests.map((r) => {
      const m = registry.get(r.moduleKey);
      const p = prorate({ annualAmount: r.unitPrice * (r.pricingModel === 'FLAT' ? 1 : r.quantity), gstPct: Number(c.sub!.gstPct), from: clock.now(), renewsOn: c.terms?.current.renewsOn ?? c.sub!.renewsOn });
      return {
        id: r.id,
        key: r.moduleKey,
        name: `${m?.name ?? r.moduleKey}${r.moduleKey === 'leave' ? ' management' : ''}`,
        description: m?.description ?? '',
        built: m?.built ?? true,
        color: m?.color ?? '#A3A6AC',
        icon: m?.icon ?? '',
        price: priceLabel(r.pricingModel, r.unitPrice, m?.pricing.unitLabel),
        features: (m?.resources ?? []).map((f) => ({ key: f.key, label: f.label, hint: f.hint ?? '', on: !r.disabledFeatures.includes(f.key) })),
        by: requester.find((u) => u.id === r.requestedById)?.name ?? 'College Admin',
        calc: r.pricingModel === 'FLAT' ? 'Flat' : `₹${r.unitPrice} × ${r.quantity.toLocaleString('en-IN')} ${plural(m?.pricing.unitLabel ?? 'unit')}`,
        from: dayMonth(p.startsOn, 'UTC'),
        amount: r.proratedAmount ?? p.amount,
      };
    }),
    addable: registry.modules().filter((m) => !(c.sub?.items ?? []).some((i) => i.moduleKey === m.key && ['ACTIVE', 'TRIAL', 'REQUESTED'].includes(i.status))).map((m) => {
      const qty = estimateQuantity(m.pricing.model, c.studentsLicensed);
      const p = c.sub ? prorate({ annualAmount: m.pricing.unitPrice * qty, gstPct: Number(c.sub.gstPct), from: clock.now(), renewsOn: c.terms?.current.renewsOn ?? c.sub.renewsOn }) : null;
      return {
        key: m.key,
        name: m.name,
        description: m.description,
        built: m.built,
        color: m.color,
        icon: m.icon,
        price: priceLabel(m.pricing.model, m.pricing.unitPrice, m.pricing.unitLabel),
        prorated: p?.amount ?? null,
        model: m.pricing.model,
        unitPrice: m.pricing.unitPrice,
        quantity: m.pricing.model === 'FLAT' ? 1 : qty,
        unitLabel: m.pricing.unitLabel ?? 'unit',
        // Its features — all on when it's added; the Edit window can untick some first.
        features: (m.resources ?? []).map((r) => ({ key: r.key, label: r.label, hint: r.hint ?? '', on: true })),
      };
    }),
    canAddModules: !!c.sub && ['ACTIVE', 'TRIAL'].includes(c.sub.status),
    moduleAdmins,
    // The current term (the one containing today) and, once renewed, the next term — each with its own PO.
    subscription:
      c.sub && c.terms
        ? {
            status: c.sub.status,
            startsOn: c.terms.current.startsOn.toISOString(),
            renewsOn: c.terms.current.renewsOn.toISOString(),
            poNumber: c.terms.current.poNumber,
            termMonths: c.terms.current.months,
            next: c.terms.next ? { startsOn: c.terms.next.startsOn.toISOString(), renewsOn: c.terms.next.renewsOn.toISOString(), poNumber: c.terms.next.poNumber, termMonths: c.terms.next.months } : null,
            renewal: c.terms.renewal.toISOString(),
            renewIn: c.renewIn,
            previousAcv: c.sub.previousAcv,
          }
        : null,
    pricing:
      c.sub && c.stage !== 'DRAFT' && ['ACTIVE', 'TRIAL', 'EXPIRED'].includes(c.sub.status)
        ? {
            platformFee: c.sub.platformFee,
            discountPct: Number(c.sub.discountPct),
            gstPct: Number(c.sub.gstPct),
            discountLimit: DISCOUNT_LIMIT,
            lines: c.sub.items
              .filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL')
              .map((i) => {
                const m = registry.get(i.moduleKey);
                return { key: i.moduleKey, name: m?.name ?? i.moduleKey, model: i.pricingModel, unitPrice: i.unitPrice, quantity: i.pricingModel === 'FLAT' ? 1 : i.quantity, unitLabel: m?.pricing.unitLabel ?? 'unit', listPrice: m?.pricing.unitPrice ?? null };
              }),
          }
        : null,
  };
}

function priceLabel(model: string, unit: number, unitLabel = 'unit') {
  return model === 'FLAT' ? `₹${unit.toLocaleString('en-IN')} / year` : `₹${unit} / ${unitLabel}`;
}

export async function navCounts() {
  const all = await prisma.college.findMany({ select: { id: true, stage: true } });
  return { colleges: all.length, onboarding: all.filter((c) => isOnboarding(c.stage)).length };
}

export async function searchColleges(q: string) {
  const rows = await prisma.college.findMany({
    where: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { city: { contains: q, mode: 'insensitive' } }] },
    select: { id: true, name: true, code: true, city: true, stage: true },
    take: 8,
  });
  return rows.map((r) => ({ id: `college-${r.id}`, group: 'Go to', label: r.name, sub: `${r.code} · ${r.city ?? ''} · ${stageLabel(r.stage)}`, icon: 'M4 21V5l8-3 8 3v16M9 21v-4h6v4M2 21h20', href: r.stage === 'DRAFT' ? `/platform/onboard/${r.id}` : `/platform/colleges/${r.id}` }));
}

/**
 * Colleges report: every college matching the list's filters (no paging), each with its module lines —
 * enabled modules with their status and yearly amount, or a draft's picked modules (no amount yet).
 */
export async function collegesReport(q: CollegeListQuery) {
  const [{ items, counts }, all] = await Promise.all([listColleges({ ...q, page: 1, pageSize: 10_000 }), loadColleges()]);
  const byId = new Map(all.map((c) => [c.id, c]));
  return {
    counts,
    items: items.map((r) => {
      const live = (byId.get(r.id)?.sub?.items ?? []).filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL');
      const moduleLines = live.length
        ? live.map((i) => ({ key: i.moduleKey, name: registry.get(i.moduleKey)?.name ?? i.moduleKey, status: i.status === 'TRIAL' ? 'Trial' : 'Active', amount: i.pricingModel === 'FLAT' ? i.unitPrice : i.unitPrice * i.quantity }))
        : r.modules.map((k) => ({ key: k, name: registry.get(k)?.name ?? k, status: 'Selected', amount: null as number | null }));
      return { ...r, moduleLines };
    }),
  };
}

export async function exportCsv(q: CollegeListQuery): Promise<string> {
  const { items } = await listColleges({ ...q, page: 1, pageSize: 10_000 });
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const kind: Record<string, string> = { AUTONOMOUS: 'Autonomous', AFFILIATED: 'Affiliated', UNIVERSITY: 'University' };
  const head = ['Code', 'College', 'City', 'Workspace', 'Stage', 'Institution', 'Modules', 'Setup (of 8)', 'Licensed users', 'Annual value (INR)', 'Renewal', 'Account owner', 'Created'];
  const lines = items.map((r) =>
    [r.code, r.name, r.city, `${r.slug}.kalvi.app`, r.stageLabel, r.institution ? kind[r.institution] : '', r.modules.map((k) => registry.get(k)?.name ?? k).join(' · '), r.setupDone, r.students, r.acv ?? '', r.renewsOn ? r.renewsOn.slice(0, 10) : '', r.accountOwner ?? '', r.createdAt.slice(0, 10)]
      .map(esc)
      .join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

// ───────────────────────────── Module requests ─────────────────────────────

/** Turn a module on mid-term: role grants for it start OFF for everyone but College Admin. */
async function enableModuleForCollege(tx: Prisma.TransactionClient, collegeId: string, moduleKey: string) {
  const m = registry.must(moduleKey);
  const ids = await permissionIds();
  const permIds = m.resources.flatMap((r) => r.actions.map((a) => ids.get(`${moduleKey}.${r.key}.${a}`))).filter((x): x is string => !!x);
  const roles = await tx.role.findMany({ where: { collegeId }, select: { id: true, key: true, moduleKey: true } });
  for (const role of roles) {
    if (role.key === COLLEGE_ADMIN || role.moduleKey === moduleKey) continue;
    await tx.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: { in: permIds } } });
    await tx.roleModuleLevel.upsert({
      where: { roleId_moduleKey: { roleId: role.id, moduleKey } },
      create: { collegeId, roleId: role.id, moduleKey, level: 'NONE', custom: false },
      update: { level: 'NONE', custom: false },
    });
  }
  // College Admin always full.
  const admin = roles.find((r) => r.key === COLLEGE_ADMIN);
  if (admin) {
    const full = expandLevel(moduleKey, 'FULL');
    const rows = Object.entries(full).flatMap(([res, acts]) => acts.map((a) => ids.get(`${moduleKey}.${res}.${a}`))).filter((x): x is string => !!x);
    await tx.rolePermission.createMany({ data: rows.map((permissionId) => ({ collegeId, roleId: admin.id, permissionId })), skipDuplicates: true });
  }
  await tx.moduleSetting.upsert({
    where: { collegeId_moduleKey: { collegeId, moduleKey } },
    create: { collegeId, moduleKey, settings: m.defaultSettings as Prisma.InputJsonValue },
    update: {},
  });
}

async function collegeAdmins(collegeId: string) {
  return usersWithRoles(collegeId, [COLLEGE_ADMIN]);
}

export async function decideRequest(collegeId: string, itemId: string, decision: 'approve' | 'decline', note: string | undefined, actor: AuditActor) {
  const item = await prisma.subscriptionItem.findFirst({ where: { id: itemId, collegeId, status: 'REQUESTED' } });
  if (!item) throw errors.notFound('Module request');
  const m = registry.must(item.moduleKey);
  if (decision === 'approve' && !registry.released(item.moduleKey)) throw errors.conflict(`${m.name} is coming soon — it can’t be switched on yet`);
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionItem.update({
      where: { id: item.id },
      data: decision === 'approve' ? { status: 'ACTIVE', decidedAt: now, enabledAt: now, decisionNote: note ?? null } : { status: 'DECLINED', decidedAt: now, decisionNote: note ?? null },
    });
    if (decision === 'approve') await enableModuleForCollege(tx, collegeId, item.moduleKey);
    await audit({ ...actor, collegeId }, { action: decision === 'approve' ? 'module.enabled' : 'module.declined', entityType: 'subscription_item', entityId: item.id, summary: `${decision === 'approve' ? 'enabled' : 'declined'} ${m.name}`, before: { status: 'REQUESTED' }, after: { status: decision === 'approve' ? 'ACTIVE' : 'DECLINED', note } }, tx);
  });
  await prisma.college.update({ where: { id: collegeId }, data: { updatedAt: now } });
  await notify({
    collegeId,
    userIds: await collegeAdmins(collegeId),
    eventKey: decision === 'approve' ? 'core.module.enabled' : 'core.module.declined',
    title: decision === 'approve' ? `${m.name} is now enabled` : `${m.name} request declined`,
    body: decision === 'approve' ? 'It has joined navigation, Home and the roles matrix (off for everyone but College Admin until you grant access).' : note ?? 'Contact your Kalvi account manager for details.',
    href: decision === 'approve' ? '/roles' : undefined,
  });
  if (decision === 'approve') await registry.get(item.moduleKey)?.hooks?.onModuleEnabled?.({ collegeId, actorId: actor.actorId ?? null, source: 'platform' });
  return { ok: true };
}

export async function addModule(collegeId: string, moduleKey: string, actor: AuditActor) {
  const m = registry.must(moduleKey);
  if (m.core) throw errors.badRequest('Core is always on');
  if (!registry.released(moduleKey)) throw errors.conflict(`${m.name} is coming soon — it can’t be switched on yet`);
  const c = await prisma.college.findUnique({ where: { id: collegeId }, include: { subscriptions: { include: SUB_INCLUDE, orderBy: { createdAt: 'desc' }, take: 1 } } });
  const sub = c?.subscriptions[0];
  if (!c || !sub || !['ACTIVE', 'TRIAL'].includes(sub.status)) throw errors.conflict('This college has no active subscription');
  if (sub.items.some((i) => i.moduleKey === moduleKey && ['ACTIVE', 'TRIAL'].includes(i.status))) throw errors.conflict(`${m.name} is already enabled`);
  const qty = estimateQuantity(m.pricing.model, c.studentsLicensed);
  const now = clock.now();
  const p = prorate({ annualAmount: m.pricing.unitPrice * qty, gstPct: Number(sub.gstPct), from: now, renewsOn: termsOf(sub).current.renewsOn });
  await prisma.$transaction(async (tx) => {
    const existing = sub.items.find((i) => i.moduleKey === moduleKey);
    const data = { status: 'ACTIVE' as const, pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, quantity: qty, proratedAmount: p.amount, enabledAt: now, decidedAt: now };
    if (existing) await tx.subscriptionItem.update({ where: { id: existing.id }, data });
    else await tx.subscriptionItem.create({ data: { ...data, collegeId, subscriptionId: sub.id, moduleKey } });
    await enableModuleForCollege(tx, collegeId, moduleKey);
    await audit({ ...actor, collegeId }, { action: 'module.enabled', entityType: 'subscription_item', entityId: collegeId, summary: `enabled ${m.name} at ${c.shortName}`, after: { moduleKey, proratedAmount: p.amount } }, tx);
  });
  await notify({ collegeId, userIds: await collegeAdmins(collegeId), eventKey: 'core.module.enabled', title: `${m.name} is now enabled`, body: 'Grant access from Roles & access — it starts off for everyone but College Admin.', href: '/roles' });
  await m.hooks?.onModuleEnabled?.({ collegeId, actorId: actor.actorId ?? null, source: 'platform' });
  return { ok: true, prorated: p.amount };
}

/**
 * Take a module off a college mid-term: its subscription line is cancelled, so the module leaves the college's
 * access at once. Nothing is deleted — the college's data in that module comes back if it is added again.
 * No refund is worked out here.
 */
export async function removeModule(collegeId: string, moduleKey: string, actor: AuditActor) {
  const m = registry.must(moduleKey);
  if (m.core) throw errors.badRequest('Core is always on');
  const c = await prisma.college.findUnique({ where: { id: collegeId }, include: { subscriptions: { include: SUB_INCLUDE, orderBy: { createdAt: 'desc' }, take: 1 } } });
  const sub = c?.subscriptions[0];
  if (!c || !sub || !['ACTIVE', 'TRIAL'].includes(sub.status)) throw errors.conflict('This college has no active subscription');
  const item = sub.items.find((i) => i.moduleKey === moduleKey && ['ACTIVE', 'TRIAL'].includes(i.status));
  if (!item) throw errors.conflict(`${m.name} is not enabled`);
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionItem.update({ where: { id: item.id }, data: { status: 'CANCELLED', decidedAt: now } });
    await audit({ ...actor, collegeId }, { action: 'module.removed', entityType: 'subscription_item', entityId: collegeId, summary: `removed ${m.name} from ${c.shortName}`, before: { moduleKey, status: item.status } }, tx);
  });
  await notify({ collegeId, userIds: await collegeAdmins(collegeId), eventKey: 'core.module.removed', title: `${m.name} has been turned off`, body: 'Your Kalvi team removed it from your subscription. Its data is kept.', href: '/' });
  return { ok: true };
}

/**
 * Choose which of an enabled module's features the college gets — the same switch as at onboarding. A feature
 * switched off is gone for everyone there, College Admin too (see `disabledFeatures` in access); its data is kept.
 */
export async function setModuleFeatures(collegeId: string, moduleKey: string, disabled: string[], actor: AuditActor) {
  const m = registry.must(moduleKey);
  if (m.core) throw errors.badRequest('Core is always on');
  const c = await prisma.college.findUnique({ where: { id: collegeId }, include: { subscriptions: { include: SUB_INCLUDE, orderBy: { createdAt: 'desc' }, take: 1 } } });
  const sub = c?.subscriptions[0];
  if (!c || !sub || !['ACTIVE', 'TRIAL'].includes(sub.status)) throw errors.conflict('This college has no active subscription');
  const item = sub.items.find((i) => i.moduleKey === moduleKey && ['ACTIVE', 'TRIAL'].includes(i.status));
  if (!item) throw errors.conflict(`${m.name} is not enabled`);
  const features = m.resources ?? [];
  const odd = disabled.find((f) => !features.some((r) => r.key === f));
  if (odd) throw errors.validation(`${m.name} has no feature “${odd}”`, [{ path: 'disabled', message: 'Unknown feature' }]);
  // Kept in the module's own feature order, once each.
  const next = features.filter((r) => disabled.includes(r.key)).map((r) => r.key);
  const before = item.disabledFeatures;
  if (next.length === before.length && next.every((k) => before.includes(k))) return { ok: true, changed: false };
  const label = (k: string) => features.find((r) => r.key === k)?.label ?? k;
  const offNow = next.filter((k) => !before.includes(k)).map(label);
  const onNow = before.filter((k) => !next.includes(k)).map(label);
  const what = [offNow.length ? `switched off ${offNow.join(', ')}` : '', onNow.length ? `switched on ${onNow.join(', ')}` : ''].filter(Boolean).join('; ');
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionItem.update({ where: { id: item.id }, data: { disabledFeatures: next } });
    await audit(
      { ...actor, collegeId },
      { action: 'module.features', entityType: 'subscription_item', entityId: item.id, summary: `${m.name} at ${c.shortName}: ${what}`, before: { disabled: before.map(label) }, after: { disabled: next.map(label) } },
      tx,
    );
  });
  await prisma.college.update({ where: { id: collegeId }, data: { updatedAt: clock.now() } });
  await notify({
    collegeId,
    userIds: await collegeAdmins(collegeId),
    eventKey: 'core.module.features',
    title: `${m.name} features changed`,
    body: `Your Kalvi team ${what}.`,
    href: '/',
  });
  return { ok: true, changed: true };
}

export async function resendAdminInvite(collegeId: string, actor: AuditActor) {
  const admin = await prisma.user.findFirst({ where: { collegeId, userRoles: { some: { role: { key: COLLEGE_ADMIN } } } }, orderBy: { createdAt: 'asc' } });
  if (!admin) throw errors.notFound('College Admin');
  // An admin made with a temporary password signs in with it — there is no invite to send; reset the password instead.
  if (await prisma.account.findFirst({ where: { userId: admin.id, providerId: 'credential' }, select: { id: true } })) throw errors.conflict('This admin signs in with a password — reset the password instead');
  const r = await sendInvite(collegeId, admin.id, { ...actor, collegeId });
  await prisma.college.updateMany({ where: { id: collegeId, stage: 'INVITE_EXPIRED' }, data: { stage: 'INVITED', stageChangedAt: clock.now() } });
  return r;
}

/**
 * Renew a college's subscription for another term (same modules, prices and users), `termMonths` long, ending the
 * day before the same date that many months on, like activation.
 *  - Renewed before the current term ends: the new term is kept as the NEXT term, from the day after the current one
 *    ends — the current term stays as it is until then, and the next term is billed from its first day.
 *  - Renewed once the term has ended: the new term starts today and is the current term at once.
 * The PO from the dialog belongs to the new term only (none given = no PO). One renewal ahead at a time. The annual
 * value before renewal is kept as `previousAcv`.
 */
export async function renewSubscription(collegeId: string, input: { termMonths: 12 | 24 | 36; poNumber?: string }, actor: AuditActor) {
  const [c] = await loadColleges({ id: collegeId });
  if (!c) throw errors.notFound('College');
  if (!c.sub || c.stage === 'DRAFT' || !['ACTIVE', 'TRIAL', 'EXPIRED'].includes(c.sub.status)) throw errors.conflict('This college has no subscription to renew');
  // A renewed term that has begun is the current one now.
  await rollTerms({ id: c.sub.id });
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: c.sub.id } });
  const terms = termsOf(sub);
  if (terms.next) throw errors.conflict(`Already renewed — the next term runs ${fmtLong(terms.next.startsOn)} to ${fmtLong(terms.next.renewsOn)}`);
  const ended = terms.current.renewsOn < businessToday();
  const startsOn = ended ? businessToday() : addDays(terms.current.renewsOn, 1);
  const renewsOn = termEnd(startsOn, input.termMonths);
  const poNumber = input.poNumber?.trim() || null;
  const previousAcv = c.quote?.total ?? null;
  await prisma.$transaction(async (tx) => {
    if (ended) {
      await tx.subscription.update({ where: { id: sub.id }, data: { status: 'ACTIVE', startsOn, renewsOn, poNumber, previousAcv } });
      // Mid-term prorations belonged to the term that ended.
      await tx.subscriptionItem.updateMany({ where: { subscriptionId: sub.id, status: 'ACTIVE' }, data: { proratedAmount: null } });
    } else {
      await tx.subscription.update({ where: { id: sub.id }, data: { nextStartsOn: startsOn, nextRenewsOn: renewsOn, nextPoNumber: poNumber, previousAcv } });
    }
    await audit(
      { ...actor, collegeId },
      {
        action: 'subscription.renewed',
        entityType: 'subscription',
        entityId: sub.id,
        summary: `renewed ${c.shortName}: ${fmtLong(startsOn)} – ${fmtLong(renewsOn)}`,
        before: { startsOn: sub.startsOn, renewsOn: sub.renewsOn, status: sub.status, poNumber: sub.poNumber },
        after: { term: ended ? 'current' : 'next', startsOn, renewsOn, termMonths: input.termMonths, poNumber },
      },
      tx,
    );
  });
  await notify({ collegeId, userIds: await collegeAdmins(collegeId), eventKey: 'core.subscription.renewed', title: 'Kalvi subscription renewed', body: `Your next term runs ${fmtLong(startsOn)} to ${fmtLong(renewsOn)}.`, href: '/' });
  return { ok: true, startsOn: startsOn.toISOString(), renewsOn: renewsOn.toISOString(), next: !ended };
}

/**
 * Change a college's prices for the current term: platform fee, discount and each enabled module's unit price.
 * Takes effect on the annual value at once; GST stays as it is. Discount over the limit needs Finance, as at onboarding.
 */
export async function updatePricing(collegeId: string, input: { platformFee: number; discountPct: number; lines: Array<{ moduleKey: string; unitPrice: number }> }, actor: AuditActor) {
  const [c] = await loadColleges({ id: collegeId });
  if (!c) throw errors.notFound('College');
  const sub = c.sub;
  if (!sub || c.stage === 'DRAFT' || !['ACTIVE', 'TRIAL', 'EXPIRED'].includes(sub.status)) throw errors.conflict('This college has no subscription to price');
  if (input.discountPct > DISCOUNT_LIMIT) throw errors.badRequest(`Discount above ${DISCOUNT_LIMIT}% needs Finance approval`);
  const live = sub.items.filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL');
  const unknown = input.lines.find((l) => !live.some((i) => i.moduleKey === l.moduleKey));
  if (unknown) throw errors.badRequest(`${registry.get(unknown.moduleKey)?.name ?? unknown.moduleKey} is not enabled`);
  const before = { platformFee: sub.platformFee, discountPct: Number(sub.discountPct), lines: live.map((i) => ({ moduleKey: i.moduleKey, unitPrice: i.unitPrice })), acv: c.quote?.total ?? null };
  await prisma.$transaction(async (tx) => {
    await tx.subscription.update({ where: { id: sub.id }, data: { platformFee: input.platformFee, discountPct: input.discountPct } });
    for (const l of input.lines) {
      const item = live.find((i) => i.moduleKey === l.moduleKey)!;
      if (item.unitPrice !== l.unitPrice) await tx.subscriptionItem.update({ where: { id: item.id }, data: { unitPrice: l.unitPrice } });
    }
  });
  const [after] = await loadColleges({ id: collegeId });
  await audit({ ...actor, collegeId }, { action: 'subscription.repriced', entityType: 'subscription', entityId: sub.id, summary: `changed pricing for ${c.shortName}`, before, after: { ...input, acv: after?.quote?.total ?? null } });
  return collegeDetail(collegeId);
}

export async function remindRenewal(collegeId: string, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } } });
  const sub = c?.subscriptions[0];
  if (!c || !sub) throw errors.notFound('Subscription');
  const renewal = termsOf(sub).renewal;
  const admins = await prisma.user.findMany({ where: { collegeId, userRoles: { some: { role: { key: COLLEGE_ADMIN } } }, status: 'ACTIVE' }, select: { id: true, email: true, name: true } });
  for (const a of admins) {
    await sendSimpleEmail({
      collegeId,
      userId: a.id,
      to: a.email,
      name: a.name,
      subject: `${c.name} — renewal on ${fmtLong(renewal)}`,
      lines: [`Your Kalvi subscription renews on ${fmtLong(renewal)}.`, 'Please share the purchase order with your account manager so service continues without interruption.'],
      template: 'renewal_reminder',
    });
  }
  await audit({ ...actor, collegeId }, { action: 'renewal.reminded', entityType: 'subscription', entityId: sub.id, summary: `reminded ${c.shortName} about renewal` });
  return { ok: true, sent: admins.length };
}

// ───────────────────────────── Edit a college ─────────────────────────────

/** College details from the Colleges page. Code and workspace address change only while it is a draft. */
export async function updateCollege(id: string, input: z.infer<typeof collegeSection>, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id } });
  if (!c) throw errors.notFound('College');
  const locked = c.stage !== 'DRAFT';
  if (locked && (input.code !== c.code || input.slug !== c.slug)) throw errors.conflict('Code and workspace address are fixed once a college is activated');
  if (!locked) {
    const a = await availability(input.code, input.slug, id);
    if (a.code === false) throw errors.conflict('That college code is taken', { field: 'code' });
    if (a.slug === false) throw errors.conflict('That workspace address is taken', { field: 'slug' });
  }
  const draft = { ...((c.draft as Record<string, unknown> | null) ?? {}), institution: input.institution ?? null };
  const after = {
    name: input.name,
    shortName: input.shortName,
    code: input.code,
    slug: input.slug,
    type: input.type,
    affiliation: input.institution === 'UNIVERSITY' ? null : input.affiliation || null,
    city: input.city,
    state: input.state || null,
    studentsLicensed: input.students,
    emailDomain: input.emailDomain || null,
  };
  await prisma.college.update({ where: { id }, data: { ...after, draft: draft as Prisma.InputJsonValue } });
  await audit({ ...actor, collegeId: id }, { action: 'update', entityType: 'college', entityId: id, summary: `edited the details of ${input.name}`, before: { name: c.name, type: c.type, affiliation: c.affiliation, city: c.city }, after: { ...after, institution: draft.institution } });
  return collegeDetail(id);
}

export type CollegeEdits = {
  college?: z.infer<typeof collegeSection>;
  modules?: { on: string[]; off: string[]; features: Record<string, string[]> };
  pricing?: { platformFee: number; discountPct: number; lines: Array<{ moduleKey: string; unitPrice: number }> };
  admin?: { name?: string; email?: string; password?: string };
};

/**
 * Edit college → Save changes, in one request: details, modules turned on or off, their features, prices and the
 * admin login — every write in ONE transaction (all saved, or none), the notices and module hooks once it has committed,
 * and the college read back once at the end (each section used to be its own request that rebuilt the whole page).
 * The checks are the single-section endpoints' own: locked code/address, released modules only, discount limit,
 * prices only for modules that are on, an unused email.
 */
export async function saveCollegeEdits(id: string, edits: CollegeEdits, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id }, include: { subscriptions: { include: SUB_INCLUDE, orderBy: { createdAt: 'desc' }, take: 1 } } });
  if (!c) throw errors.notFound('College');
  const sub = c.subscriptions[0] ?? null;
  const live = (i: { status: string }) => i.status === 'ACTIVE' || i.status === 'TRIAL';
  const now = clock.now();

  // ── Checks first, so nothing is half saved ──
  if (edits.college) {
    const v = edits.college;
    if (c.stage !== 'DRAFT' && (v.code !== c.code || v.slug !== c.slug)) throw errors.conflict('Code and workspace address are fixed once a college is activated');
    if (c.stage === 'DRAFT') {
      const a = await availability(v.code, v.slug, id);
      if (a.code === false) throw errors.conflict('That college code is taken', { field: 'code' });
      if (a.slug === false) throw errors.conflict('That workspace address is taken', { field: 'slug' });
    }
  }
  const mods = edits.modules ?? { on: [], off: [], features: {} };
  const touchesModules = mods.on.length + mods.off.length + Object.keys(mods.features).length > 0 || !!edits.pricing;
  if (touchesModules && (!sub || c.stage === 'DRAFT' || !['ACTIVE', 'TRIAL', 'EXPIRED'].includes(sub.status))) throw errors.conflict('This college has no active subscription');
  const items = sub?.items ?? [];
  for (const key of mods.off) {
    const m = registry.must(key);
    if (!items.some((i) => i.moduleKey === key && live(i))) throw errors.conflict(`${m.name} is not enabled`);
  }
  for (const key of mods.on) {
    const m = registry.must(key);
    if (m.core) throw errors.badRequest('Core is always on');
    if (!registry.released(key)) throw errors.conflict(`${m.name} is coming soon — it can’t be switched on yet`);
    if (items.some((i) => i.moduleKey === key && live(i))) throw errors.conflict(`${m.name} is already enabled`);
  }
  const onAfter = new Set([...items.filter(live).map((i) => i.moduleKey).filter((k) => !mods.off.includes(k)), ...mods.on]);
  for (const [key, disabled] of Object.entries(mods.features)) {
    const m = registry.must(key);
    if (!onAfter.has(key)) throw errors.conflict(`${m.name} is not enabled`);
    const odd = disabled.find((f) => !(m.resources ?? []).some((r) => r.key === f));
    if (odd) throw errors.validation(`${m.name} has no feature “${odd}”`, [{ path: 'disabled', message: 'Unknown feature' }]);
  }
  if (edits.pricing) {
    if (edits.pricing.discountPct > DISCOUNT_LIMIT) throw errors.badRequest(`Discount above ${DISCOUNT_LIMIT}% needs Finance approval`);
    const unknown = edits.pricing.lines.find((l) => !onAfter.has(l.moduleKey));
    if (unknown) throw errors.badRequest(`${registry.get(unknown.moduleKey)?.name ?? unknown.moduleKey} is not enabled`);
  }
  const admin = edits.admin ? await prisma.user.findFirst({ where: { collegeId: id, userRoles: { some: { role: { key: COLLEGE_ADMIN } } } }, orderBy: { createdAt: 'asc' } }) : null;
  if (edits.admin) {
    if (c.stage === 'DRAFT') throw errors.conflict('Set the admin login in the draft — continue the draft to change it');
    if (!admin) throw errors.notFound('College Admin');
    if (edits.admin.email && edits.admin.email !== admin.email && (await prisma.user.findUnique({ where: { email: edits.admin.email }, select: { id: true } }))) throw errors.conflict('That email already has a Kalvi account', { field: 'email' });
  }
  const passwordHash = edits.admin?.password ? await hashPassword(edits.admin.password) : null;
  const shortName = edits.college?.shortName ?? c.shortName;

  // ── Every write, in one transaction ──
  const enabled: string[] = [];
  const changed: string[] = [];
  await prisma.$transaction(
    async (tx) => {
      if (edits.college) {
        const v = edits.college;
        const draft = { ...((c.draft as Record<string, unknown> | null) ?? {}), institution: v.institution ?? null };
        const after = { name: v.name, shortName: v.shortName, code: v.code, slug: v.slug, type: v.type, affiliation: v.institution === 'UNIVERSITY' ? null : v.affiliation || null, city: v.city, state: v.state || null, studentsLicensed: v.students, emailDomain: v.emailDomain || null };
        await tx.college.update({ where: { id }, data: { ...after, draft: draft as Prisma.InputJsonValue } });
        await audit({ ...actor, collegeId: id }, { action: 'update', entityType: 'college', entityId: id, summary: `edited the details of ${v.name}`, before: { name: c.name, type: c.type, affiliation: c.affiliation, city: c.city }, after: { ...after, institution: draft.institution } }, tx);
        changed.push('details');
      }
      for (const key of mods.off) {
        const m = registry.must(key);
        const item = items.find((i) => i.moduleKey === key && live(i))!;
        await tx.subscriptionItem.update({ where: { id: item.id }, data: { status: 'CANCELLED', decidedAt: now } });
        await audit({ ...actor, collegeId: id }, { action: 'module.removed', entityType: 'subscription_item', entityId: id, summary: `removed ${m.name} from ${shortName}`, before: { moduleKey: key, status: item.status } }, tx);
      }
      for (const key of mods.on) {
        const m = registry.must(key);
        const students = edits.college?.students ?? c.studentsLicensed;
        const qty = estimateQuantity(m.pricing.model, students);
        const p = prorate({ annualAmount: m.pricing.unitPrice * qty, gstPct: Number(sub!.gstPct), from: now, renewsOn: termsOf(sub!).current.renewsOn });
        const data = { status: 'ACTIVE' as const, pricingModel: m.pricing.model, unitPrice: m.pricing.unitPrice, quantity: qty, proratedAmount: p.amount, enabledAt: now, decidedAt: now };
        const existing = items.find((i) => i.moduleKey === key);
        if (existing) await tx.subscriptionItem.update({ where: { id: existing.id }, data });
        else await tx.subscriptionItem.create({ data: { ...data, collegeId: id, subscriptionId: sub!.id, moduleKey: key } });
        await enableModuleForCollege(tx, id, key);
        await audit({ ...actor, collegeId: id }, { action: 'module.enabled', entityType: 'subscription_item', entityId: id, summary: `enabled ${m.name} at ${shortName}`, after: { moduleKey: key, proratedAmount: p.amount } }, tx);
        enabled.push(key);
      }
      for (const [key, disabled] of Object.entries(mods.features)) {
        const m = registry.must(key);
        const features = m.resources ?? [];
        const item = await tx.subscriptionItem.findFirstOrThrow({ where: { subscriptionId: sub!.id, moduleKey: key, status: { in: ['ACTIVE', 'TRIAL'] } } });
        const next = features.filter((r) => disabled.includes(r.key)).map((r) => r.key);
        const before = item.disabledFeatures;
        if (next.length === before.length && next.every((k) => before.includes(k))) continue;
        const label = (k: string) => features.find((r) => r.key === k)?.label ?? k;
        await tx.subscriptionItem.update({ where: { id: item.id }, data: { disabledFeatures: next } });
        await audit({ ...actor, collegeId: id }, { action: 'module.features', entityType: 'subscription_item', entityId: item.id, summary: `${m.name} at ${shortName}: features changed`, before: { disabled: before.map(label) }, after: { disabled: next.map(label) } }, tx);
      }
      if (mods.on.length || mods.off.length || Object.keys(mods.features).length) changed.push('modules');
      if (edits.pricing) {
        const v = edits.pricing;
        await tx.subscription.update({ where: { id: sub!.id }, data: { platformFee: v.platformFee, discountPct: v.discountPct } });
        for (const l of v.lines) await tx.subscriptionItem.updateMany({ where: { subscriptionId: sub!.id, moduleKey: l.moduleKey, status: { in: ['ACTIVE', 'TRIAL'] } }, data: { unitPrice: l.unitPrice } });
        await audit({ ...actor, collegeId: id }, { action: 'subscription.repriced', entityType: 'subscription', entityId: sub!.id, summary: `changed pricing for ${shortName}`, before: { platformFee: sub!.platformFee, discountPct: Number(sub!.discountPct), lines: items.filter(live).map((i) => ({ moduleKey: i.moduleKey, unitPrice: i.unitPrice })) }, after: v }, tx);
        changed.push('pricing');
      }
      if (edits.admin && admin) {
        const v = edits.admin;
        await tx.user.update({ where: { id: admin.id }, data: { ...(v.name ? { name: v.name } : {}), ...(v.email ? { email: v.email } : {}), ...(passwordHash ? { status: 'ACTIVE' as const, emailVerified: true, mustChangePassword: true, activatedAt: admin.activatedAt ?? now } : {}) } });
        if (passwordHash) {
          const acc = await tx.account.findFirst({ where: { userId: admin.id, providerId: 'credential' } });
          if (acc) await tx.account.update({ where: { id: acc.id }, data: { password: passwordHash } });
          else await tx.account.create({ data: { id: randomUUID(), userId: admin.id, accountId: admin.id, providerId: 'credential', password: passwordHash } });
          await tx.session.deleteMany({ where: { userId: admin.id } });
          // An admin who can now sign in no longer waits on an invite.
          await tx.college.updateMany({ where: { id, stage: { in: ['INVITED', 'INVITE_EXPIRED'] } }, data: { stage: 'SETTING_UP', stageChangedAt: now } });
        }
        await audit({ ...actor, collegeId: id }, { action: 'update', entityType: 'user', entityId: admin.id, summary: `updated the College Admin login at ${edits.college?.name ?? c.name}${passwordHash ? ' (new temporary password)' : ''}`, after: { name: v.name, email: v.email } }, tx);
        changed.push('admin login');
      }
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  // ── Once it has committed: tell the college, and let switched-on modules set themselves up ──
  const admins = await collegeAdmins(id);
  for (const key of mods.off) await notify({ collegeId: id, userIds: admins, eventKey: 'core.module.removed', title: `${registry.must(key).name} has been turned off`, body: 'Your Kalvi team removed it from your subscription. Its data is kept.', href: '/' });
  for (const key of enabled) {
    const m = registry.must(key);
    await notify({ collegeId: id, userIds: admins, eventKey: 'core.module.enabled', title: `${m.name} is now enabled`, body: 'Grant access from Roles & access — it starts off for everyone but College Admin.', href: '/roles' });
    await m.hooks?.onModuleEnabled?.({ collegeId: id, actorId: actor.actorId ?? null, source: 'platform' });
  }
  return { saved: changed, college: await collegeDetail(id) };
}

// ───────────────────────────── College Admin logins ─────────────────────────────

/**
 * Each College Admin as the Admin login tab shows them, first one first: who, their designation, where their login
 * stands — Active (signed in at least once), Never signed in (has a password, never used it), Invited / Invite expired
 * (no password yet; an invite link waits or lapsed), Not invited, Bounced — their last sign-in (the sign-in log, as the
 * dashboard reads it), and which action fits: an invite to resend (no password) or a password to reset (has one).
 */
async function adminLogins(collegeId: string) {
  const rows = await prisma.user.findMany({
    where: { collegeId, deletedAt: null, userRoles: { some: { role: { key: COLLEGE_ADMIN } } } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, email: true, designation: true, status: true, mustChangePassword: true, accounts: { where: { providerId: 'credential' }, select: { id: true } } },
  });
  const ids = rows.map((r) => r.id);
  const [seen, invites] = await Promise.all([
    lastSignIns(ids),
    prisma.actionToken.findMany({ where: { userId: { in: ids }, usedAt: null, revokedAt: null, expiresAt: { gt: clock.now() } }, select: { userId: true } }),
  ]);
  const waiting = new Set(invites.map((t) => t.userId));
  return rows.map((u) => {
    const last = seen.get(u.id) ?? null;
    const hasPassword = u.accounts.length > 0;
    const state = last ? 'ACTIVE' : hasPassword ? 'NEVER_SIGNED_IN' : u.status === 'BOUNCED' ? 'BOUNCED' : u.status === 'INVITED' ? (waiting.has(u.id) ? 'INVITED' : 'INVITE_EXPIRED') : 'NOT_INVITED';
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      designation: u.designation,
      status: u.status,
      state: state as 'ACTIVE' | 'NEVER_SIGNED_IN' | 'INVITED' | 'INVITE_EXPIRED' | 'NOT_INVITED' | 'BOUNCED',
      lastSignIn: last?.toISOString() ?? null,
      /** Still on a temporary password — they choose their own at the next sign-in. */
      temporaryPassword: u.mustChangePassword,
      hasPassword,
      canResendInvite: !hasPassword,
    };
  });
}

/** A temporary password: easy to read out, hard to guess (no 0/O, 1/l/I). */
function temporaryPassword() {
  const pool = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const b = randomBytes(11);
  const s = Array.from(b.subarray(0, 10), (x) => pool[x % pool.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}${'@#$%'[b[10]! % 4]}`;
}

/** Set a temporary password on a login (they must choose their own at the next sign-in); signed-in devices sign out. */
async function setTemporaryPassword(tx: Prisma.TransactionClient, user: { id: string; activatedAt: Date | null }, password: string) {
  const now = clock.now();
  await tx.user.update({ where: { id: user.id }, data: { status: 'ACTIVE', emailVerified: true, mustChangePassword: true, activatedAt: user.activatedAt ?? now } });
  const hash = await hashPassword(password);
  const acc = await tx.account.findFirst({ where: { userId: user.id, providerId: 'credential' } });
  if (acc) await tx.account.update({ where: { id: acc.id }, data: { password: hash } });
  else await tx.account.create({ data: { id: randomUUID(), userId: user.id, accountId: user.id, providerId: 'credential', password: hash } });
  await tx.session.deleteMany({ where: { userId: user.id } });
}

/**
 * Admin login tab → Reset password: a new temporary password for a College Admin (the first one, or `userId`), made
 * here and shown once to whoever reset it. They choose their own at the next sign-in; other devices sign out.
 */
export async function resetAdminPassword(collegeId: string, userId: string | undefined, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { stage: true, name: true } });
  if (!c) throw errors.notFound('College');
  if (c.stage === 'DRAFT') throw errors.conflict('Set the admin login in the draft — continue the draft to change it');
  const admin = await prisma.user.findFirst({ where: { collegeId, deletedAt: null, ...(userId ? { id: userId } : {}), userRoles: { some: { role: { key: COLLEGE_ADMIN } } } }, orderBy: { createdAt: 'asc' } });
  if (!admin) throw errors.notFound('College Admin');
  const password = temporaryPassword();
  await prisma.$transaction(async (tx) => {
    await setTemporaryPassword(tx, admin, password);
    await audit({ ...actor, collegeId }, { action: 'admin.password_reset', entityType: 'user', entityId: admin.id, summary: `reset the password of ${admin.name} (College Admin) at ${c.name}` }, tx);
  });
  // An admin who can now sign in no longer waits on an invite.
  await prisma.college.updateMany({ where: { id: collegeId, stage: { in: ['INVITED', 'INVITE_EXPIRED'] } }, data: { stage: 'SETTING_UP', stageChangedAt: clock.now() } });
  return { name: admin.name, email: admin.email, password };
}

/**
 * Admin login tab → Add backup admin: another College Admin (so the college is never locked out), with a temporary
 * password made here and shown once — they choose their own at the first sign-in.
 */
export async function addBackupAdmin(collegeId: string, input: { name: string; email: string; title?: string }, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { stage: true, name: true } });
  if (!c) throw errors.notFound('College');
  if (c.stage === 'DRAFT') throw errors.conflict('Add the backup administrator in the draft');
  if (await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) throw errors.conflict('That email already has a Kalvi account', { field: 'email' });
  const role = await prisma.role.findFirst({ where: { collegeId, key: COLLEGE_ADMIN } });
  if (!role) throw errors.notFound('College Admin role');
  const password = temporaryPassword();
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { collegeId, name: input.name, email: input.email, kind: 'STAFF', designation: input.title || 'College Admin', status: 'ACTIVE', createdAt: now } });
    await tx.userRole.create({ data: { collegeId, userId: u.id, roleId: role.id } });
    await setTemporaryPassword(tx, { id: u.id, activatedAt: null }, password);
    await audit({ ...actor, collegeId }, { action: 'admin.added', entityType: 'user', entityId: u.id, summary: `added ${u.name} as a backup College Admin at ${c.name}`, after: { name: input.name, email: input.email, title: input.title ?? null } }, tx);
  });
  return { name: input.name, email: input.email, password };
}

/** The College Admin's login: name, email and a new temporary password (they choose their own at next sign-in). */
export async function setCollegeAdmin(collegeId: string, input: { name?: string; email?: string; password?: string }, actor: AuditActor) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { id: true, stage: true, name: true } });
  if (!c) throw errors.notFound('College');
  if (c.stage === 'DRAFT') throw errors.conflict('Set the admin login in the draft — continue the draft to change it');
  const admin = await prisma.user.findFirst({ where: { collegeId, userRoles: { some: { role: { key: COLLEGE_ADMIN } } } }, orderBy: { createdAt: 'asc' } });
  if (!admin) throw errors.notFound('College Admin');
  if (input.email && input.email !== admin.email) {
    const taken = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (taken) throw errors.conflict('That email already has a Kalvi account', { field: 'email' });
  }
  const now = clock.now();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: admin.id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.email ? { email: input.email } : {}),
        ...(input.password ? { status: 'ACTIVE' as const, emailVerified: true, mustChangePassword: true, activatedAt: admin.activatedAt ?? now } : {}),
      },
    });
    if (input.password) {
      const hash = await hashPassword(input.password);
      const acc = await tx.account.findFirst({ where: { userId: admin.id, providerId: 'credential' } });
      if (acc) await tx.account.update({ where: { id: acc.id }, data: { password: hash } });
      else await tx.account.create({ data: { id: randomUUID(), userId: admin.id, accountId: admin.id, providerId: 'credential', password: hash } });
      // Signed-in devices sign in again with the new password.
      await tx.session.deleteMany({ where: { userId: admin.id } });
    }
    await audit({ ...actor, collegeId }, { action: 'update', entityType: 'user', entityId: admin.id, summary: `updated the College Admin login at ${c.name}${input.password ? ' (new temporary password)' : ''}`, after: { name: input.name, email: input.email } }, tx);
  });
  // An admin who can now sign in no longer waits on an invite.
  if (input.password) await prisma.college.updateMany({ where: { id: collegeId, stage: { in: ['INVITED', 'INVITE_EXPIRED'] } }, data: { stage: 'SETTING_UP', stageChangedAt: now } });
  return collegeDetail(collegeId);
}
