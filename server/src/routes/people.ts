import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { h, param, parse } from '../lib/http.js';
import { errors } from '../lib/errors.js';
import { clock } from '../lib/clock.js';
import { actorOf, requireCollege, requirePermission, tenant } from '../middleware/guards.js';
import * as people from '../college/people.js';
import * as moduleAccess from '../college/module-access.js';
import * as imp from '../college/people-import.js';
import { studentLicence } from '../core/licence.js';
import { sendInvite } from '../services/invites.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export const peopleRouter = Router();

/** Moving students between sections: People → edit, or managing an area of the structure (their own sections only). */
const enrollers: RequestHandler = (req, res, next) => (req.ctx?.access?.areas.some((a) => a.manage) && !req.ctx.access.perms.has('core.people.edit') ? next() : requirePermission('core.people', 'edit')(req, res, next));
peopleRouter.use('/people', requireCollege);
/** Bulk upload gives the default role only — not for people whose People access comes from a module role (Hall Incharge …). */
const notByCategory: RequestHandler = (req, _res, next) => (req.ctx?.access?.peopleCategories ? next(errors.forbidden('Add people one at a time with a role from your module')) : next());
/**
 * `?via=hall` / `?via=placement`: the request comes from that module's People page — its People permissions stand in
 * for Institution People's, reaching only the people in the module (people.viaAccess). Only on the routes that page uses.
 */
export const via: RequestHandler = (req, _res, next) => {
  const m = typeof req.query.via === 'string' ? req.query.via : null;
  if (!m) return next();
  people
    .viaAccess(tenant(req), m)
    .then((access) => {
      req.ctx = { ...req.ctx!, access };
      next();
    })
    .catch(next);
};
/** Making someone active / inactive: People → Delete, or Approve on a module's People page. */
const activator: RequestHandler = (req, res, next) => requirePermission('core.people', req.ctx?.access?.peopleVia ? 'approve' : 'delete')(req, res, next);

peopleRouter.get('/people', requirePermission('core.people', 'view'), h(async (req) => people.listPeople(tenant(req), parse(people.peopleQuery, req.query))));
// A module's People page — who is active in Hall booking / Placement (its own permission, not People access).
peopleRouter.get('/people/module/:module', h(async (req) => people.modulePeople(tenant(req), param(req, 'module'), parse(people.peopleQuery, req.query))));
// Add → Existing person: who isn't in the module yet; one person's permissions there (read, save); a student joining the season.
peopleRouter.get('/people/module/:module/candidates', h(async (req) => moduleAccess.moduleCandidates(tenant(req), param(req, 'module'), parse(moduleAccess.candidatesQuery, req.query))));
peopleRouter.get('/people/module/:module/access/:userId', h(async (req) => moduleAccess.moduleAccessOf(tenant(req), param(req, 'module'), param(req, 'userId'))));
peopleRouter.put('/people/module/:module/access/:userId', h(async (req) => moduleAccess.setModuleAccess(tenant(req), param(req, 'module'), param(req, 'userId'), parse(moduleAccess.moduleAccessInput, req.body))));
peopleRouter.post('/people/module/:module/add', h(async (req) => moduleAccess.addPeople(tenant(req), param(req, 'module'), parse(moduleAccess.addPeopleInput, req.body))));
// Take people off the module (it's switched off for them; their account stays).
peopleRouter.post('/people/module/:module/remove', h(async (req) => moduleAccess.removePeople(tenant(req), param(req, 'module'), parse(moduleAccess.removePeopleInput, req.body))));
peopleRouter.post('/people/module/:module/join/:userId', h(async (req) => moduleAccess.joinSeason(tenant(req), param(req, 'module'), param(req, 'userId'))));
peopleRouter.get('/people/licence', requirePermission('core.people', 'view'), h(async (req) => studentLicence(tenant(req).collegeId)));
peopleRouter.get('/people/counts', requirePermission('core.people', 'view'), h(async (req) => people.peopleCounts(tenant(req))));
peopleRouter.get('/people/codes', requirePermission('core.people', 'view'), h(async (req) => people.peopleCodes(tenant(req), parse(people.codesQuery, req.query))));
peopleRouter.get('/people/ids', requirePermission('core.people', 'view'), h(async (req) => people.peopleIds(tenant(req), parse(people.peopleFilters, req.query))));
peopleRouter.get('/people/views', requirePermission('core.people', 'view'), h(async (req) => ({ items: await people.listViews(tenant(req)) })));
peopleRouter.post('/people/views', requirePermission('core.people', 'view'), h(async (req) => people.createView(tenant(req), parse(people.viewInput, req.body))));
peopleRouter.delete('/people/views/:id', requirePermission('core.people', 'view'), h(async (req) => people.deleteView(tenant(req), param(req, 'id'))));
// Roles a person with module-based People access can give when adding someone.
peopleRouter.get('/people/roles', via, requirePermission('core.people', 'create'), h(async (req) => people.assignableRoles(tenant(req))));

peopleRouter.get(
  '/people/check',
  via,
  requirePermission('core.people', 'view'),
  h(async (req) => {
    const q = parse(z.object({ rollNumber: z.string().max(20).optional(), employeeId: z.string().max(20).optional(), email: z.string().max(120).optional(), exclude: z.string().optional() }), req.query);
    if (q.rollNumber) return people.checkCode(tenant(req), 'rollNumber', q.rollNumber, q.exclude);
    if (q.employeeId) return people.checkCode(tenant(req), 'employeeId', q.employeeId, q.exclude);
    if (q.email) return people.checkEmail(q.email, q.exclude);
    throw errors.badRequest('Nothing to check');
  }),
);

