import type { AccessLevel, DataScope, Prisma } from '@prisma/client';
import { prisma, type TenantClient } from '../../db/prisma.js';
import { registry } from '../modules/registry.js';
import { ACTIONS, type Action, type Level, type RoleTemplateDef, type Scope } from '../modules/types.js';

/** Access level → action set (filtered by each resource's applicable actions). */
export const LEVEL_ACTIONS: Record<Level, Action[]> = {
  NONE: [],
  VIEW: ['view'],
  CONTRIBUTE: ['view', 'create', 'edit'],
  MANAGE: ['view', 'create', 'edit', 'delete', 'export'],
  FULL: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
};

export const SCOPE_RANK: Record<Scope, number> = { OWN: 0, SECTION: 1, DEPARTMENT: 2, DEGREE: 3, COLLEGE: 4 };

export type ModuleGrants = Record<string, Action[]>; // resource → actions

export const COLLEGE_ADMIN = 'college_admin';

/** Expand a level into grants for every resource of a module. */
export function expandLevel(moduleKey: string, level: Level): ModuleGrants {
  const m = registry.must(moduleKey);
  const out: ModuleGrants = {};
  for (const r of m.resources) out[r.key] = r.actions.filter((a) => LEVEL_ACTIONS[level].includes(a));
  return out;
}

/** The level whose expansion matches the grants exactly, or null (= custom). */
export function levelFor(moduleKey: string, grants: ModuleGrants): Level | null {
  const m = registry.must(moduleKey);
  const levels: Level[] = ['NONE', 'VIEW', 'CONTRIBUTE', 'MANAGE', 'FULL'];
  for (const lv of levels) {
    const ok = m.resources.every((r) => {
      const have = new Set(grants[r.key] ?? []);
      return r.actions.every((a) => have.has(a) === LEVEL_ACTIONS[lv].includes(a));
    });
    if (ok) return lv;
  }
  return null;
}

/** Closest level below a custom set (for display: "Manage · custom"). */
export function nearestLevel(moduleKey: string, grants: ModuleGrants): Level {
  const exact = levelFor(moduleKey, grants);
  if (exact) return exact;
  const m = registry.must(moduleKey);
  const count = m.resources.reduce((n, r) => n + (grants[r.key]?.length ?? 0), 0);
  const total = m.resources.reduce((n, r) => n + r.actions.length, 0);
  if (count === 0) return 'NONE';
  const ratio = count / total;
  return ratio > 0.85 ? 'FULL' : ratio > 0.55 ? 'MANAGE' : ratio > 0.25 ? 'CONTRIBUTE' : 'VIEW';
}

export type MergedTemplate = {
  key: string;
  name: string;
  group: string;
  description: string;
  scope: Scope;
  system: boolean;
  personKind?: 'STUDENT' | 'FACULTY' | 'STAFF';
  /** Module that "owns" the role (null for core roles). */
  moduleKey: string | null;
  grants: Record<string, ModuleGrants>; // moduleKey → resource → actions
};

/** Role templates merged across all manifests. */
export function roleTemplates(): Map<string, MergedTemplate> {
  const out = new Map<string, MergedTemplate>();
  const pending: Array<{ moduleKey: string; t: RoleTemplateDef }> = [];
  for (const m of registry.all()) {
    for (const t of m.roleTemplates) {
      if (t.name) {
        const existing = out.get(t.key);
        out.set(t.key, {
          key: t.key,
          name: t.name,
          group: t.group ?? 'Institution',
          description: t.description ?? '',
          scope: t.scope ?? 'OWN',
          system: t.system ?? false,
          personKind: t.personKind,
          moduleKey: m.core ? null : m.key,
          grants: { ...(existing?.grants ?? {}), [m.key]: t.grants },
        });
      } else {
        pending.push({ moduleKey: m.key, t });
      }
    }
  }
  for (const { moduleKey, t } of pending) {
    const target = out.get(t.key);
    if (target) target.grants[moduleKey] = { ...(target.grants[moduleKey] ?? {}), ...t.grants };
  }
  return out;
}

