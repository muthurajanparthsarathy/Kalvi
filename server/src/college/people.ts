import { ensureDegree, ensureDepartment, linkDepartmentBatch } from './structure.js';
import { placeInSection, syncLatestSection, takeOutOfSemester } from './section-history.js';
import { covers, nodeOf, seesNode, structureAccess, type Node } from './structure-access.js';
import { checkPlaces, placesInput, placesOf, setPlaces } from './places.js';
import type { AccountStatus, Gender, PersonKind, Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { tellModuleChange } from '../core/notifications.js';
import { signOutLive } from '../core/live.js';
import { auth } from '../auth/auth.js';
import { env } from '../config/env.js';
import { forTenant, prisma } from '../db/prisma.js';
import { positionOf } from '../core/academic.js';
import { withDepartmentTerms } from '../lib/batch.js';
import { audit, diff, type AuditActor } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import type { ParticipationDetail, ParticipationSummary } from '../core/modules/types.js';
import { cachedAccess, clearAccessCache, enabledModules, moduleMemberIds, type Access } from '../core/permissions/access.js';
import { COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { userScopeWhere } from '../core/permissions/scope.js';
import { termsFor } from '../core/terminology/terms.js';
import { categoriesOf, categoryNames, groupForCategories, isCollegeWide, roleInCategories } from './fields.js';
import { deriveBatch } from '../lib/batch.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { pageMeta, paginate } from '../lib/list.js';
import type { RequestContext } from '../middleware/context.js';
import { enqueue } from '../jobs/runner.js';
import { needStudentSeats, studentLicence } from '../core/licence.js';
import { activateQuietly, sendInvite } from '../services/invites.js';

type Ctx = RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };

// ───────────────────────────── Filters & listing ─────────────────────────────

/** A comma-separated query value ("a,b,c") or an array → a list; any one of them matches. */
const anyOf = <T extends z.ZodType>(item: T) => z.preprocess((v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v), z.array(item).max(100)).optional();
const ACCOUNT_STATUSES = ['NOT_INVITED', 'INVITED', 'ACTIVE', 'BOUNCED', 'DISABLED'] as const;

export const peopleFilters = z.object({
  q: z.string().trim().max(80).optional(),
  kind: z.enum(['STUDENT', 'FACULTY', 'STAFF']).optional(),
  /** Any of these kinds (a module's People page → Type). */
  kinds: anyOf(z.enum(['STUDENT', 'FACULTY', 'STAFF'])),
  /** students = students only; staff = everyone who isn't a student (faculty, admins, non-teaching…). */
  group: z.enum(['students', 'staff']).optional(),
  degreeId: z.string().optional(),
  departmentId: z.string().optional(),
  sectionId: z.string().optional(),
  batchId: z.string().optional(),
  batchLabel: z.string().max(20).optional(),
  status: z.enum(['NOT_INVITED', 'INVITED', 'ACTIVE', 'BOUNCED', 'DISABLED']).optional(),
  role: z.string().max(40).optional(),
  /** "<moduleKey>:<state>", e.g. placement:NOT_DECIDED */
  participation: z.string().max(60).optional(),
  // Multi-select filters (the directory's dropdowns): any of the listed values.
  degreeIds: anyOf(z.string().max(40)),
  departmentIds: anyOf(z.string().max(40)),
  batchLabels: anyOf(z.string().max(20)),
  statuses: anyOf(z.enum(ACCOUNT_STATUSES)),
  roles: anyOf(z.string().max(40)),
  participations: anyOf(z.string().max(60)),
  batchIds: anyOf(z.string().max(40)),
  sectionIds: anyOf(z.string().max(40)),
  /** Roll numbers (students) or employee IDs (staff), any of them. */
  codes: anyOf(z.string().max(40)),
  /** Staff: their designation, and full / part time — any of them. */
  designations: anyOf(z.string().max(80)),
  employments: anyOf(z.enum(['FULL_TIME', 'PART_TIME'])),
  /** Added in the last N days. */
  addedWithin: z.coerce.number().int().min(1).max(366).optional(),
  /** yes = has signed in at least once; no = never signed in yet (their account may still read Active). */
  signedIn: z.enum(['yes', 'no']).optional(),
});
export type PeopleFilters = z.infer<typeof peopleFilters>;

export const peopleQuery = peopleFilters.extend({
  view: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  /** Every column of the directory sorts: name, roll / employee ID, degree, department, batch, section, role, email, mobile, status. */
  sort: z.enum(['name', 'roll', 'lastActive', 'created', 'status', 'degree', 'department', 'batch', 'section', 'role', 'email', 'mobile']).default('name'),
  dir: z.enum(['asc', 'desc']).default('asc'),
});

/** `members`: a module's People page — those people (within the viewer's reach for `members.perm`), not People access. */
async function whereFor(ctx: Ctx, f: PeopleFilters, members?: { ids: string[]; perm: string }): Promise<Prisma.UserWhereInput> {
  const and: Prisma.UserWhereInput[] = [
    { collegeId: ctx.collegeId, deletedAt: null },
    members ? { AND: [{ id: { in: members.ids } }, userScopeWhere(ctx, members.perm)] } : userScopeWhere(ctx, 'core.people.view'),
  ];
  if (f.q) {
    and.push({
      OR: [
        { name: { contains: f.q, mode: 'insensitive' } },
        { email: { contains: f.q, mode: 'insensitive' } },
        { rollNumber: { contains: f.q, mode: 'insensitive' } },
        { employeeId: { contains: f.q, mode: 'insensitive' } },
        { mobile: { contains: f.q } },
      ],
    });
  }
  if (f.kind) and.push({ kind: f.kind });
  if (f.group === 'students') and.push({ kind: 'STUDENT' });
  if (f.group === 'staff') and.push({ OR: [{ kind: { not: 'STUDENT' } }, { kind: null }] });
  if (f.degreeId) and.push({ degreeId: f.degreeId });
  if (f.departmentId) and.push({ departmentId: f.departmentId });
  if (f.sectionId) and.push({ sectionId: f.sectionId });
  if (f.batchId) and.push({ batchId: f.batchId });
  if (f.batchLabel) and.push({ batch: { label: f.batchLabel } });
  if (f.status) and.push({ status: f.status });
  if (f.role) and.push({ userRoles: { some: { role: { key: f.role } } } });
  if (f.degreeIds?.length) and.push({ degreeId: { in: f.degreeIds } });
  if (f.departmentIds?.length) and.push({ departmentId: { in: f.departmentIds } });
  if (f.batchLabels?.length) and.push({ batch: { label: { in: f.batchLabels } } });
  if (f.statuses?.length) and.push({ status: { in: f.statuses } });
  if (f.roles?.length) and.push({ userRoles: { some: { role: { key: { in: f.roles } } } } });
  if (f.kinds?.length) and.push({ kind: { in: f.kinds } });
  if (f.batchIds?.length) and.push({ batchId: { in: f.batchIds } });
  if (f.sectionIds?.length) and.push({ sectionId: { in: f.sectionIds } });
  if (f.codes?.length) and.push({ OR: [{ rollNumber: { in: f.codes } }, { employeeId: { in: f.codes } }] });
  if (f.designations?.length) and.push({ designation: { in: f.designations } });
  if (f.employments?.length) and.push({ employment: { in: f.employments } });
  if (f.addedWithin) and.push({ createdAt: { gte: new Date(clock.now().getTime() - f.addedWithin * 86_400_000) } });
  // Every signed-in request stamps lastActiveAt — never set = never signed in.
  if (f.signedIn) and.push({ lastActiveAt: f.signedIn === 'yes' ? { not: null } : null });
  // Participation: "<moduleKey>:<state>"; several states match anyone in any of them.
  const states = [...(f.participation ? [f.participation] : []), ...(f.participations ?? [])];
  if (states.length) {
    const ids = new Set<string>();
    for (const one of states) {
      const [moduleKey, state] = one.split(':');
      const m = moduleKey ? registry.get(moduleKey) : undefined;
      if (!m?.hooks?.participationFilter || !state || !ctx.access.modules.includes(m.key)) throw errors.badRequest('Unknown participation filter');
      for (const id of await m.hooks.participationFilter(ctx.collegeId, state)) ids.add(id);
    }
    and.push({ id: { in: [...ids] } });
  }
  return { AND: and };
}

const ORDER: Record<string, (dir: 'asc' | 'desc') => Prisma.UserOrderByWithRelationInput[]> = {
  name: (d) => [{ name: d }],
  roll: (d) => [{ rollNumber: { sort: d, nulls: 'last' } }, { employeeId: { sort: d, nulls: 'last' } }],
  lastActive: (d) => [{ lastActiveAt: { sort: d, nulls: 'last' } }],
  created: (d) => [{ createdAt: d }],
  status: (d) => [{ status: d }, { name: 'asc' }],
  degree: (d) => [{ degree: { shortName: d } }, { department: { code: 'asc' } }, { name: 'asc' }],
  department: (d) => [{ department: { code: d } }, { name: 'asc' }],
  batch: (d) => [{ batch: { admissionYear: d } }, { name: 'asc' }],
  section: (d) => [{ section: { name: d } }, { name: 'asc' }],
  email: (d) => [{ email: d }],
  mobile: (d) => [{ mobile: { sort: d, nulls: 'last' } }, { name: 'asc' }],
  // Roles are a list per person — listPeople sorts by the first role itself; exports fall back to name.
  role: () => [{ name: 'asc' }],
};

/**
 * Sorts Prisma can't express, done here over everyone matching, then one page of them: role (the role shown first, or
 * the designation; no role last) and status as the directory shows it — Active (anything not switched off) / Inactive.
 * Ties go by name.
 */
async function pageInMemory(where: Prisma.UserWhereInput, q: z.infer<typeof peopleQuery>) {
  const all = await prisma.user.findMany({ where, select: { id: true, name: true, status: true, designation: true, userRoles: { select: { role: { select: { name: true } } } } }, take: 20_000 });
  type U = (typeof all)[number];
  const keyOf: (u: U) => string = q.sort === 'role' ? (u) => (u.userRoles[0]?.role.name ?? u.designation ?? '').toLowerCase() : (u) => (u.status === 'DISABLED' ? 'inactive' : 'active');
  const sign = q.dir === 'asc' ? 1 : -1;
  all.sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (!ka !== !kb) return ka ? -1 : 1; // nothing to sort by → last, either way
    return sign * ka.localeCompare(kb) || a.name.localeCompare(b.name);
  });
  const { skip, take } = paginate(q);
  const ids = all.slice(skip, skip + take).map((u) => u.id);
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: ROW_SELECT });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)!).filter(Boolean);
}

const ROW_SELECT = {
  id: true,
  name: true,
  image: true,
  email: true,
  kind: true,
  status: true,
  rollNumber: true,
  employeeId: true,
  designation: true,
  mobile: true,
  lastActiveAt: true,
  createdAt: true,
  degreeId: true,
  departmentId: true,
  batchId: true,
  sectionId: true,
  degree: { select: { shortName: true, durationYears: true } },
  department: { select: { code: true, name: true } },
  section: { select: { name: true } },
  batch: { select: { label: true, admissionYear: true } },
  moduleAccess: { select: { moduleKey: true, enabled: true } },
  userRoles: { select: { role: { select: { key: true, name: true, personKind: true } } } },
} satisfies Prisma.UserSelect;

/** Participation summaries for a page of people, from every enabled module. */
async function participationFor(collegeId: string, modules: string[], ids: string[]) {
  const out: Record<string, Record<string, ParticipationSummary>> = {};
  for (const key of modules) {
    const m = registry.get(key);
    if (!m?.hooks?.participationMany || !ids.length) continue;
    out[key] = await m.hooks.participationMany(collegeId, ids);
  }
  return out;
}

