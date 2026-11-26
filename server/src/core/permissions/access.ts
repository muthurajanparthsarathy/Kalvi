import { prisma } from '../../db/prisma.js';
import { registry } from '../modules/registry.js';
import type { Scope } from '../modules/types.js';
import { COLLEGE_ADMIN, SCOPE_RANK } from './engine.js';

export type Anchors = {
  departmentIds: string[];
  degreeIds: string[];
  sectionIds: string[];
};

/** One place of the academic structure set on the person (People → Permissions → Academic structure → Where). */
export type AreaGrant = { id: string; degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; manage: boolean };

export type Access = {
  /** "module.resource.action" → broadest scope granted by any role. */
  perms: Map<string, Scope>;
  /** Places of the structure set on this person — when there are any, their structure reach is only these. */
  areas: AreaGrant[];
  /** Permissions held only because of `areas` (they reach no further than those places). */
  areaOnly: Set<string>;
  roleKeys: string[];
  roleNames: string[];
  isCollegeAdmin: boolean;
  anchors: Anchors;
  /** Modules this person can use (enabled for the college AND not switched off for them). */
  modules: string[];
  /**
   * People access by role category: when every role giving this person People access belongs to a module (Hall
   * Incharge → hall …), they see and add only people holding a role in those modules. null = no category limit.
   */
  peopleCategories: string[] | null;
  /** With peopleCategories: the staff they see — active in those modules, or holding a role in those categories. */
  peopleIds: string[] | null;
  /**
   * Set only for a request from a module's People page (Hall booking → People …, `?via=hall`): that module's People
   * permissions stand in for Institution People's, and reach only `ids` — the people in the module.
   */
  peopleVia?: { module: string; ids: string[] } | null;
};

/** Modules enabled for a college by its subscription (trial or active). */
export async function enabledModules(collegeId: string): Promise<string[]> {
  const items = await prisma.subscriptionItem.findMany({
    where: { collegeId, status: { in: ['ACTIVE', 'TRIAL'] }, subscription: { status: { in: ['ACTIVE', 'TRIAL'] } } },
    select: { moduleKey: true },
  });
  const keys = new Set(items.map((i) => i.moduleKey));
  return registry.modules().filter((m) => keys.has(m.key)).map((m) => m.key);
}

/** The college's switched-off features, as "module.resource" (its active and trial subscription modules). */
export async function disabledFeatures(collegeId: string): Promise<Set<string>> {
  const items = await prisma.subscriptionItem.findMany({
    where: { collegeId, status: { in: ['ACTIVE', 'TRIAL'] }, subscription: { status: { in: ['ACTIVE', 'TRIAL'] } }, NOT: { disabledFeatures: { isEmpty: true } } },
    select: { moduleKey: true, disabledFeatures: true },
  });
  return new Set(items.flatMap((i) => i.disabledFeatures.map((f) => `${i.moduleKey}.${f}`)));
}

