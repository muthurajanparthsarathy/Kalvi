/**
 * A module's People page → Add → Existing person: someone already in the college gets this module too — it's switched
 * on for them and they're given the module's permissions ticked (Hall booking for a person who only had Placement …),
 * without touching anything else they have. The same panel changes a member's permissions in the module (row menu →
 * Module access). Placement students join the active season instead (their access comes with taking part).
 *
 * Who may: the module's People → Create (to add someone new to it) or → Edit (someone already in it), within that
 * permission's reach — and only permissions they hold themselves can be given.
 */
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { audit } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import { tellModuleChange } from '../core/notifications.js';
import { clearAccessCache, moduleMemberIds } from '../core/permissions/access.js';
import { userScopeWhere } from '../core/permissions/scope.js';
import { errors } from '../lib/errors.js';
import type { RequestContext } from '../middleware/context.js';
import { categoriesOf, categoryNames } from './fields.js';
import { MODULE_PEOPLE } from './people.js';
import { createRole, roleCreate } from './roles.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };

function resourceOf(ctx: Ctx, moduleKey: string) {
  const resource = MODULE_PEOPLE[moduleKey];
  if (!resource) throw errors.notFound('Page');
  if (!ctx.access.modules.includes(moduleKey) || ctx.user.kind === 'STUDENT') throw errors.forbidden('You can’t add people to this module');
  return resource;
}
const actorOf = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const });

export const candidatesQuery = z.object({ group: z.enum(['students', 'staff']).default('staff') });

type RoleOption = { id: string; name: string; keys: string[]; forStudents: boolean; isNew?: boolean };
/**
 * The roles to pick from for the module: its category's (each with what it gives here) — plus the role names in that
 * category (Dynamic fields → Role names) that aren't roles yet, as "name:<name>" (made when given, with no permissions
 * of their own) — and every other role (Show all roles). College Admin isn't given here.
 */
async function rolesFor(collegeId: string, moduleKey: string) {
  const [every, names, cats] = await Promise.all([
    prisma.role.findMany({
      where: { collegeId },
      select: { id: true, name: true, group: true, isLocked: true, moduleKey: true, categories: true, personKind: true, permissions: { where: { permission: { moduleKey } }, select: { permission: { select: { key: true } } } } },
      orderBy: { name: 'asc' },
    }),
    prisma.fieldOption.findMany({ where: { collegeId, kind: 'role_name', archivedAt: null, categories: { has: moduleKey } }, select: { label: true }, orderBy: { label: 'asc' } }),
    categoryNames(collegeId),
  ]);
  const all = every.filter((r) => !r.isLocked);
  const inCategory = (r: { moduleKey: string | null; categories: string[] }) => categoriesOf(r).includes(moduleKey);
  const opt = (r: (typeof all)[number]): RoleOption => ({ id: r.id, name: r.name, keys: r.permissions.map((p) => p.permission.key), forStudents: r.personKind === 'STUDENT' || r.group === 'Students' });
  // A name is "not made yet" only when no role has it (College Admin's included).
  const taken = new Set(every.map((r) => r.name.trim().toLowerCase()));
  return {
    /** The college's category for this module (Dynamic fields → Role categories), else the module's name. */
    categoryName: cats.get(moduleKey) ?? registry.must(moduleKey).name,
    roles: [
      ...all.filter(inCategory).map(opt),
      ...names.filter((n) => !taken.has(n.label.trim().toLowerCase())).map((n): RoleOption => ({ id: `name:${n.label}`, name: n.label, keys: [], forStudents: false, isNew: true })),
    ],
    otherRoles: all.filter((r) => !inCategory(r)).map(opt),
  };
}

/**
 * Everyone in the institution of one kind (students or staff) within your reach who isn't in the module yet — the page
 * searches and filters them (role, category, degree, department, ID). Those already in it are left out (their access is
 * changed from their row). Counts of both kinds are for the tabs.
 */
