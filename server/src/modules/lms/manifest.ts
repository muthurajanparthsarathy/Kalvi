import type { ModuleManifest } from '../../core/modules/types.js';
import { prisma } from '../../db/prisma.js';
import { capsOf, IN_COURSE, LMS_SETTINGS, settingsOf } from './common.js';
import { widgetProviders } from './home.js';
import { lmsInsights } from './insights.js';
import { lmsRouter } from './routes.js';
import { finishOver } from './work.js';

/**
 * LMS — courses made by an admin (tied to a subject and a degree / department / batch / semester / academic year), each
 * with a dynamic outline (Module → Submodule → Topic → Subtopic) and the I Do / We Do / You Do structure: I Do = the
 * teacher's resources; We Do (together) and You Do (on their own) = assignments and assessments students hand in.
 * Staff and students are enrolled with a course role (Teacher, Editor, Assistant, Student) — one by one or a whole
 * batch / department at a time.
 *
 * Who does what has two layers (common.ts). The permissions below, given by roles with a data scope, decide which of a
 * course's pages someone sees — a box left unticked in Settings → Roles & access means that page is gone, in every
 * course, teaching it or not. The course roles, whose powers inside their own courses are set in LMS → Settings, decide
 * what they may *do* on the pages they have: add resources, mark work, enrol people. Being enrolled opens LMS for
 * someone whose role gives them none of it (hooks.extraPermissions), as being on a hall's team opens Hall booking →
 * My duties.
 */
