/**
 * Dynamic fields — admin-managed dropdown values per college (Settings → Dynamic fields).
 *   industry  → the company form's Industry (several per company; custom names allowed)
 *   job_role  → the drive form's Job role (custom names allowed)
 *   role_name → Roles & access → New role: the role's name (a custom name can be typed)
 *   degree_name → a degree's name — with its departments (Dynamic fields → Degrees & departments)
 *   department_name → a department's name; `categories` = the degrees (degree_name ids) it belongs to — none = one of
 *     the "Other departments" (staff's: Office, Library …)
 *   hall_name / hall_type / hall_facility → Hall booking → a hall's name, type and facilities
 *   hall_ready / hall_equipment → what a booking can ask for (getting it ready / equipment) — and what a hall's team
 *     members tick to look after
 *   role_category → Roles & access: the categories a role is in — each module's own (built in) or the college's own,
 *     for the whole college
 * Every degree, department, role and hall name lives here: one typed in when it's created is added to its list.
 * Hall types, facilities, needs and role categories are saved by `code` (stable when renamed); the others by label.
 * Every list starts empty — each college adds its own values (role names, degrees, departments and hall names also
 * take the college's own names in use). Removing a value hides it from dropdowns;
 * companies / drives that already use it keep it. Renaming updates them.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { skillKey, studentSkillNames } from '../lib/skills.js';
import { audit, type AuditActor } from '../core/audit.js';
import { errors } from '../lib/errors.js';
import { registry } from '../core/modules/registry.js';
import { enabledModules } from '../core/permissions/access.js';

export const KINDS = {
  industry: {
    label: 'Industries',
    noun: 'industry',
    usedBy: 'companies',
  },
  job_role: {
    label: 'Job roles',
    noun: 'job role',
    usedBy: 'drives',
  },
  // Saved on roles by code: a module's category has the module's key, so the module's own roles are in it already.
  role_category: {
    label: 'Role categories',
    noun: 'role category',
    usedBy: 'roles',
  },
  role_name: {
    label: 'Role names',
    noun: 'role name',
    usedBy: 'roles',
  },
  degree_name: {
    label: 'Degrees',
    noun: 'degree',
    usedBy: 'degrees',
  },
  department_name: {
    label: 'Departments',
    noun: 'department',
    usedBy: 'departments',
  },
  skill: {
    label: 'Skills',
    noun: 'skill',
    usedBy: 'students',
  },
  hall_name: {
    label: 'Hall names',
    noun: 'hall name',
    usedBy: 'halls',
  },
  hall_type: {
    label: 'Hall types',
    noun: 'hall type',
    usedBy: 'halls',
  },
  hall_facility: {
    label: 'Hall facilities',
    noun: 'facility',
    usedBy: 'halls',
  },
  hall_ready: {
    label: 'Getting it ready',
    noun: 'item',
    usedBy: 'bookings',
  },
  hall_equipment: {
    label: 'Equipment',
    noun: 'equipment',
    usedBy: 'bookings',
  },
} as const;
/** Lists saved by code (renaming keeps the code; new values get one). */
export const CODED = new Set<string>(['hall_type', 'hall_facility', 'hall_ready', 'hall_equipment', 'role_category']);
/** A code for a new value: a short slug of its name, kept unique in its list (a booking's needs share one space — each is a team "thing"). */
async function newCode(collegeId: string, kind: string, label: string) {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24) || 'item';
  const kinds = kind === 'hall_ready' || kind === 'hall_equipment' ? ['hall_ready', 'hall_equipment'] : [kind];
  let code = `x_${base}`;
  for (let i = 2; await prisma.fieldOption.findFirst({ where: { collegeId, kind: { in: kinds }, code } }); i++) code = `x_${base}_${i}`;
  return code;
}
/** A new value goes after the list's others (hall lists show in this order). */
const nextSort = async (collegeId: string, kind: string) => ((await prisma.fieldOption.aggregate({ where: { collegeId, kind }, _max: { sortOrder: true } }))._max.sortOrder ?? -1) + 1;
/** Told when a hall list changes (Hall booking caches its vocabulary). */
const listeners: Array<(collegeId: string) => void> = [];
export const onHallListsChange = (fn: (collegeId: string) => void) => void listeners.push(fn);
const changed = (collegeId: string, kind: string) => {
  if (kind.startsWith('hall_')) for (const fn of listeners) fn(collegeId);
};
export type Kind = keyof typeof KINDS;
export const kindInput = z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]);

