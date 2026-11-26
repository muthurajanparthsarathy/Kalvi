import { Router } from 'express';
import { h, param, parse } from '../lib/http.js';
import { actorOf, requireCollege, requirePermission, tenant } from '../middleware/guards.js';
import * as cal from '../college/calendar.js';

export const calendarRouter = Router();
calendarRouter.use('/calendar', requireCollege);

const view = requirePermission('core.calendar', 'view');
const create = requirePermission('core.calendar', 'create');
const edit = requirePermission('core.calendar', 'edit');
const del = requirePermission('core.calendar', 'delete');

calendarRouter.get('/calendar', view, h(async (req) => cal.listCalendar(tenant(req).collegeId)));
calendarRouter.get('/calendar/halls', view, h(async (req) => cal.listHalls(tenant(req).collegeId)));
calendarRouter.post('/calendar', create, h(async (req) => cal.createCalendarEntry(tenant(req).collegeId, parse(cal.calendarInput, req.body), actorOf(req.ctx!))));
calendarRouter.patch('/calendar/:id', edit, h(async (req) => cal.updateCalendarEntry(tenant(req).collegeId, param(req, 'id'), parse(cal.calendarPatch, req.body), actorOf(req.ctx!))));
calendarRouter.delete('/calendar/:id', del, h(async (req) => cal.deleteCalendarEntry(tenant(req).collegeId, param(req, 'id'), actorOf(req.ctx!))));
