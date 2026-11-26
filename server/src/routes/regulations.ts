import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { h, param, parse } from '../lib/http.js';
import { errors } from '../lib/errors.js';
import { actorOf, requireCollege, requirePermission, tenant } from '../middleware/guards.js';
import * as regs from '../college/regulations.js';

// Curriculum PDFs carry the syllabus too — allow large files.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024 } });

export const regulationsRouter = Router();
regulationsRouter.use(['/regulations', '/curricula'], requireCollege);

const view = requirePermission('core.regulations', 'view');
const create = requirePermission('core.regulations', 'create');
const edit = requirePermission('core.regulations', 'edit');
const del = requirePermission('core.regulations', 'delete');

regulationsRouter.get('/regulations', view, h(async (req) => regs.listRegulations(tenant(req).collegeId)));
regulationsRouter.post('/regulations', create, h(async (req) => regs.createRegulation(tenant(req).collegeId, parse(regs.regulationInput, req.body), actorOf(req.ctx!))));

// Anna University's site: its regulations, one regulation's programmes, a programme's PDF read into courses.
regulationsRouter.get('/regulations/official', create, h(async () => ({ items: await regs.officialRegulations() })));
regulationsRouter.get('/regulations/official/listing', create, h(async (req) => regs.officialListing(parse(z.object({ url: z.string().min(8).max(500) }), req.query).url)));
regulationsRouter.post(
  '/regulations/read',
  create,
  upload.single('file'),
  h(async (req) => {
    if (req.file) return regs.readUpload(req.file);
    const { url } = parse(z.object({ url: z.string().min(8).max(500) }), req.body);
    return regs.readOfficial(url);
  }),
);

regulationsRouter.patch('/regulations/:id', edit, h(async (req) => regs.updateRegulation(tenant(req).collegeId, param(req, 'id'), parse(regs.regulationInput.partial(), req.body), actorOf(req.ctx!))));
regulationsRouter.delete('/regulations/:id', del, h(async (req) => regs.deleteRegulation(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));
regulationsRouter.post('/regulations/:id/curricula', create, h(async (req) => regs.createCurriculum(tenant(req).collegeId, param(req, 'id'), parse(regs.curriculumInput, req.body), actorOf(req.ctx!))));

regulationsRouter.get('/curricula/:id', view, h(async (req) => regs.getCurriculum(tenant(req).collegeId, param(req, 'id'))));
regulationsRouter.put('/curricula/:id', edit, h(async (req) => regs.updateCurriculum(tenant(req).collegeId, param(req, 'id'), parse(regs.curriculumPatch, req.body), actorOf(req.ctx!))));
regulationsRouter.delete('/curricula/:id', del, h(async (req) => regs.deleteCurriculum(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));
regulationsRouter.post('/curricula/:id/syllabus', edit, upload.single('file'), h(async (req) => regs.readSyllabusInto(tenant(req).collegeId, param(req, 'id'), req.file ?? null, actorOf(req.ctx!))));
regulationsRouter.post('/curricula/:id/check', edit, h(async (req) => regs.checkCurriculum(tenant(req).collegeId, param(req, 'id'), { force: req.body?.force === true })));
regulationsRouter.get('/curricula/:id/changes', view, h(async (req) => regs.pendingChanges(tenant(req).collegeId, param(req, 'id'))));
regulationsRouter.post('/curricula/:id/apply', edit, h(async (req) => regs.applyPending(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));
regulationsRouter.post('/curricula/:id/keep', edit, h(async (req) => regs.keepMine(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));

regulationsRouter.use('/regulations', (_req, _res, next) => next(errors.notFound('Page')));
