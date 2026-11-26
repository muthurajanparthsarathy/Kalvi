import type { DataScope } from '@prisma/client';
import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import { ACTIONS, type Action } from '../core/modules/types.js';
import { enabledModules } from '../core/permissions/access.js';
import { COLLEGE_ADMIN, expandLevel, LEVEL_ACTIONS, readRoleGrants, roleTemplates, writeModuleGrants, type ModuleGrants } from '../core/permissions/engine.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { categoriesOf, categoryNames, checkCategories, groupForCategories, rememberOption } from './fields.js';

/** A role's categories: the module it comes with (Role.moduleKey) plus the modules chosen for it (Role.categories). */
const categoriesSchema = z.array(z.string().trim().min(1).max(40)).max(12).optional();

const SCOPE_TEXT: Record<DataScope, string> = {
  OWN: 'Own records only',
  SECTION: 'Sections they are assigned to',
  DEPARTMENT: 'Their own department',
  DEGREE: 'Their degree programme',
  COLLEGE: 'The whole college',
};

/** Modules + resources + actions for the editor (enabled modules first; waiting ones flagged). */
export async function catalog(collegeId: string) {
  const enabled = await enabledModules(collegeId);
  return {
    actions: ACTIONS,
    levels: Object.entries(LEVEL_ACTIONS).map(([key, actions]) => ({ key, actions })),
    scopes: Object.entries(SCOPE_TEXT).map(([key, text]) => ({ key, text })),
    modules: registry
      .all()
      .map((m) => ({ key: m.key, name: m.name, color: m.color, icon: m.icon, core: !!m.core, enabled: !!m.core || enabled.includes(m.key), resources: m.resources }))
      .sort((a, b) => Number(b.enabled) - Number(a.enabled)),
  };
}

export async function listRoles(collegeId: string) {
  const db = forTenant(collegeId);
  const enabled = await enabledModules(collegeId);
  const roles = await db.role.findMany({ include: { _count: { select: { userRoles: true } } }, orderBy: { createdAt: 'asc' } });
  const order = [
    ...new Set([
      // The fixed role categories, in order (a role is listed under its first one).
      'Administrative',
      'Institution',
      'Placement',
      'Hall booking',
      'LMS',
      'Students',
      ...registry.modules().map((m) => m.name),
      'Custom',
      'Waiting for a module',
    ]),
  ];
  // What each role reaches in the modules that are on: the modules it has any permission in, and how many permissions.
  const live = registry.all().filter((m) => m.core || enabled.includes(m.key));
  const liveKeys = new Set(live.map((m) => m.key));
  const totalPermissions = live.reduce((n, m) => n + m.resources.reduce((k, res) => k + res.actions.length, 0), 0);
  const rows = await db.rolePermission.findMany({ select: { roleId: true, permission: { select: { moduleKey: true } } } });
  const reach = new Map<string, { modules: Set<string>; count: number }>();
  for (const p of rows) {
    if (!liveKeys.has(p.permission.moduleKey)) continue;
    const r = reach.get(p.roleId) ?? { modules: new Set<string>(), count: 0 };
    r.modules.add(p.permission.moduleKey);
    r.count++;
    reach.set(p.roleId, r);
  }
  const last = await prisma.auditLog.findMany({
    where: { collegeId, entityType: 'role', entityId: { in: roles.map((r) => r.id) } },
    orderBy: { createdAt: 'desc' },
    distinct: ['entityId'],
    select: { entityId: true, actorName: true, createdAt: true },
  });
  const lastOf = new Map(last.map((l) => [l.entityId, l]));
  return roles
    .map((r) => {
      const waiting = !!r.moduleKey && !enabled.includes(r.moduleKey);
      const group = waiting ? 'Waiting for a module' : r.group === 'Waiting for a module' ? 'Institution' : r.group;
      const full = r.key === COLLEGE_ADMIN;
      const got = reach.get(r.id);
      const l = lastOf.get(r.id);
      return {
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description,
        group,
        scope: r.scope,
        users: r._count.userRoles,
        custom: !r.isSystem,
        locked: r.isLocked,
        waiting,
        moduleKey: r.moduleKey,
        categories: categoriesOf(r),
        personKind: r.personKind,
        modules: full ? live.map((m) => m.key) : live.map((m) => m.key).filter((k) => got?.modules.has(k)),
        permissions: full ? totalPermissions : (got?.count ?? 0),
        totalPermissions,
        lastChanged: l ? { by: l.actorName, at: l.createdAt.toISOString() } : null,
        updatedAt: r.updatedAt.toISOString(),
      };
    })
    .sort((a, b) => (order.indexOf(a.group) === -1 ? 99 : order.indexOf(a.group)) - (order.indexOf(b.group) === -1 ? 99 : order.indexOf(b.group)));
}

