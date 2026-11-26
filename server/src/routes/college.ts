import { Router } from 'express';
import { clock } from '../lib/clock.js';
import { registry } from '../core/modules/registry.js';
import { moduleOfEntity, modulesWhere } from '../core/audit.js';
import { agendaOnly, home, search } from '../core/home.js';
import multer from 'multer';
import { z } from 'zod';
import { h, param, parse } from '../lib/http.js';
import { errors } from '../lib/errors.js';
import { actorOf, requireCollege, requirePermission, tenant } from '../middleware/guards.js';
import { computeSetup, moduleReadiness } from '../college/setup.js';
import { adminOverview } from '../college/overview.js';
import { coAdminInput, getProfile, goLive, inviteCoAdmin, profileInput, updateProfile, uploadLogo } from '../college/profile.js';
import * as structure from '../college/structure.js';
import { accessOf, need, needCollege, needSight, nodeOf, structureAccess } from '../college/structure-access.js';
import { studentsOfBatch } from '../college/people.js';
import { via } from './people.js';
import { loadAccess } from '../core/permissions/access.js';
import * as terms from '../college/terminology.js';
import * as fields from '../college/fields.js';
import * as roles from '../college/roles.js';
import * as reportSettings from '../college/reportSettings.js';
import { createdOf } from '../college/created.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export const collegeRouter = Router();
collegeRouter.use(requireCollege);

// ───────────── Setup ─────────────
collegeRouter.get(
  '/setup',
  requirePermission('core.settings', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    const [setup, readiness, lastImport, manager] = await Promise.all([
      computeSetup(ctx.collegeId),
      moduleReadiness(ctx.collegeId),
      prisma.importJob.findFirst({ where: { collegeId: ctx.collegeId, kind: 'people' }, orderBy: { createdAt: 'desc' }, select: { id: true, fileName: true, summary: true, createdAt: true, status: true } }),
      prisma.college.findUniqueOrThrow({ where: { id: ctx.collegeId }, select: { accountOwner: true } }),
    ]);
    const owner = manager.accountOwner ? await prisma.user.findFirst({ where: { isPlatformAdmin: true, name: manager.accountOwner }, select: { name: true, email: true } }) : null;
    return { ...setup, readiness, lastImport, manager: owner };
  }),
);
collegeRouter.post('/setup/go-live', requirePermission('core.settings', 'edit'), h(async (req) => goLive(tenant(req).collegeId, actorOf(req.ctx!))));
collegeRouter.post('/setup/co-admin', requirePermission('core.roles', 'edit'), h(async (req) => inviteCoAdmin(tenant(req).collegeId, parse(coAdminInput, req.body), actorOf(req.ctx!))));

// ───────────── College profile ─────────────
collegeRouter.get('/college/profile', requirePermission('core.settings', 'view'), h(async (req) => getProfile(tenant(req).collegeId)));
collegeRouter.patch('/college/profile', requirePermission('core.settings', 'edit'), h(async (req) => updateProfile(tenant(req).collegeId, parse(profileInput, req.body), actorOf(req.ctx!))));
collegeRouter.post(
  '/college/logo',
  requirePermission('core.settings', 'edit'),
  upload.single('file'),
  h(async (req) => {
    if (!req.file) throw errors.badRequest('Choose an image');
    return uploadLogo(tenant(req).collegeId, req.file, actorOf(req.ctx!));
  }),
);

