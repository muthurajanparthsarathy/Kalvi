import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { initials } from '../services/emails.js';
import type { RequestContext } from '../middleware/context.js';
import { registry } from './modules/registry.js';
import { loadTerms } from './terminology/terms.js';
import { computeSetup } from '../college/setup.js';

export type NavModule = {
  key: string;
  name: string;
  color: string;
  icon: string;
  built: boolean;
  href: string;
  items: Array<{ label: string; href: string }>;
};

/** Everything the client shell needs after sign-in. */
export async function buildMe(ctx: RequestContext) {
  const flags = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { mustChangePassword: true } });
  const base = {
    now: clock.now().toISOString(),
    timezone: env.APP_TIMEZONE_DEFAULT,
    personaSwitcher: env.personaSwitcher,
    /** Signed in with a temporary password — the app asks for their own before anything else. */
    mustChangePassword: !!flags?.mustChangePassword,
  };

  if (!ctx.collegeId || !ctx.access) {
    return {
      ...base,
      kind: ctx.isPlatformAdmin ? ('platform' as const) : ('none' as const),
      user: {
        id: ctx.userId,
        name: ctx.user.name,
        email: ctx.user.email,
        initials: initials(ctx.user.name),
        title: ctx.user.platformTitle ?? (ctx.isPlatformAdmin ? 'Platform team' : ''),
        kind: ctx.user.kind,
      },
      college: null,
      modules: [] as NavModule[],
      moreModules: 0,
      permissions: [] as string[],
      scopes: {} as Record<string, string>,
      roles: [] as Array<{ key: string; name: string }>,
      terms: {},
      optedOut: [] as string[],
    };
  }

  const access = ctx.access;
  const [college, terms, dept] = await Promise.all([
    prisma.college.findUniqueOrThrow({
      where: { id: ctx.collegeId },
      select: { id: true, name: true, shortName: true, code: true, slug: true, type: true, brandColor: true, academicYear: true, timezone: true, stage: true, logoKey: true, setupDone: true, emailDomain: true },
    }),
    loadTerms(ctx.collegeId),
    ctx.user.departmentId ? prisma.department.findUnique({ where: { id: ctx.user.departmentId }, select: { code: true, name: true } }) : null,
  ]);

  // Opted-out participation (e.g. Not interested in Placement) keeps the module in nav, view-only (see loadAccess).
  const collegeId = ctx.collegeId;
  const optedOut = (
    await Promise.all(
      registry.modules().map(async (m) => {
        if (!access.modules.includes(m.key) || !m.hooks?.participationFor) return null;
        const p = await m.hooks.participationFor(collegeId, ctx.userId);
        return p?.optedOut ? m.key : null;
      }),
    )
  ).filter((k): k is string => !!k);

  const modules: NavModule[] = [];
  // Core's own pages live under Institution; other always-on modules (Student admin) list like modules.
  for (const m of registry.all()) {
    if (m.key === 'core' || (!m.core && !access.modules.includes(m.key))) continue;
    const isStudent = ctx.user.kind === 'STUDENT';
    const items = m.nav
      .filter((n) => access.perms.has(n.permission))
      .filter((n) => (n.audience ?? 'staff') === 'all' || (n.audience ?? 'staff') === (isStudent ? 'student' : 'staff'))
      .map((n) => ({ label: n.label, href: n.href }));
    if (!items.length) continue;
    modules.push({ key: m.key, name: m.name, color: m.color, icon: m.icon, built: m.built, href: items[0]!.href, items });
  }

  const roles = await prisma.userRole.findMany({
    where: { collegeId: ctx.collegeId, userId: ctx.userId },
    select: { role: { select: { key: true, name: true, group: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const primary = roles[0]?.role;
  const title =
    primary?.key === 'hod' && dept ? `HOD · ${dept.code}` : primary?.name ?? (ctx.user.kind === 'STUDENT' ? 'Student' : ctx.user.designation ?? '');

  const scopes: Record<string, string> = {};
  for (const [k, v] of access.perms) scopes[k] = v;

  return {
    ...base,
    kind: 'college' as const,
    user: {
      id: ctx.userId,
      name: ctx.user.name,
      email: ctx.user.email,
      initials: initials(ctx.user.name.replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, '')),
      title,
      kind: ctx.user.kind,
      departmentId: ctx.user.departmentId,
      department: dept,
    },
    college: { ...college, initials: initials(college.name) },
    modules,
    moreModules: Math.max(0, registry.modules().length - access.modules.length),
    permissions: [...access.perms.keys()],
    scopes,
    roles: roles.map((r) => ({ key: r.role.key, name: r.role.name })),
    isCollegeAdmin: access.isCollegeAdmin,
    // People access through module roles only → People shows, and Add person gives, those modules' roles.
    peopleCategories: access.peopleCategories,
    setup: access.isCollegeAdmin ? await computeSetup(ctx.collegeId).then((s) => ({ done: s.done, total: s.total })) : null,
    terms,
    optedOut,
  };
}