function templateGrants(templateKey: string | null, moduleKey: string): ModuleGrants | undefined {
  if (!templateKey) return undefined;
  if (templateKey === COLLEGE_ADMIN) return expandLevel(moduleKey, 'FULL');
  return roleTemplates().get(templateKey)?.grants[moduleKey] ?? {};
}

export async function getRole(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  const role = await db.role.findUnique({ where: { id }, include: { moduleLevels: true, _count: { select: { userRoles: true } } } });
  if (!role) throw errors.notFound('Role');
  const enabled = await enabledModules(collegeId);
  const grants = role.key === COLLEGE_ADMIN ? Object.fromEntries(registry.all().map((m) => [m.key, expandLevel(m.key, 'FULL')])) : await readRoleGrants(db, id);
  const template = Object.fromEntries(registry.all().map((m) => [m.key, templateGrants(role.templateKey, m.key) ?? {}]));
  const holders = await db.userRole.findMany({ where: { roleId: id }, take: 3, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } });
  const last = await prisma.auditLog.findFirst({ where: { collegeId, entityType: 'role', entityId: id }, orderBy: { createdAt: 'desc' }, select: { actorName: true, createdAt: true } });
  const customised = role.moduleLevels.filter((l) => l.custom).length;
  const waiting = !!role.moduleKey && !enabled.includes(role.moduleKey);
  const templateName = role.templateKey ? roleTemplates().get(role.templateKey)?.name ?? role.templateKey : null;
  // Every role is just a name from Dynamic fields → Role names; no "system" / "custom" wording.
  const origin = role.isLocked
    ? 'Always has full access'
    : waiting
      ? `Activates with ${registry.get(role.moduleKey!)?.name ?? role.moduleKey}`
      : customised && last
        ? `${customised} change${customised > 1 ? 's' : ''} from its defaults by ${last.actorName}`
        : templateName && !role.isSystem
          ? `Started from ${templateName}`
          : '';
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    group: role.group,
    scope: role.scope,
    scopeText: SCOPE_TEXT[role.scope],
    locked: role.isLocked,
    custom: !role.isSystem,
    waiting,
    moduleKey: role.moduleKey,
    categories: categoriesOf(role),
    personKind: role.personKind,
    templateKey: role.templateKey,
    origin,
    users: role._count.userRoles,
    holders: holders.map((h) => h.user.name),
    grants,
    template,
    lastChanged: last ? { by: last.actorName, at: last.createdAt.toISOString() } : null,
  };
}

const grantsSchema = z.record(z.string(), z.record(z.string(), z.array(z.enum(ACTIONS))));
const userIdsSchema = z.array(z.string().min(1).max(40)).max(500);
export const roleUpdate = z.object({
  name: z.string().trim().min(2, 'Give the role a name of at least 2 letters').max(60, 'Keep the role name under 60 letters').optional(),
  description: z.string().trim().max(300, 'Keep “What it’s for” under 300 letters').optional(),
  scope: z.enum(['OWN', 'SECTION', 'DEPARTMENT', 'DEGREE', 'COLLEGE']).optional(),
  grants: grantsSchema.optional(),
  /** The modules the role belongs to (empty = no category). A role that comes with a module keeps that one. */
  categories: categoriesSchema,
  /** People to give the role, and people to take it from — saved with the rest of the form. */
  addUserIds: userIdsSchema.optional(),
  removeUserIds: userIdsSchema.optional(),
});

type Tx = Parameters<Parameters<ReturnType<typeof forTenant>['$transaction']>[0]>[0];

/** Only applicable actions survive. */
function cleanGrants(moduleKey: string, g: Record<string, Action[]>): ModuleGrants {
  const m = registry.get(moduleKey);
  if (!m) throw errors.badRequest(`Unknown module ${moduleKey}`);
  const clean: ModuleGrants = {};
  for (const r of m.resources) clean[r.key] = (g[r.key] ?? []).filter((a: Action) => r.actions.includes(a));
  return clean;
}

/**
 * A role's modules are on for the people holding it: a module this role now gives something in (or is a category of)
 * is switched back on for them — unless an admin switched it off for that person by hand.
 */