// ───────────── Report settings (one template every report follows) ─────────────
// Anyone in the college reads it (every report uses it); College settings editors change it.
collegeRouter.get('/college/report-settings', h(async (req) => reportSettings.getReportSettings(tenant(req).collegeId, tenant(req).access.perms.has('core.settings.edit'))));
collegeRouter.put('/college/report-settings', requirePermission('core.settings', 'edit'), h(async (req) => reportSettings.saveReportSettings(tenant(req).collegeId, parse(reportSettings.templateSchema, req.body), actorOf(req.ctx!))));
// The report logo library: add (PNG/JPG, multipart `file` + optional `name`), rename, remove.
collegeRouter.post(
  '/college/report-settings/logos',
  requirePermission('core.settings', 'edit'),
  upload.single('file'),
  h(async (req) => {
    if (!req.file) throw errors.badRequest('Choose an image');
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    return reportSettings.addReportLogo(tenant(req).collegeId, req.file, name, actorOf(req.ctx!));
  }),
);
collegeRouter.patch('/college/report-settings/logos/:id', requirePermission('core.settings', 'edit'), h(async (req) => reportSettings.renameReportLogo(tenant(req).collegeId, param(req, 'id'), parse(reportSettings.logoNameInput, req.body).name, actorOf(req.ctx!))));
collegeRouter.delete('/college/report-settings/logos/:id', requirePermission('core.settings', 'edit'), h(async (req) => reportSettings.removeReportLogo(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));

// ───────────── "Created …" on forms ─────────────
// When and by whom a record was created (only records of the signed-in college).
collegeRouter.get('/created/:type/:id', h(async (req) => createdOf(tenant(req).collegeId, param(req, 'type'), param(req, 'id'))));

// ───────────── Academic structure ─────────────
// Everyone sees (and changes) only the part they reach — College-wide roles all of it; Degree / Department / Section
// scoped roles and people given an area ("Managed by") just theirs. Each change asks for the level it needs
// (see college/structure-access.ts).
const ONLY_COLLEGE = 'Only college-wide roles (like College Admin) can do this';
collegeRouter.get(
  '/structure',
  // From a module's People page (`?via=hall`): read to pick someone's degree and department.
  via,
  requirePermission('core.structure', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    const viewAs = typeof req.query.viewAs === 'string' ? req.query.viewAs : null;
    // "View as": an admin previews exactly what someone else sees.
    if (viewAs && ctx.access.perms.has('core.roles.view')) {
      const u = await prisma.user.findFirst({ where: { id: viewAs, collegeId: ctx.collegeId, deletedAt: null }, select: { id: true, name: true, departmentId: true, degreeId: true, sectionId: true } });
      if (!u) throw errors.notFound('Person');
      const theirs = await loadAccess(ctx.collegeId, u);
      return structure.getStructure(ctx.collegeId, await structureAccess(ctx.collegeId, theirs, u), { previewOf: { id: u.id, name: u.name } });
    }
    return structure.getStructure(ctx.collegeId, await accessOf(req));
  }),
);
collegeRouter.get('/structure/history', requirePermission('core.structure', 'view'), h(async (req) => (await needCollege(req, 'view', 'The history covers the whole college'), { items: await structure.structureHistory(tenant(req).collegeId) })));

// Degrees: college-wide only.
collegeRouter.post('/structure/degrees', requirePermission('core.structure', 'create'), h(async (req) => (await needCollege(req, 'create', ONLY_COLLEGE), structure.createDegree(tenant(req).collegeId, parse(structure.degreeInput, req.body), actorOf(req.ctx!)))));
collegeRouter.patch('/structure/degrees/:id', requirePermission('core.structure', 'edit'), h(async (req) => (await needCollege(req, 'edit', ONLY_COLLEGE), structure.updateDegree(tenant(req).collegeId, param(req, 'id'), parse(structure.degreeInput.partial(), req.body), actorOf(req.ctx!)))));
collegeRouter.get('/structure/degrees/:id/usage', requirePermission('core.structure', 'view'), h(async (req) => (await needCollege(req, 'delete', ONLY_COLLEGE), structure.degreeUsage(tenant(req).collegeId, param(req, 'id')))));
collegeRouter.delete('/structure/degrees/:id', requirePermission('core.structure', 'delete'), h(async (req) => (await needCollege(req, 'delete', ONLY_COLLEGE), structure.deleteDegree(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!)))));

