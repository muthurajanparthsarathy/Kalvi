import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { h, param, parse } from '../../lib/http.js';
import { errors } from '../../lib/errors.js';
import { requirePermission, tenant } from '../../middleware/guards.js';
import { MAX_FILE } from './common.js';
import * as courses from './courses.js';
import * as duplicate from './duplicate.js';
import * as attendance from './attendance.js';
import * as bank from './bank.js';
import * as calendar from './calendar.js';
import * as tabs from './tabs.js';
import { PIECE_BYTES } from './pieces.js';
import { MAX_RESOURCE_MB } from './setup.js';
import * as code from './code.js';
import * as live from './live.js';
import * as content from './content.js';
import * as resourceMcq from './resourceMcq.js';
import * as enrol from './enrolment.js';
import * as feedback from './feedback.js';
import * as grades from './grades.js';
import * as home from './home.js';
import * as notes from './notes.js';
import * as reports from './reports.js';
import * as skills from './skills.js';
import * as work from './work.js';
import { animationRouter } from '../../animation/routes.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE } });
/** I Do resources: up to the course's own limits (setup.ts), at most 50 MB. */
const bigUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_RESOURCE_MB * 1024 * 1024 } });
/** Larger files come in pieces of this size (pieces.ts). */
const pieceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PIECE_BYTES } });

/** Any of these access keys (catalog permissions or the module's own, given by enrolment). */
const anyOf =
  (...keys: string[]): RequestHandler =>
  (req, _res, next) =>
    keys.some((k) => req.ctx?.access?.perms.has(k)) ? next() : next(errors.forbidden('You don’t have access to this'));

/**
 * /api/lms — course-level checks (who may do what in one course: their reach and their course role) are in the
 * services (common.ts → courseAccess); page-level ones here.
 */