export async function moduleCandidates(ctx: Ctx, moduleKey: string, q: z.infer<typeof candidatesQuery>) {
  const resource = resourceOf(ctx, moduleKey);
  const perm = `${resource}.create`;
  if (!ctx.access.perms.has(perm)) throw errors.forbidden('You can’t add people to this module');
  const members = new Set(await moduleMemberIds(ctx.collegeId, moduleKey));
  const base = { AND: [{ collegeId: ctx.collegeId, deletedAt: null, status: { not: 'DISABLED' as const }, id: { notIn: [...members] } }, userScopeWhere(ctx, perm)] };
  const [rows, students, staff, names, roles] = await Promise.all([
    prisma.user.findMany({
      where: { AND: [...base.AND, { kind: q.group === 'students' ? ('STUDENT' as const) : { in: ['FACULTY' as const, 'STAFF' as const] } }] },
      select: {
        id: true,
        name: true,
        email: true,
        kind: true,
        employeeId: true,
        rollNumber: true,
        designation: true,
        employment: true,
        degree: { select: { id: true, shortName: true } },
        department: { select: { id: true, code: true, name: true } },
        batch: { select: { label: true } },
        userRoles: { select: { role: { select: { key: true, name: true, moduleKey: true, categories: true } } } },
      },
      orderBy: { name: 'asc' },
      take: 3000,
    }),
    prisma.user.count({ where: { AND: [...base.AND, { kind: 'STUDENT' }] } }),
    prisma.user.count({ where: { AND: [...base.AND, { kind: { in: ['FACULTY', 'STAFF'] } }] } }),
    categoryNames(ctx.collegeId),
    rolesFor(ctx.collegeId, moduleKey),
  ]);
  return {
    /** The module's category and its roles (and every other role) — picked first, then a person is clicked. */
    ...roles,
    items: rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      kind: u.kind,
      code: u.kind === 'STUDENT' ? u.rollNumber : u.employeeId,
      designation: u.designation,
      employment: u.employment,
      degree: u.degree,
      department: u.department,
      batch: u.batch?.label ?? null,
      roles: u.userRoles.map((r) => ({ key: r.role.key, name: r.role.name })),
      categories: [...new Set(u.userRoles.flatMap((r) => categoriesOf(r.role)))],
      member: members.has(u.id),
    })),
    counts: { students, staff },
    /** Role category names (Dynamic fields) for the Category filter. */
    categories: [...names.entries()].map(([key, name]) => ({ key, name })),
  };
}

/** One person's permissions in the module: what their roles give, what's been added or taken away, what they have. */
export async function moduleAccessOf(ctx: Ctx, moduleKey: string, userId: string) {
  const resource = resourceOf(ctx, moduleKey);
  const member = (await moduleMemberIds(ctx.collegeId, moduleKey)).includes(userId);
  const need = `${resource}.${member ? 'edit' : 'create'}`;
  if (!ctx.access.perms.has(need)) throw errors.forbidden(member ? 'You can’t change people’s access here' : 'You can’t add people to this module');
  const u = await prisma.user.findFirst({
    where: { AND: [{ id: userId, collegeId: ctx.collegeId, deletedAt: null }, userScopeWhere(ctx, need)] },
    select: {
      id: true,
      name: true,
      kind: true,
      userRoles: { select: { role: { select: { id: true, name: true, moduleKey: true, categories: true, permissions: { where: { permission: { moduleKey } }, select: { permission: { select: { key: true } } } } } } } },
      permissionOverrides: { where: { permissionKey: { startsWith: `${moduleKey}.` } }, select: { permissionKey: true, effect: true } },
      moduleAccess: { where: { moduleKey }, select: { enabled: true } },
    },
  });
  if (!u) throw errors.notFound('Person');
  if (u.kind === 'STUDENT' && moduleKey === 'placement') throw errors.badRequest('Students take part through the placement season — add them from the Students tab');
  const m = registry.must(moduleKey);
  const fromRole = new Set(u.userRoles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)));
  const grant = u.permissionOverrides.filter((o) => o.effect === 'GRANT').map((o) => o.permissionKey);
  const revoke = new Set(u.permissionOverrides.filter((o) => o.effect === 'REVOKE').map((o) => o.permissionKey));
  const on = u.moduleAccess[0]?.enabled ?? true;
  const has = on ? [...new Set([...[...fromRole].filter((k) => !revoke.has(k)), ...grant])] : [];
  const keys = m.resources.flatMap((r) => r.actions.map((a) => `${moduleKey}.${r.key}.${a}`));
  const { categoryName, roles, otherRoles } = await rolesFor(ctx.collegeId, moduleKey);
  const inCategory = (r: { moduleKey: string | null; categories: string[] }) => categoriesOf(r).includes(moduleKey);
  return {
    person: { id: u.id, name: u.name, kind: u.kind, roles: u.userRoles.map((r) => r.role.name) },
    member,
    moduleName: m.name,
    categoryName,
    /** The category's roles to pick from (what each gives in the module; names not made yet too), and which they hold. */
    roles,
    /** Every other role (Show all roles) — given on top of what they hold; they keep their other roles. */
    otherRoles,
    heldRoleIds: u.userRoles.filter((r) => inCategory(r.role)).map((r) => r.role.id),
    /** Every role they hold (other roles they have show as picked). */
    allHeldRoleIds: u.userRoles.map((r) => r.role.id),
    /** What their roles outside this category give in the module (those stay). */
    otherRoleKeys: [...new Set(u.userRoles.filter((r) => !inCategory(r.role)).flatMap((r) => r.role.permissions.map((p) => p.permission.key)))],
    // `parent`: a page inside another one (LMS: a course's own pages under Courses) — the dialog indents it there too.
    resources: m.resources.map((r) => ({ key: `${moduleKey}.${r.key}`, label: r.label, hint: r.hint ?? null, actions: r.actions, parent: r.parent ? `${moduleKey}.${r.parent}` : null })),
    fromRole: [...fromRole],
    has,
    /** What the person changing it may give (they hold it themselves); what the person already has can stay ticked. */
    mayGive: keys.filter((k) => ctx.access.perms.has(k)),
  };
}