const label = z.string().trim().min(2, 'Enter at least 2 characters').max(80, 'Up to 80 characters');
/** Role names: the modules a role belongs to (lms, placement, hall, events …); empty = no category. */
export const categoriesInput = z.array(z.string().trim().min(1).max(40)).max(12).optional();
/** Hall facilities: how many the college has in all (null = not counted). */
const quantityInput = z.coerce.number().int().min(0, 'Can’t be below 0').max(100000).nullable().optional();
/** Degrees: how many semesters (LMS → Courses shows that many). */
const semestersInput = z.coerce.number().int().min(1, 'At least 1 semester').max(12, 'Up to 12 semesters').nullable().optional();
/** Role categories: only `null` — each module's category is built in; the ones added are for the whole college. */
const moduleInput = z.string().trim().max(40).nullable().optional();
/** Degrees: the department names they have (new names join the list). */
const departmentsInput = z.array(label).max(40).optional();
/** Degrees: full name is the label; these are the rest (the code is made from the short name). */
const degreeDetails = {
  shortName: z.string().trim().min(2, 'At least 2 characters').max(40).optional(),
  level: z.enum(['UG', 'PG', 'Integrated', 'Diploma', 'Doctoral']).optional(),
  years: z.coerce.number().int().min(1, 'At least 1 year').max(6, 'Up to 6 years').optional(),
};
export const createInput = z.object({ kind: kindInput, label, categories: categoriesInput, quantity: quantityInput, module: moduleInput, departments: departmentsInput, semesters: semestersInput, ...degreeDetails });
export const updateInput = z.object({ label: label.optional(), archived: z.boolean().optional(), categories: categoriesInput, quantity: quantityInput, departments: departmentsInput, semesters: semestersInput, ...degreeDetails });
/** `category`: one module key or several, comma-separated — names in any of them. */
export const optionsQuery = z.object({ kind: kindInput, category: z.string().trim().max(200).optional() });

/**
 * Role categories (Dynamic fields → Role categories); each holds several roles and a role can be in several. Each of
 * the college's modules has its own, built in — Placement, Hall booking, LMS … (its code is the module's key): always
 * there, named after the module, never renamed or removed. The college adds its others, for the whole college (a code
 * of their own).
 */
/** A whole-college category: its roles' People access reaches everyone (in their scope), not one module's people. */
export const isCollegeWide = (category: string) => category === 'core' || !registry.get(category);
/** A module's own category (built in). */
const isBuiltIn = (r: { kind: string; code: string | null }) => r.kind === 'role_category' && !!r.code && !isCollegeWide(r.code);

/** Each of the college's modules has its category, under the module's name, first in the list (checked once a minute). */
const ensuredUntil = new Map<string, number>();
async function ensureModuleCategories(collegeId: string) {
  if ((ensuredUntil.get(collegeId) ?? 0) > Date.now()) return;
  const keys = (await enabledModules(collegeId)).filter((k) => !isCollegeWide(k));
  const rows = await prisma.fieldOption.findMany({ where: { collegeId, kind: 'role_category', code: { in: keys } } });
  for (const [i, key] of keys.entries()) {
    const name = registry.must(key).name;
    const row = rows.find((r) => r.code === key);
    if (!row) await prisma.fieldOption.create({ data: { collegeId, kind: 'role_category', label: name, code: key, sortOrder: i - 100 } });
    else if (row.label !== name || row.archivedAt || row.sortOrder !== i - 100) {
      await prisma.fieldOption.update({ where: { id: row.id }, data: { label: name, archivedAt: null, sortOrder: i - 100 } });
      // Roles listed under its old name (Roles & access) take the module's.
      if (row.label !== name) await prisma.role.updateMany({ where: { collegeId, moduleKey: null, group: row.label }, data: { group: name } });
    }
  }
  ensuredUntil.set(collegeId, Date.now() + 60_000);
}

const categoryRows = async (collegeId: string, active: boolean) => {
  await ensureModuleCategories(collegeId);
  return prisma.fieldOption.findMany({
    where: { collegeId, kind: 'role_category', code: { not: null }, ...(active ? { archivedAt: null } : {}) },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { code: true, label: true },
  });
};

/** The college's role categories (removed ones aside), in order — with the module each is for (null = whole college). */
export async function roleCategories(collegeId: string) {
  return (await categoryRows(collegeId, true)).map((c) => ({ key: c.code!, name: c.label, module: isCollegeWide(c.code!) ? null : c.code! }));
}

/** Role categories by key → name (removed ones too — roles may still be in them). */
export async function categoryNames(collegeId: string) {
  return new Map<string, string>((await categoryRows(collegeId, false)).map((c) => [c.code!, c.label]));
}

/** Categories must be the college's own — or a module's key (its roles are in it) — kept in the list's order, no repeats; empty → none. */
export async function checkCategories(collegeId: string, categories: readonly string[] | null | undefined): Promise<string[]> {
  if (!categories?.length) return [];
  const keys = (await categoryRows(collegeId, false)).map((c) => c.code!);
  const picked = new Set(categories);
  for (const c of picked)
    if (!keys.includes(c) && isCollegeWide(c)) throw errors.validation('Pick from the college’s role categories (Dynamic fields → Role categories)', [{ path: 'categories', message: `Unknown category ${c}` }]);
  return [...keys.filter((k) => picked.has(k)), ...[...picked].filter((c) => !keys.includes(c))];
}

