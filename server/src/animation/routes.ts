/**
 * /api/lms/... — animation studio routes, mounted inside the LMS router (so the LMS module's sign-in and module checks
 * apply first). Each service call checks the course itself (service.ts → studio()).
 */
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { h, param, parse } from '../lib/http.js';
import { tenant } from '../middleware/guards.js';
import * as s from './service.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.ANIMATION_MAX_ASSET_MB * 1024 * 1024, files: 1 } });
const json = (code: string, message: string) => ({ error: { code, message, details: null } });
/** Export, text-to-speech and outline requests: per person, per minute (the hourly export quota is in the service). */
const heavy: RequestHandler = rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: (req) => req.ctx?.userId ?? 'anon', handler: (_q, res) => res.status(429).json(json('RATE_LIMITED', 'Too many requests — wait a minute')) });

export function animationRouter(anyLms: RequestHandler) {
  const r = Router();
  r.get('/courses/:id/animations', anyLms, h(async (req) => s.listProjects(tenant(req), param(req, 'id'))));
  r.post('/courses/:id/animations', anyLms, h(async (req) => s.createProject(tenant(req), param(req, 'id'), parse(s.createInput, req.body))));
  r.get('/courses/:id/animations/capabilities', anyLms, h(async (req) => s.capabilities(tenant(req), param(req, 'id'))));
  r.post('/courses/:id/animations/outline', anyLms, heavy, h(async (req) => s.outline(tenant(req), param(req, 'id'), parse(s.outlineInput, req.body))));
  // Students (and staff): a published animation behind a lesson video, for the step-through player.
  r.get('/courses/:id/resources/:rid/animation', anyLms, h(async (req) => s.playerData(tenant(req), param(req, 'id'), param(req, 'rid'))));
  // An animation on a Notion page (a part, or under one).
  r.get('/courses/:id/tab-pages/:node/:tab/animations/:aid', anyLms, h(async (req) => s.pageAnimation(tenant(req), param(req, 'id'), param(req, 'node'), param(req, 'tab'), param(req, 'aid'))));
  r.get('/animations/templates', anyLms, h(async () => ({ items: s.templates() })));
  r.get('/animations/generations/:jid', anyLms, h(async (req) => s.generationStatus(tenant(req), param(req, 'jid'))));
  r.get('/animations/:aid', anyLms, h(async (req) => s.getProject(tenant(req), param(req, 'aid'))));
  r.put('/animations/:aid', anyLms, h(async (req) => s.saveProject(tenant(req), param(req, 'aid'), parse(s.saveInput, req.body))));
  r.post('/animations/:aid/duplicate', anyLms, h(async (req) => s.duplicateProject(tenant(req), param(req, 'aid'), parse(s.duplicateInput, req.body))));
  r.delete('/animations/:aid', anyLms, h(async (req) => s.deleteProject(tenant(req), param(req, 'aid'), parse(s.deleteQuery, req.query).resource === 'true')));
  r.post('/animations/:aid/assets', anyLms, upload.single('file'), h(async (req) => s.addAsset(tenant(req), param(req, 'aid'), req.file, parse(s.assetInput, req.body ?? {}))));
  r.delete('/animations/:aid/assets/:asset', anyLms, h(async (req) => s.removeAsset(tenant(req), param(req, 'aid'), param(req, 'asset'))));
  r.post('/animations/:aid/ai-scenes', anyLms, heavy, h(async (req) => s.startAiScenes(tenant(req), param(req, 'aid'), parse(s.aiScenesInput, req.body))));
  r.post('/animations/:aid/tts', anyLms, heavy, h(async (req) => s.speak(tenant(req), param(req, 'aid'), parse(s.ttsInput, req.body))));
  r.post('/animations/:aid/export', anyLms, heavy, h(async (req) => s.exportVideo(tenant(req), param(req, 'aid'))));
  r.get('/animations/:aid/renders/:rid', anyLms, h(async (req) => s.renderStatus(tenant(req), param(req, 'aid'), param(req, 'rid'))));
  r.post('/animations/:aid/renders/:rid/cancel', anyLms, h(async (req) => s.cancelRender(tenant(req), param(req, 'aid'), param(req, 'rid'))));
  r.post('/animations/:aid/publish', anyLms, h(async (req) => s.publish(tenant(req), param(req, 'aid'), parse(s.publishInput, req.body))));
  r.post('/animations/:aid/publish-page', anyLms, h(async (req) => s.publishToPage(tenant(req), param(req, 'aid'), parse(s.publishPageInput, req.body))));
  r.get('/animations/:aid/download', anyLms, async (req, res, next) => {
    try {
      res.redirect(await s.downloadUrl(tenant(req), param(req, 'aid')));
    } catch (e) {
      next(e);
    }
  });
  return r;
}