/** Resolve a person's effective permissions, scopes and anchors. */
export async function loadAccess(
  collegeId: string,
  user: { id: string; departmentId: string | null; degreeId: string | null; sectionId: string | null },
): Promise<Access> {
  const [enabled, userRoles, moduleAccess, advised, headed, overrides, areaRows] = await Promise.all([
    enabledModules(collegeId),
    prisma.userRole.findMany({
      where: { collegeId, userId: user.id },
      include: {
        role: {
          select: {
            key: true,
            name: true,
            scope: true,
            moduleKey: true,
            categories: true,
            permissions: { select: { permission: { select: { key: true, moduleKey: true } } } },
          },
        },
      },
    }),
    prisma.moduleAccess.findMany({ where: { collegeId, userId: user.id }, select: { moduleKey: true, enabled: true } }),
    prisma.section.findMany({ where: { collegeId, advisorId: user.id }, select: { id: true } }),
    prisma.department.findMany({ where: { collegeId, hodId: user.id }, select: { id: true, degreeId: true } }),
    prisma.userPermission.findMany({ where: { collegeId, userId: user.id }, select: { permissionKey: true, effect: true } }),
    prisma.areaAccess.findMany({ where: { collegeId, userId: user.id }, select: { id: true, degreeId: true, departmentId: true, batchId: true, sectionId: true, access: true } }),
  ]);

  const switchedOff = new Set(moduleAccess.filter((m) => !m.enabled).map((m) => m.moduleKey));
  const modules = enabled.filter((k) => !switchedOff.has(k));
  // Always-on modules (core, Student admin) are usable without a subscription — unless switched off for this person
  // (added with a role that has none of it). College Admin always has them.
  const usable = new Set([...registry.all().filter((m) => m.core && !switchedOff.has(m.key)).map((m) => m.key), ...modules]);

  const perms = new Map<string, Scope>();
  const grant = (key: string, scope: Scope) => {
    const cur = perms.get(key);
    if (!cur || SCOPE_RANK[scope] > SCOPE_RANK[cur]) perms.set(key, scope);
  };

  const isCollegeAdmin = userRoles.some((ur) => ur.role.key === COLLEGE_ADMIN);
  if (isCollegeAdmin) {
    // College Admin always has full access to core + every enabled module.
    for (const k of registry.permissionKeys(enabled)) grant(k, 'COLLEGE');
  }
  for (const ur of userRoles) {
    if (ur.role.moduleKey && !enabled.includes(ur.role.moduleKey)) continue; // role waiting for a module
    for (const rp of ur.role.permissions) {
      if (!usable.has(rp.permission.moduleKey)) continue;
      grant(rp.permission.key, ur.role.scope as Scope);
    }
  }

  // Per-person changes on top of the roles. Extra actions use the person's widest role scope.
  const roleScope = userRoles.reduce<Scope>((best, ur) => (SCOPE_RANK[ur.role.scope as Scope] > SCOPE_RANK[best] ? (ur.role.scope as Scope) : best), 'OWN');
  for (const o of overrides) {
    const moduleKey = o.permissionKey.split('.')[0]!;
    if (o.effect === 'GRANT' && usable.has(moduleKey)) grant(o.permissionKey, roleScope);
  }
  if (!isCollegeAdmin) for (const o of overrides) if (o.effect === 'REVOKE') perms.delete(o.permissionKey);

  // Opted out of a module (e.g. Not interested in Placement) → only the module's `keep` permissions survive
  // (Placement: view drives). Interested / not yet decided → the role + per-person permissions above apply as set.
  if (!isCollegeAdmin) {
    for (const m of registry.modules()) {
      if (!modules.includes(m.key) || !m.hooks?.participationFor) continue;
      const p = await m.hooks.participationFor(collegeId, user.id);
      if (!p?.optedOut) continue;
      const keep = new Set(p.keep ?? []);
      for (const k of [...perms.keys()]) if (k.startsWith(`${m.key}.`) && !keep.has(k)) perms.delete(k);
    }
  }

  // Module-given access from the module's own data (on a hall's team, …) — for nav and the module's own guards.
  for (const m of registry.modules()) {
    if (!modules.includes(m.key) || !m.hooks?.extraPermissions) continue;
    try {
      for (const k of await m.hooks.extraPermissions(collegeId, user.id, perms)) if (!perms.has(k)) perms.set(k, 'OWN');
    } catch {
      /* a module never breaks sign-in */
    }
  }

  // Features the college's plan switches off (Platform → onboarding / plans): gone for everyone there, College Admin too.
  const off = await disabledFeatures(collegeId);
  if (off.size) for (const k of [...perms.keys()]) if (off.has(k.split('.').slice(0, 2).join('.'))) perms.delete(k);

  // Places set on the person (View only / Edit each): Academic structure + Semesters open for them, reaching only there.
  const areas: AreaGrant[] = areaRows.map((a) => ({ id: a.id, degreeId: a.degreeId, departmentId: a.departmentId, batchId: a.batchId, sectionId: a.sectionId, manage: a.access !== 'VIEW' }));
  const areaOnly = new Set<string>();
  if (areas.length) {
    const keys = ['core.structure.view', ...(areas.some((a) => a.manage) ? ['core.structure.create', 'core.structure.edit', 'core.structure.delete'] : [])];
    for (const k of keys) {
      if (perms.has(k)) continue;
      perms.set(k, 'OWN');
      areaOnly.add(k);
    }
  }

  // People access that comes only from roles with categories (no override, no role without one) is limited to the
  // people of those categories — every category of every such role — plus students. A role in Institution reaches everyone.
  let peopleCategories: string[] | null = null;
  if (!isCollegeAdmin) {
    const isPeople = (k: string) => k.startsWith('core.people.');
    const sources = userRoles.filter((ur) => !(ur.role.moduleKey && !enabled.includes(ur.role.moduleKey)) && ur.role.permissions.some((rp) => isPeople(rp.permission.key)));
    const viaOverride = overrides.some((o) => o.effect === 'GRANT' && isPeople(o.permissionKey));
    const catsOf = (r: { moduleKey: string | null; categories: string[] }) => [...(r.moduleKey ? [r.moduleKey] : []), ...r.categories];
    // Roles in a whole-college category reach everyone (in their scope); a module's category only its people.
    const institution = sources.some((ur) => catsOf(ur.role).some((c) => c === 'core' || !registry.get(c)));
    if (!viaOverride && !institution && sources.length && sources.every((ur) => catsOf(ur.role).length)) {
      // Their roles' categories, plus the modules they work in (switched on for them, with permissions there).
      const worksIn = modules.filter((k) => [...perms.keys()].some((p) => p.startsWith(`${k}.`)));
      peopleCategories = [...new Set([...sources.flatMap((ur) => catsOf(ur.role)), ...worksIn])];
    }
  }

  const departmentIds = new Set<string>();
  const degreeIds = new Set<string>();
  const sectionIds = new Set<string>();
  if (user.departmentId) departmentIds.add(user.departmentId);
  if (user.degreeId) degreeIds.add(user.degreeId);
  if (user.sectionId) sectionIds.add(user.sectionId);
  for (const d of headed) {
    departmentIds.add(d.id);
    if (d.degreeId) degreeIds.add(d.degreeId);
  }
  for (const s of advised) sectionIds.add(s.id);
  for (const ur of userRoles) {
    if (ur.departmentId) departmentIds.add(ur.departmentId);
    if (ur.degreeId) degreeIds.add(ur.degreeId);
    for (const s of ur.sectionIds) sectionIds.add(s);
  }

  return {
    perms,
    areas,
    areaOnly,
    roleKeys: userRoles.map((r) => r.role.key),
    roleNames: userRoles.map((r) => r.role.name),
    isCollegeAdmin,
    anchors: { departmentIds: [...departmentIds], degreeIds: [...degreeIds], sectionIds: [...sectionIds] },
    modules,
    peopleCategories,
    peopleIds: peopleCategories ? await staffIn(collegeId, peopleCategories) : null,
  };
}