export async function listPeople(ctx: Ctx, q: z.infer<typeof peopleQuery>, members?: { ids: string[]; perm: string }) {
  const filters = await resolveView(ctx, q.view, q);
  const where = await whereFor(ctx, filters, members);
  // The Sign-in filter's counts: the other filters (and search) as they are, signed in or not.
  const rest = await whereFor(ctx, { ...filters, signedIn: undefined }, members);
  const [total, users, signedInYes, signedInNo] = await Promise.all([
    prisma.user.count({ where }),
    q.sort === 'role' || q.sort === 'status' ? pageInMemory(where, q) : prisma.user.findMany({ where, select: ROW_SELECT, orderBy: ORDER[q.sort]!(q.dir), ...paginate(q) }),
    prisma.user.count({ where: { AND: [rest, { lastActiveAt: { not: null } }] } }),
    prisma.user.count({ where: { AND: [rest, { lastActiveAt: null }] } }),
  ]);
  const parts = await participationFor(ctx.collegeId, ctx.access.modules, users.map((u) => u.id));
  return {
    signedInCounts: { yes: signedInYes, no: signedInNo },
    items: users.map((u) => ({
      id: u.id,
      name: u.name,
      image: u.image ?? null,
      email: u.email,
      kind: u.kind,
      status: u.status,
      code: u.rollNumber ?? u.employeeId ?? null,
      programme: u.kind === 'STUDENT' ? [u.degree?.shortName, u.department?.code, u.section?.name].filter(Boolean).join(' · ') : [u.designation, u.department?.code].filter(Boolean).join(' · '),
      batch: u.batch?.label ?? null,
      degree: u.degree?.shortName ?? null,
      department: u.department ? { code: u.department.code, name: u.department.name } : null,
      section: u.section?.name ?? null,
      designation: u.designation ?? null,
      mobile: u.mobile ?? null,
      // Their own role first (Hall Incharge, Class Advisor …), the default role for their kind last.
      roles: [...u.userRoles].sort((a, b) => Number(!!a.role.personKind) - Number(!!b.role.personKind)).map((r) => r.role.name),
      /** Ids and role keys, so a report's filters can list only related values. */
      degreeId: u.degreeId ?? null,
      departmentId: u.departmentId ?? null,
      batchId: u.batchId ?? null,
      sectionId: u.sectionId ?? null,
      roleKeys: u.userRoles.map((r) => r.role.key),
      lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
      modules: Object.fromEntries(
        ctx.access.modules.map((k) => [
          k,
          {
            access: u.moduleAccess.find((a) => a.moduleKey === k)?.enabled !== false,
            participation: parts[k]?.[u.id] ?? null,
          },
        ]),
      ),
    })),
    ...pageMeta(q, total),
    filters,
  };
}

/** The modules with a People page, and the permission resource behind it (view, create, edit, delete, approve, export). */
export const MODULE_PEOPLE: Record<string, string> = { hall: 'hall.people', placement: 'placement.people', lms: 'lms.people' };
const PEOPLE_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;

/**
 * Acting from a module's People page (`?via=hall`): that module's People permissions stand in for Institution People's
 * — Hall booking → People → Edit lets you edit, and so on — reaching only the people in the module. Approve there is
 * making someone active / inactive (Institution People ties that to Delete). Adding or editing someone means picking
 * their degree and department, so the structure can be read.
 */
export async function viaAccess(ctx: Ctx, moduleKey: string): Promise<Access> {
  const resource = MODULE_PEOPLE[moduleKey];
  if (!resource) throw errors.notFound('Page');
  if (!ctx.access.modules.includes(moduleKey) || ctx.user.kind === 'STUDENT' || !ctx.access.perms.has(`${resource}.view`)) throw errors.forbidden('You can’t see this module’s people');
  const perms = new Map([...ctx.access.perms].filter(([k]) => !k.startsWith('core.people.')));
  for (const a of PEOPLE_ACTIONS) {
    const scope = ctx.access.perms.get(`${resource}.${a}`);
    if (scope) perms.set(`core.people.${a}`, scope);
  }
  if ((perms.has('core.people.create') || perms.has('core.people.edit')) && !perms.has('core.structure.view')) perms.set('core.structure.view', 'COLLEGE');
  return { ...ctx.access, perms, peopleCategories: null, peopleIds: null, peopleVia: { module: moduleKey, ids: await moduleMemberIds(ctx.collegeId, moduleKey) } };
}

/** Making someone active / inactive: Delete in Institution People, Approve on a module's People page. */
const activeKey = (ctx: Ctx) => (ctx.access.peopleVia ? 'core.people.approve' : 'core.people.delete');

/** A role belongs to a module's People page when it's in the module's category (Hall booking, Placement …). */
async function worksIn(_collegeId: string, role: { id: string; moduleKey: string | null; categories: string[] }, moduleKey: string) {
  return categoriesOf(role).includes(moduleKey);
}

/**
 * A module's People page (Hall booking → People, Placement → People): everyone active in it, with how many students and
 * staff, searched and paged like the directory. Staff only (students have their own pages in a module).
 */
export async function modulePeople(ctx: Ctx, moduleKey: string, q: z.infer<typeof peopleQuery>) {
  const perm = MODULE_PEOPLE[moduleKey] && `${MODULE_PEOPLE[moduleKey]}.view`;
  if (!perm) throw errors.notFound('Page');
  if (!ctx.access.modules.includes(moduleKey) || ctx.user.kind === 'STUDENT' || !ctx.access.perms.has(perm)) throw errors.forbidden('You can’t see this module’s people');
  // The College Admin runs every module but isn't one of its people — not listed in a module's People.
  const admins = new Set((await prisma.userRole.findMany({ where: { collegeId: ctx.collegeId, role: { key: 'college_admin' } }, select: { userId: true } })).map((r) => r.userId));
  const members = { ids: (await moduleMemberIds(ctx.collegeId, moduleKey)).filter((id) => !admins.has(id)), perm };
  const [page, students, staff, shown] = await Promise.all([
    listPeople(ctx, q, members),
    prisma.user.count({ where: await whereFor(ctx, { q: q.q, group: 'students' }, members) }),
    prisma.user.count({ where: await whereFor(ctx, { q: q.q, group: 'staff' }, members) }),
    // Everyone this tab and search hold — each filter lists what they have, with how many.
    prisma.user.findMany({
      where: await whereFor(ctx, { q: q.q, group: q.group }, members),
      select: {
        name: true,
        kind: true,
        rollNumber: true,
        employeeId: true,
        designation: true,
        employment: true,
        degree: { select: { id: true, shortName: true, name: true } },
        department: { select: { id: true, code: true, name: true, degreeId: true } },
        userRoles: { select: { role: { select: { key: true, name: true } } } },
      },
    }),
  ]);
  // Each filter's options come from the people every OTHER filter lets through — pick a department, and Type, Role,
  // Designation … list only what that department's people have, with their counts. What's picked stays (at 0).
  type U = (typeof shown)[number];
  const has = (list: string[] | undefined, v: string | null | undefined) => !list?.length || (!!v && list.includes(v));
  const tests = {
    roles: (u: U) => !q.roles?.length || u.userRoles.some((r) => q.roles!.includes(r.role.key)),
    kinds: (u: U) => has(q.kinds, u.kind),
    degrees: (u: U) => has(q.degreeIds, u.degree?.id),
    departments: (u: U) => has(q.departmentIds, u.department?.id),
    codes: (u: U) => !q.codes?.length || (!!u.rollNumber && q.codes.includes(u.rollNumber)) || (!!u.employeeId && q.codes.includes(u.employeeId)),
    designations: (u: U) => has(q.designations, u.designation),
    employments: (u: U) => has(q.employments, u.employment),
  };
  type Facet = keyof typeof tests;
  const others = (skip: Facet) => shown.filter((u) => (Object.keys(tests) as Facet[]).every((k) => k === skip || tests[k](u)));
  const roles = new Map<string, { key: string; name: string; count: number }>();
  for (const u of others('roles')) for (const { role } of u.userRoles) roles.set(role.key, { key: role.key, name: role.name, count: (roles.get(role.key)?.count ?? 0) + 1 });
  const kinds = new Map<string, number>();
  for (const u of others('kinds')) if (u.kind) kinds.set(u.kind, (kinds.get(u.kind) ?? 0) + 1);
  const degrees = new Map<string, { id: string; shortName: string; name: string; count: number }>();
  for (const u of others('degrees')) if (u.degree) degrees.set(u.degree.id, { ...u.degree, count: (degrees.get(u.degree.id)?.count ?? 0) + 1 });
  const departments = new Map<string, { id: string; code: string; name: string; degreeId: string | null; count: number }>();
  for (const u of others('departments')) if (u.department) departments.set(u.department.id, { ...u.department, count: (departments.get(u.department.id)?.count ?? 0) + 1 });
  const designations = new Map<string, number>();
  for (const u of others('designations')) if (u.designation?.trim()) designations.set(u.designation, (designations.get(u.designation) ?? 0) + 1);
  const employments = new Map<string, number>();
  for (const u of others('employments')) if (u.employment) employments.set(u.employment, (employments.get(u.employment) ?? 0) + 1);
  const codes: Array<{ code: string; name: string }> = [];
  for (const u of others('codes')) {
    const code = u.kind === 'STUDENT' ? u.rollNumber : u.employeeId;
    if (code) codes.push({ code, name: u.name });
  }
  // Picked, but nobody left with it: still listed, so it can be taken off.
  const all = (m: Map<string, number>, picked: string[] | undefined) => {
    for (const v of picked ?? []) if (!m.has(v)) m.set(v, 0);
    return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value));
  };
  for (const key of q.roles ?? []) if (!roles.has(key)) { const r = shown.flatMap((u) => u.userRoles).find((x) => x.role.key === key)?.role; if (r) roles.set(key, { ...r, count: 0 }); }
  for (const id of q.degreeIds ?? []) if (!degrees.has(id)) { const g = shown.find((u) => u.degree?.id === id)?.degree; if (g) degrees.set(id, { ...g, count: 0 }); }
  for (const id of q.departmentIds ?? []) if (!departments.has(id)) { const x = shown.find((u) => u.department?.id === id)?.department; if (x) departments.set(id, { ...x, count: 0 }); }
  return {
    ...page,
    counts: { students, staff, all: students + staff },
    facets: {
      roles: [...roles.values()].sort((a, b) => a.name.localeCompare(b.name)),
      kinds: all(kinds, q.kinds).map((x) => ({ kind: x.value, count: x.count })),
      degrees: [...degrees.values()].sort((a, b) => a.shortName.localeCompare(b.shortName)),
      departments: [...departments.values()].sort((a, b) => a.code.localeCompare(b.code)),
      designations: all(designations, q.designations),
      employments: all(employments, q.employments),
      // Roll numbers (students) or employee IDs (staff), with names — the Roll number / Employee ID filter.
      codes: codes.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
    },
  };
}

/**
 * Roll numbers (students) or employee IDs (staff) of the people the other filters leave, with names — the directory's
 * Roll number / Employee ID filter lists them.
 */
export const codesQuery = peopleFilters.pick({ group: true, degreeIds: true, departmentIds: true, batchIds: true, sectionIds: true, roles: true });
export async function peopleCodes(ctx: Ctx, f: z.infer<typeof codesQuery>) {
  const staff = f.group === 'staff';
  const where = await whereFor(ctx, { ...f, group: staff ? 'staff' : 'students' });
  const users = await prisma.user.findMany({
    where: { AND: [where, staff ? { employeeId: { not: null } } : { rollNumber: { not: null } }] },
    select: { rollNumber: true, employeeId: true, name: true, department: { select: { code: true } } },
    orderBy: staff ? { employeeId: 'asc' } : { rollNumber: 'asc' },
    take: 10_000,
  });
  return { items: users.map((u) => ({ code: (staff ? u.employeeId : u.rollNumber)!, name: u.name, department: u.department?.code ?? null })) };
}

// ───────────────────────────── Saved views ─────────────────────────────

type ViewDef = { id: string; name: string; filters: PeopleFilters; builtIn?: boolean; shared?: boolean };

async function builtInViews(ctx: Ctx): Promise<ViewDef[]> {
  const t = await termsFor(ctx.collegeId);
  const views: ViewDef[] = [
    { id: 'students', name: `All ${t('label.student', { plural: true, lower: true })}`, filters: { kind: 'STUDENT' }, builtIn: true },
    { id: 'faculty', name: t('label.staff', { plural: true }) === 'Staff' ? 'Faculty' : t('label.staff', { plural: true }), filters: { kind: 'FACULTY' }, builtIn: true },
  ];
  if (ctx.access.perms.has('core.people.view') && ctx.access.perms.get('core.people.view') === 'COLLEGE') views.push({ id: 'staff', name: 'Non-teaching staff', filters: { kind: 'STAFF' }, builtIn: true });
  return views;
}

/** Small counts for the People header, within what this person can see. */
/** Directory totals; with `group`, `inGroup` holds the same account counts for students or staff only. */
export async function peopleSummary(ctx: Ctx, group?: 'students' | 'staff') {
  const base = await whereFor(ctx, {});
  const count = (extra: Prisma.UserWhereInput) => prisma.user.count({ where: { AND: [base, extra] } });
  // `recent` = added in the last 30 days (the directory's "Recently added" tile).
  const since = new Date(clock.now().getTime() - 30 * 86_400_000);
  const accounts = (scope: Prisma.UserWhereInput) =>
    Promise.all([count(scope), count({ AND: [scope, { status: 'ACTIVE' }] }), count({ AND: [scope, { status: { in: ['NOT_INVITED', 'INVITED', 'BOUNCED'] } }] }), count({ AND: [scope, { status: 'DISABLED' }] }), count({ AND: [scope, { createdAt: { gte: since } }] })]).then(([total, active, pending, inactive, recent]) => ({ total, active, pending, inactive, recent }));
  const groupScope: Prisma.UserWhereInput | null = group === 'students' ? { kind: 'STUDENT' } : group === 'staff' ? { OR: [{ kind: { not: 'STUDENT' } }, { kind: null }] } : null;
  const [all, students, faculty, staff, inGroup] = await Promise.all([accounts({}), count({ kind: 'STUDENT' }), count({ kind: 'FACULTY' }), count({ kind: 'STAFF' }), groupScope ? accounts(groupScope) : null]);
  return { ...all, students, faculty, staff, ...(inGroup ? { inGroup } : {}) };
}