export const moduleAccessInput = z.object({
  keys: z.array(z.string().max(80)).max(300),
  /**
   * Their roles: the module's category ones replace those they hold there (left out: roles unchanged); other roles are
   * given on top. "name:<role name>" = a role name not made yet — it's made now (in the category, no permissions).
   */
  roleIds: z.array(z.string().min(1).max(100)).max(20).optional(),
});

/**
 * Save: their roles in the module's category (when given), the module on for them (off when nothing's ticked), and the
 * permissions ticked — what differs from their roles is kept as per-person changes.
 */
export async function setModuleAccess(ctx: Ctx, moduleKey: string, userId: string, input: z.infer<typeof moduleAccessInput>) {
  const now = await moduleAccessOf(ctx, moduleKey, userId);
  const valid = new Set(now.resources.flatMap((r) => r.actions.map((a) => `${r.key}.${a}`)));
  const bad = input.keys.find((k) => !valid.has(k));
  if (bad) throw errors.validation('Unknown permission', [{ path: 'keys', message: `${bad} isn’t a ${now.moduleName} permission` }]);
  const pickable = [...now.roles, ...now.otherRoles];
  // A role name made into a role a moment ago (several people added together) is that role now.
  const named = (id: string) => (id.startsWith('name:') ? (pickable.find((r) => !r.isNew && r.name.trim().toLowerCase() === id.slice(5).trim().toLowerCase())?.id ?? id) : id);
  const roleIds = input.roleIds ? [...new Set(input.roleIds.map(named))] : now.heldRoleIds;
  const unknown = roleIds.find((id) => !pickable.some((r) => r.id === id));
  if (unknown) throw errors.validation('Pick roles from the list', [{ path: 'roleIds', message: 'Not a role in this college' }]);
  // What their roles give here once saved: the roles picked, plus the ones they keep.
  const fromRole = new Set([...now.otherRoleKeys, ...pickable.filter((r) => roleIds.includes(r.id)).flatMap((r) => r.keys)]);
  const want = new Set(input.keys);
  const had = new Set(now.has);
  const mayGive = new Set(now.mayGive);
  const beyond = [...want].find((k) => !had.has(k) && !mayGive.has(k) && !fromRole.has(k));
  if (beyond) throw errors.forbidden(`You can give only what you have yourself — ${beyond} isn’t yours`);
  const grant = [...want].filter((k) => !fromRole.has(k));
  const revoke = [...fromRole].filter((k) => !want.has(k));
  const on = want.size > 0;
  // Role names not made yet: made now, in the module's category (what's ticked is theirs, person by person).
  const made = new Map<string, string>();
  for (const id of roleIds.filter((x) => x.startsWith('name:'))) {
    const name = id.slice(5);
    const existing = await prisma.role.findFirst({ where: { collegeId: ctx.collegeId, name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
    made.set(id, existing?.id ?? (await createRole(ctx.collegeId, roleCreate.parse({ name, categories: [moduleKey], forStudents: now.person.kind === 'STUDENT' }), actorOf(ctx))).id);
  }
  const ids = roleIds.map((id) => made.get(id) ?? id);
  const dropRoles = now.heldRoleIds.filter((id) => !ids.includes(id));
  const addRoles = ids.filter((id) => !now.allHeldRoleIds.includes(id));
  const person = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { departmentId: true } });
  await prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId, roleId: { in: dropRoles } } }),
    prisma.userRole.createMany({ data: addRoles.map((roleId) => ({ collegeId: ctx.collegeId, userId, roleId, departmentId: person.departmentId })), skipDuplicates: true }),
    prisma.userPermission.deleteMany({ where: { userId, permissionKey: { startsWith: `${moduleKey}.` } } }),
    prisma.userPermission.createMany({
      data: [...grant.map((k) => ({ collegeId: ctx.collegeId, userId, permissionKey: k, effect: 'GRANT' })), ...revoke.map((k) => ({ collegeId: ctx.collegeId, userId, permissionKey: k, effect: 'REVOKE' }))],
    }),
    prisma.moduleAccess.upsert({
      where: { userId_moduleKey: { userId, moduleKey } },
      create: { collegeId: ctx.collegeId, userId, moduleKey, enabled: on, source: 'manual' },
      update: { enabled: on, source: 'manual' },
    }),
  ]);
  await audit(actorOf(ctx), {
    action: 'module_access.set',
    entityType: 'user',
    entityId: userId,
    summary: on ? `gave ${now.person.name} ${want.size} ${now.moduleName} permission${want.size === 1 ? '' : 's'}` : `took ${now.moduleName} away from ${now.person.name}`,
    before: { has: now.has },
    after: { has: [...want], grant, revoke, roles: pickable.filter((r) => roleIds.includes(r.id)).map((r) => r.name) },
  });
  return { ok: true, has: [...want], on };
}