/** Modules removed from the code ("students" became Placement → Registration). */
const RETIRED_MODULES = ['students'];

/** Upsert the global permission catalog from manifests (idempotent, at boot). Returns the keys that were new. */
export async function syncPermissionCatalog(): Promise<string[]> {
  const rows: Prisma.PermissionCreateManyInput[] = [];
  for (const m of registry.all()) {
    for (const r of m.resources) {
      for (const a of r.actions) {
        rows.push({ key: `${m.key}.${r.key}.${a}`, moduleKey: m.key, resource: r.key, action: a, label: `${r.label} · ${a}` });
      }
    }
  }
  const existing = new Set((await prisma.permission.findMany({ select: { key: true } })).map((p) => p.key));
  await prisma.permission.createMany({ data: rows, skipDuplicates: true });
  // Retired modules: drop their permissions (role grants cascade) and level rows.
  if (await prisma.permission.count({ where: { moduleKey: { in: RETIRED_MODULES } } })) {
    await prisma.permission.deleteMany({ where: { moduleKey: { in: RETIRED_MODULES } } });
    await prisma.roleModuleLevel.deleteMany({ where: { moduleKey: { in: RETIRED_MODULES } } });
    await prisma.userPermission.deleteMany({ where: { OR: RETIRED_MODULES.map((k) => ({ permissionKey: { startsWith: `${k}.` } })) } });
    permIdCache = null;
  }
  return rows.map((r) => r.key).filter((k) => !existing.has(k));
}

/**
 * A module's renamed / split permissions (`renamedPermissions`): every role and personal override (grant or take-away)
 * holding an old key gets its new keys, the old keys are retired, and each role's quick-access level for the module is
 * worked out again. Runs at boot; once the old keys are gone it does nothing.
 */
export async function convertRenamedPermissions(): Promise<void> {
  for (const m of registry.all()) {
    const map = m.renamedPermissions;
    if (!map) continue;
    const live = new Set(m.resources.flatMap((r) => r.actions.map((a) => `${m.key}.${r.key}.${a}`)));
    const oldKeys = Object.keys(map);
    const retiring = (await prisma.permission.findMany({ where: { key: { in: oldKeys } }, select: { id: true, key: true } })).filter((p) => !live.has(p.key));
    if (!retiring.length) continue;
    permIdCache = null;
    const ids = await permissionIds();
    const held = await prisma.rolePermission.findMany({ where: { permission: { key: { in: oldKeys } } }, select: { roleId: true, collegeId: true, permission: { select: { key: true } } } });
    const add: Prisma.RolePermissionCreateManyInput[] = [];
    for (const r of held) for (const k of map[r.permission.key] ?? []) if (ids.has(k)) add.push({ collegeId: r.collegeId, roleId: r.roleId, permissionId: ids.get(k)! });
    await prisma.rolePermission.createMany({ data: add, skipDuplicates: true });
    for (const u of await prisma.userPermission.findMany({ where: { permissionKey: { in: oldKeys } } }))
      for (const k of map[u.permissionKey] ?? [])
        await prisma.userPermission.upsert({ where: { userId_permissionKey: { userId: u.userId, permissionKey: k } }, create: { collegeId: u.collegeId, userId: u.userId, permissionKey: k, effect: u.effect }, update: {} });
    await prisma.userPermission.deleteMany({ where: { permissionKey: { in: retiring.map((p) => p.key) } } });
    await prisma.permission.deleteMany({ where: { id: { in: retiring.map((p) => p.id) } } });
    permIdCache = null;
    // Quick access (View only / Contribute / Manage …): the level the role's new grants match, else custom.
    for (const lv of await prisma.roleModuleLevel.findMany({ where: { moduleKey: m.key }, select: { id: true, roleId: true, level: true } })) {
      const rows = await prisma.rolePermission.findMany({ where: { roleId: lv.roleId, permission: { moduleKey: m.key } }, select: { permission: { select: { resource: true, action: true } } } });
      const grants: ModuleGrants = {};
      for (const r of rows) grants[r.permission.resource] = [...(grants[r.permission.resource] ?? []), r.permission.action as Action];
      const level = levelFor(m.key, grants);
      await prisma.roleModuleLevel.update({ where: { id: lv.id }, data: level ? { level: level as AccessLevel, custom: false } : { custom: true } });
    }
  }
}