async function openRoleModules(tx: Tx, collegeId: string, roleId: string, userIds?: string[]) {
  const role = await tx.role.findUnique({ where: { id: roleId }, select: { moduleKey: true, personKind: true, categories: true, permissions: { select: { permission: { select: { moduleKey: true } } } } } });
  // The default roles (Faculty, Non-teaching staff, Student) don't reopen modules a person's own role keeps off.
  if (!role || (role.personKind && !role.moduleKey)) return;
  const mods = new Set([...role.permissions.map((p) => p.permission.moduleKey), ...categoriesOf(role)]);
  if (!mods.size) return;
  const holders = userIds ?? (await tx.userRole.findMany({ where: { roleId }, select: { userId: true } })).map((r) => r.userId);
  if (!holders.length) return;
  await tx.moduleAccess.updateMany({ where: { collegeId, userId: { in: holders }, moduleKey: { in: [...mods] }, enabled: false, source: 'role_default' }, data: { enabled: true } });
}

/** Give the role to `add` and take it from `remove`, with the same rules as the People drawer. */
async function changeMembers(tx: Tx, collegeId: string, role: { id: string; key: string; name: string }, add: string[], remove: string[], actor: AuditActor) {
  const adding = [...new Set(add)].filter((u) => !remove.includes(u));
  if (adding.length) {
    const users = await tx.user.findMany({ where: { id: { in: adding } }, select: { id: true, name: true, departmentId: true, kind: true } });
    if (users.length !== adding.length) throw errors.notFound('Person');
    if (role.key === 'student' && users.some((u) => u.kind !== 'STUDENT')) throw errors.badRequest('Only students can hold the Student role');
    if (role.key !== 'student' && role.key !== 'placement_coordinator' && users.some((u) => u.kind === 'STUDENT')) throw errors.badRequest(`Students can only hold the Student role — remove ${users.find((u) => u.kind === 'STUDENT')!.name} from People`);
    await tx.userRole.createMany({ data: users.map((u) => ({ collegeId, userId: u.id, roleId: role.id, departmentId: u.departmentId })), skipDuplicates: true });
    await openRoleModules(tx, collegeId, role.id, users.map((u) => u.id));
    for (const u of users) await audit({ ...actor, collegeId }, { action: 'role.assigned', entityType: 'user', entityId: u.id, summary: `gave ${u.name} the ${role.name} role`, after: { role: role.key } }, tx);
  }
  const removing = [...new Set(remove)];
  if (removing.length) {
    const rows = await tx.userRole.findMany({ where: { roleId: role.id, userId: { in: removing } }, include: { user: { select: { name: true } } } });
    if (role.key === COLLEGE_ADMIN && (await tx.userRole.count({ where: { roleId: role.id } })) - rows.length < 1) throw errors.conflict('A college always needs at least one College Admin');
    await tx.userRole.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    for (const r of rows) await audit({ ...actor, collegeId }, { action: 'role.removed', entityType: 'user', entityId: r.userId, summary: `removed ${role.name} from ${r.user.name}`, before: { role: role.key } }, tx);
  }
}