export async function listViews(ctx: Ctx) {
  const builtIn = await builtInViews(ctx);
  const saved = await prisma.savedView.findMany({ where: { collegeId: ctx.collegeId, resource: 'people', OR: [{ userId: null }, { userId: ctx.userId }] }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  const all: ViewDef[] = [...builtIn, ...saved.map((v) => ({ id: v.id, name: v.name, filters: v.filters as PeopleFilters, shared: v.userId === null }))];
  const withCounts = [];
  for (const v of all) {
    try {
      withCounts.push({ ...v, count: await prisma.user.count({ where: await whereFor(ctx, v.filters) }) });
    } catch {
      // A view referencing a module that's no longer enabled is skipped.
    }
  }
  return withCounts;
}

async function resolveView(ctx: Ctx, viewId: string | undefined, q: PeopleFilters): Promise<PeopleFilters> {
  const explicit = peopleFilters.parse(q);
  if (!viewId) return explicit;
  const builtIn = (await builtInViews(ctx)).find((v) => v.id === viewId);
  const saved = builtIn ? null : await prisma.savedView.findFirst({ where: { id: viewId, collegeId: ctx.collegeId, OR: [{ userId: null }, { userId: ctx.userId }] } });
  const base = builtIn?.filters ?? (saved?.filters as PeopleFilters | undefined) ?? {};
  // Explicit filters refine the view.
  return { ...base, ...Object.fromEntries(Object.entries(explicit).filter(([, v]) => v !== undefined)) };
}

export const viewInput = z.object({ name: z.string().trim().min(2).max(40), filters: peopleFilters, shared: z.boolean().default(false) });

export async function createView(ctx: Ctx, input: z.infer<typeof viewInput>) {
  const count = await prisma.savedView.count({ where: { collegeId: ctx.collegeId, resource: 'people' } });
  return prisma.savedView.create({ data: { collegeId: ctx.collegeId, userId: input.shared ? null : ctx.userId, resource: 'people', name: input.name, filters: input.filters as Prisma.InputJsonValue, sortOrder: count, createdAt: clock.now() } });
}

export async function deleteView(ctx: Ctx, id: string) {
  const v = await prisma.savedView.findFirst({ where: { id, collegeId: ctx.collegeId } });
  if (!v) throw errors.notFound('View');
  if (v.userId && v.userId !== ctx.userId) throw errors.forbidden();
  if (!v.userId && !ctx.access.perms.has('core.people.edit')) throw errors.forbidden();
  await prisma.savedView.delete({ where: { id } });
  return { ok: true };
}

// ───────────────────────────── Person detail ─────────────────────────────

async function personInScope(ctx: Ctx, id: string, perm = 'core.people.view') {
  const u = await prisma.user.findFirst({ where: { AND: [{ id, collegeId: ctx.collegeId, deletedAt: null }, userScopeWhere(ctx, perm)] } });
  if (!u) throw errors.notFound('Person');
  return u;
}

export async function getPerson(ctx: Ctx, id: string) {
  await personInScope(ctx, id);
  const u = await prisma.user.findUniqueOrThrow({
    where: { id },
    include: {
      degree: true,
      department: true,
      section: { include: { advisor: { select: { name: true } } } },
      batch: { include: { terms: true, departmentTerms: true } },
      moduleAccess: true,
      userRoles: { include: { role: { select: { id: true, key: true, name: true } } } },
      permissionOverrides: { select: { permissionKey: true, effect: true } },
    },
  });
  const pos = u.batch && u.degree ? positionOf({ admissionYear: u.batch.admissionYear, terms: withDepartmentTerms(u.batch.terms, u.batch.departmentTerms.filter((d) => d.departmentId === u.departmentId)) }, u.degree.durationYears) : null;
  const participation: Array<{ key: string; name: string; color: string; icon: string; access: boolean; detail: ParticipationDetail | null }> = [];
  // What they can really use: the module is on for them and their roles (less what was taken away) give them something there.
  const theirs = await cachedAccess(ctx.collegeId, u);
  const theirKeys = [...theirs.perms.keys()];
  // Each module's detail at the same time (each is its own database round trips).
  const rows = await Promise.all(
    ctx.access.modules.map(async (key) => {
      const m = registry.get(key);
      if (!m) return null;
      const access = theirs.modules.includes(key) && theirKeys.some((p) => p.startsWith(`${key}.`));
      const detail = m.hooks?.participationDetail ? await m.hooks.participationDetail(ctx.collegeId, u.id, { userId: ctx.userId, perms: ctx.access.perms, anchors: ctx.access.anchors }) : null;
      return { key, name: m.name, color: m.color, icon: m.icon, access, detail };
    }),
  );
  // Institution core first — on for them unless switched off (a role without it), with something they can do there.
  const core = registry.get('core');
  if (core) participation.push({ key: 'core', name: core.name, color: core.color, icon: core.icon, access: theirKeys.some((p) => p.startsWith('core.')), detail: null });
  for (const r of rows) if (r) participation.push(r);
  const notEnabled = registry.modules().filter((m) => !ctx.access.modules.includes(m.key)).map((m) => m.name);
  return {
    id: u.id,
    name: u.name,
    image: u.image ?? null,
    initial: u.initial,
    email: u.email,
    mobile: u.mobile,
    gender: u.gender,
    kind: u.kind,
    status: u.status,
    rollNumber: u.rollNumber,
    employeeId: u.employeeId,
    designation: u.designation,
    employment: u.employment,
    hallThings: u.hallThings,
    admissionYear: u.admissionYear,
    invitedAt: u.invitedAt?.toISOString() ?? null,
    activatedAt: u.activatedAt?.toISOString() ?? null,
    lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
    academic: {
      degree: u.degree ? { id: u.degree.id, shortName: u.degree.shortName, name: u.degree.name } : null,
      department: u.department ? { id: u.department.id, code: u.department.code, name: u.department.name } : null,
      section: u.section ? { id: u.section.id, name: u.section.name, advisor: u.section.advisor?.name ?? null } : null,
      batch: u.batch ? { id: u.batch.id, label: u.batch.label } : null,
      semester: pos?.status === 'ACTIVE' ? pos.semester : null,
      finalYear: pos?.isFinalYear ?? false,
    },
    roles: u.userRoles.map((r) => r.role),
    permissionOverrides: {
      grant: u.permissionOverrides.filter((o) => o.effect === 'GRANT').map((o) => o.permissionKey),
      revoke: u.permissionOverrides.filter((o) => o.effect === 'REVOKE').map((o) => o.permissionKey),
    },
    /** Academic structure places set on them (only these, when any) — People → Permissions → Academic structure → Where. */
    places: u.kind === 'STUDENT' ? [] : await placesOf(ctx.collegeId, u.id),
    participation,
    /** Modules switched off for them (Institution core included) — the Edit form shows these as Off. */
    modulesOff: u.moduleAccess.filter((a) => !a.enabled).map((a) => a.moduleKey),
    notEnabled,
    can: {
      edit: ctx.access.perms.has('core.people.edit'),
      invite: ctx.access.perms.has('core.people.edit') && u.status !== 'ACTIVE' && u.status !== 'DISABLED',
      resetPassword: ctx.access.perms.has('core.people.edit') && u.status === 'ACTIVE',
      deactivate: ctx.access.perms.has(activeKey(ctx)) && u.status !== 'DISABLED',
    },
  };
}

export async function checkCode(ctx: Ctx, field: 'rollNumber' | 'employeeId', value: string, excludeId?: string) {
  const v = value.trim().toUpperCase();
  if (!v) return { available: false };
  const taken = await prisma.user.findFirst({ where: { collegeId: ctx.collegeId, [field]: v, NOT: excludeId ? { id: excludeId } : undefined }, select: { name: true } });
  return { available: !taken, takenBy: taken ? taken.name : null };
}

export async function checkEmail(email: string, excludeId?: string) {
  const taken = await prisma.user.findFirst({ where: { email: email.trim().toLowerCase(), NOT: excludeId ? { id: excludeId } : undefined }, select: { id: true } });
  return { available: !taken };
}

// ───────────────────────────── Create / update ─────────────────────────────

const permissionOverrides = z.object({ grant: z.array(z.string()).max(300).default([]), revoke: z.array(z.string()).max(300).default([]) });

/** Check a person's permission changes: same permission as assigning roles; keys must exist and be usable. Returns the rows to store. */
async function overrideRows(ctx: Ctx, userId: string, o: z.infer<typeof permissionOverrides>) {
  if ((o.grant.length || o.revoke.length) && !ctx.access.perms.has('core.roles.edit')) throw errors.forbidden('Only people who can edit roles can change individual permissions');
  const valid = new Set(registry.permissionKeys(await enabledModules(ctx.collegeId)));
  const bad = [...o.grant, ...o.revoke].find((k) => !valid.has(k));
  if (bad) throw errors.validation('Unknown permission', [{ path: 'permissions', message: `${bad} isn’t available in this college` }]);
  const grant = [...new Set(o.grant)];
  const revoke = [...new Set(o.revoke)].filter((k) => !grant.includes(k));
  return [...grant.map((k) => ({ collegeId: ctx.collegeId, userId, permissionKey: k, effect: 'GRANT' })), ...revoke.map((k) => ({ collegeId: ctx.collegeId, userId, permissionKey: k, effect: 'REVOKE' }))];
}

/** Places need Roles & access → edit (like individual permissions); students have none. */
async function checkedPlaces(ctx: Ctx, kind: string | null | undefined, input: z.infer<typeof placesInput>) {
  if (!ctx.access.perms.has('core.roles.edit')) throw errors.forbidden('Only people who can edit roles can set Academic structure places');
  if (!input.length) return [];
  if (kind === 'STUDENT') throw errors.validation('Students don’t get Academic structure places', [{ path: 'places', message: 'Not for students' }]);
  return checkPlaces(ctx.collegeId, input);
}

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[^\d+]/g, ''))
  .refine((v) => v === '' || /^(\+?91)?[6-9]\d{9}$/.test(v), 'Enter a 10-digit Indian mobile number')
  .transform((v) => (v ? `+91 ${v.slice(-10, -5)} ${v.slice(-5)}` : null));

export const personInput = z
  .object({
    kind: z.enum(['STUDENT', 'FACULTY', 'STAFF']),
    name: z.string().trim().min(2, 'Enter the name').max(80),
    initial: z.string().trim().max(10).optional().default(''),
    gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional(),
    rollNumber: z.string().trim().toUpperCase().max(20).optional().default(''),
    employeeId: z.string().trim().toUpperCase().max(20).optional().default(''),
    designation: z.string().trim().max(80).optional().default(''),
    /** Staff: full time or part time. */
    employment: z.enum(['FULL_TIME', 'PART_TIME']).optional().nullable(),
    /** Hall tasks this person can do (thing codes like CLEANING, AC) — pre-fills the hall support-team picker. */
    hallThings: z.array(z.string().trim().max(40)).max(40).optional().default([]),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    mobile: phone.optional(),
    degreeId: z.string().optional().nullable(),
    departmentId: z.string().optional().nullable(),
    sectionId: z.string().optional().nullable(),
    admissionYear: z.coerce.number().int().min(1990).max(2100).optional().nullable(),
    /** Start year of the batch (cohort). Defaults to the admission year; differs for lateral entry. */
    batchYear: z.coerce.number().int().min(1990).max(2100).optional().nullable(),
    /** End year of the batch, as given (else start year + the degree's years). */
    batchEndYear: z.coerce.number().int().min(1991).max(2110).optional().nullable(),
    modules: z.record(z.string(), z.boolean()).optional().default({}),
    sendInvite: z.boolean().default(true),
    /** Optional role from Roles & access; defaults to the role for this kind of person. */
    roleId: z.string().optional().nullable(),
    /** Their roles — one or more, from one or more categories (the first is their main one). Wins over `roleId`. */
    roleIds: z.array(z.string().min(1).max(40)).max(20).optional(),
    /** Extra actions for this person, and role actions taken away from them. */
    permissions: permissionOverrides.optional(),
    /** Academic structure places (where their structure permissions apply). */
    places: placesInput.optional(),
  })
  .superRefine((v, c) => {
    // Everything except the section is required when adding a person from the form.
    if (!v.initial) c.addIssue({ code: 'custom', path: ['initial'], message: 'Enter the initial' });
    if (!v.gender) c.addIssue({ code: 'custom', path: ['gender'], message: 'Choose a gender' });
    if (!v.mobile) c.addIssue({ code: 'custom', path: ['mobile'], message: 'Enter the mobile number' });
    // Degree and department are required for students only; staff and faculty may have neither.
    if (v.kind === 'STUDENT' && !v.degreeId) c.addIssue({ code: 'custom', path: ['degreeId'], message: 'Choose a degree' });
    if (v.kind === 'STUDENT' && !v.departmentId) c.addIssue({ code: 'custom', path: ['departmentId'], message: 'Choose a department' });
    if (v.kind !== 'STUDENT') {
      if (!v.employeeId) c.addIssue({ code: 'custom', path: ['employeeId'], message: 'Enter the employee ID' });
      if (!v.designation) c.addIssue({ code: 'custom', path: ['designation'], message: 'Enter the designation' });
    }
    if (v.kind === 'STUDENT') {
      if (!/^[A-Z0-9-]{3,20}$/.test(v.rollNumber)) c.addIssue({ code: 'custom', path: ['rollNumber'], message: 'Enter the roll number' });
      if (!v.admissionYear) c.addIssue({ code: 'custom', path: ['admissionYear'], message: 'Choose the admission year' });
    } else if (v.employeeId && !/^[A-Z0-9-]{2,20}$/.test(v.employeeId)) c.addIssue({ code: 'custom', path: ['employeeId'], message: 'Letters, digits and dashes only' });
  });