export function lmsRouter() {
  const r = Router();
  // Anyone with an LMS page: every staff page, or My courses (enrolled people get it from their enrolment).
  const inLms = anyOf('lms.learn.view', 'lms.courses.view', 'lms.resources.view', 'lms.activities.view', 'lms.grading.view', 'lms.enrol.view', 'lms.settings.view', 'lms.people.view', 'lms.bank.view', 'lms.reports.view');

  r.get('/me', h(async (req) => home.me(tenant(req))));
  // Your own notes — the resource viewer's Notes panel (notes.ts).
  r.get('/notes', inLms, h(async (req) => notes.listNotes(tenant(req))));
  r.post('/notes', inLms, h(async (req) => notes.createNote(tenant(req), parse(notes.noteInput, req.body))));
  r.put('/notes/:nid', inLms, h(async (req) => notes.updateNote(tenant(req), param(req, 'nid'), parse(notes.notePatch, req.body))));
  r.post('/notes/delete', inLms, h(async (req) => notes.deleteNotes(tenant(req), parse(notes.notesDelete, req.body).ids)));
  r.get('/overview', inLms, h(async (req) => home.overview(tenant(req))));
  r.get('/options', inLms, h(async (req) => courses.options(tenant(req))));

  // ── Courses ──
  r.get('/courses', inLms, h(async (req) => courses.listCourses(tenant(req), parse(courses.listQuery, req.query))));
  r.get('/courses/mine', inLms, h(async (req) => courses.myCourses(tenant(req))));
  // A free code made from a course name (the course form fills it as the name is typed).
  r.get(
    '/courses/code',
    inLms,
    h(async (req) => {
      const q = parse(courses.codeQuery, req.query);
      return { code: await courses.suggestCode(tenant(req).collegeId, q.title, q.except) };
    }),
  );
  r.post('/courses', requirePermission('lms.courses', 'create'), h(async (req) => courses.createCourse(tenant(req), parse(courses.courseInput, req.body))));
  // The same course for another degree, department or batch: its content, sharing its files; no people, not assigned.
  r.post('/courses/:id/duplicate', requirePermission('lms.courses', 'create'), h(async (req) => duplicate.duplicateCourse(tenant(req), param(req, 'id'))));
  r.get('/courses/:id', inLms, h(async (req) => courses.getCourse(tenant(req), param(req, 'id'))));
  r.put('/courses/:id', inLms, h(async (req) => courses.updateCourse(tenant(req), param(req, 'id'), parse(courses.courseInput, req.body))));
  r.post(
    '/courses/:id/status',
    inLms,
    h(async (req) => courses.setStatus(tenant(req), param(req, 'id'), parse(z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) }), req.body).status)),
  );
  r.delete('/courses/:id', inLms, h(async (req) => courses.deleteCourse(tenant(req), param(req, 'id'))));

  // ── Outline ──
  r.post('/courses/:id/outline', inLms, h(async (req) => courses.addNode(tenant(req), param(req, 'id'), parse(courses.nodeInput, req.body))));
  r.post('/courses/:id/outline/bulk', inLms, h(async (req) => courses.addNodes(tenant(req), param(req, 'id'), parse(courses.bulkNodesInput, req.body))));
  r.post('/courses/:id/outline/from-syllabus', inLms, h(async (req) => courses.fromSyllabus(tenant(req), param(req, 'id'))));
  // ── Feedback ──
  r.get('/courses/:id/feedback', inLms, h(async (req) => feedback.listForms(tenant(req), param(req, 'id'))));
  r.post('/courses/:id/feedback', inLms, h(async (req) => feedback.createForm(tenant(req), param(req, 'id'), parse(feedback.formInput, req.body))));
  r.get('/feedback/:fid', inLms, h(async (req) => feedback.getForm(tenant(req), param(req, 'fid'))));
  r.put('/feedback/:fid', inLms, h(async (req) => feedback.updateForm(tenant(req), param(req, 'fid'), parse(feedback.formInput, req.body))));
  r.patch('/feedback/:fid/status', inLms, h(async (req) => feedback.setStatus(tenant(req), param(req, 'fid'), parse(feedback.statusInput, req.body).status)));
  r.delete('/feedback/:fid', inLms, h(async (req) => feedback.removeForm(tenant(req), param(req, 'fid'))));
  r.post('/feedback/:fid/answers', inLms, h(async (req) => feedback.answer(tenant(req), param(req, 'fid'), parse(feedback.answerInput, req.body))));
  r.get('/feedback/:fid/results', inLms, h(async (req) => feedback.results(tenant(req), param(req, 'fid'))));
  // ── Attendance ──
  r.get('/courses/:id/attendance/day', inLms, h(async (req) => attendance.daySheet(tenant(req), param(req, 'id'), parse(attendance.dayQuery, req.query).date)));
  r.put('/courses/:id/attendance/day', inLms, h(async (req) => attendance.markDay(tenant(req), param(req, 'id'), parse(attendance.markInput, req.body))));
  r.get('/courses/:id/attendance/report', inLms, h(async (req) => attendance.report(tenant(req), param(req, 'id'), parse(attendance.reportQuery, req.query))));
  r.get('/courses/:id/attendance/me', inLms, h(async (req) => attendance.myAttendance(tenant(req), param(req, 'id'))));
  // ── Program calendar ──
  r.get('/courses/:id/calendar', inLms, h(async (req) => calendar.getCalendar(tenant(req), param(req, 'id'))));
  r.post('/courses/:id/calendar/preview', inLms, h(async (req) => calendar.previewCalendar(tenant(req), param(req, 'id'), parse(calendar.calendarInput, req.body))));
  r.put('/courses/:id/calendar', inLms, h(async (req) => calendar.saveCalendar(tenant(req), param(req, 'id'), parse(calendar.calendarInput, req.body))));
  r.post('/courses/:id/outline/copy', inLms, h(async (req) => courses.copyOutline(tenant(req), param(req, 'id'), parse(courses.copyInput, req.body))));
  r.post('/courses/:id/image', inLms, upload.single('image'), h(async (req) => courses.setCourseImage(tenant(req), param(req, 'id'), req.file)));
  r.delete('/courses/:id/image', inLms, h(async (req) => courses.removeCourseImage(tenant(req), param(req, 'id'))));
  // The picture itself: a redirect to a short-lived link (so lists don't sign one per course).
  r.get('/courses/:id/image', inLms, async (req, res, next) => {
    try {
      const url = await courses.courseImageUrl(tenant(req), param(req, 'id'));
      if (!url) return void res.status(404).end();
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.redirect(url);
    } catch (e) {
      next(e);
    }
  });
  r.put('/courses/:id/structure/merges', inLms, h(async (req) => courses.saveMerges(tenant(req), param(req, 'id'), parse(courses.mergesInput, req.body))));
  r.post('/courses/:id/outline/group', inLms, h(async (req) => courses.groupNodes(tenant(req), param(req, 'id'), parse(courses.groupInput, req.body))));
  r.post('/courses/:id/outline/:nodeId/split', inLms, h(async (req) => courses.splitNode(tenant(req), param(req, 'id'), param(req, 'nodeId'))));
  r.put('/courses/:id/outline/order', inLms, h(async (req) => courses.orderNodes(tenant(req), param(req, 'id'), parse(courses.orderInput, req.body))));
  r.patch('/courses/:id/outline/:nodeId', inLms, h(async (req) => courses.updateNode(tenant(req), param(req, 'id'), param(req, 'nodeId'), parse(courses.nodeUpdate, req.body))));
  r.delete('/courses/:id/outline/:nodeId', inLms, h(async (req) => courses.deleteNode(tenant(req), param(req, 'id'), param(req, 'nodeId'))));

  // ── I Do — resources ──
  r.get('/courses/:id/resources', inLms, h(async (req) => content.listResources(tenant(req), param(req, 'id'))));
  // A Learning tabs course's tab pages (tabs.ts): which are filled, one item's, and saving or clearing one.
  r.get('/courses/:id/tab-pages', inLms, h(async (req) => tabs.filledTabs(tenant(req), param(req, 'id'))));
  r.get('/courses/:id/tab-pages/:node', inLms, h(async (req) => tabs.tabPages(tenant(req), param(req, 'id'), param(req, 'node'))));
  r.put('/courses/:id/tab-pages/:node/:tab', inLms, h(async (req) => tabs.saveTabPage(tenant(req), param(req, 'id'), param(req, 'node'), param(req, 'tab'), parse(tabs.pageInput, req.body))));
  r.delete('/courses/:id/tab-pages/:node/:tab', inLms, h(async (req) => tabs.clearTabPage(tenant(req), param(req, 'id'), param(req, 'node'), param(req, 'tab'))));
  // Test your skill (skills.ts): an outline item's own questions — staff write them or pick them from the course's other
  // questions; students take them on the page, marked here (their tries kept).
  // LMS -> Reports: the college's courses read across (reports.ts) - courses, enrolment, marks, consolidated.
  r.get('/reports/options', inLms, h(async (req) => reports.reportOptions(tenant(req), parse(reports.reportQuery.partial(), req.query))));
  r.get('/reports', inLms, h(async (req) => reports.lmsReport(tenant(req), parse(reports.reportQuery, req.query))));
  r.get('/courses/:id/skills/:node', inLms, h(async (req) => skills.skillTest(tenant(req), param(req, 'id'), param(req, 'node'))));
  r.get('/courses/:id/skills/:node/bank', inLms, h(async (req) => skills.skillBank(tenant(req), param(req, 'id'), param(req, 'node'))));
  r.post('/courses/:id/skills/:node/questions', inLms, h(async (req) => skills.addSkillQuestion(tenant(req), param(req, 'id'), param(req, 'node'), parse(skills.skillQuestionInput, req.body))));
  r.put('/courses/:id/skills/:node/questions/:qid', inLms, h(async (req) => skills.updateSkillQuestion(tenant(req), param(req, 'id'), param(req, 'node'), param(req, 'qid'), parse(skills.skillQuestionInput, req.body))));
  r.post('/courses/:id/skills/:node/questions/delete', inLms, h(async (req) => skills.deleteSkillQuestions(tenant(req), param(req, 'id'), param(req, 'node'), parse(skills.skillIds, req.body).ids)));
  r.post('/courses/:id/skills/:node/import', inLms, h(async (req) => skills.importSkillQuestions(tenant(req), param(req, 'id'), param(req, 'node'), parse(skills.skillIds, req.body).ids)));
  r.post('/courses/:id/skills/:node/check', inLms, h(async (req) => skills.checkSkillTest(tenant(req), param(req, 'id'), param(req, 'node'), parse(skills.skillCheckInput, req.body))));
  r.post('/courses/:id/resources', inLms, h(async (req) => content.addResource(tenant(req), param(req, 'id'), parse(content.resourceInput, req.body))));
  r.post(
    '/courses/:id/resources/upload',
    inLms,
    bigUpload.single('file'),
    h(async (req) => content.uploadResource(tenant(req), param(req, 'id'), req.file, parse(content.fileResourceInput, req.body ?? {}))),
  );
  r.post('/courses/:id/resources/upload/start', inLms, h(async (req) => content.startUpload(tenant(req), param(req, 'id'), parse(content.uploadStart, req.body))));
  r.post(
    '/courses/:id/resources/upload/:uid',
    inLms,
    pieceUpload.single('piece'),
    h(async (req) => content.uploadPiece(tenant(req), param(req, 'id'), param(req, 'uid'), req.file, parse(content.pieceInput, req.body ?? {}))),
  );
  r.post('/courses/:id/resources/upload/:uid/finish', inLms, h(async (req) => content.finishUpload(tenant(req), param(req, 'id'), param(req, 'uid'), parse(content.fileResourceInput, req.body ?? {}))));
  r.delete('/courses/:id/resources/upload/:uid', inLms, h(async (req) => content.cancelUpload(tenant(req), param(req, 'id'), param(req, 'uid'))));
  r.post('/courses/:id/resources/folders', inLms, h(async (req) => content.addFolder(tenant(req), param(req, 'id'), parse(content.folderInput, req.body))));
  r.patch('/courses/:id/resources/folders/:fid', inLms, h(async (req) => content.renameFolder(tenant(req), param(req, 'id'), param(req, 'fid'), parse(content.folderRename, req.body))));
  r.delete('/courses/:id/resources/folders/:fid', inLms, h(async (req) => content.deleteFolder(tenant(req), param(req, 'id'), param(req, 'fid'))));
  r.get('/courses/:id/resources/:rid/preview', inLms, h(async (req) => content.resourcePreview(tenant(req), param(req, 'id'), param(req, 'rid'))));
  r.post('/courses/:id/resources/:rid/opened', inLms, h(async (req) => content.openedResource(tenant(req), param(req, 'id'), param(req, 'rid'))));
  r.put('/courses/:id/resources/:rid/done', inLms, h(async (req) => content.markResourceDone(tenant(req), param(req, 'id'), param(req, 'rid'), parse(content.doneInput, req.body).done)));
  r.get('/courses/:id/resources/:rid/progress', inLms, h(async (req) => content.resourceProgress(tenant(req), param(req, 'id'), param(req, 'rid'))));
  // A resource's MCQs (resourceMcq.ts): at a page / slide / second, or after it.
  r.get('/courses/:id/resources/:rid/mcqs', inLms, h(async (req) => resourceMcq.listMcqs(tenant(req), param(req, 'id'), param(req, 'rid'))));
  r.get('/courses/:id/resources/:rid/mcqs/results', inLms, h(async (req) => resourceMcq.mcqResults(tenant(req), param(req, 'id'), param(req, 'rid'))));
  r.post('/courses/:id/resources/:rid/mcqs', inLms, h(async (req) => resourceMcq.addMcq(tenant(req), param(req, 'id'), param(req, 'rid'), parse(resourceMcq.mcqInput, req.body))));
  r.put('/courses/:id/resources/:rid/mcqs/:mid', inLms, h(async (req) => resourceMcq.updateMcq(tenant(req), param(req, 'id'), param(req, 'rid'), param(req, 'mid'), parse(resourceMcq.mcqInput, req.body))));
  r.delete('/courses/:id/resources/:rid/mcqs/:mid', inLms, h(async (req) => resourceMcq.deleteMcq(tenant(req), param(req, 'id'), param(req, 'rid'), param(req, 'mid'))));
  r.post('/courses/:id/resources/:rid/mcqs/:mid/answer', inLms, h(async (req) => resourceMcq.answerMcq(tenant(req), param(req, 'id'), param(req, 'rid'), param(req, 'mid'), parse(resourceMcq.answerInput, req.body).choice)));
  r.put('/courses/:id/resources/:rid', inLms, h(async (req) => content.updateResource(tenant(req), param(req, 'id'), param(req, 'rid'), parse(content.resourceUpdate, req.body))));
  r.delete('/courses/:id/resources/:rid', inLms, h(async (req) => content.deleteResource(tenant(req), param(req, 'id'), param(req, 'rid'))));

  // ── We Do / You Do — activities and questions ──
  r.get(
    '/courses/:id/activities',
    inLms,
    h(async (req) => content.listActivities(tenant(req), param(req, 'id'), parse(z.object({ phase: z.enum(['WE_DO', 'YOU_DO']).optional() }), req.query).phase)),
  );
  r.get('/courses/:id/activities/next-code', inLms, h(async (req) => content.nextCode(tenant(req), param(req, 'id'), parse(z.object({ kind: z.enum(['ASSIGNMENT', 'ASSESSMENT']).optional(), element: z.string().max(80).optional() }), req.query))));
  r.post('/courses/:id/activities', inLms, h(async (req) => content.addActivity(tenant(req), param(req, 'id'), parse(content.activityInput, req.body))));
  r.get('/activities/:aid', inLms, h(async (req) => content.getActivity(tenant(req), param(req, 'aid'))));
  r.put('/activities/:aid', inLms, h(async (req) => content.updateActivity(tenant(req), param(req, 'aid'), parse(content.activityInput, req.body))));
  r.post(
    '/activities/:aid/status',
    inLms,
    h(async (req) => content.setActivityStatus(tenant(req), param(req, 'aid'), parse(z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'INACTIVE', 'CLOSED']) }), req.body).status)),
  );
  r.delete('/activities/:aid', inLms, h(async (req) => content.deleteActivity(tenant(req), param(req, 'aid'))));
  // Add Questions → Question bank: the course's other exercises' questions, to fill the question form with.
  r.get('/activities/:aid/bank', inLms, h(async (req) => content.questionBank(tenant(req), param(req, 'aid'))));
  r.post('/activities/:aid/questions', inLms, h(async (req) => content.addQuestion(tenant(req), param(req, 'aid'), parse(content.questionInput, req.body))));
  r.put('/activities/:aid/questions/order', inLms, h(async (req) => content.orderQuestions(tenant(req), param(req, 'aid'), parse(content.questionOrder, req.body))));
  r.put('/activities/:aid/questions/:qid', inLms, h(async (req) => content.updateQuestion(tenant(req), param(req, 'aid'), param(req, 'qid'), parse(content.questionInput, req.body))));
  r.delete('/activities/:aid/questions/:qid', inLms, h(async (req) => content.deleteQuestion(tenant(req), param(req, 'aid'), param(req, 'qid'))));
  r.post('/activities/:aid/questions/:qid/image', inLms, upload.single('image'), h(async (req) => content.setQuestionImage(tenant(req), param(req, 'aid'), param(req, 'qid'), req.file)));
  r.delete('/activities/:aid/questions/:qid/image', inLms, h(async (req) => content.removeQuestionImage(tenant(req), param(req, 'aid'), param(req, 'qid'))));

  // ── Answering (a try kept on the server), handing in and marking ──
  r.post('/activities/:aid/start', anyOf('lms.learn.view'), h(async (req) => work.startTry(tenant(req), param(req, 'aid'))));
  r.put('/activities/:aid/try', anyOf('lms.learn.view'), h(async (req) => work.saveTry(tenant(req), param(req, 'aid'), parse(work.saveInput, req.body))));
  // Staff previewing their own exercise: marked as a hand-in would be, written down nowhere.
  r.post('/activities/:aid/preview-mark', inLms, h(async (req) => work.previewMark(tenant(req), param(req, 'aid'), parse(work.previewInput, req.body))));
  // Programs run on the server (code.ts): Run code, Run tests — and whether the runner is up.
  r.post('/activities/:aid/questions/:qid/run', inLms, h(async (req) => code.runQuestion(tenant(req), param(req, 'aid'), param(req, 'qid'), parse(code.runInput, req.body))));
  // A program run live (live.ts): its output streams back on this request; typing and Stop go to the run.
  r.post('/activities/:aid/questions/:qid/live', inLms, h(async (req, res) => live.startLive(tenant(req), param(req, 'aid'), param(req, 'qid'), parse(code.runInput, req.body), req, res)));
  r.post('/try/live', inLms, h(async (req, res) => live.startTry(tenant(req), parse(live.tryInput, req.body), req, res)));
  r.post('/live/:sid/input', inLms, h(async (req) => live.inputLive(tenant(req), param(req, 'sid'), parse(live.inputInput, req.body))));
  r.post('/live/:sid/stop', inLms, h(async (req) => live.stopLive(tenant(req), param(req, 'sid'))));
  r.post('/activities/:aid/check', inLms, h(async (req) => code.checkQuestion(tenant(req), param(req, 'aid'), parse(code.checkInput, req.body))));
  r.get('/runner', inLms, h(async () => code.runnerState()));
  r.post(
    '/activities/:aid/submit',
    anyOf('lms.learn.view'),
    // `file`: the written answer's file · `q_<question id>`: a FILE question's uploads.
    upload.any(),
    h(async (req) => {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      return work.submit(tenant(req), param(req, 'aid'), parse(work.submitInput, req.body ?? {}), files.find((f) => f.fieldname === 'file'), files.filter((f) => f.fieldname.startsWith('q_')));
    }),
  );
  r.get('/activities/:aid/submissions', inLms, h(async (req) => work.submissionsOf(tenant(req), param(req, 'aid'))));
  r.post('/activities/:aid/students/:uid/message', inLms, h(async (req) => work.messageStudent(tenant(req), param(req, 'aid'), param(req, 'uid'), parse(work.messageInput, req.body))));
  r.get('/submissions/:sid', inLms, h(async (req) => work.getSubmission(tenant(req), param(req, 'sid'))));
  r.post('/submissions/:sid/grade', inLms, h(async (req) => work.grade(tenant(req), param(req, 'sid'), parse(work.gradeInput, req.body))));
  // One question at a time — the review console's Save Mark & Feedback (work.ts markQuestion).
  r.post('/submissions/:sid/questions/:qid/mark', inLms, h(async (req) => work.markQuestion(tenant(req), param(req, 'sid'), param(req, 'qid'), parse(work.markQuestionInput, req.body))));
  r.get('/courses/:id/grades', inLms, h(async (req) => grades.gradesOf(tenant(req), param(req, 'id'))));
  r.get('/courses/:id/grades/mine', inLms, h(async (req) => grades.myGrades(tenant(req), param(req, 'id'))));
  r.get('/courses/:id/grades/mine/:aid', inLms, h(async (req) => grades.myWork(tenant(req), param(req, 'id'), param(req, 'aid'), parse(grades.workQuery, req.query).attempt)));
  r.post('/courses/:id/grades/questions', inLms, h(async (req) => grades.questionSheet(tenant(req), param(req, 'id'), parse(grades.questionSheetInput, req.body))));
  r.get('/courses/:id/grades/:aid/students/:userId', inLms, h(async (req) => grades.studentWork(tenant(req), param(req, 'id'), param(req, 'aid'), param(req, 'userId'), parse(grades.workQuery, req.query).attempt)));
  r.get(
    '/grading',
    inLms,
    h(async (req) => work.gradingQueue(tenant(req), parse(z.object({ view: z.enum(['waiting', 'marked']).default('waiting') }), req.query).view)),
  );

  // ── Enrolment ──
  r.get('/courses/:id/people', inLms, h(async (req) => enrol.peopleOf(tenant(req), param(req, 'id'))));
  r.get('/people/search', inLms, h(async (req) => enrol.search(tenant(req), parse(enrol.searchQuery, req.query))));
  r.post('/courses/:id/people', inLms, h(async (req) => enrol.addPeople(tenant(req), param(req, 'id'), parse(enrol.addInput, req.body))));
  r.post('/courses/:id/people/bulk/members', inLms, h(async (req) => enrol.groupMembers(tenant(req), param(req, 'id'), parse(enrol.bulkInput, req.body))));
  r.post('/courses/:id/people/bulk', inLms, h(async (req) => enrol.addBulk(tenant(req), param(req, 'id'), parse(enrol.bulkInput, req.body))));
  r.post('/courses/:id/people/status', inLms, h(async (req) => enrol.setStatus(tenant(req), param(req, 'id'), parse(enrol.statusInput, req.body))));
  r.post('/courses/:id/people/remove', inLms, h(async (req) => enrol.removeMany(tenant(req), param(req, 'id'), parse(enrol.removeManyInput, req.body).userIds)));
  r.patch('/courses/:id/people/:userId', inLms, h(async (req) => enrol.changeRole(tenant(req), param(req, 'id'), param(req, 'userId'), parse(enrol.roleInput, req.body).role)));
  r.delete('/courses/:id/people/:userId', inLms, h(async (req) => enrol.removePerson(tenant(req), param(req, 'id'), param(req, 'userId'))));
  r.post('/courses/:id/rules/:rid/sync', inLms, h(async (req) => enrol.syncRule(tenant(req), param(req, 'id'), param(req, 'rid'))));
  r.delete(
    '/courses/:id/rules/:rid',
    inLms,
    h(async (req) => enrol.removeRule(tenant(req), param(req, 'id'), param(req, 'rid'), parse(z.object({ people: z.enum(['true', 'false']).default('false') }), req.query).people === 'true')),
  );

  // ── Animation studio (src/animation): projects, assets, exports and publishing as I Do videos ──
  r.use(animationRouter(inLms));

  // ── Question bank (bank.ts) ──
  // The college's own MCQ and programming questions, kept outside every course: filed under a degree and a department
  // (Dynamic fields' names too) or General, and reused in exercises. Nothing here is course-specific or external.
  // A bank program's Run / Run tests while it's being written (code.ts) — no activity behind it.
  r.post('/bank/check', inLms, h(async (req) => code.checkBankProgram(tenant(req), parse(code.checkInput, req.body))));
  r.get('/bank/options', inLms, h(async (req) => bank.bankOptions(tenant(req))));
  r.get('/bank/questions', inLms, h(async (req) => bank.listBank(tenant(req), parse(bank.listQuery, req.query))));
  r.post('/bank/questions', inLms, h(async (req) => bank.createBankQuestion(tenant(req), parse(bank.bankInput, req.body))));
  r.post('/bank/questions/delete', inLms, h(async (req) => bank.deleteBankQuestions(tenant(req), parse(bank.idsInput, req.body).ids)));
  r.get('/bank/questions/:bid', inLms, h(async (req) => bank.getBankQuestion(tenant(req), param(req, 'bid'))));
  r.put('/bank/questions/:bid', inLms, h(async (req) => bank.updateBankQuestion(tenant(req), param(req, 'bid'), parse(bank.bankInput, req.body))));
  r.patch('/bank/questions/:bid/active', inLms, h(async (req) => bank.setBankActive(tenant(req), param(req, 'bid'), parse(bank.activeInput, req.body).isActive)));
  r.delete('/bank/questions/:bid', inLms, h(async (req) => bank.deleteBankQuestions(tenant(req), [param(req, 'bid')])));
  r.post('/bank/questions/:bid/image', inLms, upload.single('image'), h(async (req) => bank.setBankImage(tenant(req), param(req, 'bid'), req.file)));
  r.delete('/bank/questions/:bid/image', inLms, h(async (req) => bank.removeBankImage(tenant(req), param(req, 'bid'))));

  // ── Settings ──
  r.get('/settings', requirePermission('lms.settings', 'view'), h(async (req) => home.getSettings(tenant(req))));
  r.get('/settings/access', requirePermission('lms.settings', 'view'), h(async (req) => home.lmsAccess(tenant(req))));
  r.put('/settings', requirePermission('lms.settings', 'edit'), h(async (req) => home.setSettings(tenant(req), parse(home.settingsInput, req.body))));
  return r;
}