/** Placement → Students → Existing: the student joins the active season (Placement on for them; invited to take part). */
export async function joinSeason(ctx: Ctx, moduleKey: string, userId: string) {
  const resource = resourceOf(ctx, moduleKey);
  if (moduleKey !== 'placement') throw errors.badRequest('Only Placement adds students');
  const perm = `${resource}.create`;
  if (!ctx.access.perms.has(perm)) throw errors.forbidden('You can’t add people to this module');
  const u = await prisma.user.findFirst({ where: { AND: [{ id: userId, collegeId: ctx.collegeId, deletedAt: null, kind: 'STUDENT' }, userScopeWhere(ctx, perm)] }, select: { id: true, name: true } });
  if (!u) throw errors.notFound('Student');
  const { activeSeason, ensureParticipation } = await import('../modules/placement/engine.js');
  const season = await activeSeason(ctx.collegeId);
  if (!season) throw errors.badRequest('There’s no placement season running');
  const was = await prisma.moduleAccess.findUnique({ where: { userId_moduleKey: { userId, moduleKey } }, select: { enabled: true } });
  await prisma.moduleAccess.upsert({
    where: { userId_moduleKey: { userId, moduleKey } },
    create: { collegeId: ctx.collegeId, userId, moduleKey, enabled: true, source: 'manual' },
    update: { enabled: true, source: 'manual' },
  });
  await ensureParticipation(ctx.collegeId, [userId]);
  const joined = await prisma.placementParticipation.findFirst({ where: { seasonId: season.id, userId }, select: { id: true } });
  if (!joined) throw errors.badRequest(`${u.name} can’t join ${season.name} — their batch isn’t in this season, or its response window has closed`);
  await audit(actorOf(ctx), { action: 'placement.season_joined', entityType: 'user', entityId: userId, summary: `added ${u.name} to ${season.name}` });
  if (!was?.enabled) await tellModuleChange(ctx.collegeId, [userId], registry.must(moduleKey).name, true, ctx.user.name);
  return { ok: true, season: season.name };
}

export const addPeopleInput = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(500),
  /** The category's roles picked above the list (none: they get View only here). */
  roleIds: z.array(z.string().min(1).max(100)).max(20).default([]),
});