/**
 * A permission added to an existing module (e.g. Placement → Registration) reaches system roles
 * through their template once, the boot it first appears. College Admin gets it; custom roles don't.
 */
export async function grantNewPermissions(newKeys: string[]): Promise<void> {
  if (!newKeys.length) return;
  const templates = roleTemplates();
  const ids = await permissionIds();
  const byModule = new Map<string, string[]>();
  for (const k of newKeys) {
    const mk = k.split('.')[0]!;
    byModule.set(mk, [...(byModule.get(mk) ?? []), k]);
  }
  for (const [moduleKey, keys] of byModule) {
    // Roles with no level row for this module are handled by backfillNewModuleGrants.
    const roles = await prisma.role.findMany({ where: { OR: [{ isSystem: true }, { key: COLLEGE_ADMIN }], moduleLevels: { some: { moduleKey } } }, select: { id: true, key: true, collegeId: true, templateKey: true } });
    const rows: Prisma.RolePermissionCreateManyInput[] = [];
    const touched = new Set<string>();
    for (const role of roles) {
      const grants = role.key === COLLEGE_ADMIN ? expandLevel(moduleKey, 'FULL') : (role.templateKey ? templates.get(role.templateKey)?.grants[moduleKey] : undefined) ?? {};
      for (const k of keys) {
        const [, resource, action] = k.split('.');
        const id = ids.get(k);
        if (id && (grants[resource!] ?? []).includes(action as Action)) {
          rows.push({ collegeId: role.collegeId, roleId: role.id, permissionId: id, custom: false });
          touched.add(role.id);
        }
      }
    }
    // `seedPermissions`: staff roles holding the source key get the new one too (custom roles included).
    const seeds = registry.get(moduleKey)?.seedPermissions ?? {};
    for (const k of keys) {
      const from = seeds[k];
      const id = ids.get(k);
      if (!from || !id) continue;
      const holders = await prisma.rolePermission.findMany({
        where: { permission: { key: from }, role: { OR: [{ personKind: null }, { personKind: { not: 'STUDENT' } }], group: { not: 'Students' } } },
        select: { roleId: true, collegeId: true },
      });
      for (const h of holders) {
        rows.push({ collegeId: h.collegeId, roleId: h.roleId, permissionId: id, custom: false });
        touched.add(h.roleId);
      }
    }
    await prisma.rolePermission.createMany({ data: rows, skipDuplicates: true });
    // Keep the stored module level in step with the new grants.
    for (const roleId of touched) {
      const grants = (await readRoleGrants(prisma as unknown as TenantClient, roleId))[moduleKey] ?? {};
      await prisma.roleModuleLevel.updateMany({ where: { roleId, moduleKey }, data: { level: (levelFor(moduleKey, grants) ?? nearestLevel(moduleKey, grants)) as AccessLevel } });
    }
  }
}

let permIdCache: Map<string, string> | null = null;
export async function permissionIds(): Promise<Map<string, string>> {
  if (!permIdCache) {
    const all = await prisma.permission.findMany({ select: { id: true, key: true } });
    permIdCache = new Map(all.map((p) => [p.key, p.id]));
  }
  return permIdCache;
}

/**
 * Replace a role's grants for one module. `custom` marks individual actions
 * that differ from the role template; the module level is derived.
 */