// Departments: the whole degree's level.
const degreeOfDept = async (req: Parameters<typeof tenant>[0]) => ({ degreeId: (await nodeOf(tenant(req).collegeId, { departmentId: param(req, 'id') })).degreeId });
collegeRouter.post(
  '/structure/departments',
  requirePermission('core.structure', 'create'),
  h(async (req) => {
    const input = parse(structure.departmentInput, req.body);
    await need(req, 'create', { degreeId: input.degreeId });
    return structure.createDepartment(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.patch('/structure/departments/:id', requirePermission('core.structure', 'edit'), h(async (req) => (await need(req, 'edit', await degreeOfDept(req)), structure.updateDepartment(tenant(req).collegeId, param(req, 'id'), parse(structure.departmentPatch, req.body), actorOf(req.ctx!)))));
collegeRouter.get('/structure/departments/:id/usage', requirePermission('core.structure', 'view'), h(async (req) => (await need(req, 'delete', await degreeOfDept(req)), structure.departmentUsage(tenant(req).collegeId, param(req, 'id')))));
collegeRouter.delete('/structure/departments/:id', requirePermission('core.structure', 'delete'), h(async (req) => (await need(req, 'delete', await degreeOfDept(req)), structure.deleteDepartment(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!)))));

// Sections: the batch's level (in its department).
const batchOfSection = async (req: Parameters<typeof tenant>[0]) => {
  const n = await nodeOf(tenant(req).collegeId, { sectionId: param(req, 'id') });
  return { degreeId: n.degreeId, departmentId: n.departmentId, batchId: n.batchId };
};
collegeRouter.post(
  '/structure/sections/copy',
  requirePermission('core.structure', 'create'),
  h(async (req) => {
    const input = parse(structure.sectionCopyInput, req.body);
    await need(req, 'create', await nodeOf(tenant(req).collegeId, { departmentId: input.departmentId, batchId: input.batchId }));
    return structure.copySections(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.post(
  '/structure/sections',
  requirePermission('core.structure', 'create'),
  h(async (req) => {
    const input = parse(structure.sectionInput, req.body);
    await need(req, 'create', await nodeOf(tenant(req).collegeId, { departmentId: input.departmentId, batchId: input.batchId }));
    return structure.createSection(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.patch('/structure/sections/:id', requirePermission('core.structure', 'edit'), h(async (req) => (await need(req, 'edit', await batchOfSection(req)), structure.updateSection(tenant(req).collegeId, param(req, 'id'), parse(structure.sectionPatch, req.body), actorOf(req.ctx!)))));
collegeRouter.delete('/structure/sections/:id', requirePermission('core.structure', 'delete'), h(async (req) => (await need(req, 'delete', await batchOfSection(req)), structure.deleteSection(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!), Number(req.query.semester) || undefined))));

// Batches: added to / removed from a department at its level; whole-batch semester dates at the degree's.
const wholeBatch = async (req: Parameters<typeof tenant>[0]) => nodeOf(tenant(req).collegeId, { batchId: param(req, 'id') });
const WHOLE_BATCH = 'Dates for the whole batch are set by whoever manages the whole degree — set your department’s own dates instead';
collegeRouter.post(
  '/structure/batches',
  requirePermission('core.structure', 'create'),
  h(async (req) => {
    const input = parse(structure.batchInput, req.body);
    await need(req, 'create', await nodeOf(tenant(req).collegeId, { departmentId: input.departmentId }));
    if (input.terms?.length) await need(req, 'edit', { degreeId: input.degreeId, batchId: '' }, WHOLE_BATCH);
    return structure.createBatch(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.put(
  '/structure/semesters',
  requirePermission('core.structure', 'edit'),
  h(async (req) => {
    const input = parse(structure.enableInput, req.body);
    for (const id of new Set(input.items.map((i) => i.batchId))) await need(req, 'edit', await nodeOf(tenant(req).collegeId, { batchId: id }), WHOLE_BATCH);
    return structure.enableSemesters(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.put('/structure/batches/:id/semesters', requirePermission('core.structure', 'edit'), h(async (req) => (await need(req, 'edit', await wholeBatch(req), WHOLE_BATCH), structure.setBatchTerms(tenant(req).collegeId, param(req, 'id'), parse(structure.termsInput, req.body), actorOf(req.ctx!)))));
collegeRouter.put('/structure/batches/:id/semesters/:semester', requirePermission('core.structure', 'edit'), h(async (req) => (await need(req, 'edit', await wholeBatch(req), WHOLE_BATCH), structure.setBatchTerm(tenant(req).collegeId, param(req, 'id'), Number(param(req, 'semester')), parse(structure.termInput, req.body), actorOf(req.ctx!)))));
collegeRouter.put(
  '/structure/batches/:id/semesters/:semester/departments',
  requirePermission('core.structure', 'edit'),
  h(async (req) => {
    const input = parse(structure.departmentTermInput, req.body);
    for (const departmentId of input.departmentIds) await need(req, 'edit', await nodeOf(tenant(req).collegeId, { departmentId, batchId: param(req, 'id') }));
    return structure.setDepartmentTerms(tenant(req).collegeId, param(req, 'id'), Number(param(req, 'semester')), input, actorOf(req.ctx!));
  }),
);
collegeRouter.delete(
  '/structure/batches/:id/semesters/:semester/departments/:departmentId',
  requirePermission('core.structure', 'edit'),
  h(async (req) => {
    await need(req, 'edit', await nodeOf(tenant(req).collegeId, { departmentId: param(req, 'departmentId'), batchId: param(req, 'id') }));
    return structure.clearDepartmentTerm(tenant(req).collegeId, param(req, 'id'), Number(param(req, 'semester')), param(req, 'departmentId'), actorOf(req.ctx!));
  }),
);
collegeRouter.delete('/structure/batches/:id/semesters/:semester', requirePermission('core.structure', 'edit'), h(async (req) => (await need(req, 'edit', await wholeBatch(req), WHOLE_BATCH), structure.clearBatchTerm(tenant(req).collegeId, param(req, 'id'), Number(param(req, 'semester')), actorOf(req.ctx!)))));
collegeRouter.delete(
  '/structure/batches/:id',
  requirePermission('core.structure', 'delete'),
  h(async (req) => {
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    await need(req, 'delete', departmentId ? await nodeOf(tenant(req).collegeId, { departmentId }) : await wholeBatch(req));
    return structure.deleteBatch(tenant(req).collegeId, param(req, 'id'), departmentId, actorOf(req.ctx!));
  }),
);

// Courses: the department's level.
collegeRouter.get(
  '/structure/courses',
  requirePermission('core.structure', 'view'),
  h(async (req) => {
    const q = parse(z.object({ departmentId: z.string().min(1), semester: z.coerce.number().int().optional() }), req.query);
    await needSight(req, await nodeOf(tenant(req).collegeId, { departmentId: q.departmentId }));
    return { items: await structure.listCourses(tenant(req).collegeId, q.departmentId, q.semester) };
  }),
);
collegeRouter.post(
  '/structure/courses',
  requirePermission('core.structure', 'create'),
  h(async (req) => {
    const input = parse(structure.courseInput, req.body);
    await need(req, 'create', await nodeOf(tenant(req).collegeId, { departmentId: input.departmentId }));
    return structure.createCourse(tenant(req).collegeId, input, actorOf(req.ctx!));
  }),
);
collegeRouter.delete(
  '/structure/courses/:id',
  requirePermission('core.structure', 'delete'),
  h(async (req) => {
    const c = await prisma.course.findFirst({ where: { id: param(req, 'id'), collegeId: tenant(req).collegeId }, select: { departmentId: true } });
    if (!c) throw errors.notFound('Course');
    await need(req, 'delete', await nodeOf(tenant(req).collegeId, { departmentId: c.departmentId }));
    return structure.deleteCourse(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!));
  }),
);

collegeRouter.post(
  '/structure/import',
  requirePermission('core.structure', 'create'),
  upload.single('file'),
  h(async (req) => {
    await needCollege(req, 'create', ONLY_COLLEGE);
    if (!req.file) throw errors.badRequest('Choose a CSV file');
    if (!/\.csv$/i.test(req.file.originalname)) throw errors.badRequest('Upload a .csv file');
    return structure.previewStructureImport(tenant(req).collegeId, req.file, req.ctx!.userId);
  }),
);
collegeRouter.post('/structure/import/:id/apply', requirePermission('core.structure', 'create'), h(async (req) => (await needCollege(req, 'create', ONLY_COLLEGE), structure.applyStructureImport(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!)))));

// Students of one department's batch (enrollment) — what the person reaches: their People scope, plus the areas they manage.
collegeRouter.get(
  '/structure/students',
  requirePermission('core.structure', 'view'),
  h(async (req) => {
    const q = parse(z.object({ departmentId: z.string().min(1), batchId: z.string().min(1), semester: z.coerce.number().int().min(1).max(12).optional() }), req.query);
    return { items: await studentsOfBatch(tenant(req), q.departmentId, q.batchId, q.semester) };
  }),
);


// ───────────── Terminology ─────────────
// Dynamic fields (Industries, Job roles …): managed with Terminology & settings; every signed-in user can read the dropdown values.
// The role categories to pick from (role form, role names) — every signed-in user can read them.
collegeRouter.get('/fields/role-categories', h(async (req) => ({ items: await fields.roleCategories(tenant(req).collegeId) })));
// Hall types and facilities are also kept from Hall booking → Halls & settings: its View / Edit do for those two lists.
const HALL_SETTINGS_KINDS = new Set(['hall_type', 'hall_facility']);
function mayFields(ctx: ReturnType<typeof tenant>, kind: string | undefined, action: 'view' | 'edit') {
  if (ctx.access.perms.has(`core.settings.${action}`)) return;
  // Adding a hall can add a facility it has too (Halls & settings → Create).
  if (kind && HALL_SETTINGS_KINDS.has(kind) && (ctx.access.perms.has(`hall.manage.${action}`) || (action === 'edit' && ctx.access.perms.has('hall.manage.create')))) return;
  throw errors.forbidden('You can’t change these lists');
}
collegeRouter.get('/fields', h(async (req) => {
  const kind = parse(fields.kindInput, req.query.kind);
  mayFields(tenant(req), kind, 'view');
  return fields.list(tenant(req).collegeId, kind);
}));
collegeRouter.get('/fields/options', h(async (req) => {
  const q = parse(fields.optionsQuery, req.query);
  return fields.options(tenant(req).collegeId, q.kind, q.category);
}));
collegeRouter.post('/fields', h(async (req) => {
  const input = parse(fields.createInput, req.body);
  mayFields(tenant(req), input.kind, 'edit');
  return fields.create(tenant(req).collegeId, input, actorOf(req.ctx!));
}));
collegeRouter.patch('/fields/:id', h(async (req) => {
  const ctx = tenant(req);
  const row = await prisma.fieldOption.findFirst({ where: { id: param(req, 'id'), collegeId: ctx.collegeId }, select: { kind: true } });
  mayFields(ctx, row?.kind, 'edit');
  return fields.update(ctx.collegeId, param(req, 'id'), parse(fields.updateInput, req.body), actorOf(req.ctx!));
}));
collegeRouter.delete('/fields/:id', h(async (req) => {
  const ctx = tenant(req);
  const row = await prisma.fieldOption.findFirst({ where: { id: param(req, 'id'), collegeId: ctx.collegeId }, select: { kind: true } });
  mayFields(ctx, row?.kind, 'edit');
  return fields.remove(ctx.collegeId, param(req, 'id'), actorOf(req.ctx!));
}));
collegeRouter.get('/terminology', requirePermission('core.settings', 'view'), h(async (req) => terms.getTerminology(tenant(req).collegeId)));
collegeRouter.put('/terminology/draft', requirePermission('core.settings', 'edit'), h(async (req) => terms.saveDraft(tenant(req).collegeId, parse(terms.draftInput, req.body))));
collegeRouter.post('/terminology/publish', requirePermission('core.settings', 'edit'), h(async (req) => terms.publish(tenant(req).collegeId, actorOf(req.ctx!))));
collegeRouter.post('/terminology/discard', requirePermission('core.settings', 'edit'), h(async (req) => terms.discardDraft(tenant(req).collegeId)));

// ───────────── Roles & access ─────────────
collegeRouter.get('/roles/catalog', requirePermission('core.roles', 'view'), h(async (req) => roles.catalog(tenant(req).collegeId)));
collegeRouter.get('/roles/templates', requirePermission('core.roles', 'view'), h(async () => ({ items: roles.templates() })));
collegeRouter.get('/roles', requirePermission('core.roles', 'view'), h(async (req) => ({ items: await roles.listRoles(tenant(req).collegeId) })));
collegeRouter.post('/roles', requirePermission('core.roles', 'create'), h(async (req) => roles.createRole(tenant(req).collegeId, parse(roles.roleCreate, req.body), actorOf(req.ctx!))));
collegeRouter.get('/roles/:id', requirePermission('core.roles', 'view'), h(async (req) => roles.getRole(tenant(req).collegeId, param(req, 'id'))));
collegeRouter.put('/roles/:id', requirePermission('core.roles', 'edit'), h(async (req) => roles.updateRole(tenant(req).collegeId, param(req, 'id'), parse(roles.roleUpdate, req.body), actorOf(req.ctx!))));
collegeRouter.delete('/roles/:id', requirePermission('core.roles', 'delete'), h(async (req) => roles.deleteRole(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));
collegeRouter.get('/roles/:id/members', requirePermission('core.roles', 'view'), h(async (req) => ({ items: await roles.roleMembers(tenant(req).collegeId, param(req, 'id')) })));
collegeRouter.post(
  '/roles/:id/members',
  requirePermission('core.roles', 'edit'),
  h(async (req) => roles.assignRole(tenant(req).collegeId, param(req, 'id'), parse(z.object({ userIds: z.array(z.string()).min(1).max(500) }), req.body).userIds, actorOf(req.ctx!))),
);
collegeRouter.delete('/roles/:id/members/:userId', requirePermission('core.roles', 'edit'), h(async (req) => roles.unassignRole(tenant(req).collegeId, param(req, 'id'), param(req, 'userId'), actorOf(req.ctx!))));

// ───────────── Logs ─────────────

/**
 * The modules this person may read logs for: the ones they hold any permission in, and that their college has. Core is
 * the institution's own records (people, roles, structure, the college, signing in and out) — anyone who may read logs
 * at all may read those. Nothing from a module they don't work in ever reaches them, filter or no filter.
 */
function logModulesFor(ctx: ReturnType<typeof tenant>): string[] {
  const held = new Set([...ctx.access.perms.keys()].map((k) => k.split('.')[0]!));
  const on = (k: string) => registry.get(k)?.core || ctx.access.modules.includes(k);
  return registry
    .modules()
    .map((m) => m.key)
    .filter((k) => held.has(k) && on(k));
}

const logsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  /** One or more module keys, comma separated — empty: every module this person may read. */
  modules: z.string().max(200).optional(),
  entityType: z.string().max(40).optional(),
  /** create · update · delete · sign_in · sign_out … */
  action: z.string().max(40).optional(),
  /** One person's doings. */
  actorId: z.string().max(40).optional(),
  q: z.string().trim().max(80).optional(),
  source: z.string().max(30).optional(),
  /** The window, to the minute — either end on its own works. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

collegeRouter.get(
  '/audit',
  requirePermission('core.audit', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    // Students never read logs, whatever a role may say.
    if (ctx.user.kind === 'STUDENT') throw errors.forbidden('You don’t have access to this');
    const q = parse(logsQuery, req.query);
    const mine = logModulesFor(ctx);
    const asked = (q.modules ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    // Only the modules they may read — an asked-for module they can't see is simply not among them.
    const picked = asked.length ? asked.filter((m) => mine.includes(m)) : mine;
    const search = q.q
      ? [{ summary: { contains: q.q, mode: 'insensitive' as const } }, { actorName: { contains: q.q, mode: 'insensitive' as const } }, { entityType: { contains: q.q, mode: 'insensitive' as const } }]
      : null;
    const where: Prisma.AuditLogWhereInput = {
      collegeId: ctx.collegeId,
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.source ? { source: q.source } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
      AND: [modulesWhere(picked), ...(search ? [{ OR: search }] : [])],
    };
    // Nothing they may read: an empty page rather than everybody's.
    if (!picked.length) return { items: [], total: 0, page: 1, pageSize: q.pageSize, pageCount: 1, modules: [], actions: [], actors: [], records: [] };
    const [rows, total, actions, actors, records] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      prisma.auditLog.count({ where }),
      // What the filters can offer, from what this person may actually read — not a fixed list that mostly finds nothing.
      prisma.auditLog.groupBy({ by: ['action'], where: { collegeId: ctx.collegeId, AND: [modulesWhere(picked)] }, _count: { _all: true }, orderBy: { _count: { action: 'desc' } }, take: 40 }),
      prisma.auditLog.groupBy({ by: ['actorId', 'actorName'], where: { collegeId: ctx.collegeId, actorId: { not: null }, AND: [modulesWhere(picked)] }, _count: { _all: true }, orderBy: { _count: { actorId: 'desc' } }, take: 60 }),
      // The kinds of record there are to filter by — courses, activities, people, roles … — within what they may read.
      prisma.auditLog.groupBy({ by: ['entityType'], where: { collegeId: ctx.collegeId, AND: [modulesWhere(picked)] }, _count: { _all: true }, orderBy: { _count: { entityType: 'desc' } }, take: 60 }),
    ]);
    const items = rows.map((r) => ({ ...r, module: moduleOfEntity(r.entityType) }));
    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
      /** The modules this person may read — what the module picker offers. */
      modules: mine.map((key) => ({ key, label: registry.get(key)?.name ?? key })),
      actions: actions.map((a) => ({ value: a.action, count: a._count._all })),
      actors: actors.map((a) => ({ id: a.actorId!, name: a.actorName ?? 'Someone', count: a._count._all })),
      records: records.map((r) => ({ value: r.entityType, module: moduleOfEntity(r.entityType), count: r._count._all })),
    };
  }),
);

/** Faculty picker for HOD / class advisor (structure screens). */
collegeRouter.get(
  '/structure/faculty',
  requirePermission('core.structure', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    const q = parse(z.object({ departmentId: z.string().optional(), q: z.string().trim().max(60).optional() }), req.query);
    if (q.departmentId) await needSight(req, await nodeOf(ctx.collegeId, { departmentId: q.departmentId }));
    else await needCollege(req, 'view', 'Pick a department first');
    const items = await prisma.user.findMany({
      where: { collegeId: ctx.collegeId, kind: 'FACULTY', deletedAt: null, ...(q.departmentId ? { departmentId: q.departmentId } : {}), ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}) },
      select: { id: true, name: true, designation: true, department: { select: { code: true } } },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return { items };
  }),
);

/** Lightweight people lookup (role members, pickers). The full directory lives in /people. */
collegeRouter.get(
  '/people/lookup',
  requirePermission('core.people', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    const q = parse(z.object({ q: z.string().trim().min(1).max(60), kind: z.enum(['STUDENT', 'FACULTY', 'STAFF']).optional(), categories: z.string().trim().max(400).optional() }), req.query);
    // Role form → People: only people holding a role in the role's categories / modules (Institution → everyone).
    const cats = (q.categories ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    const byCategory = cats.length && !cats.some(fields.isCollegeWide) ? { userRoles: { some: { role: fields.roleInCategories(cats) } } } : {};
    const items = await prisma.user.findMany({
      where: {
        collegeId: ctx.collegeId,
        deletedAt: null,
        ...(q.kind ? { kind: q.kind } : {}),
        ...byCategory,
        OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { rollNumber: { contains: q.q, mode: 'insensitive' } }, { employeeId: { contains: q.q, mode: 'insensitive' } }],
      },
      select: { id: true, name: true, email: true, image: true, kind: true, rollNumber: true, designation: true, department: { select: { code: true } } },
      orderBy: { name: 'asc' },
      take: 20,
    });
    return { items };
  }),
);

// ───────────── Home + ⌘K ─────────────
collegeRouter.get('/home', h(async (req) => home(tenant(req))));
collegeRouter.get('/home/agenda', h(async (req) => agendaOnly(tenant(req))));
/** The College Admin's Home: the college at a glance (college/overview.ts). */
collegeRouter.get(
  '/home/overview',
  h(async (req) => {
    const ctx = tenant(req);
    if (!ctx.access.isCollegeAdmin) throw errors.forbidden('You don’t have access to this');
    return adminOverview(ctx.collegeId);
  }),
);
collegeRouter.get(
  '/search',
  h(async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(80) }), req.query);
    return search(tenant(req), q);
  }),
);

/** Notification catalogue: every event the enabled modules publish, from their manifests. */
collegeRouter.get(
  '/notifications/catalog',
  requirePermission('core.settings', 'view'),
  h(async (req) => {
    const ctx = tenant(req);
    const since = clock.addDays(clock.now(), -30);
    const sent = await prisma.notification.groupBy({ by: ['eventKey'], where: { collegeId: ctx.collegeId, createdAt: { gte: since } }, _count: { _all: true } });
    return {
      modules: registry
        .all()
        .filter((m) => m.core || ctx.access.modules.includes(m.key))
        .map((m) => ({ key: m.key, name: m.name, color: m.color, icon: m.icon, events: m.notificationEvents.map((e) => ({ ...e, last30: sent.find((s) => s.eventKey === e.key)?._count._all ?? 0 })) })),
    };
  }),
);