export async function updateRole(collegeId: string, id: string, input: z.infer<typeof roleUpdate>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const role = await db.role.findUnique({ where: { id } });
  if (!role) throw errors.notFound('Role');
  // The role's own module always stays; the others are chosen.
  const extra = input.categories === undefined ? undefined : (await checkCategories(collegeId, input.categories)).filter((c) => c !== role.moduleKey);
  const names = await categoryNames(collegeId);
  const categoryChange = extra !== undefined && extra.join() !== role.categories.join();
  const accessChange = !!(input.scope || input.grants || input.name || input.description != null || categoryChange);
  // College Admin's access is fixed; who holds it can still change.
  if (role.isLocked && accessChange) throw errors.forbidden('College Admin always has full access and can’t be edited');
  if (input.name && input.name.toLowerCase() !== role.name.toLowerCase() && (await db.role.findFirst({ where: { id: { not: id }, name: { equals: input.name, mode: 'insensitive' } } }))) {
    throw errors.conflict(`There’s already a role called ${input.name} — pick another name`, { field: 'name' });
  }
  const before = await getRole(collegeId, id);

  await db.$transaction(
    async (tx) => {
      if (input.scope || input.name || input.description != null || categoryChange) {
        await tx.role.update({
          where: { id },
          data: { scope: input.scope, name: input.name, description: input.description, ...(categoryChange ? { categories: extra, ...(role.moduleKey || role.personKind === 'STUDENT' ? {} : { group: groupForCategories(extra!, names) }) } : {}), updatedById: actor.actorId ?? null },
        });
      }
      if (input.grants) {
        for (const [moduleKey, g] of Object.entries(input.grants)) await writeModuleGrants(tx, id, moduleKey, cleanGrants(moduleKey, g), templateGrants(role.templateKey, moduleKey));
      }
      if (accessChange) {
        await audit(
          { ...actor, collegeId },
          {
            action: 'update',
            entityType: 'role',
            entityId: id,
            summary: `changed ${role.name}`,
            before: { name: input.name ? before.name : undefined, scope: before.scope, grants: input.grants ? pick(before.grants, Object.keys(input.grants)) : undefined, categories: categoryChange ? categoriesOf(role) : undefined },
            after: { name: input.name, scope: input.scope ?? before.scope, grants: input.grants, categories: categoryChange ? categoriesOf({ moduleKey: role.moduleKey, categories: extra! }) : undefined },
          },
          tx,
        );
      }
      await changeMembers(tx, collegeId, { id, key: role.key, name: input.name ?? role.name }, input.addUserIds ?? [], input.removeUserIds ?? [], actor);
      // New permissions in a module → it's on for everyone holding the role.
      if (input.grants || categoryChange) await openRoleModules(tx, collegeId, id);
    },
    { timeout: 30_000 },
  );
  if (input.name || categoryChange) await rememberOption(collegeId, 'role_name', input.name ?? role.name, { ...actor, collegeId }, categoryChange ? categoriesOf({ moduleKey: role.moduleKey, categories: extra! }) : undefined);
  return getRole(collegeId, id);
}

function pick<T extends Record<string, unknown>>(o: T, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}

/** Templates for new custom roles: every system/module role template. */
export function templates() {
  return [...roleTemplates().values()].map((t) => ({ key: t.key, name: t.name, group: t.group, description: t.description, scope: t.scope, moduleKey: t.moduleKey }));
}

export const roleCreate = z.object({
  name: z.string().trim().min(2, 'Give the role a name of at least 2 letters').max(60, 'Keep the role name under 60 letters'),
  description: z.string().trim().max(300, 'Keep “What it’s for” under 300 letters').default(''),
  templateKey: z.string().min(2).max(40).optional(),
  scope: z.enum(['OWN', 'SECTION', 'DEPARTMENT', 'DEGREE', 'COLLEGE']).optional(),
  /** Start with the same data scope and permissions as this role (it can be changed after). */
  copyFromRoleId: z.string().min(1).max(40).optional(),
  /** The permissions chosen in the form (wins over a template or copied role). */
  grants: grantsSchema.optional(),
  /** The modules the role belongs to (Hall booking, Placement …); a template's module is always one of them. */
  categories: categoriesSchema,
  /** People who get the role straight away. */
  userIds: userIdsSchema.optional(),
  /** A role for students (Student, Student coordinator …) — given to students only; the first one is new students' role. */
  forStudents: z.boolean().optional(),
});