export async function writeModuleGrants(
  db: TenantClient,
  roleId: string,
  moduleKey: string,
  grants: ModuleGrants,
  template: ModuleGrants | undefined,
): Promise<void> {
  const ids = await permissionIds();
  const m = registry.must(moduleKey);
  const permKeys = m.resources.flatMap((r) => r.actions.map((a) => `${moduleKey}.${r.key}.${a}`));
  const permIdsForModule = permKeys.map((k) => ids.get(k)).filter((x): x is string => !!x);
  const role = await db.role.findUniqueOrThrow({ where: { id: roleId }, select: { collegeId: true } });

  await db.rolePermission.deleteMany({ where: { roleId, permissionId: { in: permIdsForModule } } });
  const rows: Prisma.RolePermissionCreateManyInput[] = [];
  for (const r of m.resources) {
    for (const a of grants[r.key] ?? []) {
      if (!r.actions.includes(a)) continue;
      const id = ids.get(`${moduleKey}.${r.key}.${a}`);
      if (!id) continue;
      const inTemplate = !!template?.[r.key]?.includes(a);
      rows.push({ collegeId: role.collegeId, roleId, permissionId: id, custom: template ? !inTemplate : false });
    }
  }
  if (rows.length) await db.rolePermission.createMany({ data: rows });

  // Removed template actions also make the role "custom".
  const removedFromTemplate =
    !!template && m.resources.some((r) => (template[r.key] ?? []).some((a) => !(grants[r.key] ?? []).includes(a)));
  const exact = levelFor(moduleKey, grants);
  const level: AccessLevel = (exact ?? nearestLevel(moduleKey, grants)) as AccessLevel;
  const custom = exact === null || rows.some((r) => r.custom) || removedFromTemplate;
  await db.roleModuleLevel.upsert({
    where: { roleId_moduleKey: { roleId, moduleKey } },
    create: { collegeId: role.collegeId, roleId, moduleKey, level, custom },
    update: { level, custom },
  });
}

/** Compute permission rows + module levels for a role's grants (pure, no DB). */
export function grantRows(
  ids: Map<string, string>,
  grantsByModule: Record<string, ModuleGrants>,
  templateByModule: Record<string, ModuleGrants> | null,
) {
  const perms: Array<{ permissionId: string; custom: boolean }> = [];
  const levels: Array<{ moduleKey: string; level: AccessLevel; custom: boolean }> = [];
  for (const m of registry.all()) {
    const grants = grantsByModule[m.key] ?? {};
    const template = templateByModule ? templateByModule[m.key] ?? {} : null;
    let anyCustom = false;
    for (const r of m.resources) {
      for (const a of grants[r.key] ?? []) {
        if (!r.actions.includes(a)) continue;
        const id = ids.get(`${m.key}.${r.key}.${a}`);
        if (!id) continue;
        const custom = template ? !(template[r.key] ?? []).includes(a) : false;
        anyCustom ||= custom;
        perms.push({ permissionId: id, custom });
      }
      if (template && (template[r.key] ?? []).some((a) => !(grants[r.key] ?? []).includes(a))) anyCustom = true;
    }
    const exact = levelFor(m.key, grants);
    levels.push({ moduleKey: m.key, level: (exact ?? nearestLevel(m.key, grants)) as AccessLevel, custom: exact === null || anyCustom });
  }
  return { perms, levels };
}

/**
 * Create every system role for a college from the merged templates, with
 * grants for core and all registered modules (module gating happens at
 * access time). Bulk inserts — a handful of round trips per college. Idempotent.
 */