/**
 * Add → the people ticked join the module at once (no access step): the roles picked are given on top of the ones they
 * hold, with what those roles give here — no roles picked: View only across the module. What they have stays.
 */
export async function addPeople(ctx: Ctx, moduleKey: string, input: z.infer<typeof addPeopleInput>) {
  let added = 0;
  const failed: Array<{ id: string; message: string }> = [];
  const joined: string[] = [];
  for (const userId of input.userIds) {
    try {
      const now = await moduleAccessOf(ctx, moduleKey, userId);
      const pickable = [...now.roles, ...now.otherRoles];
      const chosen = pickable.filter((r) => input.roleIds.includes(r.id));
      const viewAll = now.resources.filter((r) => r.actions.includes('view')).map((r) => `${r.key}.view`);
      const may = new Set([...now.has, ...now.mayGive, ...now.otherRoleKeys, ...chosen.flatMap((r) => r.keys)]);
      const want = [...new Set([...now.has, ...now.otherRoleKeys, ...chosen.flatMap((r) => r.keys), ...(input.roleIds.length ? [] : viewAll)])].filter((k) => may.has(k));
      // A new role name has no permissions yet: they still get View only, so they're in.
      const keys = want.length ? want : viewAll.filter((k) => may.has(k));
      await setModuleAccess(ctx, moduleKey, userId, { keys, roleIds: input.roleIds.length ? [...new Set([...now.heldRoleIds, ...input.roleIds])] : undefined });
      added++;
      if (!now.member) joined.push(userId);
    } catch (e) {
      failed.push({ id: userId, message: (e as Error).message });
    }
  }
  if (joined.length) clearAccessCache();
  await tellModuleChange(ctx.collegeId, joined, registry.must(moduleKey).name, true, ctx.user.name);
  return { added, failed };
}

export const removePeopleInput = z.object({ userIds: z.array(z.string().min(1)).min(1).max(500) });

/**
 * A module's People page → Remove from the module: it's switched off for them — gone from the module's list and their
 * menu, and they're told. Their account stays (people are deleted in Institution → People only); their roles stay, so
 * adding them again gives back what they had. Not yourself, and not a College Admin (who always has every module).
 */
export async function removePeople(ctx: Ctx, moduleKey: string, input: z.infer<typeof removePeopleInput>) {
  const resource = resourceOf(ctx, moduleKey);
  const perm = `${resource}.delete`;
  if (!ctx.access.perms.has(perm)) throw errors.forbidden('You can’t take people off this module');
  const members = new Set(await moduleMemberIds(ctx.collegeId, moduleKey));
  const users = await prisma.user.findMany({
    where: { AND: [{ id: { in: [...new Set(input.userIds)] }, collegeId: ctx.collegeId, deletedAt: null }, userScopeWhere(ctx, perm)] },
    select: { id: true, name: true, userRoles: { select: { role: { select: { key: true } } } } },
  });
  const skipped: Array<{ name: string; why: string }> = [];
  const out = users.filter((u) => {
    const why = u.id === ctx.userId ? 'You can’t take yourself off' : u.userRoles.some((r) => r.role.key === 'college_admin') ? 'College Admin always has every module' : !members.has(u.id) ? 'Not in this module' : null;
    if (why) skipped.push({ name: u.name, why });
    return !why;
  });
  await prisma.$transaction(
    out.map((u) =>
      prisma.moduleAccess.upsert({
        where: { userId_moduleKey: { userId: u.id, moduleKey } },
        create: { collegeId: ctx.collegeId, userId: u.id, moduleKey, enabled: false, source: 'manual' },
        update: { enabled: false, source: 'manual' },
      }),
    ),
  );
  const name = registry.must(moduleKey).name;
  // Their menu loses the module on their next page, not after the cache runs out.
  if (out.length) clearAccessCache();
  if (out.length) {
    await audit(actorOf(ctx), { action: 'module_access.removed', entityType: 'module_access', summary: `took ${out.length === 1 ? out[0]!.name : `${out.length} people`} off ${name}`, after: { moduleKey, userIds: out.map((u) => u.id) } });
    await tellModuleChange(ctx.collegeId, out.map((u) => u.id), name, false, ctx.user.name);
  }
  return { removed: out.length, skipped: [...skipped, ...(input.userIds.length > users.length ? [{ name: `${input.userIds.length - users.length} more`, why: 'Not in your reach' }] : [])] };
}