peopleRouter.get(
  '/people/preview',
  via,
  requirePermission('core.people', 'view'),
  h(async (req) => {
    const q = parse(z.object({ batchId: z.string().optional(), degreeId: z.string().optional(), admissionYear: z.coerce.number().int().optional(), kind: z.string().default('STUDENT') }), req.query);
    return people.participationPreview(tenant(req), { batchId: q.batchId ?? null, degreeId: q.degreeId, admissionYear: q.admissionYear, kind: q.kind });
  }),
);

peopleRouter.get(
  '/people/export',
  via,
  requirePermission('core.people', 'export'),
  h(async (req, res) => {
    const csv = await people.exportPeople(tenant(req), parse(people.peopleQuery, req.query));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="people-${clock.now().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  }),
);

// ── Import ──
peopleRouter.get(
  '/people/import/template',
  requirePermission('core.people', 'create'),
  h(async (req, res) => {
    const { kind } = parse(z.object({ kind: z.enum(['STUDENT', 'FACULTY']).default('STUDENT') }), req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${kind.toLowerCase()}-import-template.csv"`);
    res.send(imp.template(kind));
  }),
);
peopleRouter.post(
  '/people/import',
  requirePermission('core.people', 'create'),
  notByCategory,
  upload.single('file'),
  h(async (req) => {
    if (!req.file) throw errors.badRequest('Choose an Excel, CSV or PDF file');
    const { kind } = parse(z.object({ kind: z.enum(['STUDENT', 'FACULTY']).default('STUDENT') }), req.body);
    return imp.uploadImport(tenant(req), req.file, kind);
  }),
);
peopleRouter.post('/people/import/:id/validate', requirePermission('core.people', 'create'), h(async (req) => imp.validateImport(tenant(req), param(req, 'id'), parse(imp.validateInput, req.body))));
peopleRouter.post('/people/import/:id/apply', requirePermission('core.people', 'create'), notByCategory, h(async (req) => imp.applyImport(tenant(req), param(req, 'id'), parse(imp.applyInput, req.body))));
peopleRouter.get('/people/import/:id', requirePermission('core.people', 'create'), h(async (req) => imp.importStatus(tenant(req), param(req, 'id'))));
peopleRouter.post('/people/import/:id/undo', requirePermission('core.people', 'delete'), h(async (req) => imp.undoImport(tenant(req), param(req, 'id'))));

// ── Bulk ──
peopleRouter.post('/people/bulk/invite', via, requirePermission('core.people', 'edit'), h(async (req) => people.bulkInvite(tenant(req), parse(people.bulkInput, req.body).ids)));
peopleRouter.post('/people/bulk/module-access', requirePermission('core.people', 'edit'), h(async (req) => people.bulkModuleAccess(tenant(req), parse(people.moduleAccessInput, req.body))));
peopleRouter.post('/people/bulk/move-section', enrollers, h(async (req) => people.bulkMoveSection(tenant(req), parse(people.moveSectionInput, req.body))));
peopleRouter.post('/people/bulk/clear-section', enrollers, h(async (req) => people.bulkClearSection(tenant(req), parse(people.clearSectionInput, req.body))));
peopleRouter.post('/people/bulk/delete', via, requirePermission('core.people', 'delete'), h(async (req) => people.bulkDelete(tenant(req), parse(people.bulkDeleteInput, req.body))));
peopleRouter.post('/people/deleted/:undoId/undo', via, requirePermission('core.people', 'delete'), h(async (req) => people.undoDelete(tenant(req), param(req, 'undoId'))));
peopleRouter.post('/people/bulk/active', via, activator, h(async (req) => people.bulkSetActive(tenant(req), parse(people.bulkActiveInput, req.body))));
peopleRouter.post(
  '/people/bulk/move-section/undo',
  enrollers,
  h(async (req) => people.undoMoveSection(tenant(req), parse(z.object({ previous: z.array(z.object({ id: z.string(), sectionId: z.string().nullable(), semester: z.number().int().min(1).max(12).optional() })).max(2000) }), req.body).previous)),
);

// ── One person ──
peopleRouter.post('/people', via, requirePermission('core.people', 'create'), h(async (req) => people.createPerson(tenant(req), parse(people.personInput, req.body))));
peopleRouter.get('/people/summary', requirePermission('core.people', 'view'), h(async (req) => people.peopleSummary(tenant(req), parse(z.object({ group: z.enum(['students', 'staff']).optional() }), req.query).group)));
peopleRouter.get('/people/:id', via, requirePermission('core.people', 'view'), h(async (req) => people.getPerson(tenant(req), param(req, 'id'))));
peopleRouter.patch('/people/:id', via, requirePermission('core.people', 'edit'), h(async (req) => people.updatePerson(tenant(req), param(req, 'id'), parse(people.personPatch, req.body))));
peopleRouter.post(
  '/people/:id/invite',
  via,
  requirePermission('core.people', 'edit'),
  h(async (req) => {
    const ctx = tenant(req);
    await people.getPerson(ctx, param(req, 'id')); // scope check
    return sendInvite(ctx.collegeId, param(req, 'id'), actorOf(ctx));
  }),
);
peopleRouter.post(
  '/people/:id/delete',
  via,
  requirePermission('core.people', 'delete'),
  h(async (req) => people.deletePerson(tenant(req), param(req, 'id'), parse(z.object({ confirm: z.string().max(120) }), req.body).confirm)),
);
peopleRouter.post('/people/:id/reset-password', via, requirePermission('core.people', 'edit'), h(async (req) => people.resetPassword(tenant(req), param(req, 'id'))));
peopleRouter.post(
  '/people/:id/deactivate',
  via,
  activator,
  h(async (req) => people.deactivate(tenant(req), param(req, 'id'), parse(z.object({ reactivate: z.boolean().default(false) }), req.body).reactivate)),
);