export const manifest: ModuleManifest = {
  key: 'lms',
  name: 'LMS',
  shortName: 'LMS',
  description: 'Courses, content, exercises, assessments',
  color: '#4A58B8',
  icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z',
  built: true,
  pricing: { model: 'PER_STUDENT', unitPrice: 120, unitLabel: 'student', label: 'Per student / year' },
  sortOrder: 20,
  resources: [
    // One row per page (or part of the course page); its actions are its buttons. Each reaches the courses of the
    // role's data scope — College: every course; Department: its departments'; Own: the ones they made or are staff on.
    { key: 'courses', label: 'Courses', hint: 'The course itself · View = see the courses in their reach, and open Course details · Create = make a course · Edit = its details and outline (modules, topics …), publish / archive · Delete = remove a course', actions: ['view', 'create', 'edit', 'delete'] },
    // The pages inside a course, in the order its Choose an action cards stand: each one its own row under Courses.
    { key: 'curriculum', parent: 'courses', label: 'Curriculum', hint: 'The college’s syllabus steps filled in for a course — its units, objectives, outcomes and books · View = see the page (filling it in goes with Courses · Edit)', actions: ['view'] },
    { key: 'structure', parent: 'courses', label: 'Course structure', hint: 'A course’s modules and topics with their hours and teaching elements, and the program calendar worked out from them · View = see the pages (building them goes with Courses · Edit)', actions: ['view'] },
    { key: 'resources', parent: 'courses', label: 'Resources', hint: 'The teacher’s files, videos, links and notes · Create = upload / add · Edit · Delete — in any course in their reach (course teachers can already, by LMS → Settings)', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'activities', parent: 'courses', label: 'Exercises — assignments & assessments', hint: 'Exercises and questions students hand in · Create = add · Edit = change and publish · Delete — in any course in their reach', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'enrol', parent: 'courses', label: 'Enrolment', hint: 'View = who’s in each course · Create = enrol staff and students (one by one, or a whole batch / department) with any course role · Delete = take people off a course', actions: ['view', 'create', 'delete'] },
    { key: 'grading', parent: 'courses', label: 'Submissions & marks', hint: 'A course’s Grades page · View = see what students handed in and their marks · Edit = mark and give feedback · Export = download marks', actions: ['view', 'edit', 'export'] },
    // LMS -> Reports: every course read across - who is enrolled, their marks, and one line per student over all of them.
    { key: 'reports', parent: 'courses', label: 'Reports', hint: 'View = a course’s student progress and attendance report, and the college’s courses read across — enrolment, marks and a consolidated line per student — for the courses in their reach, to print or export', actions: ['view'] },
    // A course's Feedback page: the forms its staff publish to its students, and the results.
    { key: 'feedback', parent: 'courses', label: 'Course feedback', hint: 'The feedback forms a course asks its students · View = the forms and their results · Edit = write one, publish it, close it, remove it', actions: ['view', 'edit'] },
    // LMS → Question bank: MCQ and programming questions kept outside every course, filed under a degree and a
    // department (or General — the whole college) and reused in exercises. The role's data scope decides which it
    // reaches; General questions and whatever someone wrote are always theirs (bank.ts).
    {
      key: 'bank',
      label: 'Question bank',
      hint: 'The college’s own MCQ and programming questions, by degree and department · Create = add one · Edit = change it, switch it on / off · Delete = remove it',
      actions: ['view', 'create', 'edit', 'delete'],
    },
    { key: 'learn', label: 'My courses', hint: 'View = the courses they’re in · Create = hand in assignments and assessments. Anyone enrolled in a course already gets this.', actions: ['view', 'create'] },
    { key: 'settings', label: 'LMS settings', hint: 'What each course role (Teacher, Editor, Assistant) can do in its own courses, and student notices · Edit = change them', actions: ['view', 'edit'] },
    // LMS → People: who LMS is on for — a person is added here (students and staff) and LMS opens for them.
    {
      key: 'people',
      label: 'People',
      hint: 'Everyone active in LMS · Create = add students and staff · Approve = make active / inactive · Delete = take off LMS (the account stays) · Edit and Delete reach only them',
      actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
    },
  ],
  // The first, placeholder permissions (Content, Assessments) → the ones that do the same now, so nobody gains or
  // loses anything (2026-11-02).
  renamedPermissions: {
    'lms.content.view': ['lms.resources.view', 'lms.activities.view'],
    'lms.content.create': ['lms.resources.create', 'lms.activities.create'],
    'lms.content.edit': ['lms.resources.edit', 'lms.activities.edit'],
    'lms.content.delete': ['lms.resources.delete', 'lms.activities.delete'],
    'lms.content.approve': ['lms.resources.edit', 'lms.activities.edit'],
    'lms.assess.view': ['lms.activities.view', 'lms.grading.view'],
    'lms.assess.create': ['lms.activities.create'],
    'lms.assess.edit': ['lms.activities.edit', 'lms.grading.edit'],
    'lms.assess.delete': ['lms.activities.delete'],
    'lms.assess.approve': ['lms.grading.edit'],
    'lms.assess.export': ['lms.grading.view', 'lms.grading.export'],
  },
  // New permissions first given to the staff roles that hold the one they grow out of (once, when they appear): whoever
  // sees courses gets My courses; whoever makes courses enrols people; whoever removes courses runs LMS settings.
  seedPermissions: {
    'lms.learn.view': 'lms.courses.view',
    'lms.enrol.view': 'lms.courses.create',
    'lms.enrol.create': 'lms.courses.create',
    'lms.enrol.delete': 'lms.courses.delete',
    'lms.settings.view': 'lms.courses.delete',
    'lms.settings.edit': 'lms.courses.delete',
    // Whoever writes an exercise's questions keeps the bank they come from.
    // Whoever may see marks may read them across courses.
    'lms.reports.view': 'lms.grading.view',
    // Feedback was whoever reads marks (results) and whoever edits a course (writes the forms).
    // The pages that used to open with Courses · View keep opening for whoever has it.
    'lms.curriculum.view': 'lms.courses.view',
    'lms.structure.view': 'lms.courses.view',
    'lms.feedback.view': 'lms.grading.view',
    'lms.feedback.edit': 'lms.courses.edit',
    'lms.bank.view': 'lms.activities.view',
    'lms.bank.create': 'lms.activities.create',
    'lms.bank.edit': 'lms.activities.edit',
    'lms.bank.delete': 'lms.activities.delete',
  },
  widgets: [
    { id: 'lms.tasks', title: 'LMS work', permission: 'lms.learn.view', kind: 'task', order: 20 },
    { id: 'lms.agenda', title: 'LMS due dates', permission: 'lms.learn.view', kind: 'agenda', order: 20 },
    { id: 'lms.section', title: 'LMS', permission: 'lms.courses.view', kind: 'section', order: 20 },
  ],
  // Tries whose time is up (or whose exercise closed) with their browser gone: handed in as last saved (work.ts).
  jobs: { 'lms.tries.finish': async () => void (await finishOver()) },
  schedules: [{ cron: '*/5 * * * *', type: 'lms.tries.finish' }],
  participationStates: [],
  terminologyKeys: ['label.course', 'label.semester', 'label.section'],
  settingsSchema: LMS_SETTINGS,
  defaultSettings: LMS_SETTINGS.parse({}),
  notificationEvents: [
    { key: 'lms.coursePublished', label: 'A course is published', audience: 'The course’s students and staff', channels: ['in_app'] },
    { key: 'lms.published', label: 'New exercise in a course', audience: 'The course’s students', channels: ['in_app'] },
    { key: 'lms.marked', label: 'Work marked', audience: 'The student who handed it in', channels: ['in_app'] },
    { key: 'lms.returned', label: 'Work sent back to redo', audience: 'The student who handed it in', channels: ['in_app'] },
    { key: 'lms.handedIn', label: 'Work handed in (when the exercise asks)', audience: 'The course’s graders', channels: ['in_app'] },
    { key: 'lms.handedInLate', label: 'Work handed in late (when the exercise asks)', audience: 'The course’s graders', channels: ['in_app'] },
    { key: 'lms.message', label: 'A teacher’s message about an exercise', audience: 'The student it’s sent to', channels: ['in_app'] },
    { key: 'lms.feedback', label: 'A feedback form opens in a course', audience: 'The course’s students', channels: ['in_app'] },
  ],
  nav: [
    // Numbers and what's due: for staff who see courses (enrolled staff get Courses → View), and for students.
    { label: 'Overview', href: '/lms', permission: 'lms.courses.view', audience: 'staff' },
    { label: 'Overview', href: '/lms', permission: 'lms.learn.view', audience: 'student' },
    { label: 'My courses', href: '/lms/my', permission: 'lms.learn.view', audience: 'all' },
    { label: 'Courses', href: '/lms/courses', permission: 'lms.courses.view' },
    { label: 'Question bank', href: '/lms/bank', permission: 'lms.bank.view' },
    { label: 'Submissions', href: '/lms/grading', permission: 'lms.grading.view' },
    { label: 'Reports', href: '/lms/reports', permission: 'lms.reports.view' },
    // Enrolling is on each course (Courses → Enrol, and the course's People tab) — no page of its own.
    { label: 'People', href: '/lms/people', permission: 'lms.people.view' },
    { label: 'Settings', href: '/lms/settings', permission: 'lms.settings.view' },
  ],
  roleTemplates: [
    {
      key: 'lms_manager',
      name: 'LMS Manager',
      group: 'LMS',
      description: 'Runs LMS for the whole college: makes courses and their outlines, enrols staff and students, and decides what course teachers can do.',
      scope: 'COLLEGE',
      system: true,
      grants: {
        courses: ['view', 'create', 'edit', 'delete'],
        curriculum: ['view'],
        structure: ['view'],
        resources: ['view', 'create', 'edit', 'delete'],
        activities: ['view', 'create', 'edit', 'delete'],
        bank: ['view', 'create', 'edit', 'delete'],
        grading: ['view', 'edit', 'export'],
        feedback: ['view', 'edit'],
        enrol: ['view', 'create', 'delete'],
        learn: ['view'],
        settings: ['view', 'edit'],
        people: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
      },
    },
    {
      key: 'lms_coordinator',
      name: 'LMS Coordinator',
      group: 'LMS',
      description: 'Makes courses and enrols people for their department; adds content there and follows the marks.',
      scope: 'DEPARTMENT',
      system: true,
      grants: {
        courses: ['view', 'create', 'edit'],
        curriculum: ['view'],
        structure: ['view'],
        resources: ['view', 'create', 'edit', 'delete'],
        activities: ['view', 'create', 'edit', 'delete'],
        bank: ['view', 'create', 'edit', 'delete'],
        grading: ['view', 'export'],
        feedback: ['view', 'edit'],
        enrol: ['view', 'create', 'delete'],
        learn: ['view'],
      },
    },
    { key: 'principal', grants: { courses: ['view'], curriculum: ['view'], structure: ['view'], resources: ['view'], activities: ['view'], bank: ['view'], grading: ['view', 'export'], feedback: ['view'], enrol: ['view'], learn: ['view'] } },
    { key: 'hod', grants: { courses: ['view', 'create', 'edit'], curriculum: ['view'], structure: ['view'], resources: ['view'], activities: ['view'], bank: ['view', 'create', 'edit'], grading: ['view', 'export'], feedback: ['view', 'edit'], enrol: ['view', 'create', 'delete'], learn: ['view'] } },
    // Faculty teach the courses they're enrolled in — their course role (LMS → Settings) gives the rest.
    { key: 'faculty', grants: { courses: ['view'], curriculum: ['view'], structure: ['view'], learn: ['view'] } },
    { key: 'student', grants: { learn: ['view', 'create'] } },
  ],
  hooks: {
    // Enrolled → My courses (and handing in, as a student); a staff course role → Courses, and Submissions when it may
    // mark — reaching only their own courses.
    extraPermissions: async (collegeId, userId, perms) => {
      const rows = await prisma.lmsEnrolment.findMany({ where: { collegeId, userId, course: { status: { not: 'ARCHIVED' } } }, select: { role: true }, distinct: ['role'] });
      if (!rows.length) return [];
      const keys = ['lms.learn.view'];
      if (rows.some((r) => r.role === 'STUDENT')) keys.push('lms.learn.create');
      const staff = rows.filter((r) => r.role !== 'STUDENT');
      // Whoever's role gives them LMS keeps exactly what it says — Settings → Roles & access decides their pages,
      // course role or not. Enrolment opens LMS only for staff whose roles give them none of it.
      const fromRole = [...perms.keys()].some((k) => k.startsWith('lms.'));
      if (staff.length && !fromRole) {
        const s = await settingsOf(collegeId);
        const caps = new Set(staff.flatMap((r) => capsOf(s, r.role)));
        keys.push('lms.courses.view', 'lms.curriculum.view', 'lms.structure.view');
        if (caps.has('grade')) keys.push('lms.grading.view');
        if (caps.has('enrol')) keys.push('lms.enrol.view');
      }
      return keys;
    },
    async participationDetail(collegeId, userId) {
      const rows = await prisma.lmsEnrolment.findMany({ where: { collegeId, userId, ...IN_COURSE, course: { status: 'PUBLISHED' } }, select: { role: true } });
      const learning = rows.filter((r) => r.role === 'STUDENT').length;
      const teaching = rows.length - learning;
      if (!rows.length) return null;
      const parts = [learning ? `${learning} course${learning === 1 ? '' : 's'}` : null, teaching ? `teaching ${teaching}` : null].filter(Boolean);
      return { state: 'ACTIVE', label: `Active · ${parts.join(' · ')}`, optedOut: false, track: [] };
    },
    async readiness(collegeId) {
      const [courses, published, students, staff] = await Promise.all([
        prisma.lmsCourse.count({ where: { collegeId, status: { not: 'ARCHIVED' } } }),
        prisma.lmsCourse.count({ where: { collegeId, status: 'PUBLISHED' } }),
        prisma.lmsEnrolment.count({ where: { collegeId, role: 'STUDENT' } }),
        prisma.lmsEnrolment.count({ where: { collegeId, role: { not: 'STUDENT' } } }),
      ]);
      return [
        { label: 'LMS courses made', ok: courses > 0, value: courses.toLocaleString('en-IN'), tone: courses ? 'ok' : 'warn', href: '/lms/courses' },
        { label: 'Teachers enrolled', ok: staff > 0, value: staff.toLocaleString('en-IN'), tone: staff ? 'ok' : 'warn', href: '/lms/courses' },
        { label: 'Students enrolled in published courses', ok: published > 0 && students > 0, value: students.toLocaleString('en-IN'), tone: published && students ? 'ok' : 'progress', href: '/lms/courses' },
      ];
    },
    setupState: async (collegeId) => {
      const [courses, live] = await Promise.all([
        prisma.lmsCourse.count({ where: { collegeId } }),
        prisma.lmsCourse.count({ where: { collegeId, status: 'PUBLISHED', enrolments: { some: { role: 'STUDENT' } } } }),
      ]);
      return {
        configured: courses > 0,
        opened: live > 0,
        configureHref: '/lms/courses',
        openLabel: 'Open LMS',
        configureDetail: courses ? `${courses} course${courses === 1 ? '' : 's'} made` : undefined,
        openDetail: live ? `${live} published course${live === 1 ? '' : 's'} with students` : undefined,
      };
    },
  },
  widgetProviders,
  platformInsights: lmsInsights,
  router: lmsRouter,
};