export type PersonInput = z.infer<typeof personInput>;

/** Validates academic mapping against the structure and derives the batch. */
/**
 * A degree / department picked from Dynamic fields that isn't in Academic structure yet comes as "new:<name>": it's
 * added to the structure now (the department under the person's degree), so the person can be placed in it. Adding to
 * the structure takes its permission; without it, an admin adds it first.
 */
async function withNewStructure<T extends { degreeId?: string | null; departmentId?: string | null }>(ctx: Ctx, v: T, degreeBefore?: string | null, kind?: PersonKind | null): Promise<T> {
  const deg = v.degreeId?.startsWith('new:') ? v.degreeId.slice(4).trim() : null;
  const dep = v.departmentId?.startsWith('new:') ? v.departmentId.slice(4).trim() : null;
  if (!deg && !dep) return v;
  if (!ctx.access.perms.has('core.structure.create'))
    throw errors.forbidden(`${deg ?? dep} isn’t in Academic structure yet — ask an admin to add it there, then pick it`);
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const };
  const degreeId = deg ? (await ensureDegree(ctx.collegeId, deg, actor)).id : v.degreeId !== undefined ? v.degreeId : degreeBefore;
  // Staff: a department of its own, with no degree (Office, Library …); a student's is always under a degree.
  if (dep && !degreeId && (!kind || kind === 'STUDENT')) throw errors.validation(`Pick the degree ${dep} belongs to`, [{ path: 'degreeId', message: `Pick the degree for ${dep}` }]);
  const departmentId = dep ? (await ensureDepartment(ctx.collegeId, degreeId ?? null, dep, actor)).id : v.departmentId;
  return { ...v, ...(deg || dep ? { degreeId } : {}), departmentId };
}

/** `add`: a section typed by name ("new:<name>") that the department and batch don't have yet is added to them (with the
 * Academic structure permission). */
async function resolveMapping(collegeId: string, v: { kind: PersonKind; degreeId?: string | null; departmentId?: string | null; sectionId?: string | null; admissionYear?: number | null; batchYear?: number | null; batchEndYear?: number | null }, add?: { actor: AuditActor; may: boolean }) {
  const db = forTenant(collegeId);
  if (!v.departmentId && !v.degreeId) return { degreeId: null, departmentId: null, sectionId: null, batchId: null, admissionYear: null };
  const dept = v.departmentId ? await db.department.findUnique({ where: { id: v.departmentId } }) : null;
  if (v.departmentId && !dept) throw errors.validation('Pick a department from the structure', [{ path: 'departmentId', message: 'Not in the structure' }]);
  const degreeId = dept?.degreeId ?? v.degreeId ?? null;
  if (v.degreeId && dept && dept.degreeId !== v.degreeId) throw errors.validation('That department belongs to another degree', [{ path: 'departmentId', message: 'Not in this degree' }]);
  if (v.kind !== 'STUDENT') return { degreeId, departmentId: dept?.id ?? null, sectionId: null, batchId: null, admissionYear: null };
  if (!degreeId) throw errors.validation('Pick a department under a degree', [{ path: 'departmentId', message: 'This department has no degree' }]);
  const degree = await db.degree.findUniqueOrThrow({ where: { id: degreeId! } });
  // The batch: from its start and end year as given, else the start year and the degree's years.
  const start = v.batchYear ?? v.admissionYear!;
  if (v.batchEndYear && (v.batchEndYear <= start || v.batchEndYear - start > 6)) throw errors.validation('The end year comes 1 to 6 years after the start year', [{ path: 'batchEndYear', message: '1 to 6 years after the start' }]);
  const b = v.batchEndYear ? { admissionYear: start, endYear: v.batchEndYear, label: `${start}–${v.batchEndYear}` } : deriveBatch(start, degree.durationYears);
  const admissionYear = v.admissionYear ?? b.admissionYear;
  // A student joins the batch in its first year or later (lateral entry), never before it starts or after it ends.
  if (admissionYear < b.admissionYear || admissionYear > b.endYear - 1) throw errors.validation(`Admission year must be between ${b.admissionYear} and ${b.endYear - 1} for batch ${b.label}`, [{ path: 'admissionYear', message: `Between ${b.admissionYear} and ${b.endYear - 1} for ${b.label}` }]);
  let batch = await db.batch.findFirst({ where: { degreeId: degree.id, admissionYear: b.admissionYear } });
  if (batch && v.batchEndYear && batch.endYear !== v.batchEndYear)
    throw errors.validation(`${degree.shortName}’s ${start} batch is ${batch.label} — pick ${batch.endYear} as the end year`, [{ path: 'batchEndYear', message: `${batch.label} — ends ${batch.endYear}` }]);
  if (!batch) {
    // Batch is derived, never typed — create it on first use.
    const pos = positionOf(b, degree.durationYears);
    batch = await db.batch.create({ data: { collegeId, degreeId: degree.id, ...b, status: pos.status } });
  }
  let sectionId: string | null = null;
  if (v.sectionId?.startsWith('new:')) {
    // Typed: the department and batch's section of that name this semester, or a new one.
    const name = v.sectionId.slice(4).trim().slice(0, 20);
    const semester = positionOf(batch, degree.durationYears).semester || 1;
    const have = name ? await db.section.findFirst({ where: { departmentId: dept!.id, batchId: batch.id, semester, name: { equals: name, mode: 'insensitive' } } }) : null;
    if (have) sectionId = have.id;
    else if (name) {
      if (!add?.may) throw errors.forbidden(`Section ${name} isn’t set up yet — ask an admin to add it in Academic structure, then pick it`);
      const s = await db.section.create({ data: { collegeId, departmentId: dept!.id, batchId: batch.id, semester, name } });
      await audit(add.actor, { action: 'create', entityType: 'section', entityId: s.id, summary: `added section ${name} (${dept!.code}, ${batch.label}, semester ${semester})`, after: { name, semester } });
      sectionId = s.id;
    }
  } else if (v.sectionId) {
    const s = await db.section.findUnique({ where: { id: v.sectionId } });
    if (!s || s.departmentId !== dept!.id || s.batchId !== batch.id) throw errors.validation('That section isn’t in this department and batch', [{ path: 'sectionId', message: 'Not in this department and batch' }]);
    sectionId = s.id;
  }
  await linkDepartmentBatch(collegeId, dept!.id, batch.id);
  return { degreeId, departmentId: dept!.id, sectionId, batchId: batch.id, admissionYear };
}

async function emitPeopleChanged(collegeId: string, userIds: string[], actor: AuditActor) {
  for (const key of await enabledModules(collegeId)) {
    const m = registry.get(key);
    if (!m?.hooks?.onUserCreated) continue;
    try {
      await m.hooks.onUserCreated({ collegeId, actorId: actor.actorId ?? null, source: actor.source ?? 'web' }, userIds);
    } catch {
      /* module hooks never break the core */
    }
  }
}

/** Roles someone with category-based People access (Hall Incharge …) can give: staff roles in any of their categories. */
export async function assignableRoles(ctx: Ctx) {
  const via = ctx.access.peopleVia;
  if (via) return viaRoles(ctx, via.module);
  const cats = ctx.access.peopleCategories;
  if (!cats) return { items: [] };
  const enabled = await enabledModules(ctx.collegeId);
  const names = await categoryNames(ctx.collegeId);
  const roles = await forTenant(ctx.collegeId).role.findMany({
    where: { ...roleInCategories(cats), isLocked: false },
    include: { _count: { select: { userRoles: true } } },
    orderBy: { name: 'asc' },
  });
  return {
    items: roles
      .filter((r) => r.personKind !== 'STUDENT' && r.group !== 'Students' && !(r.moduleKey && !enabled.includes(r.moduleKey)))
      .map((r) => ({ id: r.id, key: r.key, name: r.name, group: groupForCategories(categoriesOf(r), names), users: r._count.userRoles, waiting: false, personKind: r.personKind, moduleKey: r.moduleKey, categories: categoriesOf(r) })),
  };
}

/** From a module's People page: the roles that work in the module (students' and staff's) — the ones a person added there can get. */
async function viaRoles(ctx: Ctx, moduleKey: string) {
  const enabled = await enabledModules(ctx.collegeId);
  const names = await categoryNames(ctx.collegeId);
  const roles = await forTenant(ctx.collegeId).role.findMany({
    // The module's category; Placement also offers the student role (students take part through the season).
    where: { isLocked: false, OR: [roleInCategories([moduleKey]), ...(moduleKey === 'placement' ? [{ personKind: 'STUDENT' as const, moduleKey: null }] : [])] },
    include: { _count: { select: { userRoles: true } } },
    orderBy: { name: 'asc' },
  });
  return {
    items: roles
      .filter((r) => r.key !== COLLEGE_ADMIN && !(r.moduleKey && !enabled.includes(r.moduleKey)))
      .map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        group: r.group === 'Students' || r.moduleKey || !categoriesOf(r).length ? r.group : groupForCategories(categoriesOf(r), names),
        users: r._count.userRoles,
        waiting: false,
        personKind: r.personKind,
        moduleKey: r.moduleKey,
        categories: categoriesOf(r),
      })),
  };
}