/**
 * Who in a college is active in each module, and who holds a role in each category — worked out for everyone at once
 * (a handful of queries) and kept for a short while (cleared after any save, like the access cache).
 *
 * Active in a module: it's on for the college and for the person, and either their roles (with what was given or taken
 * away from them) give them something there, or they hold a role in that module's category (Hall support staff).
 * College Admins are active everywhere.
 */
type Reach = { active: Map<string, Set<string>>; inCategory: Map<string, Set<string>> };
const reachCache = new Map<string, { at: number; v: Reach }>();
async function reachOf(collegeId: string): Promise<Reach> {
  const hit = reachCache.get(collegeId);
  if (hit && Date.now() - hit.at < ACCESS_TTL) return hit.v;
  const enabled = await enabledModules(collegeId);
  const [users, rolePerms, overrides, off] = await Promise.all([
    prisma.user.findMany({
      where: { collegeId, deletedAt: null, kind: { not: 'STUDENT' } },
      select: { id: true, userRoles: { select: { roleId: true, role: { select: { key: true, moduleKey: true, categories: true } } } } },
    }),
    prisma.rolePermission.findMany({ where: { collegeId }, select: { roleId: true, permission: { select: { key: true } } } }),
    prisma.userPermission.findMany({ where: { collegeId }, select: { userId: true, permissionKey: true, effect: true } }),
    prisma.moduleAccess.findMany({ where: { collegeId, enabled: false }, select: { userId: true, moduleKey: true } }),
  ]);
  const permsOfRole = new Map<string, string[]>();
  for (const rp of rolePerms) permsOfRole.set(rp.roleId, [...(permsOfRole.get(rp.roleId) ?? []), rp.permission.key]);
  const active = new Map<string, Set<string>>(enabled.map((k) => [k, new Set<string>()]));
  const inCategory = new Map<string, Set<string>>();
  for (const u of users) {
    const cats = new Set(u.userRoles.flatMap((ur) => [...(ur.role.moduleKey ? [ur.role.moduleKey] : []), ...ur.role.categories]));
    for (const c of cats) inCategory.set(c, (inCategory.get(c) ?? new Set()).add(u.id));
    const admin = u.userRoles.some((ur) => ur.role.key === COLLEGE_ADMIN);
    const perms = new Set<string>();
    for (const ur of u.userRoles) {
      if (ur.role.moduleKey && !enabled.includes(ur.role.moduleKey)) continue; // waiting for its module
      for (const k of permsOfRole.get(ur.roleId) ?? []) perms.add(k);
    }
    for (const o of overrides) if (o.userId === u.id && o.effect === 'GRANT') perms.add(o.permissionKey);
    if (!admin) for (const o of overrides) if (o.userId === u.id && o.effect === 'REVOKE') perms.delete(o.permissionKey);
    const switchedOff = new Set(off.filter((x) => x.userId === u.id).map((x) => x.moduleKey));
    for (const m of enabled) {
      if (switchedOff.has(m)) continue;
      if (admin || cats.has(m) || [...perms].some((k) => k.startsWith(`${m}.`))) active.get(m)!.add(u.id);
    }
  }
  const v = { active, inCategory };
  reachCache.set(collegeId, { at: Date.now(), v });
  return v;
}