export async function provisionSystemRoles(db: TenantClient, collegeId: string, only?: string[]): Promise<void> {
  const templates = [...roleTemplates().values()].filter((t) => t.system && (!only || only.includes(t.key)));
  const ids = await permissionIds();
  await db.role.createMany({
    data: templates.map((t) => ({
      collegeId,
      key: t.key,
      name: t.name,
      description: t.description,
      group: t.group,
      isSystem: true,
      isLocked: t.key === COLLEGE_ADMIN,
      moduleKey: t.moduleKey,
      templateKey: t.key,
      scope: t.scope as DataScope,
      personKind: t.personKind ?? null,
    })),
    skipDuplicates: true,
  });
  const roles = await db.role.findMany({ where: { collegeId, key: { in: templates.map((t) => t.key) } }, select: { id: true, key: true } });
  const permRows: Prisma.RolePermissionCreateManyInput[] = [];
  const levelRows: Prisma.RoleModuleLevelCreateManyInput[] = [];
  for (const role of roles) {
    const t = templates.find((x) => x.key === role.key)!;
    const grants: Record<string, ModuleGrants> =
      t.key === COLLEGE_ADMIN ? Object.fromEntries(registry.all().map((m) => [m.key, expandLevel(m.key, 'FULL')])) : t.grants;
    const { perms, levels } = grantRows(ids, grants, grants);
    for (const p of perms) permRows.push({ collegeId, roleId: role.id, permissionId: p.permissionId, custom: false });
    for (const l of levels) levelRows.push({ collegeId, roleId: role.id, moduleKey: l.moduleKey, level: l.level, custom: false });
  }
  await db.rolePermission.createMany({ data: permRows, skipDuplicates: true });
  await db.roleModuleLevel.createMany({ data: levelRows, skipDuplicates: true });
}

/**
 * Roles created before a module was registered have no level row for it. System roles get
 * their template's grants for that module once (College Admin gets Full); custom roles start
 * at None. Runs at boot; a role that already has a row is never touched again.
 */
export async function backfillNewModuleGrants(): Promise<void> {
  const templates = roleTemplates();
  const ids = await permissionIds();
  for (const m of registry.all()) {
    const roles = await prisma.role.findMany({ where: { moduleLevels: { none: { moduleKey: m.key } } }, select: { id: true, key: true, collegeId: true, templateKey: true, isSystem: true } });
    if (!roles.length) continue;
    const permRows: Prisma.RolePermissionCreateManyInput[] = [];
    const levelRows: Prisma.RoleModuleLevelCreateManyInput[] = [];
    for (const role of roles) {
      const grants: ModuleGrants =
        role.key === COLLEGE_ADMIN ? expandLevel(m.key, 'FULL') : role.isSystem ? ((role.templateKey ? templates.get(role.templateKey)?.grants[m.key] : undefined) ?? {}) : {};
      for (const r of m.resources) {
        for (const a of grants[r.key] ?? []) {
          const id = r.actions.includes(a) ? ids.get(`${m.key}.${r.key}.${a}`) : undefined;
          if (id) permRows.push({ collegeId: role.collegeId, roleId: role.id, permissionId: id, custom: false });
        }
      }
      levelRows.push({ collegeId: role.collegeId, roleId: role.id, moduleKey: m.key, level: (levelFor(m.key, grants) ?? nearestLevel(m.key, grants)) as AccessLevel, custom: false });
    }
    await prisma.rolePermission.createMany({ data: permRows, skipDuplicates: true });
    await prisma.roleModuleLevel.createMany({ data: levelRows, skipDuplicates: true });
  }
}

/** Grants for a role read back from the DB: moduleKey → resource → actions. */
export async function readRoleGrants(db: TenantClient, roleId: string): Promise<Record<string, ModuleGrants>> {
  const rows = await db.rolePermission.findMany({ where: { roleId }, select: { permission: { select: { moduleKey: true, resource: true, action: true } } } });
  const out: Record<string, ModuleGrants> = {};
  for (const { permission: p } of rows) {
    const mod = (out[p.moduleKey] ??= {});
    (mod[p.resource] ??= []).push(p.action as Action);
  }
  for (const mod of Object.values(out)) for (const k of Object.keys(mod)) mod[k] = ACTIONS.filter((a) => mod[k]!.includes(a));
  return out;
}