export async function createPerson(ctx: Ctx, given: PersonInput) {
  const collegeId = ctx.collegeId;
  const actor = { collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const };
  // The student licence first: past it, no student can be added (staff can).
  if (given.kind === 'STUDENT') await needStudentSeats(collegeId, 1);
  if (!(await checkEmail(given.email)).available) throw errors.validation('That email already has an account', [{ path: 'email', message: 'Already has an account' }]);
  if (given.kind === 'STUDENT' && !(await checkCode(ctx, 'rollNumber', given.rollNumber)).available) throw errors.validation('That roll number is taken', [{ path: 'rollNumber', message: 'Already used in this college' }]);
  if (given.employeeId && !(await checkCode(ctx, 'employeeId', given.employeeId)).available) throw errors.validation('That employee ID is taken', [{ path: 'employeeId', message: 'Already used in this college' }]);
  // After those checks, so a taken email or ID doesn't leave a new degree / department behind.
  const input = await withNewStructure(ctx, given, undefined, given.kind);
  // From a module's People page: the module is on for them, and their role must work there (checked below).
  const via = ctx.access.peopleVia;
  const viaName = via ? (registry.get(via.module)?.name ?? via.module) : '';
  if (via) input.modules = { ...input.modules, [via.module]: true };
  const map = await resolveMapping(collegeId, input, { actor, may: ctx.access.perms.has('core.structure.create') });
  if (input.permissions) await overrideRows(ctx, 'check', input.permissions);
  const places = input.places?.length ? await checkedPlaces(ctx, input.kind, input.places) : [];
  const db = forTenant(collegeId);
  // The default role for this kind of person: the core one (a module's role for the same kind — e.g. Hall support
  // staff — is a choice, not the default).
  const baseRole = await db.role.findFirst({ where: { personKind: input.kind, moduleKey: null }, orderBy: { createdAt: 'asc' } });
  const enabled = await enabledModules(collegeId);
  // People access through a module role (Hall Incharge …): they add staff with a role from that module, so the new
  // person is one they can see.
  const cats = ctx.access.peopleCategories;
  const names = cats ? await categoryNames(collegeId) : null;
  const catNames = cats?.map((k) => names?.get(k) ?? registry.get(k)?.name ?? k).join(' / ');
  // Their roles: one or more, from one or more categories; the first is their main one.
  const picks = [...new Set([...(input.roleIds ?? []), ...(input.roleId ? [input.roleId] : [])])].filter((id) => id !== baseRole?.id);
  if (cats && input.kind === 'STUDENT') throw errors.forbidden(`You can add staff with a ${catNames} role only`);
  if (cats && !picks.length) throw errors.validation(`Pick a ${catNames} role`, [{ path: 'roleId', message: `Pick a ${catNames} role` }]);
  // Giving roles beyond the default is a role assignment — same permission as Roles & access (or roles of their module).
  if (picks.length && !ctx.access.perms.has('core.roles.edit') && !cats && !via) throw errors.forbidden('You can add people with their default role only. Ask an admin to assign other roles.');
  const pickedRoles: Role[] = [];
  for (const id of picks) {
    const picked = await db.role.findUnique({ where: { id } });
    if (!picked) throw errors.validation('Pick a role from Roles & access', [{ path: 'roleId', message: 'Not a role in this college' }]);
    if (cats && !categoriesOf(picked).some((c) => cats.includes(c))) throw errors.validation(`You can give ${catNames} roles only`, [{ path: 'roleId', message: `Pick a ${catNames} role` }]);
    // Students get student roles only (People → Students → Add student); staff get any other role.
    const studentRole = picked.group === 'Students' || picked.personKind === 'STUDENT';
    if (studentRole !== (input.kind === 'STUDENT')) throw errors.validation(input.kind === 'STUDENT' ? `${picked.name} isn’t a student role` : `${picked.name} is a student role — add students from the Students tab`, [{ path: 'roleId', message: input.kind === 'STUDENT' ? 'Pick a student role' : 'Pick a staff role' }]);
    if (picked.moduleKey && !enabled.includes(picked.moduleKey)) throw errors.validation(`${picked.name} is waiting for its module to be enabled`, [{ path: 'roleId', message: 'Module not enabled' }]);
    // From a module's People page: each role is one of that module's category.
    if (via && !(await worksIn(collegeId, picked, via.module))) throw errors.validation(`${picked.name} isn’t a ${viaName} role`, [{ path: 'roleId', message: `Pick ${viaName} roles` }]);
    pickedRoles.push(picked);
  }
  // No role is fine: they're added with their details, and get roles in Roles & access (students get the student role, once there is one).
  const role = pickedRoles[0] ?? baseRole;
  // Students added from Placement get the student role (they take part through the season).
  if (via && !pickedRoles.length && !(input.kind === 'STUDENT' && via.module === 'placement') && !(baseRole && (await worksIn(collegeId, baseRole, via.module))))
    throw errors.validation(`Pick a ${viaName} role`, [{ path: 'roleId', message: `Pick a ${viaName} role` }]);
  // A role made for their kind (Hall support staff …) stands in for the default role.
  const ownKind = pickedRoles.some((r) => r.personKind === input.kind);
  // Roles picked for them that come with the default role (Associate Professor + Faculty): only those roles' modules are
  // on, so the default role doesn't open others. Modules with extra permissions ticked in the form stay on.
  let roleModules: Set<string> | null = null;
  if (pickedRoles.length && pickedRoles.some((r) => r.personKind !== input.kind) && !pickedRoles.some((r) => r.key === COLLEGE_ADMIN)) {
    const rows = await db.rolePermission.findMany({ where: { roleId: { in: pickedRoles.map((r) => r.id) } }, select: { permission: { select: { moduleKey: true } } } });
    // Their categories count too (a Hall booking role keeps Hall booking on — My duties; Institution keeps Institution core).
    const cats2 = pickedRoles.flatMap((r) => categoriesOf(r));
    roleModules = new Set([...rows.map((r) => r.permission.moduleKey), ...cats2, ...(cats2.some(isCollegeWide) ? ['core'] : []), ...(input.permissions?.grant ?? []).map((k) => k.split('.')[0]!)]);
  }
  // A new person starts with every module off (Placement, LMS, Hall booking …): the admin adds them inside each module
  // (its People page), which turns it on for them. Added from a module's People page: that module is on.
  const moduleOn = (k: string) => (input.modules[k] !== undefined ? input.modules[k] !== false : via?.module === k);

  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        collegeId,
        kind: input.kind,
        name: input.name,
        initial: input.initial || null,
        gender: (input.gender as Gender | undefined) ?? null,
        email: input.email,
        mobile: input.mobile ?? null,
        rollNumber: input.kind === 'STUDENT' ? input.rollNumber : null,
        employeeId: input.kind !== 'STUDENT' ? input.employeeId || null : null,
        designation: input.designation || null,
        employment: input.kind === 'STUDENT' ? null : (input.employment ?? null),
        hallThings: input.kind === 'STUDENT' ? [] : input.hallThings,
        ...map,
        status: 'NOT_INVITED',
        createdAt: clock.now(),
      },
    });
    // The chosen roles, plus the default role for this kind of person (an HOD is still faculty) — unless a chosen role
    // is itself made for this kind of person (Hall support staff: nothing but their hall duties).
    const roleIds = [...new Set([...pickedRoles.map((r) => r.id), ownKind ? null : baseRole?.id].filter((x): x is string => !!x))];
    for (const roleId of roleIds) await tx.userRole.create({ data: { collegeId, userId: u.id, roleId, departmentId: map.departmentId } });
    await tx.moduleAccess.createMany({ data: enabled.map((k) => ({ collegeId, userId: u.id, moduleKey: k, enabled: moduleOn(k), source: input.modules[k] !== undefined || via?.module === k ? 'manual' : 'not_added' })) });
    // Institution core too: off when the picked role has none of it (the default role doesn't bring it in).
    if (roleModules && !roleModules.has('core') && input.modules.core !== true) await tx.moduleAccess.create({ data: { collegeId, userId: u.id, moduleKey: 'core', enabled: false, source: 'role_default' } });
    if (input.permissions) {
      const rows = await overrideRows(ctx, u.id, input.permissions);
      if (rows.length) await tx.userPermission.createMany({ data: rows });
    }
    if (map.sectionId) {
      const sec = await tx.section.findUnique({ where: { id: map.sectionId }, select: { id: true, semester: true } });
      if (sec) await tx.sectionStudent.create({ data: { collegeId, userId: u.id, sectionId: sec.id, semester: sec.semester } });
    }
    await audit(actor, { action: 'create', entityType: 'user', entityId: u.id, summary: `added ${u.name}`, after: { ...input, ...map, sendInvite: undefined } }, tx);
    return u;
  });
  if (places.length) await setPlaces(collegeId, { id: user.id, name: user.name }, places, actor);
  if (input.sendInvite) await sendInvite(collegeId, user.id, actor, { roleLabel: pickedRoles.length ? pickedRoles.map((r) => r.name).join(', ') : role?.name });
  // Testing (DEFAULT_PASSWORD): no invite → active with the default password straight away, no email.
  else await activateQuietly([user.id], actor);
  await emitPeopleChanged(collegeId, [user.id], actor);
  // Added from a module's People page: theirs to see straight away (the list may show them once they're active there).
  if (via) via.ids.push(user.id);
  return getPerson(ctx, user.id);
}

export const personPatch = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  initial: z.string().trim().max(10).optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional(),
  rollNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/).optional(),
  employeeId: z.string().trim().toUpperCase().max(20).optional(),
  designation: z.string().trim().max(80).optional(),
  employment: z.enum(['FULL_TIME', 'PART_TIME']).nullable().optional(),
  /** Staff: teaching (FACULTY) or non-teaching (STAFF) — students stay students. */
  kind: z.enum(['FACULTY', 'STAFF']).optional(),
  hallThings: z.array(z.string().trim().max(40)).max(40).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  mobile: phone.optional(),
  degreeId: z.string().nullable().optional(),
  departmentId: z.string().nullable().optional(),
  sectionId: z.string().nullable().optional(),
  admissionYear: z.coerce.number().int().min(1990).max(2100).nullable().optional(),
  batchYear: z.coerce.number().int().min(1990).max(2100).nullable().optional(),
  batchEndYear: z.coerce.number().int().min(1991).max(2110).nullable().optional(),
  permissions: permissionOverrides.optional(),
  places: placesInput.optional(),
  /** Their main role, changed (Hall Incharge → Electrician …): it replaces the old one; the default role stays. */
  roleId: z.string().min(1).max(40).optional(),
  /** Their roles, changed — the set they hold (within what the person editing may give); the default role stays. */
  roleIds: z.array(z.string().min(1).max(40)).min(1).max(20).optional(),
  /** Modules switched on / off for them in the form (Institution core included). */
  modules: z.record(z.string().min(1).max(40), z.boolean()).optional(),
});

/**
 * Change a person's roles: they hold `roleIds` (one or more, from one or more categories) plus their default role —
 * unless one of them is made for their kind. From a module's People page, or for someone who gives only their
 * categories' roles, only the roles in those categories change: the person's others stay.
 */
async function changeRoles(ctx: Ctx, person: { id: string; name: string; kind: PersonKind | null; departmentId: string | null }, roleIds: string[], actor: AuditActor) {
  if (person.id === ctx.userId) throw errors.badRequest('You can’t change your own roles — ask another admin');
  const kind = person.kind ?? 'STUDENT';
  const db = forTenant(ctx.collegeId);
  const enabled = await enabledModules(ctx.collegeId);
  const baseRole = await db.role.findFirst({ where: { personKind: kind, moduleKey: null }, orderBy: { createdAt: 'asc' } });
  const cats = ctx.access.peopleCategories;
  const via = ctx.access.peopleVia;
  if (!ctx.access.perms.has('core.roles.edit') && !cats && !via) throw errors.forbidden('Ask an admin to change roles');
  const viaName = via ? (registry.get(via.module)?.name ?? via.module) : '';
  const picks: Role[] = [];
  for (const id of [...new Set(roleIds)]) {
    const picked = await db.role.findUnique({ where: { id } });
    if (!picked) throw errors.validation('Pick a role from Roles & access', [{ path: 'roleId', message: 'Not a role in this college' }]);
    // From a module's People page: that module's roles only (whoever is changing them).
    if (via && picked.id !== baseRole?.id && !(await worksIn(ctx.collegeId, picked, via.module)))
      throw errors.validation(`${picked.name} isn’t a ${viaName} role`, [{ path: 'roleId', message: 'Not a role of this module' }]);
    if (cats && picked.id !== baseRole?.id && !categoriesOf(picked).some((c) => cats.includes(c))) throw errors.validation('Pick roles from your categories', [{ path: 'roleId', message: 'Not one of your roles' }]);
    const studentRole = picked.group === 'Students' || picked.personKind === 'STUDENT';
    if (studentRole !== (kind === 'STUDENT')) throw errors.validation(kind === 'STUDENT' ? `${picked.name} isn’t a student role` : `${picked.name} is a student role`, [{ path: 'roleId', message: kind === 'STUDENT' ? 'Pick a student role' : 'Pick a staff role' }]);
    if (picked.moduleKey && !enabled.includes(picked.moduleKey)) throw errors.validation(`${picked.name} is waiting for its module to be enabled`, [{ path: 'roleId', message: 'Module not enabled' }]);
    picks.push(picked);
  }
  if (!picks.length) throw errors.validation('Pick a role', [{ path: 'roleId', message: 'Pick a role' }]);

  const held = await db.userRole.findMany({ where: { userId: person.id }, include: { role: { select: { id: true, key: true, name: true, moduleKey: true, categories: true } } } });
  const ownKind = picks.some((p) => p.personKind === kind && p.id !== baseRole?.id);
  const keep = new Set([...picks.map((p) => p.id), ...(ownKind || !baseRole ? [] : [baseRole.id])]);
  // Only the roles the person editing gives can change (a module's page: that module's; category roles: theirs).
  const mine = async (r: { id: string; moduleKey: string | null; categories: string[] }) =>
    via ? await worksIn(ctx.collegeId, r, via.module) : cats ? categoriesOf(r).some((c) => cats.includes(c)) : true;
  const drop: typeof held = [];
  for (const r of held) if (!keep.has(r.roleId) && (r.roleId === baseRole?.id ? ownKind : await mine(r.role))) drop.push(r);
  if (drop.some((r) => r.role.key === COLLEGE_ADMIN)) {
    const others = await prisma.userRole.count({ where: { collegeId: ctx.collegeId, userId: { not: person.id }, role: { key: COLLEGE_ADMIN }, user: { deletedAt: null } } });
    if (!others) throw errors.conflict('The college always needs a College Admin — give the role to someone else first');
  }
  // From a module's page: that module is on; the others stay as they are. From People: Institution core follows the
  // roles — the modules (Placement, LMS, Hall booking …) don't: a person is added to each inside it (its People page).
  let on: Set<string> | null = null;
  const shaping = picks.filter((p) => p.id !== baseRole?.id && p.personKind !== kind);
  if (!via && !cats && shaping.length && !shaping.some((p) => p.key === COLLEGE_ADMIN)) {
    const rows = await db.rolePermission.findMany({ where: { roleId: { in: shaping.map((p) => p.id) } }, select: { permission: { select: { moduleKey: true } } } });
    const extra = await prisma.userPermission.findMany({ where: { collegeId: ctx.collegeId, userId: person.id, effect: 'GRANT' }, select: { permissionKey: true } });
    const roleCats = shaping.flatMap((p) => categoriesOf(p));
    on = new Set([...rows.map((r) => r.permission.moduleKey), ...roleCats, ...(roleCats.some(isCollegeWide) ? ['core'] : []), ...extra.map((x) => x.permissionKey.split('.')[0]!)]);
  }
  await db.$transaction(async (tx) => {
    if (drop.length) await tx.userRole.deleteMany({ where: { id: { in: drop.map((r) => r.id) } } });
    for (const id of keep) if (!held.some((r) => r.roleId === id)) await tx.userRole.create({ data: { collegeId: ctx.collegeId, userId: person.id, roleId: id, departmentId: person.departmentId } });
    if (via) {
      await tx.moduleAccess.upsert({
        where: { userId_moduleKey: { userId: person.id, moduleKey: via.module } },
        create: { collegeId: ctx.collegeId, userId: person.id, moduleKey: via.module, enabled: true, source: 'manual' },
        update: { enabled: true },
      });
    } else if (!cats && on) {
      await tx.moduleAccess.upsert({
        where: { userId_moduleKey: { userId: person.id, moduleKey: 'core' } },
        create: { collegeId: ctx.collegeId, userId: person.id, moduleKey: 'core', enabled: on.has('core'), source: 'role_default' },
        update: { enabled: on.has('core'), source: 'role_default' },
      });
    }
  });
  await audit(actor, {
    action: 'role.changed',
    entityType: 'user',
    entityId: person.id,
    summary: `changed ${person.name}’s roles to ${picks.map((p) => p.name).join(', ')}`,
    before: { roles: held.map((r) => r.role.name) },
    after: { roles: picks.map((p) => p.name), modules: on ? [...on].filter((k) => enabled.includes(k)) : enabled },
  });
  return true;
}

