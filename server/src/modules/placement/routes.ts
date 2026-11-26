import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { clientIp, h, param, parse } from '../../lib/http.js';
import { requirePermission, tenant } from '../../middleware/guards.js';
import { accountForToken, inspectToken, respondByEmail } from './engine.js';
import * as reg from './registrations.js';
import * as reviewers from './reviewers.js';
import * as svc from './service.js';
import { CATALOG } from './catalog.js';
import * as drives from './drives.js';
import * as hub from './hub.js';
import * as review from './review.js';
import * as ws from './workspace.js';
import * as regWindow from './window.js';
import { myDrivesOverview, studentDashboard } from './dashboard.js';
import { datasetInput, reportData, reportsDataset, reportsOptions } from './reports.js';
import * as skills from './skills.js';
import { staffOverview } from './overview.js';
import * as companies from './companies.js';
import * as coding from './coding.js';
import { codingInsights } from './codingInsights.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const REASONS = ['HIGHER_STUDIES', 'GOVT_EXAM', 'ENTREPRENEURSHIP', 'ALREADY_EMPLOYED', 'GOING_ABROAD', 'PERSONAL', 'OTHER'] as const;

/** /api/placement/* — mounted behind requireCollege + requireModule('placement'). */
export function placementRouter() {
  const r = Router();
  const onlyStudents: RequestHandler = (req, _res, next) => {
    if (req.ctx?.user.kind !== 'STUDENT') return next(errors.forbidden('This is the student’s own placement space'));
    next();
  };

  // ── Student (self) ──
  // Their own registration follows Placement → Registration (the Student role's scope is Own).
  const regView = requirePermission('placement.registration', 'view');
  // Filling in and submitting their own registration: Registration → Create or Edit.
  const regEdit: RequestHandler = (req, _res, next) => {
    const perms = req.ctx?.access?.perms;
    if (perms?.has('placement.registration.create') || perms?.has('placement.registration.edit')) return next();
    next(errors.forbidden('Registration isn’t open for your account — ask the placement cell', { permission: 'placement.registration.create' }));
  };
  r.get('/me', onlyStudents, h(async (req) => svc.myPlacement(tenant(req))));
  // Student home: the whole placement overview in one call.
  r.get('/me/dashboard', onlyStudents, h(async (req) => studentDashboard(tenant(req))));
  r.get('/catalog', h(async () => CATALOG));
  r.get('/options', h(async (req) => drives.options(tenant(req))));
  // Filter options that exist in the data (students in this season and in the viewer's scope), with counts.
  r.get(
    '/options/in-use',
    (req, _res, next) => {
      const p = req.ctx?.access?.perms;
      if (p?.has('placement.participation.view') || p?.has('placement.registration.view')) return next();
      next(errors.forbidden('You don’t have access to this', { permission: 'placement.participation.view' }));
    },
    h(async (req) => svc.optionsInUse(tenant(req), parse(svc.inUseQuery, req.query))),
  );
  // Placement Hub registration (4 steps + documents). Their alternate email is their own contact detail.
  r.put('/me/alternate-email', onlyStudents, h(async (req) => hub.saveAlternate(tenant(req), parse(hub.alternateInput, req.body).email)));
  r.get('/me/profile', onlyStudents, h(async (req) => hub.myProfile(tenant(req))));
  r.put('/me/profile', onlyStudents, regEdit, h(async (req) => hub.saveProfile(tenant(req), parse(hub.saveInput, req.body))));
  r.post('/me/profile/submit', onlyStudents, regEdit, h(async (req) => hub.submitProfile(tenant(req))));
  r.post(
    '/me/documents',
    onlyStudents,
    regEdit,
    upload.single('file'),
    h(async (req) => {
      if (!req.file) throw errors.badRequest('Choose a file');
      return hub.uploadDocument(tenant(req), parse(z.string().min(1).max(90), req.body?.field), req.file);
    }),
  );
  r.delete('/me/documents/:id', onlyStudents, regEdit, h(async (req) => hub.removeDocument(tenant(req), param(req, 'id'))));
  // Own documents, or (with Registration → View) a student in scope — checked in the service.
  r.get('/documents/:id', h(async (req) => hub.documentUrl(tenant(req), param(req, 'id'))));
  // Drive invitations: accept / decline (Applications → Create — opted-out students don't have it).
  r.get('/me/drives', onlyStudents, requirePermission('placement.drives', 'view'), h(async (req) => myDrivesOverview(tenant(req))));
  r.get('/me/drives/:id', onlyStudents, requirePermission('placement.drives', 'view'), h(async (req) => drives.myDrive(tenant(req), param(req, 'id'))));
  r.post('/me/drives/:id/respond', onlyStudents, requirePermission('placement.applications', 'create'), h(async (req) => drives.respond(tenant(req), param(req, 'id'), parse(drives.respondInput, req.body).response)));
  r.post('/me/preference', onlyStudents, h(async (req) => svc.changeMyPreference(tenant(req), parse(svc.preferenceInput, req.body))));
  r.get('/me/resume', onlyStudents, regView, h(async (req) => svc.myResumeUrl(tenant(req))));
  // Coding analytics: their own stats from the usernames in their registration, and a live "is this username real?" check.
  r.get('/me/coding', onlyStudents, regView, h(async (req) => coding.mine(tenant(req))));
  r.post(
    '/me/coding/check',
    onlyStudents,
    rateLimit({ windowMs: 60_000, limit: 20, handler: (_q, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many checks — wait a minute', details: null } }) }),
    h(async (req) => coding.check(parse(coding.checkInput, req.body))),
  );

  // ── Staff ──
  r.get('/overview', requirePermission('placement.participation', 'view'), h(async (req) => staffOverview(tenant(req))));
  r.get(
    '/participation/summary',
    requirePermission('placement.participation', 'view'),
    h(async (req) => svc.summary(tenant(req), parse(z.object({ departmentId: z.string().optional(), sectionId: z.string().optional() }), req.query))),
  );
  r.get('/participation', requirePermission('placement.participation', 'view'), h(async (req) => svc.list(tenant(req), parse(svc.listQuery, req.query))));
  r.get(
    '/participation/export',
    requirePermission('placement.participation', 'export'),
    h(async (req, res) => {
      const csv = await svc.exportCsv(tenant(req), parse(svc.listQuery, req.query));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="participation-${clock.now().toISOString().slice(0, 10)}.csv"`);
      res.send(csv);
    }),
  );
  r.post('/participation/bulk', requirePermission('placement.participation', 'view'), h(async (req) => svc.bulk(tenant(req), parse(svc.bulkInput, req.body))));
  // Registration window for selected students (Registration → Edit, staff only — checked in the service).
  const onlyStaff: RequestHandler = (req, _res, next) => (req.ctx?.user.kind === 'STUDENT' ? next(errors.forbidden('Staff only')) : next());
  r.post('/participation/window', onlyStaff, requirePermission('placement.registration', 'edit'), h(async (req) => regWindow.setWindow(tenant(req), parse(regWindow.windowInput, req.body))));
  r.post('/participation/remind-undecided', requirePermission('placement.participation', 'edit'), h(async (req) => svc.remindUndecided(tenant(req))));
  r.get('/participation/:userId', requirePermission('placement.participation', 'view'), h(async (req) => svc.detail(tenant(req), param(req, 'userId'))));
  r.post('/participation/:userId/change', requirePermission('placement.participation', 'edit'), h(async (req) => svc.changeOnBehalf(tenant(req), param(req, 'userId'), parse(svc.changeInput, req.body))));
  r.get('/participation/:userId/resume', requirePermission('placement.participation', 'view'), h(async (req) => svc.resumeUrl(tenant(req), param(req, 'userId'))));
  r.post(
    '/requests/:id',
    requirePermission('placement.participation', 'approve'),
    h(async (req) => {
      const b = parse(z.object({ decision: z.enum(['approve', 'decline']), note: z.string().trim().max(300).optional() }), req.body);
      return svc.decideRequest(tenant(req), param(req, 'id'), b.decision, b.note);
    }),
  );
  // Registration review: dashboard → students → one student's registration and documents.
  const regList = requirePermission('placement.registration', 'view');
  r.get('/registrations/dashboard', regList, h(async (req) => review.dashboard(tenant(req), parse(review.dashboardInput, req.query))));
  r.get('/registrations', regList, h(async (req) => review.list(tenant(req), parse(review.listInput, req.query))));
  r.get('/registrations/:userId', regList, h(async (req) => review.detail(tenant(req), param(req, 'userId'))));
  r.delete('/registrations/:userId', requirePermission('placement.registration', 'delete'), h(async (req) => reg.remove(tenant(req), param(req, 'userId'))));
  // Reviewing needs Participation → Approve in the student's scope; confirming needs it college-wide (checked in the service).
  const approve: RequestHandler = (req, _res, next) => {
    const perms = req.ctx?.access?.perms;
    if (perms?.has('placement.participation.approve') || perms?.has('placement.registration.approve')) return next();
    next(errors.forbidden('You don’t have access to this', { permission: 'placement.participation.approve' }));
  };
  r.post('/registrations/documents/:id/review', approve, h(async (req) => review.reviewDocument(tenant(req), param(req, 'id'), parse(review.docReviewInput, req.body))));
  r.post('/registrations/:userId/details-reviewed', approve, h(async (req) => review.setDetailsReviewed(tenant(req), param(req, 'userId'), parse(z.object({ reviewed: z.boolean() }), req.body).reviewed)));
  // Coding analytics beside the registration: the stats, Refresh, and "coding usernames checked".
  r.get('/registrations/:userId/coding', regList, h(async (req) => review.coding(tenant(req), param(req, 'userId'))));
  r.post('/registrations/:userId/coding/refresh', regList, h(async (req) => review.coding(tenant(req), param(req, 'userId'), true)));
  r.post('/registrations/:userId/coding-reviewed', approve, h(async (req) => review.setCodingReviewed(tenant(req), param(req, 'userId'), parse(z.object({ reviewed: z.boolean() }), req.body).reviewed)));
  r.post('/registrations/:userId/request-changes', approve, h(async (req) => review.requestChanges(tenant(req), param(req, 'userId'), parse(review.changesInput, req.body))));
  r.post('/registrations/:userId/verify', approve, h(async (req) => review.verify(tenant(req), param(req, 'userId'))));
  r.post('/registrations/:userId/approve', approve, h(async (req) => review.confirm(tenant(req), param(req, 'userId'))));
  r.post('/registrations/:userId/approve-all', approve, h(async (req) => review.approveAll(tenant(req), param(req, 'userId'))));
  // The student list's bottom bar: approve (one stage each) or send back the ticked registrations.
  r.post('/registrations/bulk', approve, h(async (req) => review.bulk(tenant(req), parse(review.bulkInput, req.body))));
  // DPC / PC reviewers: who verifies and who confirms, for which classes — Placement → DPC & PC reviewers (College Admin,
  // or whoever the admin gives it): View sees the page, Edit adds, changes and removes reviewers.
  r.get('/reviewers', requirePermission('placement.reviewers', 'view'), h(async (req) => reviewers.overview(tenant(req))));
  r.post('/reviewers', requirePermission('placement.reviewers', 'edit'), h(async (req) => reviewers.save(tenant(req), parse(reviewers.saveInput, req.body))));
  r.delete('/reviewers/:id', requirePermission('placement.reviewers', 'edit'), h(async (req) => reviewers.remove(tenant(req), param(req, 'id'))));
  // Drives: dashboard, recent/all, 3-step create/edit (multipart: `payload` JSON + `jd` PDF), count preview.
  const dView = requirePermission('placement.drives', 'view');
  const payload = (req: { body?: { payload?: unknown } }) => {
    try {
      return parse(drives.driveInput, JSON.parse(String(req.body?.payload ?? '')));
    } catch (e) {
      if (e instanceof SyntaxError) throw errors.badRequest('Send the drive as JSON in “payload”');
      throw e;
    }
  };
  const canPreview: RequestHandler = (req, _res, next) => {
    const p = req.ctx?.access?.perms;
    if (p?.has('placement.drives.create') || p?.has('placement.drives.edit')) return next();
    next(errors.forbidden('You don’t have access to this', { permission: 'placement.drives.create' }));
  };
  r.get('/drives/summary', dView, h(async (req) => drives.summary(tenant(req))));
  r.get('/drives', dView, h(async (req) => drives.list(tenant(req), parse(drives.listInput, req.query))));
  r.post('/drives/preview', canPreview, h(async (req) => drives.preview(tenant(req), parse(drives.previewInput, req.body))));
  r.post('/drives', requirePermission('placement.drives', 'create'), upload.single('jd'), h(async (req) => drives.create(tenant(req), payload(req), req.file)));
  r.get('/drives/:id', dView, h(async (req) => drives.detail(tenant(req), param(req, 'id'))));
  r.put('/drives/:id', requirePermission('placement.drives', 'edit'), upload.single('jd'), h(async (req) => drives.update(tenant(req), param(req, 'id'), payload(req), req.file)));
  r.put('/drives/:id/eligibility', requirePermission('placement.drives', 'edit'), h(async (req) => drives.updateEligibility(tenant(req), param(req, 'id'), parse(drives.eligibilityInput, req.body))));
  r.delete('/drives/:id', requirePermission('placement.drives', 'delete'), h(async (req) => drives.remove(tenant(req), param(req, 'id'))));
  r.get('/drives/:id/jd', dView, h(async (req) => drives.jdUrl(tenant(req), param(req, 'id'))));
  // Drive workspace: approvals (Applications → Approve), rounds and results (Applications → Edit).
  const aView = requirePermission('placement.applications', 'view');
  const aEdit = requirePermission('placement.applications', 'edit');
  const roundNo = (req: Parameters<typeof param>[0]) => parse(z.coerce.number().int().min(1).max(20), param(req, 'no'));
  r.get('/drives/:id/candidates', aView, h(async (req) => ws.candidates(tenant(req), param(req, 'id'), parse(ws.candidatesInput, req.query))));
  // Manage candidates → Download resumes: the ticked students' registrations, made into resumes in the browser.
  r.post('/drives/:id/resumes', aView, h(async (req) => ws.resumes(tenant(req), param(req, 'id'), parse(ws.resumesInput, req.body))));
  r.post('/drives/:id/candidates/decide', requirePermission('placement.applications', 'approve'), h(async (req) => ws.decide(tenant(req), param(req, 'id'), parse(ws.decideInput, req.body))));
  r.post('/drives/:id/candidates/mail', requirePermission('placement.applications', 'approve'), h(async (req) => ws.sendMail(tenant(req), param(req, 'id'), parse(ws.sendMailInput, req.body))));
  r.post('/drives/:id/candidates/mark-eligible', requirePermission('placement.applications', 'approve'), h(async (req) => ws.markEligible(tenant(req), param(req, 'id'), parse(ws.markEligibleInput, req.body))));
  r.get('/drives/:id/rounds', aView, h(async (req) => ws.rounds(tenant(req), param(req, 'id'))));
  r.put('/drives/:id/rounds/:no/schedule', aEdit, h(async (req) => ws.scheduleRound(tenant(req), param(req, 'id'), roundNo(req), parse(ws.scheduleInput, req.body))));
  r.get('/drives/:id/rounds/:no/results', aView, h(async (req) => ws.roundParticipants(tenant(req), param(req, 'id'), roundNo(req))));
  r.put('/drives/:id/rounds/:no/results', aEdit, h(async (req) => ws.saveResults(tenant(req), param(req, 'id'), roundNo(req), parse(ws.resultsInput, req.body))));
  r.get('/drives/:id/results', aView, h(async (req) => ws.resultsMatrix(tenant(req), param(req, 'id'))));
  // Companies: every drive belongs to one (multipart: `payload` JSON + optional `logo` image).
  const companyPayload = (req: { body?: { payload?: unknown } }) => {
    try {
      return parse(companies.companyInput, JSON.parse(String(req.body?.payload ?? '')));
    } catch (e) {
      if (e instanceof SyntaxError) throw errors.badRequest('Send the company as JSON in “payload”');
      throw e;
    }
  };
  const companyPicker: RequestHandler = (req, _res, next) => {
    const p = req.ctx?.access?.perms;
    if (p?.has('placement.companies.view') || p?.has('placement.drives.create') || p?.has('placement.drives.edit')) return next();
    next(errors.forbidden('You don’t have access to this', { permission: 'placement.companies.view' }));
  };
  r.get('/companies', requirePermission('placement.companies', 'view'), h(async (req) => companies.list(tenant(req), parse(companies.listInput, req.query))));
  r.get('/companies/options', companyPicker, h(async (req) => companies.options(tenant(req))));
  r.get('/companies/:id', requirePermission('placement.companies', 'view'), h(async (req) => companies.detail(tenant(req), param(req, 'id'))));
  r.post('/companies', requirePermission('placement.companies', 'create'), upload.single('logo'), h(async (req) => companies.create(tenant(req), companyPayload(req), req.file)));
  r.put('/companies/:id', requirePermission('placement.companies', 'edit'), upload.single('logo'), h(async (req) => companies.update(tenant(req), param(req, 'id'), companyPayload(req), req.file)));
  r.delete('/companies/:id', requirePermission('placement.companies', 'delete'), h(async (req) => companies.remove(tenant(req), param(req, 'id'))));
  // Reports page: one scoped dataset — students, drives, rounds (Placement → Reports → View).
  r.get('/reports', requirePermission('placement.reports', 'view'), h(async (req) => reportData(tenant(req))));
  // Reports page: filter options, and the dataset for the chosen passing-out batches.
  r.get('/reports/options', requirePermission('placement.reports', 'view'), h(async (req) => reportsOptions(tenant(req))));
  r.get('/reports/data', requirePermission('placement.reports', 'view'), h(async (req) => reportsDataset(tenant(req), parse(datasetInput, req.query))));
  // Coding platforms: the students' coding numbers, for its Dashboard and Report tabs.
  r.get('/coding/insights', requirePermission('placement.reports', 'view'), h(async (req) => codingInsights(tenant(req), parse(datasetInput, req.query))));
  // Skill gap: the analysis, and job roles' skill sets (the drive form reads them; Skills by job role edits them).
  r.get('/skills/analysis', requirePermission('placement.reports', 'view'), h(async (req) => skills.analysis(tenant(req), parse(skills.analysisInput, req.query))));
  r.get('/skills/roles', requirePermission('placement.drives', 'view'), h(async (req) => skills.roleSkills(tenant(req))));
  r.put('/skills/roles', requirePermission('placement.drives', 'edit'), h(async (req) => skills.setRoleSkills(tenant(req), parse(skills.roleSkillsInput, req.body))));
  r.get('/season', requirePermission('placement.participation', 'view'), h(async (req) => svc.getSeasonSettings(tenant(req))));
  r.put('/season', requirePermission('placement.participation', 'edit'), h(async (req) => svc.saveSeason(tenant(req), parse(svc.seasonInput, req.body))));
  return r;
}

/** /api/p/:token — the email links (no session; the signed single-use token is the credential). */
export function placementPublicRouter() {
  const r = Router();
  r.use(rateLimit({ windowMs: 60_000, limit: 40, handler: (_q, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests', details: null } }) }));
  const token = z.string().min(20).max(200);
  r.get('/:token', h(async (req) => inspectToken(parse(token, param(req, 'token')))));
  r.post('/:token/willing', h(async (req) => respondByEmail(parse(token, param(req, 'token')), 'willing', {}, { ip: clientIp(req), userAgent: req.get('user-agent') })));
  r.post(
    '/:token/not-willing',
    h(async (req) => {
      const b = parse(z.object({ reason: z.enum(REASONS), note: z.string().trim().max(300).optional() }), req.body);
      return respondByEmail(parse(token, param(req, 'token')), 'not', b, { ip: clientIp(req), userAgent: req.get('user-agent') });
    }),
  );
  r.post('/:token/account', h(async (req) => accountForToken(parse(token, param(req, 'token')))));
  // Drive invitation email: Accept / Decline links.
  r.get('/drive/:token', h(async (req) => drives.inspectDriveToken(parse(token, param(req, 'token')))));
  r.post('/drive/:token/respond', h(async (req) => drives.respondByToken(parse(token, param(req, 'token')), parse(drives.respondInput, req.body).response, { ip: clientIp(req), userAgent: req.get('user-agent') })));
  return r;
}