/**
 * Everyone in a module (its People page): the staff active in it (as above) and its students — in Placement the
 * students of the active season, elsewhere students whose roles give them something there or who were given access
 * there themselves (added on the module's People page). Someone the module is switched off for is left out.
 */
export async function moduleMemberIds(collegeId: string, moduleKey: string): Promise<string[]> {
  const off = new Set((await prisma.moduleAccess.findMany({ where: { collegeId, moduleKey, enabled: false }, select: { userId: true } })).map((x) => x.userId));
  // Switched off (taken off the module) leaves the list at once, whatever the reach cache still holds.
  const ids = new Set([...((await reachOf(collegeId)).active.get(moduleKey) ?? [])].filter((id) => !off.has(id)));
  if (moduleKey === 'placement') {
    const season = await prisma.placementSeason.findFirst({ where: { collegeId, status: 'ACTIVE' }, select: { id: true } });
    const rows = season ? await prisma.placementParticipation.findMany({ where: { collegeId, seasonId: season.id, user: { deletedAt: null } }, select: { userId: true } }) : [];
    for (const r of rows) if (!off.has(r.userId)) ids.add(r.userId);
  } else {
    const roleIds = [...new Set((await prisma.rolePermission.findMany({ where: { collegeId, permission: { key: { startsWith: `${moduleKey}.` } } }, select: { roleId: true } })).map((r) => r.roleId))];
    const students = roleIds.length
      ? await prisma.user.findMany({ where: { collegeId, deletedAt: null, kind: 'STUDENT', userRoles: { some: { roleId: { in: roleIds } } } }, select: { id: true } })
      : [];
    for (const u of students) if (!off.has(u.id)) ids.add(u.id);
    const given = await prisma.userPermission.findMany({ where: { collegeId, effect: 'GRANT', permissionKey: { startsWith: `${moduleKey}.` }, user: { kind: 'STUDENT', deletedAt: null } }, select: { userId: true } });
    for (const g of given) if (!off.has(g.userId)) ids.add(g.userId);
  }
  return [...ids];
}

/** The staff someone limited to these categories sees: active in the module ones, holding a role in the others. */
async function staffIn(collegeId: string, categories: string[]): Promise<string[]> {
  const r = await reachOf(collegeId);
  const ids = new Set<string>();
  for (const c of categories) for (const id of (r.active.get(c) ?? r.inCategory.get(c) ?? new Set<string>())) ids.add(id);
  return [...ids];
}

/**
 * Access worked out once and reused for a short while — every request needs it, and each look-up is several database
 * round trips. Any save (POST / PUT / PATCH / DELETE) clears it, so a change shows on the next request.
 */
const ACCESS_TTL = 30_000;
const accessCache = new Map<string, { at: number; v: Access }>();
export async function cachedAccess(collegeId: string, user: { id: string; departmentId: string | null; degreeId: string | null; sectionId: string | null }): Promise<Access> {
  const key = `${collegeId}:${user.id}:${user.departmentId ?? ''}:${user.degreeId ?? ''}:${user.sectionId ?? ''}`;
  const hit = accessCache.get(key);
  if (hit && Date.now() - hit.at < ACCESS_TTL) return hit.v;
  const v = await loadAccess(collegeId, user);
  accessCache.set(key, { at: Date.now(), v });
  return v;
}
const clearHooks: Array<() => void> = [];
/** Forget every cached access (and the signed-in users cached with it) — after any change. */
export function clearAccessCache() {
  accessCache.clear();
  reachCache.clear();
  for (const fn of clearHooks) fn();
}
export const onAccessCacheClear = (fn: () => void) => void clearHooks.push(fn);

export function can(access: Access, permKey: string): boolean {
  return access.perms.has(permKey);
}
