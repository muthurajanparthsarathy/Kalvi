import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { h, param, parse } from '../../lib/http.js';
import { errors } from '../../lib/errors.js';
import { requirePermission, tenant } from '../../middleware/guards.js';
import { HALL_SETTINGS, isoDay, slotsOf, vocabOf } from './common.js';
import * as svc from './service.js';
import { report, reportInput } from './report.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });

/** Any of these access keys (catalog permissions or the module's own, like `hall.duties.view`). */
const anyOf =
  (...keys: string[]): RequestHandler =>
  (req, _res, next) =>
    keys.some((k) => req.ctx?.access?.perms.has(k)) ? next() : next(errors.forbidden('You don’t have access to this'));

export function hallRouter() {
  const r = Router();
  // The halls themselves (names, sessions) — for anyone who has a Hall booking page.
  const seeHalls = anyOf(
    'hall.book.view',
    'hall.calendar.view',
    'hall.schedule.view',
    'hall.mybookings.view',
    'hall.approvals.view',
    'hall.reports.view',
    'hall.duties.view',
    'hall.people.view',
    'hall.manage.view',
  );

  r.get(
    '/me',
    h(async (req) => svc.me(tenant(req))),
  );
  // The college's hall types, facilities and needs (Settings → Dynamic fields → Hall), with their codes.
  r.get(
    '/vocab',
    seeHalls,
    h(async (req) => {
      const v = await vocabOf(tenant(req).collegeId);
      return { types: v.types, facilities: v.facilities, ready: v.ready, equipment: v.equipment };
    }),
  );

  // ── Booking ──
  r.get(
    '/day',
    seeHalls,
    h(async (req) => svc.day(tenant(req), parse(z.object({ date: isoDay }), req.query).date)),
  );
  // Month calendar: institution entries + every hall's bookings (up to 6 weeks at a time).
  r.get(
    '/month',
    seeHalls,
    h(async (req) => {
      const q = parse(z.object({ from: isoDay, to: isoDay }), req.query);
      const span = (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / 86_400_000;
      if (span < 0 || span > 45) throw errors.badRequest('Pick up to 6 weeks');
      return svc.month(tenant(req), q.from, q.to);
    }),
  );
  r.get(
    '/days',
    seeHalls,
    h(async (req) => {
      const q = parse(z.object({ from: isoDay, count: z.coerce.number().int().min(1).max(93).default(14) }), req.query);
      return { items: await svc.days(tenant(req), q.from, q.count) };
    }),
  );
  r.get(
    '/check',
    anyOf('hall.book.create', 'hall.approvals.view'),
    h(async (req) => svc.check(tenant(req), parse(svc.checkInput, req.query))),
  );
  r.post(
    '/bookings',
    anyOf('hall.book.create', 'hall.approvals.view'),
    h(async (req) => svc.book(tenant(req), parse(svc.bookingInput, req.body))),
  );
  r.get(
    '/bookings/mine',
    h(async (req) => ({ items: await svc.mine(tenant(req), parse(z.object({ view: z.enum(['upcoming', 'past']).default('upcoming') }), req.query).view) })),
  );
  // Your academic-calendar holds — in My bookings, cancellable any time.
  r.get(
    '/holds/mine',
    h(async (req) => ({ items: await svc.myHolds(tenant(req)) })),
  );
  r.post(
    '/holds/:id/cancel',
    h(async (req) => svc.releaseHold(tenant(req), param(req, 'id'), parse(z.object({ hallId: z.string().min(1) }), req.body).hallId)),
  );
  r.get(
    '/bookings/:id',
    h(async (req) => svc.bookingOf(tenant(req), param(req, 'id'))),
  );
  r.post(
    '/bookings/:id/cancel',
    h(async (req) => svc.cancel(tenant(req), param(req, 'id'), parse(svc.cancelInput, req.body ?? {}))),
  );
  // Reports: every booking of a period, with what the reports work out (Hall booking → Reports).
  r.get(
    '/report',
    anyOf('hall.reports.view'),
    h(async (req) => report(tenant(req), parse(reportInput, req.query))),
  );
  r.post(
    '/bookings/:id/decide',
    anyOf('hall.approvals.view'),
    h(async (req) => svc.decide(tenant(req), param(req, 'id'), parse(svc.decideInput, req.body))),
  );
  r.post(
    '/bookings/:id/move',
    h(async (req) => svc.move(tenant(req), param(req, 'id'), parse(svc.moveInput, req.body))),
  );
  r.post(
    '/bookings/:id/agree-ask',
    h(async (req) => svc.agreeAsk(tenant(req), param(req, 'id'), parse(svc.replyInput, req.body ?? {}))),
  );
  r.post(
    '/bookings/:id/decline-ask',
    h(async (req) => svc.declineAsk(tenant(req), param(req, 'id'), parse(svc.replyInput, req.body ?? {}))),
  );
  r.post(
    '/bookings/:id/duties',
    anyOf('hall.duties.edit', 'hall.approvals.view'),
    h(async (req) => svc.markDuty(tenant(req), param(req, 'id'), parse(svc.dutyInput, req.body))),
  );
  r.post(
    '/bookings/:id/note',
    h(async (req) => svc.noteToTeam(tenant(req), param(req, 'id'), parse(svc.teamNoteInput, req.body))),
  );
  r.get(
    '/approvals',
    anyOf('hall.approvals.view'),
    h(async (req) => ({ items: await svc.approvals(tenant(req), parse(z.object({ view: z.enum(['waiting', 'decided', 'rejected']).default('waiting') }), req.query).view) })),
  );
  r.get(
    '/duties',
    anyOf('hall.duties.view'),
    h(async (req) => svc.duties(tenant(req))),
  );

  // ── Halls, slots, closed days, notices ──
  r.get(
    '/halls',
    seeHalls,
    h(async (req) => ({ items: await svc.listHalls(tenant(req)) })),
  );
  r.get(
    '/halls/:id/week',
    seeHalls,
    h(async (req) => {
      const q = parse(z.object({ from: isoDay, count: z.coerce.number().int().min(1).max(14).default(7) }), req.query);
      return svc.hallWeek(tenant(req), param(req, 'id'), q.from, q.count);
    }),
  );
  r.post(
    '/halls',
    requirePermission('hall.manage', 'create'),
    h(async (req) => svc.createHall(tenant(req), parse(svc.hallInput, req.body))),
  );
  r.put(
    '/halls/:id',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.updateHall(tenant(req), param(req, 'id'), parse(svc.hallInput, req.body))),
  );
  r.post(
    '/halls/:id/active',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => {
      const v = parse(z.object({ active: z.boolean(), note: z.string().trim().max(120).nullish() }), req.body);
      return svc.setActive(tenant(req), param(req, 'id'), v.active, v.note || null);
    }),
  );
  r.delete(
    '/halls/:id',
    requirePermission('hall.manage', 'delete'),
    h(async (req) => svc.deleteHall(tenant(req), param(req, 'id'))),
  );
  r.post(
    '/halls/:id/photo',
    requirePermission('hall.manage', 'edit'),
    upload.single('file'),
    h(async (req) => svc.setPhoto(tenant(req), param(req, 'id'), req.file)),
  );
  r.delete(
    '/halls/:id/photo',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.removePhoto(tenant(req), param(req, 'id'))),
  );
  r.put(
    '/halls/:id/team',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.setTeam(tenant(req), param(req, 'id'), parse(svc.teamInput, req.body))),
  );
  r.get(
    '/staff',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => ({ items: await svc.findStaff(tenant(req), parse(z.object({ q: z.string().trim().min(1).max(60) }), req.query).q) })),
  );
  r.get(
    '/staff/all',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => ({ items: await svc.allStaff(tenant(req)) })),
  );

  r.get(
    '/slots',
    seeHalls,
    h(async (req) => ({ slots: await slotsOf(tenant(req).collegeId) })),
  );
  r.put(
    '/slots',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.setSlots(tenant(req), parse(svc.slotsInput, req.body))),
  );
  r.get(
    '/closures',
    seeHalls,
    h(async (req) => ({ items: await svc.listClosures(tenant(req)) })),
  );
  r.post(
    '/closures',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.addClosure(tenant(req), parse(svc.closureInput, req.body))),
  );
  r.delete(
    '/closures/:id',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.removeClosure(tenant(req), param(req, 'id'))),
  );
  r.get(
    '/settings',
    requirePermission('hall.manage', 'view'),
    h(async (req) => svc.getSettings(tenant(req))),
  );
  r.put(
    '/settings',
    requirePermission('hall.manage', 'edit'),
    h(async (req) => svc.setSettings(tenant(req), parse(HALL_SETTINGS, req.body))),
  );
  return r;
}