export async function createRole(collegeId: string, input: z.infer<typeof roleCreate>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const t = input.templateKey ? roleTemplates().get(input.templateKey) : undefined;
  if (input.templateKey && !t && input.templateKey !== COLLEGE_ADMIN) throw errors.badRequest('Unknown template');
  const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'role';
  let key = base;
  for (let i = 2; await db.role.findFirst({ where: { key } }); i++) key = `${base}_${i}`;
  if (await db.role.findFirst({ where: { name: { equals: input.name, mode: 'insensitive' } } })) throw errors.conflict(`There’s already a role called ${input.name} — open it from the list, or pick another name`, { field: 'name' });
  const copy = input.copyFromRoleId ? await getRole(collegeId, input.copyFromRoleId) : null;
  const moduleKey = t?.moduleKey ?? null;
  const extra = (await checkCategories(collegeId, input.categories)).filter((c) => c !== moduleKey);
  const categories = categoriesOf({ moduleKey, categories: extra });
  const role = await db.$transaction(async (tx) => {
    const r = await tx.role.create({
      data: {
        collegeId,
        key,
        name: input.name,
        description: input.description || t?.description || '',
        group: input.forStudents ? 'Students' : groupForCategories(categories, await categoryNames(collegeId)),
        personKind: input.forStudents ? 'STUDENT' : null,
        isSystem: false,
        templateKey: copy ? null : (input.templateKey ?? null),
        moduleKey,
        categories: extra,
        scope: (input.scope ?? copy?.scope ?? t?.scope ?? 'OWN') as DataScope,
        updatedById: actor.actorId ?? null,
      },
    });
    for (const m of registry.all()) {
      // The form's own permissions (the role was named, given access and saved in one go).
      if (input.grants) {
        await writeModuleGrants(tx, r.id, m.key, cleanGrants(m.key, input.grants[m.key] ?? {}), undefined);
        continue;
      }
      // No template → the role starts with no access; permissions are enabled in the editor.
      // Copying a role: its grants, kept to the actions each permission has.
      if (copy) {
        const g: ModuleGrants = {};
        for (const res of m.resources) g[res.key] = ((copy.grants[m.key] ?? {})[res.key] ?? []).filter((a: Action) => res.actions.includes(a));
        await writeModuleGrants(tx, r.id, m.key, g, undefined);
        continue;
      }
      const g = templateGrants(input.templateKey ?? null, m.key) ?? {};
      await writeModuleGrants(tx, r.id, m.key, g, input.templateKey ? g : undefined);
    }
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'role', entityId: r.id, summary: copy ? `created custom role ${r.name} with the access of ${copy.name}` : t || input.templateKey ? `created custom role ${r.name} from ${t?.name ?? input.templateKey}` : `created custom role ${r.name}`, after: input }, tx);
    if (input.userIds?.length) await changeMembers(tx, collegeId, { id: r.id, key: r.key, name: r.name }, input.userIds, [], actor);
    return r;
  }, { timeout: 30_000 });
  // Every role name lives in Settings → Dynamic fields → Role names.
  await rememberOption(collegeId, 'role_name', role.name, { ...actor, collegeId }, categories);
  return getRole(collegeId, role.id);
}

export async function deleteRole(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const role = await db.role.findUnique({ where: { id }, include: { _count: { select: { userRoles: true } } } });
  if (!role) throw errors.notFound('Role');
  if (role.isLocked) throw errors.forbidden('The college always needs a College Admin');
  if (role.personKind && role.isSystem) throw errors.conflict(`New ${role.personKind === 'STUDENT' ? 'students' : role.personKind === 'FACULTY' ? 'faculty' : 'staff'} get this role when they’re added, so it can’t be deleted`);
  if (role._count.userRoles) throw errors.conflict(`${role._count.userRoles} people hold this role. Reassign them first.`);
  await db.role.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'role', entityId: id, summary: `deleted role ${role.name}`, before: { name: role.name } });
  return { ok: true };
}

// ── Members ──
/**
 * The people holding a role — each with the other roles they hold. What someone may do is everything their roles
 * allow together, so a box unticked here can still be open to them through another role: the page says so per person.
 */
export async function roleMembers(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  const rows = await db.userRole.findMany({
    where: { roleId: id },
    include: { user: { select: { id: true, name: true, email: true, image: true, kind: true, rollNumber: true, designation: true, department: { select: { code: true } } } } },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  const others = rows.length
    ? await db.userRole.findMany({
        where: { userId: { in: rows.map((r) => r.user.id) }, roleId: { not: id } },
        select: { userId: true, role: { select: { name: true } } },
      })
    : [];
  const alsoIn = new Map<string, string[]>();
  for (const o of others) alsoIn.set(o.userId, [...(alsoIn.get(o.userId) ?? []), o.role.name]);
  return rows.map((r) => ({
    id: r.user.id,
    name: r.user.name,
    email: r.user.email,
    image: r.user.image,
    kind: r.user.kind,
    rollNumber: r.user.rollNumber,
    designation: r.user.designation,
    department: r.user.department?.code ?? null,
    since: r.createdAt.toISOString(),
    otherRoles: (alsoIn.get(r.user.id) ?? []).sort(),
  }));
}

export async function assignRole(collegeId: string, roleId: string, userIds: string[], actor: AuditActor) {
  const db = forTenant(collegeId);
  const role = await db.role.findUnique({ where: { id: roleId } });
  if (!role) throw errors.notFound('Role');
  await db.$transaction((tx) => changeMembers(tx, collegeId, role, userIds, [], actor), { timeout: 30_000 });
  return { ok: true, at: clock.now().toISOString() };
}

export async function unassignRole(collegeId: string, roleId: string, userId: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const ur = await db.userRole.findFirst({ where: { roleId, userId }, include: { role: true } });
  if (!ur) throw errors.notFound('Role assignment');
  await db.$transaction((tx) => changeMembers(tx, collegeId, ur.role, [], [userId], actor), { timeout: 30_000 });
  return { ok: true };
}