export async function updatePerson(ctx: Ctx, id: string, input: z.infer<typeof personPatch>) {
  const before = await personInScope(ctx, id, 'core.people.edit');
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const };
  if (input.email && input.email !== before.email && !(await checkEmail(input.email, id)).available) throw errors.validation('That email already has an account', [{ path: 'email', message: 'Already has an account' }]);
  if (input.rollNumber && input.rollNumber !== before.rollNumber && !(await checkCode(ctx, 'rollNumber', input.rollNumber, id)).available) throw errors.validation('That roll number is taken', [{ path: 'rollNumber', message: 'Already used' }]);
  if (input.kind && before.kind === 'STUDENT') throw errors.badRequest('A student stays a student');
  if (before.kind === 'STUDENT') input = { ...input, employment: undefined };
  input = await withNewStructure(ctx, input, before.degreeId, input.kind ?? before.kind);
  const touchesMapping = ['degreeId', 'departmentId', 'sectionId', 'admissionYear', 'batchYear', 'batchEndYear'].some((k) => k in input);
  const beforeBatchYear = before.batchId ? (await prisma.batch.findUnique({ where: { id: before.batchId }, select: { admissionYear: true } }))?.admissionYear : undefined;
  const map = touchesMapping
    ? await resolveMapping(ctx.collegeId, {
        kind: before.kind ?? 'STUDENT',
        degreeId: input.degreeId !== undefined ? input.degreeId : before.degreeId,
        departmentId: input.departmentId !== undefined ? input.departmentId : before.departmentId,
        sectionId: input.sectionId !== undefined ? input.sectionId : before.sectionId,
        admissionYear: input.admissionYear !== undefined ? input.admissionYear : before.admissionYear,
        batchYear: input.batchYear ?? beforeBatchYear ?? null,
        batchEndYear: input.batchEndYear ?? null,
      }, { actor, may: ctx.access.perms.has('core.structure.create') })
    : {};
  const data = { ...input, ...map, mobile: input.mobile === undefined ? undefined : input.mobile };
  delete (data as Record<string, unknown>).admissionYear;
  delete (data as Record<string, unknown>).batchYear;
  delete (data as Record<string, unknown>).batchEndYear;
  delete (data as Record<string, unknown>).permissions;
  if ('admissionYear' in map) (data as Record<string, unknown>).admissionYear = map.admissionYear;
  if (input.permissions) {
    const perms = input.permissions;
    const rows = await overrideRows(ctx, id, perms);
    await prisma.$transaction([prisma.userPermission.deleteMany({ where: { collegeId: ctx.collegeId, userId: id } }), prisma.userPermission.createMany({ data: rows })]);
    // Extra permissions in a module switch it on for them (a module off for their role — Institution core, Hall …).
    for (const moduleKey of new Set(perms.grant.map((k) => k.split('.')[0]!))) {
      await prisma.moduleAccess.upsert({
        where: { userId_moduleKey: { userId: id, moduleKey } },
        create: { collegeId: ctx.collegeId, userId: id, moduleKey, enabled: true, source: 'manual' },
        update: { enabled: true, source: 'manual' },
      });
    }
    await audit(actor, { action: 'update', entityType: 'user', entityId: id, summary: `set individual permissions for ${before.name} (${perms.grant.length} extra, ${perms.revoke.length} removed)`, after: perms });
  }
  if (input.places) await setPlaces(ctx.collegeId, { id, name: before.name }, await checkedPlaces(ctx, before.kind, input.places), actor);
  delete (data as Record<string, unknown>).places;
  // A new main role (and the modules that come with it).
  delete (data as Record<string, unknown>).roleId;
  delete (data as Record<string, unknown>).roleIds;
  const newRoles = input.roleIds ?? (input.roleId ? [input.roleId] : null);
  const roleChanged = newRoles ? await changeRoles(ctx, { id, name: before.name, kind: before.kind, departmentId: before.departmentId }, newRoles, actor) : false;
  // Modules switched on / off in the form (after a role change, which sets them from the new role).
  delete (data as Record<string, unknown>).modules;
  const moduleKeys = new Set(['core', ...(await enabledModules(ctx.collegeId))]);
  const moduleChanges = Object.entries(input.modules ?? {}).filter(([k]) => moduleKeys.has(k));
  if (moduleChanges.length && ctx.access.perms.has('core.roles.edit')) {
    for (const [moduleKey, on] of moduleChanges)
      await prisma.moduleAccess.upsert({
        where: { userId_moduleKey: { userId: id, moduleKey } },
        create: { collegeId: ctx.collegeId, userId: id, moduleKey, enabled: on, source: 'manual' },
        update: { enabled: on, source: 'manual' },
      });
    await audit(actor, { action: 'update', entityType: 'user', entityId: id, summary: `switched ${moduleChanges.map(([k, on]) => `${registry.get(k)?.name ?? k} ${on ? 'on' : 'off'}`).join(', ')} for ${before.name}`, after: Object.fromEntries(moduleChanges) });
  }
  // Fields not sent aren't changes (a save of only places, say).
  for (const k of Object.keys(data)) if ((data as Record<string, unknown>)[k] === undefined) delete (data as Record<string, unknown>)[k];
  const ch = diff(before as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (!ch.changed) {
    if (roleChanged || moduleChanges.length) await emitPeopleChanged(ctx.collegeId, [id], actor);
    return getPerson(ctx, id);
  }
  await prisma.user.update({ where: { id }, data });
  // Their section, for its semester. Another department or batch starts their history over; None takes them out of the one they had.
  if (touchesMapping && before.kind === 'STUDENT') {
    const m = map as { departmentId?: string | null; batchId?: string | null; sectionId?: string | null };
    const moved = m.departmentId !== before.departmentId || m.batchId !== before.batchId;
    const now = m.sectionId ?? null;
    if (moved) await prisma.sectionStudent.deleteMany({ where: { collegeId: ctx.collegeId, userId: id } });
    if (now && (moved || now !== before.sectionId)) {
      const sec = await prisma.section.findUnique({ where: { id: now }, select: { id: true, semester: true } });
      if (sec) await placeInSection(prisma, ctx.collegeId, [id], sec);
    } else if (!now && before.sectionId && !moved) {
      const had = await prisma.section.findUnique({ where: { id: before.sectionId }, select: { semester: true } });
      if (had) await takeOutOfSemester(prisma, ctx.collegeId, [id], had.semester);
    }
  }
  // Roles anchored to their old department move with them (their scope is "their department").
  const newDept = (data as { departmentId?: string | null }).departmentId;
  if (newDept !== undefined && newDept !== before.departmentId && before.departmentId) await prisma.userRole.updateMany({ where: { collegeId: ctx.collegeId, userId: id, departmentId: before.departmentId }, data: { departmentId: newDept } });
  if (input.email && input.email !== before.email) await prisma.account.updateMany({ where: { userId: id, providerId: 'credential' }, data: { accountId: id } });
  await audit(actor, { action: 'update', entityType: 'user', entityId: id, summary: `updated ${input.name ?? before.name}`, before: ch.before, after: ch.after });
  if (touchesMapping) await emitPeopleChanged(ctx.collegeId, [id], actor);
  return getPerson(ctx, id);
}

export async function deactivate(ctx: Ctx, id: string, reactivate = false) {
  const before = await personInScope(ctx, id, activeKey(ctx));
  if (id === ctx.userId) throw errors.badRequest('You can’t deactivate yourself');
  const status: AccountStatus = reactivate ? (before.activatedAt ? 'ACTIVE' : 'NOT_INVITED') : 'DISABLED';
  await prisma.user.update({ where: { id }, data: { status } });
  if (!reactivate) {
    await prisma.session.deleteMany({ where: { userId: id } });
    // Their open tabs leave at once — sign-in tells them the account is deactivated.
    signOutLive([id], 'deactivated');
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: reactivate ? 'user.reactivated' : 'user.deactivated', entityType: 'user', entityId: id, summary: `${reactivate ? 'reactivated' : 'deactivated'} ${before.name}`, before: { status: before.status }, after: { status } });
  return getPerson(ctx, id);
}

/**
 * Delete a person. The caller must type the person's name to confirm. The record is kept for history
 * (soft delete) but sign-in, sessions and roles are removed, and the email / roll number are freed.
 */
export async function deletePerson(ctx: Ctx, id: string, confirm: string) {
  if (ctx.access.peopleVia) throw errors.forbidden('People are deleted in Institution → People — take them off this module instead');
  const before = await personInScope(ctx, id, 'core.people.delete');
  if (id === ctx.userId) throw errors.badRequest('You can’t delete yourself');
  if (confirm.trim().toLowerCase() !== before.name.trim().toLowerCase()) throw errors.validation('Type the name exactly to confirm', [{ path: 'confirm', message: `Type “${before.name}” to confirm` }]);
  // Every role (College Admin included) is removed below — only guard against leaving the college with no admin.
  const roles = await prisma.userRole.findMany({ where: { userId: id }, select: { role: { select: { key: true, name: true } } } });
  if (roles.some((r) => r.role.key === COLLEGE_ADMIN)) {
    const otherAdmins = await prisma.userRole.count({ where: { collegeId: ctx.collegeId, userId: { not: id }, role: { key: COLLEGE_ADMIN }, user: { deletedAt: null } } });
    if (!otherAdmins) throw errors.conflict('This is the only College Admin — make someone else a College Admin in Roles & access first');
  }
  const undo = await softDelete(ctx, [id], 'web');
  return { ok: true, ...undo };
}

// ───────────────────────────── Delete & undo ─────────────────────────────

/** How long a delete can be undone; after that the deleted people's sign-in details go for good. */
const UNDO_MINUTES = 15;
type DeletedPerson = {
  id: string;
  name: string;
  email: string;
  rollNumber: string | null;
  employeeId: string | null;
  kind: string | null;
  status: AccountStatus;
  roles: Array<{ roleId: string; departmentId: string | null; name: string }>;
  overrides: Array<{ permissionKey: string; effect: string }>;
  hodOf: string[];
  advisorOf: string[];
};

/**
 * Delete people (soft): signed out at once, roles / permissions / HOD and advisor links removed, email, roll number
 * and employee ID freed; the record stays for history. A snapshot in the audit log lets Undo put everything back for
 * 15 minutes — their sign-in details stay that long (their email is gone and deleted people can't use the app), then a
 * job removes them.
 */
