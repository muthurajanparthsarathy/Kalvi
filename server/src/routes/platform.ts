import { Router } from 'express';
import { z } from 'zod';
import { h, param, parse } from '../lib/http.js';
import { listQuery } from '../lib/list.js';
import { actorOf, requirePlatformAdmin } from '../middleware/guards.js';
import { addBackupAdmin, addModule, collegesReport, resetAdminPassword, saveCollegeEdits, removeModule, setModuleFeatures, renewSubscription, updatePricing, collegeDetail, setCollegeAdmin, updateCollege, decideRequest, exportCsv, listColleges, navCounts, overview, remindRenewal, resendAdminInvite, searchColleges } from '../platform/service.js';
import { activate, adminSection, availability, collegeSection, commercialsSection, createDraft, discardDraft, getDraft, modulesSection, provisioningStatus, updateDraft } from '../platform/onboarding.js';
import { clock } from '../lib/clock.js';
import { collegeActivity, collegeActivityReport, collegeOverview } from '../platform/collegeView.js';
import { stageColleges } from '../platform/stages.js';
import { overviewContext } from '../platform/context.js';
import { listSubscriptions } from '../platform/subscriptions.js';
import { billingProfile, generateDueInvoices, invoiceDetail, invoicesReport, listInvoices, PAYMENT_MODES, recordPayment, saveBillingProfile, undoLastPayment, voidInvoice } from '../platform/invoices.js';
import { endSession, listSessions, sessionsReport } from '../platform/support.js';
import { searchInvoices, searchSubscriptions } from '../platform/search.js';
import { platformAudit, platformAuditReport } from '../platform/audit.js';
import { addMember, listTeam, removeMember, updateMember } from '../platform/team.js';
import { platformReportSettings } from '../college/reportSettings.js';
import { createPlan, deletePlan, listPlans, planInput, planPatch, updatePlan } from '../platform/plans.js';

export const platformRouter = Router();
platformRouter.use(requirePlatformAdmin);

platformRouter.get('/nav', h(async () => navCounts()));
platformRouter.get('/report-settings', h(async () => platformReportSettings()));

platformRouter.get('/overview', h(async () => overview()));
platformRouter.get('/overview/stages', h(async () => stageColleges()));
platformRouter.get('/overview/context', h(async () => overviewContext()));

// ── Commercial and Operations pages (sidebar): Subscriptions, Invoices, Support sessions, Platform audit, Team & access ──
const paging = { page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) };
const text = z.string().trim().max(80).optional();
const id40 = z.string().max(40).optional();

const subscriptionFilters = z.object({ q: text, status: z.enum(['ACTIVE', 'TRIAL', 'EXPIRED', 'CANCELLED']).optional(), cycle: z.enum(['ANNUAL', 'SEMESTER', 'MONTHLY']).optional(), renewal: z.enum(['30', '60', '90', 'overdue']).optional() });
platformRouter.get('/subscriptions', h(async (req) => listSubscriptions(parse(subscriptionFilters, req.query))));