/** A role's categories: its module's (if it comes with one) plus the ones chosen for it. */
export const categoriesOf = (r: { moduleKey: string | null; categories: string[] }) => [...new Set([...(r.moduleKey ? [r.moduleKey] : []), ...r.categories])];

/** Where a role without a module of its own is listed in Roles & access: its first category, else Custom. */
export const groupForCategories = (categories: string[], names?: Map<string, string>) =>
  categories[0] ? names?.get(categories[0]) ?? registry.get(categories[0])?.name ?? categories[0] : 'Custom';

/** Names and roles in any of these modules (a role's own module or its chosen categories). */
export const roleInCategories = (cats: string[]): Prisma.RoleWhereInput => ({ OR: [{ moduleKey: { in: cats } }, { categories: { hasSome: cats } }] });

/** First visit for a kind → the college's names already in use (only if it has never had values for it). */
async function ensureSeeded(collegeId: string, kind: Kind) {
  if (!['role_name', 'degree_name', 'department_name', 'hall_name'].includes(kind)) return;
  const n = await prisma.fieldOption.count({ where: { collegeId, kind } });
  if (n) return;
  const roles = kind === 'role_name' ? await prisma.role.findMany({ where: { collegeId }, select: { name: true, moduleKey: true, categories: true }, orderBy: { createdAt: 'asc' } }) : [];
  const roleCategories = new Map(roles.map((r) => [r.name.trim(), categoriesOf(r)]));
  const inUse =
    kind === 'role_name'
      ? roles.map((r) => r.name)
      : kind === 'degree_name'
        ? (await prisma.degree.findMany({ where: { collegeId }, select: { name: true } })).map((x) => x.name)
        : kind === 'department_name'
          ? (await prisma.department.findMany({ where: { collegeId }, select: { name: true } })).map((x) => x.name)
          : (await prisma.hall.findMany({ where: { collegeId }, select: { name: true } })).map((x) => x.name);
  const seen = new Set<string>();
  const values = inUse.map((v) => v.trim()).filter((v) => {
    const k = v.toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  await prisma.fieldOption.createMany({ data: values.map((label, i) => ({ collegeId, kind, label, categories: roleCategories.get(label) ?? [], sortOrder: i })) });
}

/** Make sure a name typed in elsewhere (a new degree, department or role) is in its list — added, or brought back if removed. */
export async function rememberOption(collegeId: string, kind: Kind, label: string, actor?: AuditActor, categories?: string[]) {
  const name = label.trim();
  if (name.length < 2) return;
  await ensureSeeded(collegeId, kind);
  const hit = await prisma.fieldOption.findFirst({ where: { collegeId, kind, label: { equals: name, mode: 'insensitive' } } });
  // A role name takes the categories its role was saved with.
  if (hit && kind === 'role_name' && categories && categories.join() !== hit.categories.join()) await prisma.fieldOption.update({ where: { id: hit.id }, data: { categories } });
  if (hit && !hit.archivedAt) return;
  const row = hit
    ? await prisma.fieldOption.update({ where: { id: hit.id }, data: { archivedAt: null } })
    : await prisma.fieldOption.create({
        data: {
          collegeId,
          kind,
          label: name,
          code: CODED.has(kind) ? await newCode(collegeId, kind, name) : null,
          categories: kind === 'role_name' ? categories ?? [] : [],
          sortOrder: await nextSort(collegeId, kind),
          createdById: actor?.actorId ?? null,
        },
      });
  changed(collegeId, kind);
  if (actor) await audit(actor, { action: 'field_option.create', entityType: 'field_option', entityId: row.id, summary: `added the ${KINDS[kind].noun} “${row.label}”` });
}

/** How a value is matched: case-insensitively — skills by their key, so "JS" is JavaScript. */
const keyOf = (kind: Kind, v: string) => (kind === 'skill' ? skillKey(v) : v.trim().toLowerCase());

/** How many companies / drives / roles / students use each value. */
async function usage(collegeId: string, kind: Kind) {
  const m = new Map<string, { label: string; n: number }>();
  const add = (v: string | null | undefined) => {
    const k = v?.trim() ? keyOf(kind, v) : '';
    if (k) m.set(k, { label: m.get(k)?.label ?? v!.trim(), n: (m.get(k)?.n ?? 0) + 1 });
  };
  if (kind === 'skill') {
    // Students who list it on their placement registration (skills, tools, soft skills, project technologies).
    for (const r of await prisma.placementRegistration.findMany({ where: { collegeId }, select: { profile: true } })) {
      const keys = new Map<string, string>();
      for (const v of studentSkillNames(r.profile)) if (v.trim()) keys.set(skillKey(v), keys.get(skillKey(v)) ?? v.trim());
      for (const [k, label] of keys) m.set(k, { label: m.get(k)?.label ?? label, n: (m.get(k)?.n ?? 0) + 1 });
    }
    return m;
  }
  if (kind === 'industry') for (const c of await prisma.placementCompany.findMany({ where: { collegeId }, select: { industries: true } })) for (const v of new Set(c.industries)) add(v);
  else if (kind === 'role_name') for (const r of await prisma.role.findMany({ where: { collegeId }, select: { name: true } })) add(r.name);
  else if (kind === 'role_category') for (const r of await prisma.role.findMany({ where: { collegeId }, select: { moduleKey: true, categories: true } })) for (const c of categoriesOf(r)) add(c);
  else if (kind === 'degree_name') for (const d of await prisma.degree.findMany({ where: { collegeId }, select: { name: true } })) add(d.name);
  else if (kind === 'department_name') for (const d of await prisma.department.findMany({ where: { collegeId }, select: { name: true } })) add(d.name);
  else if (kind === 'hall_name') for (const x of await prisma.hall.findMany({ where: { collegeId }, select: { name: true } })) add(x.name);
  else if (kind === 'hall_type') for (const x of await prisma.hall.findMany({ where: { collegeId }, select: { kind: true } })) add(x.kind);
  else if (kind === 'hall_facility') for (const x of await prisma.hall.findMany({ where: { collegeId }, select: { facilities: true } })) for (const v of new Set(x.facilities)) add(v);
  else if (kind === 'hall_ready' || kind === 'hall_equipment')
    for (const x of await prisma.hallBooking.findMany({ where: { collegeId }, select: { needs: true } })) for (const v of new Set(x.needs)) add(v);
  else for (const d of await prisma.placementDrive.findMany({ where: { collegeId }, select: { roles: true, role: true } })) for (const v of new Set(d.roles.length ? d.roles : [d.role])) add(v);
  return m;
}

/** Admin list: every value with how often it's used; plus custom values in use that aren't in the list. */
/** A degree's code, from its short name: "B.E." → BE; if that's taken, BE2 … (here and in Academic Structure). */
async function newDegreeCode(collegeId: string, shortName: string) {
  const base = shortName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10).padEnd(2, 'X');
  const [degrees, named] = await Promise.all([prisma.degree.findMany({ where: { collegeId }, select: { code: true } }), prisma.fieldOption.findMany({ where: { collegeId, kind: 'degree_name', code: { not: null } }, select: { code: true } })]);
  const taken = new Set([...degrees.map((d) => d.code), ...named.map((o) => o.code!)]);
  let code = base;
  for (let i = 2; taken.has(code); i++) code = `${base}${i}`;
  return code;
}

export async function list(collegeId: string, kind: Kind) {
  await ensureSeeded(collegeId, kind);
  if (kind === 'degree_name' || kind === 'department_name') await linkFromStructure(collegeId);
  if (kind === 'role_category') await ensureModuleCategories(collegeId);
  const [rows, used] = await Promise.all([prisma.fieldOption.findMany({ where: { collegeId, kind }, orderBy: [{ archivedAt: 'asc' }, { label: 'asc' }] }), usage(collegeId, kind)]);
  // Role categories: the modules' own first, in the modules' order.
  if (kind === 'role_category') rows.sort((a, b) => Number(isBuiltIn(b)) - Number(isBuiltIn(a)) || (isBuiltIn(a) ? a.sortOrder - b.sortOrder : 0));
  const coded = CODED.has(kind);
  const deptRows = kind === 'degree_name' ? await prisma.fieldOption.findMany({ where: { collegeId, kind: 'department_name', archivedAt: null }, orderBy: { label: 'asc' }, select: { label: true, categories: true } }) : null;
  // A degree in Academic Structure: what it says there is what counts.
  const academic = new Map(kind === 'degree_name' ? (await prisma.degree.findMany({ where: { collegeId }, select: { name: true, shortName: true, code: true, level: true, durationYears: true } })).map((d) => [d.name.trim().toLowerCase(), d]) : []);
  // Facilities: how many the college has = what its halls add up to (each hall says how many it has).
  const inHalls = new Map<string, number>();
  if (kind === 'hall_facility')
    for (const h of await prisma.hall.findMany({ where: { collegeId }, select: { facilities: true, facilityCounts: true } }))
      for (const code of h.facilities) inHalls.set(code, (inHalls.get(code) ?? 0) + Number((h.facilityCounts as Record<string, number>)[code] ?? 1));
  const known = new Set(rows.map((r) => (coded ? (r.code ?? '').trim().toLowerCase() : keyOf(kind, r.label))));
  const custom = coded ? [] : [...used.entries()].filter(([k]) => !known.has(k));
  return {
    kind,
    label: KINDS[kind].label,
    usedBy: KINDS[kind].usedBy,
    items: rows.map((r) => ({
      id: r.id,
      label: r.label,
      code: r.code,
      categories: r.categories,
      quantity: kind === 'hall_facility' ? (r.code ? (inHalls.get(r.code) ?? 0) : 0) : r.quantity,
      // Role categories: the module it's for (null = the whole college).
      module: kind === 'role_category' && r.code && !isCollegeWide(r.code) ? r.code : null,
      // A module's own category: built in — it can't be renamed or removed.
      builtIn: isBuiltIn(r),
      // Degrees: their departments' names, and how many semesters.
      departments: kind === 'degree_name' ? (deptRows ?? []).filter((d) => d.categories.includes(r.id)).map((d) => d.label) : undefined,
      semesters: kind === 'degree_name' ? r.semesters : undefined,
      ...(kind === 'degree_name'
        ? (() => {
            const d = academic.get(r.label.trim().toLowerCase());
            return { shortName: d?.shortName ?? r.shortName, degreeCode: d?.code ?? r.code, level: d?.level ?? r.level, years: d?.durationYears ?? r.years, inStructure: !!d };
          })()
        : {}),
      archived: !!r.archivedAt,
      used: used.get(coded ? (r.code ?? '').trim().toLowerCase() : keyOf(kind, r.label))?.n ?? 0,
      updatedAt: r.updatedAt.toISOString(),
    })),
    // Typed in as “Custom” on a company / drive — the admin can add them to the list in one click.
    custom: custom.map(([, x]) => ({ label: x.label, used: x.n })),
    // Role names: the modules a name can belong to.
    categories: kind === 'role_name' ? await roleCategories(collegeId) : [],
    // Role categories: the modules theirs are for (names for the For column).
    modules: kind === 'role_category' ? await categoryModules(collegeId, rows) : [],
  };
}

/** The modules (Institution aside) with a role category: the college's, and any a category is still for. */
async function categoryModules(collegeId: string, rows: Array<{ code: string | null }>) {
  const keys = new Set([...(await enabledModules(collegeId)), ...rows.map((r) => r.code ?? '')].filter((k) => k && !isCollegeWide(k)));
  return [...keys].map((k) => ({ key: k, name: registry.get(k)!.name }));
}

/** Dropdown values (active only), alphabetical. Role names can be narrowed to categories (names in any of them). */
export async function options(collegeId: string, kind: Kind, category?: string) {
  await ensureSeeded(collegeId, kind);
  if (kind === 'degree_name' || kind === 'department_name') await linkFromStructure(collegeId);
  const cats = (category ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  const rows = await prisma.fieldOption.findMany({
    where: { collegeId, kind, archivedAt: null, ...(kind === 'role_name' && cats.length ? { categories: { hasSome: cats } } : {}) },
    orderBy: { label: 'asc' },
    select: { id: true, label: true, categories: true, code: true, shortName: true, level: true, years: true },
  });
  return {
    kind,
    /** Degrees: what's known of each, for Academic Structure's Add degree to start from. */
    details: kind === 'degree_name' ? Object.fromEntries(rows.filter((r) => r.shortName).map((r) => [r.label.trim().toLowerCase(), { shortName: r.shortName!, code: r.code ?? '', durationYears: r.years, level: r.level }])) : undefined,
    items: rows.map((r) => r.label),
    categories: Object.fromEntries(rows.filter((r) => r.categories.length).map((r) => [r.label, r.categories])),
    /** Each value's id (departments name their degrees by it). */
    ids: Object.fromEntries(rows.map((r) => [r.label, r.id])),
  };
}

export async function create(collegeId: string, input: z.infer<typeof createInput>, actor: AuditActor) {
  await ensureSeeded(collegeId, input.kind);
  const hit = await prisma.fieldOption.findFirst({ where: { collegeId, kind: input.kind, label: { equals: input.label, mode: 'insensitive' } } });
  if (hit && !hit.archivedAt) throw errors.validation(`“${hit.label}” is already in the list`, [{ path: 'label', message: 'Already in the list' }]);
  // Each module's category is built in — the ones added here are for the whole college.
  if (input.kind === 'role_category' && input.module) throw errors.validation('Each module’s category is built in — the ones you add are for the whole college', [{ path: 'module', message: 'Built in' }]);
  if (hit && isBuiltIn(hit)) throw errors.validation(`“${hit.label}” is a module’s category — pick another name`, [{ path: 'label', message: 'Name in use' }]);
  const categories = input.kind === 'role_name' ? await checkCategories(collegeId, input.categories) : [];
  const quantity = input.kind === 'hall_facility' ? input.quantity ?? null : null;
  const semesters = input.kind === 'degree_name' ? input.semesters ?? null : null;
  // Degrees: all of it is asked; the semesters follow the years, and the code is made here.
  if (input.kind === 'degree_name') {
    const missing = (['shortName', 'level', 'years'] as const).filter((k) => !input[k]);
    if (missing.length) throw errors.validation('Fill in the degree’s details', missing.map((path) => ({ path, message: 'Needed' })));
  }
  const degree = input.kind === 'degree_name' ? { shortName: input.shortName!, level: input.level!, years: input.years!, semesters: input.years! * 2, code: hit?.code ?? (await newDegreeCode(collegeId, input.shortName!)) } : null;
  const row = hit
    ? await prisma.fieldOption.update({ where: { id: hit.id }, data: { archivedAt: null, label: input.label, ...(degree ?? {}), ...(input.kind === 'role_name' ? { categories } : {}), ...(input.kind === 'hall_facility' ? { quantity } : {}), ...(input.kind === 'degree_name' && input.semesters !== undefined ? { semesters } : {}) } })
    : await prisma.fieldOption.create({
        data: {
          collegeId,
          kind: input.kind,
          label: input.label,
          code: CODED.has(input.kind) ? await newCode(collegeId, input.kind, input.label) : null,
          categories,
          quantity,
          semesters,
          ...(degree ?? {}),
          sortOrder: await nextSort(collegeId, input.kind),
          createdById: actor.actorId ?? null,
        },
      });
  await audit(actor, { action: 'field_option.create', entityType: 'field_option', entityId: row.id, summary: `added the ${KINDS[input.kind].noun} “${row.label}”` });
  changed(collegeId, input.kind);
  if (input.kind === 'degree_name' && input.departments) await setDegreeDepartments(collegeId, row.id, input.departments, actor);
  return list(collegeId, input.kind);
}

export async function update(collegeId: string, id: string, input: z.infer<typeof updateInput>, actor: AuditActor) {
  const row = await prisma.fieldOption.findFirst({ where: { id, collegeId } });
  if (!row) throw errors.notFound('Value');
  const kind = row.kind as Kind;
  // A module's own category stays as it is: the module's name, always there.
  if (isBuiltIn(row) && ((input.label && input.label !== row.label) || input.archived))
    throw errors.validation(`${row.label} is built in — a module’s category can’t be renamed or removed`, [{ path: input.label ? 'label' : 'archived', message: 'Built in' }]);
  if (input.label && input.label !== row.label) {
    const clash = await prisma.fieldOption.findFirst({ where: { collegeId, kind, id: { not: id }, label: { equals: input.label, mode: 'insensitive' } } });
    if (clash) throw errors.validation(`“${clash.label}” is already in the list`, [{ path: 'label', message: 'Already in the list' }]);
    await prisma.fieldOption.update({ where: { id }, data: { label: input.label } });
    // Rename everywhere it's used.
    if (kind === 'industry') {
      const companies = await prisma.placementCompany.findMany({ where: { collegeId, industries: { has: row.label } }, select: { id: true, industries: true } });
      for (const c of companies) {
        const industries = [...new Set(c.industries.map((x) => (x === row.label ? input.label! : x)))];
        await prisma.placementCompany.update({ where: { id: c.id }, data: { industries, industry: industries.join(', ') || null } });
      }
    } else if (kind === 'role_name') {
      // The role with that name takes the new one (College Admin keeps its name).
      await prisma.role.updateMany({ where: { collegeId, isLocked: false, name: row.label }, data: { name: input.label } });
    } else if (kind === 'degree_name') {
      await prisma.degree.updateMany({ where: { collegeId, name: row.label }, data: { name: input.label } });
      await prisma.lmsCourse.updateMany({ where: { collegeId, degreeName: row.label }, data: { degreeName: input.label } });
    } else if (kind === 'department_name') {
      await prisma.department.updateMany({ where: { collegeId, name: row.label }, data: { name: input.label } });
      await prisma.lmsCourse.updateMany({ where: { collegeId, departmentName: row.label }, data: { departmentName: input.label } });
    } else if (kind === 'hall_name') {
      await prisma.hall.updateMany({ where: { collegeId, name: row.label }, data: { name: input.label } });
    } else if (kind === 'role_category') {
      // Roles listed under it (Roles & access) take the new heading; roles keep the category by its code.
      await prisma.role.updateMany({ where: { collegeId, moduleKey: null, group: row.label }, data: { group: input.label } });
    } else if (CODED.has(kind)) {
      // Saved by code — the new name shows everywhere as it is.
    } else if (kind === 'skill') {
      const swap = (list: string[]) => [...new Set(list.map((x) => (x === row.label ? input.label! : x)))];
      for (const r of await prisma.placementRoleSkills.findMany({ where: { collegeId, skills: { has: row.label } } }))
        await prisma.placementRoleSkills.update({ where: { id: r.id }, data: { skills: swap(r.skills) } });
      for (const d of await prisma.placementDrive.findMany({ where: { collegeId, skills: { has: row.label } }, select: { id: true, skills: true } }))
        await prisma.placementDrive.update({ where: { id: d.id }, data: { skills: swap(d.skills) } });
    } else {
      const drives = await prisma.placementDrive.findMany({ where: { collegeId, OR: [{ roles: { has: row.label } }, { role: row.label }] }, select: { id: true, roles: true, role: true } });
      for (const d of drives) {
        const roles = [...new Set((d.roles.length ? d.roles : d.role ? [d.role] : []).map((x) => (x === row.label ? input.label! : x)))];
        await prisma.placementDrive.update({ where: { id: d.id }, data: { roles, role: roles.join(', ') || null } });
      }
      // A job role keeps its skill set under the new name.
      if (kind === 'job_role' && !(await prisma.placementRoleSkills.findFirst({ where: { collegeId, role: input.label } })))
        await prisma.placementRoleSkills.updateMany({ where: { collegeId, role: row.label }, data: { role: input.label } });
    }
    await audit(actor, { action: 'field_option.rename', entityType: 'field_option', entityId: id, summary: `renamed the ${KINDS[kind].noun} “${row.label}” to “${input.label}”` });
    changed(collegeId, kind);
  }
  if (input.archived !== undefined && input.archived !== !!row.archivedAt) {
    await prisma.fieldOption.update({ where: { id }, data: { archivedAt: input.archived ? new Date() : null } });
    await audit(actor, {
      action: input.archived ? 'field_option.remove' : 'field_option.restore',
      entityType: 'field_option',
      entityId: id,
      summary: `${input.archived ? 'removed' : 'restored'} the ${KINDS[kind].noun} “${input.label ?? row.label}”`,
    });
    changed(collegeId, kind);
  }
  if (kind === 'hall_facility' && input.quantity !== undefined && input.quantity !== row.quantity) {
    // Halls can't hold more of it than the college now has.
    if (input.quantity !== null && row.code) {
      const over = await prisma.hall.findMany({ where: { collegeId, facilities: { has: row.code } }, select: { name: true, facilityCounts: true } });
      const tooMany = over.filter((h) => Number((h.facilityCounts as Record<string, number>)[row.code!] ?? 1) > input.quantity!);
      if (tooMany.length) throw errors.validation(`${tooMany[0]!.name} has more ${row.label} than that — lower it there first`, [{ path: 'quantity', message: `${tooMany[0]!.name} has more` }]);
    }
    await prisma.fieldOption.update({ where: { id }, data: { quantity: input.quantity } });
    await audit(actor, { action: 'field_option.quantity', entityType: 'field_option', entityId: id, summary: `set the college’s ${row.label} to ${input.quantity ?? 'not counted'}` });
    changed(collegeId, kind);
  }
  if (kind === 'degree_name' && input.departments) await setDegreeDepartments(collegeId, id, input.departments, actor);
  if (kind === 'degree_name' && (input.shortName !== undefined || input.level !== undefined || input.years !== undefined)) {
    // In Academic Structure too: it takes the short name and level; its years stay as they are (they fix its batches).
    const inStructure = await prisma.degree.findFirst({ where: { collegeId, name: { equals: input.label ?? row.label, mode: 'insensitive' } }, select: { id: true, code: true } });
    const shortName = input.shortName ?? row.shortName;
    await prisma.fieldOption.update({
      where: { id },
      data: { shortName: input.shortName, level: input.level, ...(input.years && !inStructure ? { years: input.years, semesters: input.years * 2 } : {}), code: row.code ?? inStructure?.code ?? (shortName ? await newDegreeCode(collegeId, shortName) : null) },
    });
    if (inStructure) await prisma.degree.update({ where: { id: inStructure.id }, data: { shortName: input.shortName, level: input.level } });
    await audit(actor, { action: 'field_option.degree', entityType: 'field_option', entityId: id, summary: `updated the degree “${input.label ?? row.label}”` });
    changed(collegeId, kind);
  }
  if (kind === 'degree_name' && input.semesters !== undefined && input.semesters !== row.semesters) {
    await prisma.fieldOption.update({ where: { id }, data: { semesters: input.semesters } });
    await audit(actor, { action: 'field_option.semesters', entityType: 'field_option', entityId: id, summary: `set ${row.label} to ${input.semesters ? `${input.semesters} semester${input.semesters === 1 ? '' : 's'}` : 'no set number of semesters'}` });
    changed(collegeId, kind);
  }
  if (kind === 'role_name' && input.categories !== undefined) {
    const categories = await checkCategories(collegeId, input.categories);
    if (categories.join() !== row.categories.join()) {
      const names = await categoryNames(collegeId);
      await prisma.fieldOption.update({ where: { id }, data: { categories } });
      // The role with this name takes the categories too (one that comes with a module keeps that module).
      const roles = await prisma.role.findMany({ where: { collegeId, isLocked: false, name: { equals: input.label ?? row.label, mode: 'insensitive' } }, select: { id: true, moduleKey: true } });
      for (const r of roles) {
        const extra = categories.filter((c) => c !== r.moduleKey);
        await prisma.role.update({ where: { id: r.id }, data: { categories: extra, ...(r.moduleKey ? {} : { group: groupForCategories(extra, names) }) } });
      }
      const listed = categories.map((c) => names.get(c) ?? c).join(', ') || 'no category';
      await audit(actor, { action: 'field_option.category', entityType: 'field_option', entityId: id, summary: `put the ${KINDS[kind].noun} “${input.label ?? row.label}” in ${listed}` });
    }
  }
  return list(collegeId, kind);
}

/** Delete a value for good — only one nothing uses (a value in use can be removed from the dropdown instead). */
export async function remove(collegeId: string, id: string, actor: AuditActor) {
  const row = await prisma.fieldOption.findFirst({ where: { id, collegeId } });
  if (!row) throw errors.notFound('Value');
  const kind = row.kind as Kind;
  if (isBuiltIn(row)) throw errors.validation(`${row.label} is built in — a module’s category can’t be deleted`, [{ path: 'id', message: 'Built in' }]);
  const used = (await list(collegeId, kind)).items.find((x) => x.id === id)?.used ?? 0;
  if (used) throw errors.validation(`“${row.label}” is in use — remove it from the dropdown instead`, [{ path: 'id', message: 'In use' }]);
  await prisma.fieldOption.delete({ where: { id } });
  await audit(actor, { action: 'field_option.delete', entityType: 'field_option', entityId: id, summary: `deleted the ${KINDS[kind].noun} “${row.label}”` });
  changed(collegeId, kind);
  return list(collegeId, kind);
}

/**
 * A degree's departments (Dynamic fields → Degrees & departments): the names given — new ones join the list, removed
 * ones come back — and no others. A department taken off its last degree leaves the dropdowns (it isn't one of the
 * "Other departments"); it can be restored.
 */
export async function setDegreeDepartments(collegeId: string, degreeId: string, names: string[], actor: AuditActor) {
  const degree = await prisma.fieldOption.findFirst({ where: { id: degreeId, collegeId, kind: 'degree_name' } });
  if (!degree) throw errors.notFound('Degree');
  const want = [...new Map(names.map((n) => n.trim()).filter((n) => n.length >= 2).map((n) => [n.toLowerCase(), n])).values()];
  const rows = await prisma.fieldOption.findMany({ where: { collegeId, kind: 'department_name' } });
  const byName = (n: string) => rows.find((r) => r.label.trim().toLowerCase() === n.toLowerCase());
  for (const n of want) {
    const hit = byName(n);
    if (!hit) {
      await prisma.fieldOption.create({ data: { collegeId, kind: 'department_name', label: n, categories: [degreeId], sortOrder: await nextSort(collegeId, 'department_name'), createdById: actor.actorId ?? null } });
    } else if (!hit.categories.includes(degreeId) || hit.archivedAt) {
      await prisma.fieldOption.update({ where: { id: hit.id }, data: { categories: [...new Set([...hit.categories, degreeId])], archivedAt: null } });
    }
  }
  for (const r of rows.filter((r) => r.categories.includes(degreeId) && !want.some((n) => n.toLowerCase() === r.label.trim().toLowerCase()))) {
    const left = r.categories.filter((c) => c !== degreeId);
    await prisma.fieldOption.update({ where: { id: r.id }, data: { categories: left, ...(left.length ? {} : { archivedAt: new Date() }) } });
  }
  await audit(actor, { action: 'field_option.departments', entityType: 'field_option', entityId: degreeId, summary: `set the departments of ${degree.label}: ${want.join(', ') || 'none'}` });
}

/** A department made under a degree (Academic structure, Add person, bulk upload) is one of that degree's departments. */
export async function linkDepartment(collegeId: string, departmentName: string, degreeName: string) {
  const [deg, dep] = await Promise.all([
    prisma.fieldOption.findFirst({ where: { collegeId, kind: 'degree_name', label: { equals: degreeName.trim(), mode: 'insensitive' } }, select: { id: true } }),
    prisma.fieldOption.findFirst({ where: { collegeId, kind: 'department_name', label: { equals: departmentName.trim(), mode: 'insensitive' } }, select: { id: true, categories: true } }),
  ]);
  if (deg && dep && !dep.categories.includes(deg.id)) await prisma.fieldOption.update({ where: { id: dep.id }, data: { categories: [...dep.categories, deg.id] } });
}

/** Departments already under a degree in the college whose names aren't linked to any degree yet get linked (once). */
async function linkFromStructure(collegeId: string) {
  const unlinked = await prisma.fieldOption.findMany({ where: { collegeId, kind: 'department_name', categories: { isEmpty: true } }, select: { label: true } });
  if (!unlinked.length) return;
  const names = new Set(unlinked.map((u) => u.label.trim().toLowerCase()));
  const depts = await prisma.department.findMany({ where: { collegeId, degreeId: { not: null } }, select: { name: true, degree: { select: { name: true } } } });
  for (const d of depts) if (d.degree && names.has(d.name.trim().toLowerCase())) await linkDepartment(collegeId, d.name, d.degree.name);
}

/** Hall booking's lists, every value with its code (removed ones too — halls and bookings may still use them). */
export async function hallVocab(collegeId: string) {
  const kinds = ['hall_type', 'hall_facility', 'hall_ready', 'hall_equipment'] as const;
  const rows = await prisma.fieldOption.findMany({
    where: { collegeId, kind: { in: [...kinds] } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { kind: true, code: true, label: true, archivedAt: true, quantity: true },
  });
  const pick = (kind: string) => rows.filter((r) => r.kind === kind && r.code).map((r) => ({ code: r.code!, label: r.label, archived: !!r.archivedAt, quantity: r.quantity }));
  return { types: pick('hall_type'), facilities: pick('hall_facility'), ready: pick('hall_ready'), equipment: pick('hall_equipment') };
}