async function softDelete(ctx: Ctx, ids: string[], source: 'web' | 'bulk') {
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      email: true,
      rollNumber: true,
      employeeId: true,
      kind: true,
      status: true,
      userRoles: { select: { roleId: true, departmentId: true, role: { select: { name: true } } } },
      permissionOverrides: { select: { permissionKey: true, effect: true } },
      headedDepts: { select: { id: true } },
      advisedSections: { select: { id: true } },
    },
  });
  const people: DeletedPerson[] = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    rollNumber: u.rollNumber,
    employeeId: u.employeeId,
    kind: u.kind,
    status: u.status,
    roles: u.userRoles.map((r) => ({ roleId: r.roleId, departmentId: r.departmentId, name: r.role.name })),
    overrides: u.permissionOverrides.map((o) => ({ permissionKey: o.permissionKey, effect: o.effect })),
    hodOf: u.headedDepts.map((d) => d.id),
    advisorOf: u.advisedSections.map((x) => x.id),
  }));
  const now = clock.now();
  const gone = people.map((p) => p.id);
  for (let i = 0; i < gone.length; i += 100) {
    const chunk = gone.slice(i, i + 100);
    await prisma.$transaction([
      prisma.session.deleteMany({ where: { userId: { in: chunk } } }),
      prisma.userRole.deleteMany({ where: { userId: { in: chunk } } }),
      prisma.userPermission.deleteMany({ where: { userId: { in: chunk } } }),
      prisma.department.updateMany({ where: { collegeId: ctx.collegeId, hodId: { in: chunk } }, data: { hodId: null } }),
      prisma.section.updateMany({ where: { collegeId: ctx.collegeId, advisorId: { in: chunk } }, data: { advisorId: null } }),
      ...chunk.map((id) => prisma.user.update({ where: { id }, data: { deletedAt: now, status: 'DISABLED', email: `deleted.${id}@deleted.invalid`, rollNumber: null, employeeId: null } })),
    ]);
  }
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source };
  // Each person's history says they were deleted; one entry holds what Undo needs.
  for (const p of people)
    await audit(actor, { action: 'user.deleted', entityType: 'user', entityId: p.id, summary: `deleted ${p.name}`, before: { name: p.name, email: p.email, rollNumber: p.rollNumber, employeeId: p.employeeId, kind: p.kind, status: p.status, roles: p.roles.map((r) => r.name) } });
  const undoId = `del-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await audit(actor, { action: 'user.bulk_deleted', entityType: 'people', entityId: undoId, summary: people.length === 1 ? `deleted ${people[0]!.name}` : `deleted ${people.length} people`, before: { people } });
  await enqueue({ type: 'people.delete.finalize', collegeId: ctx.collegeId, dedupeKey: `people-delete:${undoId}`, payload: { collegeId: ctx.collegeId, userIds: gone }, runAt: clock.addHours(now, UNDO_MINUTES / 60) });
  if (gone.length) await emitPeopleChanged(ctx.collegeId, gone, actor);
  return { undoId, count: gone.length, until: new Date(now.getTime() + UNDO_MINUTES * 60_000).toISOString() };
}

/** Undo a delete within 15 minutes: everyone comes back as they were — sign-in, roles, permissions, HOD / advisor links. */
export async function undoDelete(ctx: Ctx, undoId: string) {
  const entry = await prisma.auditLog.findFirst({ where: { collegeId: ctx.collegeId, action: 'user.bulk_deleted', entityType: 'people', entityId: undoId } });
  if (!entry) throw errors.notFound('Delete');
  if (clock.nowMs() - entry.createdAt.getTime() > UNDO_MINUTES * 60_000) throw errors.conflict(`Undo works for ${UNDO_MINUTES} minutes after deleting`);
  if (await prisma.auditLog.findFirst({ where: { collegeId: ctx.collegeId, action: 'user.bulk_delete_undone', entityId: undoId } })) throw errors.conflict('This delete was already undone');
  await prisma.job.updateMany({ where: { dedupeKey: `people-delete:${undoId}`, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  const people = ((entry.before as { people?: DeletedPerson[] } | null)?.people ?? []) as DeletedPerson[];
  const roleIds = new Set((await prisma.role.findMany({ where: { collegeId: ctx.collegeId }, select: { id: true } })).map((r) => r.id));
  const restored: DeletedPerson[] = [];
  const skipped: Array<{ name: string; why: string }> = [];
  // Bringing students back takes licences like adding them does.
  let seats = (await studentLicence(ctx.collegeId)).left;
  for (const p of people) {
    if (p.kind === 'STUDENT' && seats !== null) {
      if (seats <= 0) {
        skipped.push({ name: p.name, why: 'No student licences left' });
        continue;
      }
    }
    const u = await prisma.user.findFirst({ where: { id: p.id, collegeId: ctx.collegeId }, select: { deletedAt: true } });
    if (!u?.deletedAt) {
      skipped.push({ name: p.name, why: 'Not deleted any more' });
      continue;
    }
    // Someone may have been given their email / roll number meanwhile.
    if (await prisma.user.findFirst({ where: { email: p.email, NOT: { id: p.id } }, select: { id: true } })) {
      skipped.push({ name: p.name, why: 'Their email is used by someone else now' });
      continue;
    }
    if (p.rollNumber && (await prisma.user.findFirst({ where: { collegeId: ctx.collegeId, rollNumber: p.rollNumber, NOT: { id: p.id } }, select: { id: true } }))) {
      skipped.push({ name: p.name, why: 'Their roll number is used by someone else now' });
      continue;
    }
    if (p.employeeId && (await prisma.user.findFirst({ where: { collegeId: ctx.collegeId, employeeId: p.employeeId, NOT: { id: p.id } }, select: { id: true } }))) {
      skipped.push({ name: p.name, why: 'Their employee ID is used by someone else now' });
      continue;
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: p.id }, data: { deletedAt: null, email: p.email, rollNumber: p.rollNumber, employeeId: p.employeeId, status: p.status } }),
      prisma.userRole.createMany({ data: p.roles.filter((r) => roleIds.has(r.roleId)).map((r) => ({ collegeId: ctx.collegeId, userId: p.id, roleId: r.roleId, departmentId: r.departmentId })), skipDuplicates: true }),
      prisma.userPermission.createMany({ data: p.overrides.map((o) => ({ collegeId: ctx.collegeId, userId: p.id, permissionKey: o.permissionKey, effect: o.effect as 'GRANT' | 'REVOKE' })), skipDuplicates: true }),
      prisma.department.updateMany({ where: { id: { in: p.hodOf }, collegeId: ctx.collegeId, hodId: null }, data: { hodId: p.id } }),
      prisma.section.updateMany({ where: { id: { in: p.advisorOf }, collegeId: ctx.collegeId, advisorId: null }, data: { advisorId: p.id } }),
    ]);
    restored.push(p);
    if (p.kind === 'STUDENT' && seats !== null) seats -= 1;
  }
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const };
  for (const p of restored) await audit(actor, { action: 'user.restored', entityType: 'user', entityId: p.id, summary: `brought back ${p.name} (undid the delete)` });
  await audit(actor, { action: 'user.bulk_delete_undone', entityType: 'people', entityId: undoId, summary: `undid deleting ${restored.length === 1 ? restored[0]!.name : `${restored.length} people`}`, after: { restored: restored.map((p) => p.id), skipped } });
  if (restored.length) await emitPeopleChanged(ctx.collegeId, restored.map((p) => p.id), actor);
  return { restored: restored.length, skipped };
}

export async function resetPassword(ctx: Ctx, id: string) {
  const u = await personInScope(ctx, id, 'core.people.edit');
  if (u.status !== 'ACTIVE') throw errors.conflict('Only active accounts can reset a password — send an invite instead');
  await auth.api.requestPasswordReset({ body: { email: u.email, redirectTo: `${env.appUrl}/reset-password` } });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'password.reset_sent', entityType: 'user', entityId: id, summary: `sent ${u.name} a password reset link` });
  return { ok: true };
}

// ───────────────────────────── Bulk actions ─────────────────────────────

export const bulkInput = z.object({ ids: z.array(z.string()).min(1).max(2000) });

async function idsInScope(ctx: Ctx, ids: string[], perm: string) {
  const rows = await prisma.user.findMany({ where: { AND: [{ id: { in: ids }, collegeId: ctx.collegeId, deletedAt: null }, userScopeWhere(ctx, perm)] }, select: { id: true, status: true, name: true, kind: true, departmentId: true, batchId: true } });
  return rows;
}

/** Queue invites for selected people (skips active/disabled). */
export async function bulkInvite(ctx: Ctx, ids: string[]) {
  const rows = (await idsInScope(ctx, ids, 'core.people.edit')).filter((r) => r.status !== 'ACTIVE' && r.status !== 'DISABLED');
  if (rows.length) await enqueue({ type: 'people.invites.send', collegeId: ctx.collegeId, payload: { collegeId: ctx.collegeId, userIds: rows.map((r) => r.id), actorId: ctx.userId, actorName: ctx.user.name } });
  return { queued: rows.length, skipped: ids.length - rows.length };
}

export const moduleAccessInput = bulkInput.extend({ moduleKey: z.string().min(2).max(20), enabled: z.boolean() });

export async function bulkModuleAccess(ctx: Ctx, input: z.infer<typeof moduleAccessInput>) {
  if (!ctx.access.modules.includes(input.moduleKey) && input.enabled) throw errors.moduleDisabled(input.moduleKey);
  const rows = await idsInScope(ctx, input.ids, 'core.people.edit');
  const db = forTenant(ctx.collegeId);
  // Whoever it actually changes for is told (no row yet = it was on).
  const had = new Map((await prisma.moduleAccess.findMany({ where: { collegeId: ctx.collegeId, moduleKey: input.moduleKey, userId: { in: rows.map((r) => r.id) } }, select: { userId: true, enabled: true } })).map((x) => [x.userId, x.enabled]));
  const changed = rows.filter((r) => (had.get(r.id) ?? true) !== input.enabled).map((r) => r.id);
  for (const r of rows) {
    await db.moduleAccess.upsert({
      where: { userId_moduleKey: { userId: r.id, moduleKey: input.moduleKey } },
      create: { collegeId: ctx.collegeId, userId: r.id, moduleKey: input.moduleKey, enabled: input.enabled, source: 'bulk' },
      update: { enabled: input.enabled, source: 'bulk' },
    });
  }
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'bulk' }, { action: 'module_access.bulk', entityType: 'module_access', summary: `${input.enabled ? 'turned on' : 'turned off'} ${registry.get(input.moduleKey)?.name ?? input.moduleKey} for ${rows.length} people`, after: { moduleKey: input.moduleKey, enabled: input.enabled, userIds: rows.map((r) => r.id) } });
  if (changed.length) clearAccessCache();
  await tellModuleChange(ctx.collegeId, changed, registry.get(input.moduleKey)?.name ?? input.moduleKey, input.enabled, ctx.user.name);
  return { updated: rows.length };
}

export const moveSectionInput = bulkInput.extend({ sectionId: z.string().min(1) });

/**
 * Students someone who manages part of the structure (Academic structure → "Managed by") may move: of the section's
 * department + batch, now without a section or in a section they manage — into (or out of) a section they manage.
 * People with People → edit keep their own scope as before; this only adds the managers' reach.
 */
async function areaMovable(ctx: Ctx, ids: string[], into: Node | null) {
  const grants = ctx.access.areas.filter((a) => a.manage);
  if (!grants.length || !ids.length) return [];
  const area = (n: Node) => grants.some((g) => covers(g, n));
  if (into && !area(into)) return [];
  const rows = await prisma.user.findMany({
    where: { id: { in: ids }, collegeId: ctx.collegeId, deletedAt: null, kind: 'STUDENT' },
    select: { id: true, status: true, name: true, kind: true, departmentId: true, batchId: true, sectionId: true, department: { select: { degreeId: true } } },
  });
  return rows.filter((r) => {
    if (!r.departmentId || !r.batchId || !r.department?.degreeId) return false;
    const here: Node = { degreeId: r.department.degreeId, departmentId: r.departmentId, batchId: r.batchId };
    if (into && (into.departmentId !== r.departmentId || into.batchId !== r.batchId)) return false;
    // From no section (when moving into one they manage) or from a section they manage.
    return r.sectionId ? area({ ...here, sectionId: r.sectionId }) : !!into;
  });
}
const union = <T extends { id: string }>(a: T[], b: T[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
const peopleEditable = (ctx: Ctx, ids: string[]) => (ctx.access.perms.has('core.people.edit') ? idsInScope(ctx, ids, 'core.people.edit') : Promise.resolve([]));

/** Students of one department's batch for enrollment — the person's People scope, plus the areas they reach. */
export async function studentsOfBatch(ctx: Ctx, departmentId: string, batchId: string, semester?: number) {
  const node = await nodeOf(ctx.collegeId, { departmentId, batchId });
  const sa = await structureAccess(ctx.collegeId, ctx.access, ctx.user);
  if (!seesNode(sa, node)) throw errors.forbidden('That’s outside the part of the academic structure you manage');
  const grants = ctx.access.areas;
  const whole = grants.some((g) => covers(g, node));
  const sections = grants.filter((g) => g.sectionId && g.departmentId === departmentId && g.batchId === batchId).map((g) => g.sectionId!);
  const reach: Prisma.UserWhereInput[] = [
    ...(ctx.access.perms.has('core.people.view') ? [userScopeWhere(ctx, 'core.people.view')] : []),
    ...(whole ? [{}] : sections.length ? [{ sectionId: null }, { sectionId: { in: sections } }] : []),
  ];
  if (!reach.length) return [];
  const users = await prisma.user.findMany({
    where: { AND: [{ collegeId: ctx.collegeId, deletedAt: null, kind: 'STUDENT', departmentId, batchId }, { OR: reach }] },
    select: ROW_SELECT,
    orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    take: 2000,
  });
  // For one semester: the section they had in it (none if they weren't placed in it), not where they are now.
  const placed = semester ? new Map((await prisma.sectionStudent.findMany({ where: { collegeId: ctx.collegeId, semester, userId: { in: users.map((u) => u.id) } }, select: { userId: true, sectionId: true } })).map((r) => [r.userId, r.sectionId])) : null;
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    image: u.image ?? null,
    email: u.email,
    kind: u.kind,
    status: u.status,
    code: u.rollNumber ?? null,
    programme: [u.degree?.shortName, u.department?.code, u.section?.name].filter(Boolean).join(' · '),
    batch: u.batch?.label ?? null,
    degree: u.degree?.shortName ?? null,
    department: u.department ? { code: u.department.code, name: u.department.name } : null,
    section: u.section?.name ?? null,
    designation: null,
    mobile: u.mobile ?? null,
    roles: [],
    degreeId: u.degreeId ?? null,
    departmentId: u.departmentId ?? null,
    batchId: u.batchId ?? null,
    sectionId: placed ? (placed.get(u.id) ?? null) : (u.sectionId ?? null),
    roleKeys: [],
    lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
    modules: {},
  }));
}

export async function bulkMoveSection(ctx: Ctx, input: z.infer<typeof moveSectionInput>) {
  const db = forTenant(ctx.collegeId);
  const section = await db.section.findUnique({ where: { id: input.sectionId }, include: { department: true, batch: true } });
  if (!section?.department.degreeId) throw errors.notFound('Section');
  const into: Node = { degreeId: section.department.degreeId, departmentId: section.departmentId, batchId: section.batchId, sectionId: section.id };
  const rows = union(await peopleEditable(ctx, input.ids), await areaMovable(ctx, input.ids, into));
  const ok = rows.filter((r) => r.kind === 'STUDENT' && r.departmentId === section.departmentId && r.batchId === section.batchId);
  const ids = ok.map((r) => r.id);
  const had = new Map((await prisma.sectionStudent.findMany({ where: { collegeId: ctx.collegeId, userId: { in: ids }, semester: section.semester }, select: { userId: true, sectionId: true } })).map((r) => [r.userId, r.sectionId]));
  await prisma.$transaction((tx) => placeInSection(tx, ctx.collegeId, ids, section));
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'bulk' }, { action: 'section.bulk_move', entityType: 'user', summary: `moved ${ok.length} students to ${section.department.code} ${section.batch.label} section ${section.name}`, before: ids.map((id) => ({ id, sectionId: had.get(id) ?? null })), after: { sectionId: section.id } });
  return { moved: ok.length, skipped: input.ids.length - ok.length, previous: ids.map((id) => ({ id, sectionId: had.get(id) ?? null, semester: section.semester })) };
}

/** Take students out of a semester's section (no semester: their latest) — they stay in the batch. Undo restores where they were. */
export const clearSectionInput = bulkInput.extend({ semester: z.coerce.number().int().min(1).max(12).optional() });
export async function bulkClearSection(ctx: Ctx, input: z.infer<typeof clearSectionInput>) {
  const rows = union(await peopleEditable(ctx, input.ids), await areaMovable(ctx, input.ids, null));
  const ok = rows.filter((r) => r.kind === 'STUDENT');
  // That semester's section, or (none given) each one's latest.
  const placed = await prisma.sectionStudent.findMany({ where: { collegeId: ctx.collegeId, userId: { in: ok.map((r) => r.id) }, ...(input.semester ? { semester: input.semester } : {}) }, orderBy: { semester: 'desc' }, select: { id: true, userId: true, sectionId: true, semester: true } });
  const before = placed.filter((r, i) => placed.findIndex((x) => x.userId === r.userId) === i);
  await prisma.$transaction(async (tx) => {
    await tx.sectionStudent.deleteMany({ where: { id: { in: before.map((r) => r.id) } } });
    await syncLatestSection(tx, ctx.collegeId, before.map((r) => r.userId));
  });
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'bulk' }, { action: 'section.bulk_clear', entityType: 'user', summary: `took ${before.length} student${before.length === 1 ? '' : 's'} out of their section`, before });
  return { cleared: before.length, previous: before.map((r) => ({ id: r.userId, sectionId: r.sectionId, semester: r.semester })) };
}

/** Everyone the directory's filters match (ids, names, codes) — "select all that match" for the bulk actions. */
export async function peopleIds(ctx: Ctx, f: PeopleFilters) {
  const where = await whereFor(ctx, f);
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({ where, select: { id: true, name: true, rollNumber: true, employeeId: true }, orderBy: { name: 'asc' }, take: 2000 }),
  ]);
  return { total, items: users.map((u) => ({ id: u.id, name: u.name, code: u.rollNumber ?? u.employeeId ?? null })) };
}

/**
 * Delete several people at once — the same as one by one (softDelete: Undo for 15 minutes). Typing how many are being
 * deleted confirms it. Never your own account, and the college always keeps a College Admin.
 */
export const bulkDeleteInput = bulkInput.extend({ confirm: z.string().trim().max(10) });

export async function bulkDelete(ctx: Ctx, input: z.infer<typeof bulkDeleteInput>) {
  if (ctx.access.peopleVia) throw errors.forbidden('People are deleted in Institution → People — take them off this module instead');
  if (input.confirm !== String(input.ids.length)) throw errors.validation('Type the number of people to confirm', [{ path: 'confirm', message: `Type ${input.ids.length} to confirm` }]);
  const rows = await idsInScope(ctx, input.ids, 'core.people.delete');
  const adminIds = new Set((await prisma.userRole.findMany({ where: { collegeId: ctx.collegeId, role: { key: COLLEGE_ADMIN }, user: { deletedAt: null } }, select: { userId: true } })).map((r) => r.userId));
  const picked = new Set(rows.map((r) => r.id));
  const adminsLeft = [...adminIds].some((id) => !picked.has(id) || id === ctx.userId);
  const skipped: Array<{ id: string; name: string; why: string }> = [];
  const go = rows.filter((r) => {
    if (r.id === ctx.userId) skipped.push({ id: r.id, name: r.name, why: 'Your own account' });
    else if (adminIds.has(r.id) && !adminsLeft) skipped.push({ id: r.id, name: r.name, why: 'The college needs a College Admin' });
    else return true;
    return false;
  });
  const ids = go.map((r) => r.id);
  const undo = ids.length ? await softDelete(ctx, ids, 'bulk') : null;
  const missing = input.ids.length - rows.length;
  return { deleted: ids.length, skipped: [...skipped, ...(missing > 0 ? [{ id: '', name: '', why: `${missing} not found or outside what you can manage` }] : [])], ...(undo ?? {}) };
}

/** Switch several accounts off (signed out everywhere) or back on — the undo of switching off. Never your own account. */
export const bulkActiveInput = bulkInput.extend({ active: z.boolean() });

export async function bulkSetActive(ctx: Ctx, input: z.infer<typeof bulkActiveInput>) {
  const rows = (await idsInScope(ctx, input.ids, activeKey(ctx))).filter((r) => r.id !== ctx.userId);
  const actor = { collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'bulk' as const };
  if (!input.active) {
    const ids = rows.filter((r) => r.status !== 'DISABLED').map((r) => r.id);
    if (ids.length) await prisma.$transaction([prisma.user.updateMany({ where: { id: { in: ids } }, data: { status: 'DISABLED' } }), prisma.session.deleteMany({ where: { userId: { in: ids } } })]);
    signOutLive(ids, 'deactivated');
    if (ids.length) await audit(actor, { action: 'user.bulk_deactivated', entityType: 'people', summary: `made ${ids.length} people inactive`, after: { ids } });
    return { updated: ids.length, skipped: input.ids.length - ids.length, ids };
  }
  const off = await prisma.user.findMany({ where: { id: { in: rows.filter((r) => r.status === 'DISABLED').map((r) => r.id) } }, select: { id: true, activatedAt: true } });
  const signedIn = off.filter((u) => u.activatedAt).map((u) => u.id);
  const never = off.filter((u) => !u.activatedAt).map((u) => u.id);
  await prisma.$transaction([prisma.user.updateMany({ where: { id: { in: signedIn } }, data: { status: 'ACTIVE' } }), prisma.user.updateMany({ where: { id: { in: never } }, data: { status: 'NOT_INVITED' } })]);
  if (off.length) await audit(actor, { action: 'user.bulk_reactivated', entityType: 'people', summary: `made ${off.length} people active again`, after: { ids: off.map((u) => u.id) } });
  return { updated: off.length, skipped: input.ids.length - off.length, ids: off.map((u) => u.id) };
}

export async function undoMoveSection(ctx: Ctx, previous: Array<{ id: string; sectionId: string | null; semester?: number }>) {
  const ids = previous.map((p) => p.id);
  // Managers undo their own moves: each student goes back to no section or a section they manage.
  const back = await Promise.all(
    [...new Set(previous.map((p) => p.sectionId))].map(async (sectionId) => {
      const these = previous.filter((p) => p.sectionId === sectionId).map((p) => p.id);
      return sectionId ? areaMovable(ctx, these, await nodeOf(ctx.collegeId, { sectionId })) : areaMovable(ctx, these, null);
    }),
  );
  const rows = union(await peopleEditable(ctx, ids), back.flat());
  const allowed = new Set(rows.map((r) => r.id));
  const todo = previous.filter((p) => allowed.has(p.id));
  await prisma.$transaction(async (tx) => {
    for (const sectionId of new Set(todo.flatMap((p) => (p.sectionId ? [p.sectionId] : [])))) {
      const sec = await tx.section.findFirst({ where: { id: sectionId, collegeId: ctx.collegeId }, select: { id: true, semester: true } });
      if (sec) await placeInSection(tx, ctx.collegeId, todo.filter((p) => p.sectionId === sectionId).map((p) => p.id), sec);
    }
    for (const semester of new Set(todo.flatMap((p) => (!p.sectionId && p.semester ? [p.semester] : [])))) {
      await takeOutOfSemester(tx, ctx.collegeId, todo.filter((p) => !p.sectionId && p.semester === semester).map((p) => p.id), semester);
    }
  });
  return { restored: rows.length };
}

export async function exportPeople(ctx: Ctx, q: z.infer<typeof peopleQuery>) {
  const filters = await resolveView(ctx, q.view, q);
  const where = await whereFor(ctx, filters);
  const t = await termsFor(ctx.collegeId);
  const users = await prisma.user.findMany({ where, select: { ...ROW_SELECT, mobile: true, gender: true }, orderBy: ORDER[q.sort]!(q.dir), take: 20_000 });
  const parts = await participationFor(ctx.collegeId, ctx.access.modules, users.map((u) => u.id));
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const mods = ctx.access.modules.filter((k) => registry.get(k)?.hooks?.participationMany);
  const head = ['Roll / ID', 'Name', 'Email', 'Mobile', 'Gender', 'Kind', t('label.degree'), t('label.department'), t('label.section'), t('label.batch'), 'Account', ...mods.map((k) => registry.get(k)!.name)];
  const lines = users.map((u) =>
    [u.rollNumber ?? u.employeeId, u.name, u.email, u.mobile, u.gender, u.kind, u.degree?.shortName, u.department?.code, u.section?.name, u.batch?.label, u.status, ...mods.map((k) => parts[k]?.[u.id]?.label ?? '')].map(esc).join(','),
  );
  await audit({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, source: 'web' }, { action: 'export', entityType: 'people', summary: `exported ${users.length} people` });
  return [head.map(esc).join(','), ...lines].join('\n');
}

export async function peopleCounts(ctx: Ctx) {
  const base = { collegeId: ctx.collegeId, deletedAt: null, ...userScopeWhere(ctx, 'core.people.view') };
  const [students, faculty] = await Promise.all([prisma.user.count({ where: { ...base, kind: 'STUDENT' } }), prisma.user.count({ where: { ...base, kind: 'FACULTY' } })]);
  return { students, faculty };
}

export async function participationPreview(ctx: Ctx, input: { batchId: string | null; degreeId?: string | null; admissionYear?: number | null; kind: string }) {
  let batchId = input.batchId;
  if (!batchId && input.degreeId && input.admissionYear) {
    batchId = (await forTenant(ctx.collegeId).batch.findFirst({ where: { degreeId: input.degreeId, admissionYear: input.admissionYear }, select: { id: true } }))?.id ?? null;
  }
  const out = [];
  for (const key of ctx.access.modules) {
    const m = registry.get(key);
    const p = m?.hooks?.participationPreview ? await m.hooks.participationPreview(ctx.collegeId, { batchId, kind: input.kind }) : null;
    out.push({ key, name: m?.name ?? key, color: m?.color, icon: m?.icon, preview: p });
  }
  return { modules: out, notEnabled: registry.modules().filter((m) => !ctx.access.modules.includes(m.key)).map((m) => m.name) };
}

export { emitPeopleChanged };