const invoiceFilters = z.object({ q: text, status: z.enum(['ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID', 'OVERDUE']).optional(), collegeId: id40, fy: z.string().regex(/^\d{4}-\d{2}$/).optional() });
platformRouter.get('/invoices', h(async (req) => listInvoices(parse(invoiceFilters.extend(paging), req.query))));
platformRouter.get('/invoices/report', h(async (req) => invoicesReport(parse(invoiceFilters, req.query))));
platformRouter.post('/invoices/generate', h(async (req) => generateDueInvoices(actorOf(req.ctx!, 'platform'), parse(z.object({ collegeId: id40 }), req.body ?? {}).collegeId)));
// Kalvi's billing details (the seller on every invoice). Formats checked when given: GSTIN, PAN, IFSC.
const blank = z.literal('');
const billingInput = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(400),
  state: z.string().trim().min(2).max(60),
  gstin: z.union([blank, z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'A GSTIN is 15 characters, like 33ABCDE1234F1Z5')]),
  pan: z.union([blank, z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'A PAN is 10 characters, like ABCDE1234F')]),
  email: z.union([blank, z.string().trim().email().max(120)]),
  bank: z.object({ name: z.string().trim().max(80), account: z.string().trim().max(30), ifsc: z.union([blank, z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC is 11 characters, like HDFC0001234')]) }),
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,10}$/, 'Letters, digits or "-", up to 10'),
  paymentDays: z.coerce.number().int().min(0).max(120),
  sac: z.string().trim().regex(/^\d{6}$/, 'A SAC is 6 digits'),
});
platformRouter.get('/billing-profile', h(async () => billingProfile()));
platformRouter.put('/billing-profile', h(async (req) => saveBillingProfile(parse(billingInput, req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.get('/invoices/:id', h(async (req) => invoiceDetail(param(req, 'id'))));
// A payment: the day it came in (a business date, never after today — checked in recordPayment), the amount received
// (left out = the whole balance), any TDS deducted, how it was paid and its reference.
const paymentInput = z.object({
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date'),
  amount: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  tds: z.coerce.number().int().min(0).max(1_000_000_000).optional().default(0),
  mode: z.enum(PAYMENT_MODES),
  reference: z.string().trim().max(80).optional(),
});
platformRouter.post('/invoices/:id/pay', h(async (req) => recordPayment(param(req, 'id'), parse(paymentInput, req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.post('/invoices/:id/undo-payment', h(async (req) => undoLastPayment(param(req, 'id'), actorOf(req.ctx!, 'platform'))));
platformRouter.post('/invoices/:id/void', h(async (req) => voidInvoice(param(req, 'id'), parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body), actorOf(req.ctx!, 'platform'))));

const sessionFilters = z.object({ q: text, collegeId: id40, state: z.enum(['active', 'recent']).optional() });
platformRouter.get('/support/sessions', h(async (req) => listSessions(parse(sessionFilters.extend(paging), req.query), req.ctx!.userId)));
platformRouter.get('/support/sessions/report', h(async (req) => sessionsReport(parse(sessionFilters, req.query), req.ctx!.userId)));
platformRouter.post('/support/sessions/:id/end', h(async (req) => endSession(param(req, 'id'), actorOf(req.ctx!, 'platform'))));

const auditFilters = z.object({ q: text, collegeId: id40, actorId: id40, action: z.string().max(60).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() });
platformRouter.get('/audit', h(async (req) => platformAudit(parse(auditFilters.extend(paging), req.query))));
platformRouter.get('/audit/report', h(async (req) => platformAuditReport(parse(auditFilters, req.query))));

platformRouter.get('/team', h(async (req) => listTeam(req.ctx!.userId)));
platformRouter.post('/team', h(async (req) => addMember(parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(120), title: z.string().trim().max(60).optional(), password: z.string().min(8).max(100) }), req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.patch('/team/:id', h(async (req) => updateMember(param(req, 'id'), parse(z.object({ title: z.string().trim().min(2).max(60) }), req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.post('/team/:id/remove', h(async (req) => removeMember(param(req, 'id'), actorOf(req.ctx!, 'platform'))));

platformRouter.get(
  '/search',
  h(async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(80) }), req.query);
    // Colleges as the Colleges list finds them, then subscriptions and invoices (platform/search.ts).
    const [colleges, subscriptions, invoices] = await Promise.all([searchColleges(q), searchSubscriptions(q), searchInvoices(q)]);
    return { items: [...colleges, ...subscriptions, ...invoices] };
  }),
);

const collegesQuery = listQuery.extend({
  view: z.enum(['all', 'live', 'onboarding', 'renewing']).default('all'),
  module: z.string().max(120).optional(),
  stage: z.string().max(120).optional(),
  kind: z.string().max(60).optional(),
  setup: z.enum(['none', 'progress', 'ready', 'done']).optional(),
  renewal: z.enum(['30', '60', '90', 'expired', 'none']).optional(),
  usersMin: z.coerce.number().int().min(0).optional(),
  usersMax: z.coerce.number().int().min(0).optional(),
  acvMin: z.coerce.number().int().min(0).optional(),
  acvMax: z.coerce.number().int().min(0).optional(),
  owner: z.string().max(120).optional(),
  year: z.string().regex(/^\d{4}$/).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
});

platformRouter.get('/colleges', h(async (req) => listColleges(parse(collegesQuery, req.query))));

platformRouter.get('/colleges/report', h(async (req) => collegesReport(parse(collegesQuery, req.query))));

platformRouter.get(
  '/colleges/export',
  h(async (req, res) => {
    const csv = await exportCsv(parse(collegesQuery, req.query));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kalvi-colleges-${clock.now().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  }),
);

platformRouter.get('/colleges/:id', h(async (req) => collegeDetail(param(req, 'id'))));
platformRouter.get('/colleges/:id/overview', h(async (req) => collegeOverview(param(req, 'id'))));
// The Activity tab's filters — its list adds a page, its Report takes every match.
const activityFilters = z.object({
  q: z.string().trim().max(80).optional(),
  module: z.string().max(20).optional(),
  action: z.string().max(40).optional(),
  actorId: z.string().max(40).optional(),
  who: z.enum(['kalvi', 'college']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
platformRouter.get(
  '/colleges/:id/activity',
  h(async (req) => {
    const q = parse(
      activityFilters.extend({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      }),
      req.query,
    );
    return collegeActivity(param(req, 'id'), q);
  }),
);
platformRouter.get('/colleges/:id/activity/report', h(async (req) => collegeActivityReport(param(req, 'id'), parse(activityFilters, req.query))));

platformRouter.post(
  '/colleges/:id/requests/:itemId',
  h(async (req) => {
    const body = parse(z.object({ decision: z.enum(['approve', 'decline']), note: z.string().trim().max(500).optional() }), req.body);
    if (body.decision === 'decline' && !body.note) {
      return decideRequest(param(req, 'id'), param(req, 'itemId'), 'decline', 'Declined by the Kalvi team', actorOf(req.ctx!, 'platform'));
    }
    return decideRequest(param(req, 'id'), param(req, 'itemId'), body.decision, body.note, actorOf(req.ctx!, 'platform'));
  }),
);

platformRouter.post(
  '/colleges/:id/modules',
  h(async (req) => {
    const { moduleKey } = parse(z.object({ moduleKey: z.string().min(2).max(20) }), req.body);
    return addModule(param(req, 'id'), moduleKey, actorOf(req.ctx!, 'platform'));
  }),
);

platformRouter.delete('/colleges/:id/modules/:moduleKey', h(async (req) => removeModule(param(req, 'id'), param(req, 'moduleKey'), actorOf(req.ctx!, 'platform'))));
platformRouter.put(
  '/colleges/:id/modules/:moduleKey/features',
  h(async (req) => {
    const { disabled } = parse(z.object({ disabled: z.array(z.string().max(40)).max(100) }), req.body);
    return setModuleFeatures(param(req, 'id'), param(req, 'moduleKey'), disabled, actorOf(req.ctx!, 'platform'));
  }),
);

platformRouter.patch('/colleges/:id', h(async (req) => updateCollege(param(req, 'id'), parse(collegeSection, req.body), actorOf(req.ctx!, 'platform'))));
// Edit college → Save changes: every changed section in one request and one transaction.
const key20 = z.string().min(2).max(20);
platformRouter.post(
  '/colleges/:id/edits',
  h(async (req) => {
    const body = parse(
      z.object({
        college: collegeSection.optional(),
        modules: z.object({ on: z.array(key20).max(20).default([]), off: z.array(key20).max(20).default([]), features: z.record(key20, z.array(z.string().max(40)).max(100)).default({}) }).optional(),
        pricing: z
          .object({
            platformFee: z.coerce.number().int().min(0).max(10_000_000),
            discountPct: z.coerce.number().min(0).max(100),
            lines: z.array(z.object({ moduleKey: key20, unitPrice: z.coerce.number().int().min(0).max(10_000_000) })).max(20),
          })
          .optional(),
        admin: z.object({ name: z.string().trim().min(2).max(80).optional(), email: z.string().trim().toLowerCase().email('Enter a valid email').optional(), password: z.string().min(8, 'At least 8 characters').max(72).optional() }).optional(),
      }),
      req.body,
    );
    return saveCollegeEdits(param(req, 'id'), body, actorOf(req.ctx!, 'platform'));
  }),
);
platformRouter.post(
  '/colleges/:id/admin',
  h(async (req) => {
    const body = parse(
      z.object({ name: z.string().trim().min(2).max(80).optional(), email: z.string().trim().toLowerCase().email('Enter a valid email').optional(), password: z.string().min(8, 'At least 8 characters').max(72).optional() }),
      req.body,
    );
    return setCollegeAdmin(param(req, 'id'), body, actorOf(req.ctx!, 'platform'));
  }),
);
platformRouter.post('/colleges/:id/resend-invite', h(async (req) => resendAdminInvite(param(req, 'id'), actorOf(req.ctx!, 'platform'))));
// Admin login tab: a new temporary password for a College Admin (shown once), and a backup College Admin.
platformRouter.post('/colleges/:id/admin/reset-password', h(async (req) => resetAdminPassword(param(req, 'id'), parse(z.object({ userId: z.string().max(40).optional() }), req.body ?? {}).userId, actorOf(req.ctx!, 'platform'))));
platformRouter.post(
  '/colleges/:id/admins',
  h(async (req) => {
    const body = parse(z.object({ name: z.string().trim().min(2, 'Enter their name').max(80), email: z.string().trim().toLowerCase().email('Enter a valid email'), title: z.string().trim().max(80).optional() }), req.body);
    return addBackupAdmin(param(req, 'id'), body, actorOf(req.ctx!, 'platform'));
  }),
);
platformRouter.post(
  '/colleges/:id/renew',
  h(async (req) => {
    const input = parse(z.object({ termMonths: z.union([z.literal(12), z.literal(24), z.literal(36)]).default(12), poNumber: z.string().trim().max(60).optional() }), req.body);
    return renewSubscription(param(req, 'id'), input, actorOf(req.ctx!, 'platform'));
  }),
);
platformRouter.patch(
  '/colleges/:id/pricing',
  h(async (req) => {
    const input = parse(
      z.object({
        platformFee: z.coerce.number().int().min(0).max(10_000_000),
        discountPct: z.coerce.number().min(0).max(100),
        lines: z.array(z.object({ moduleKey: z.string().min(2).max(20), unitPrice: z.coerce.number().int().min(0).max(10_000_000) })).max(20),
      }),
      req.body,
    );
    return updatePricing(param(req, 'id'), input, actorOf(req.ctx!, 'platform'));
  }),
);
platformRouter.post('/colleges/:id/remind-renewal', h(async (req) => remindRenewal(param(req, 'id'), actorOf(req.ctx!, 'platform'))));

// ── Onboarding composer ──
platformRouter.get(
  '/availability',
  h(async (req) => {
    const q = parse(z.object({ code: z.string().max(12).optional(), slug: z.string().max(60).optional(), exclude: z.string().optional() }), req.query);
    return availability(q.code, q.slug, q.exclude);
  }),
);

platformRouter.post('/drafts', h(async (req) => createDraft(parse(collegeSection, req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.get('/drafts/:id', h(async (req) => getDraft(param(req, 'id'))));
platformRouter.patch(
  '/drafts/:id',
  h(async (req) => {
    const body = parse(
      z.object({ college: collegeSection.optional(), admin: adminSection.optional(), modules: modulesSection.optional(), commercials: commercialsSection.optional(), planKey: z.string().max(40).nullable().optional() }),
      req.body,
    );
    return updateDraft(param(req, 'id'), body);
  }),
);
platformRouter.delete('/drafts/:id', h(async (req) => discardDraft(param(req, 'id'), actorOf(req.ctx!, 'platform'))));
platformRouter.post(
  '/drafts/:id/activate',
  h(async (req) => {
    const { confirm } = parse(z.object({ confirm: z.string().max(20) }), req.body);
    return activate(param(req, 'id'), confirm, actorOf(req.ctx!, 'platform'));
  }),
);
// Plans & pricing
platformRouter.get('/plans', h(async () => listPlans()));
platformRouter.post('/plans', h(async (req) => createPlan(parse(planInput, req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.patch('/plans/:id', h(async (req) => updatePlan(param(req, 'id'), parse(planPatch, req.body), actorOf(req.ctx!, 'platform'))));
platformRouter.delete('/plans/:id', h(async (req) => deletePlan(param(req, 'id'), actorOf(req.ctx!, 'platform'))));
platformRouter.get('/drafts/:id/provisioning', h(async (req) => provisioningStatus(param(req, 'id'), req.ctx!.userId)));
