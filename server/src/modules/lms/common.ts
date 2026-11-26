/**
 * LMS — what's shared: settings (what each course role may do), and who can do what in a course.
 *
 * Two layers decide it:
 *  1. The college's roles (Roles & access → LMS), each permission with its data scope. For a course: College = every
 *     course; Degree = courses of their degrees; Department = courses of their departments; Section / Own = the courses
 *     they made.
 *  2. The course role someone is enrolled with — Teacher, Editor, Assistant (staff) or Student. LMS → Settings says what
 *     each staff role may do inside its own courses (outline, I Do resources, We Do / You Do activities, marking,
 *     enrolling). Students see the published course and hand in its work.
 * Either layer is enough: a Hall-booking-style "module-given" access (see manifest hooks.extraPermissions) opens the
 * LMS pages for people only enrolled in a course. A role's Section / Own permissions reach only the courses they made.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import type { tenant } from '../../middleware/guards.js';
import { curriculumInput, DEFAULT_CURRICULUM, DEFAULT_PEDAGOGY, pedagogyInput } from './setup.js';

/**
 * An exercise's status: DRAFT (being written) → PUBLISHED (active) ⇄ INACTIVE (switched off — students don't see it,
 * their work is kept) · CLOSED (seen, no more answers). Within PUBLISHED its start / end times decide the rest: before the
 * start it's scheduled (students see it listed, not its questions); after the end it's closed unless late answers are taken.
 * Students see exercises that are neither DRAFT nor INACTIVE.
 */
export const LIVE_ACTIVITY = { notIn: ['DRAFT', 'INACTIVE'] };

export type Ctx = ReturnType<typeof tenant>;
export const actor = (ctx: Ctx) => ({ collegeId: ctx.collegeId, actorId: ctx.userId, actorName: ctx.user.name, ip: ctx.ip, userAgent: ctx.userAgent, source: 'web' as const });
export const bad = (path: string, message: string) => errors.validation(message, [{ path, message }]);

export const COURSE_ROLES = ['TEACHER', 'EDITOR', 'ASSISTANT', 'STUDENT'] as const;
export type CourseRole = (typeof COURSE_ROLES)[number];
export const STAFF_ROLES = ['TEACHER', 'EDITOR', 'ASSISTANT'] as const;
/**
 * A student's standing in a course (lms_enrolments.status): ACTIVE; SUSPENDED (reads the course, hands nothing in, isn't
 * on the attendance sheet); COMPLETED (finished — reads it, hands nothing in); DROPPED (left — the course is gone for
 * them, but their work, marks and attendance are kept, unlike taking them off).
 */
export const ENROL_STATUSES = ['ACTIVE', 'SUSPENDED', 'COMPLETED', 'DROPPED'] as const;
export type EnrolStatus = (typeof ENROL_STATUSES)[number];
/** Enrolments that still count as being in the course. */
export const IN_COURSE = { status: { not: 'DROPPED' } } as const;
/** A try still being answered (work.ts → Answering): its submission row's status until it's handed in. */
export const ANSWERING = 'IN_PROGRESS';
/** Hand-ins only — not a try still being answered. */
export const HANDED_IN = { status: { not: ANSWERING } } as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
/** What a staff course role can be allowed to do in its own courses. */
export const CAPS = ['outline', 'resources', 'activities', 'grade', 'enrol'] as const;
export type Cap = (typeof CAPS)[number];

export const LMS_SETTINGS = z.object({
  /** Course role → what it may do in its courses (LMS → Settings). */
  courseRoles: z
    .object({
      TEACHER: z.array(z.enum(CAPS)).default(['outline', 'resources', 'activities', 'grade', 'enrol']),
      EDITOR: z.array(z.enum(CAPS)).default(['outline', 'resources', 'activities']),
      ASSISTANT: z.array(z.enum(CAPS)).default(['resources', 'grade']),
    })
    .default({ TEACHER: ['outline', 'resources', 'activities', 'grade', 'enrol'], EDITOR: ['outline', 'resources', 'activities'], ASSISTANT: ['resources', 'grade'] }),
  /** Tell students when a We Do / You Do is published and when their work is marked. */
  notifyStudents: z.boolean().default(true),
  /** The pedagogy catalogue: the I Do / We Do / You Do elements courses pick from (Course form → Pedagogy). */
  pedagogy: pedagogyInput.default(DEFAULT_PEDAGOGY),
  /** The college's curriculum: how a course that follows it runs (Course form → Course hierarchy → Curriculum). */
  curriculum: curriculumInput.default(DEFAULT_CURRICULUM),
});
export type LmsSettings = z.infer<typeof LMS_SETTINGS>;

export async function settingsOf(collegeId: string): Promise<LmsSettings> {
  const row = await prisma.moduleSetting.findUnique({ where: { collegeId_moduleKey: { collegeId, moduleKey: 'lms' } } });
  const parsed = LMS_SETTINGS.safeParse(row?.settings ?? {});
  return parsed.success ? parsed.data : LMS_SETTINGS.parse({});
}

export const capsOf = (settings: LmsSettings, role: string | null | undefined): Cap[] =>
  role && role !== 'STUDENT' && role in settings.courseRoles ? settings.courseRoles[role as StaffRole] : [];

/**
 * The courses a permission reaches, as a Prisma filter. Section / Own reach only the courses they made — what someone may
 * do in a course they're enrolled in comes from their course role alone (LMS → Settings), so a role's Own permissions
 * never stretch a course role (an Assistant stays an Assistant).
 */
export function reachWhere(ctx: Ctx, permKey: string): Prisma.LmsCourseWhereInput | null {
  const scope = ctx.access.perms.get(permKey);
  if (!scope) return null;
  const a = ctx.access.anchors;
  const mine: Prisma.LmsCourseWhereInput = { createdById: ctx.userId };
  switch (scope) {
    case 'COLLEGE':
      return {};
    case 'DEGREE':
      return { OR: [{ degreeId: { in: a.degreeIds } }, { department: { degreeId: { in: a.degreeIds } } }, mine] };
    case 'DEPARTMENT':
      return { OR: [{ departmentId: { in: a.departmentIds } }, mine] };
    default:
      return mine;
  }
}

/**
 * Courses matching any of these. A reach of `{}` (College) means every course — and Prisma drops an empty filter inside
 * OR, so it's answered here: any `{}` makes the whole filter `{}`; nothing given matches nothing.
 */
export function anyCourse(...conds: Array<Prisma.LmsCourseWhereInput | null | undefined | false>): Prisma.LmsCourseWhereInput {
  const list = conds.filter((c): c is Prisma.LmsCourseWhereInput => !!c);
  if (list.some((c) => !Object.keys(c).length)) return {};
  return list.length ? { OR: list } : { id: { in: [] } };
}

type CourseForReach = { degreeId: string | null; departmentId: string | null; createdById: string | null; department: { degreeId: string | null } | null };

/** Whether a permission reaches this course (see reachWhere). */
export function reaches(ctx: Ctx, permKey: string, c: CourseForReach): boolean {
  const scope = ctx.access.perms.get(permKey);
  if (!scope) return false;
  const a = ctx.access.anchors;
  const mine = c.createdById === ctx.userId;
  switch (scope) {
    case 'COLLEGE':
      return true;
    case 'DEGREE':
      return mine || (!!c.degreeId && a.degreeIds.includes(c.degreeId)) || (!!c.department?.degreeId && a.degreeIds.includes(c.department.degreeId));
    case 'DEPARTMENT':
      return mine || (!!c.departmentId && a.departmentIds.includes(c.departmentId));
    default:
      return mine;
  }
}

export const COURSE_HEAD = {
  id: true,
  code: true,
  title: true,
  description: true,
  status: true,
  semester: true,
  startsOn: true,
  endsOn: true,
  levelNames: true,
  layout: true,
  tabs: true,
  level: true,
  imageKey: true,
  imageName: true,
  pedagogy: true,
  followsCurriculum: true,
  syllabus: true,
  resourceTypes: true,
  languages: true,
  takesAttendance: true,
  structureMerges: true,
  subjectId: true,
  subjectName: true,
  degreeId: true,
  departmentId: true,
  degreeName: true,
  departmentName: true,
  batchId: true,
  sectionId: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  subject: { select: { id: true, code: true, name: true } },
  degree: { select: { id: true, shortName: true } },
  department: { select: { id: true, code: true, name: true, degreeId: true } },
  batch: { select: { id: true, label: true } },
  section: { select: { id: true, name: true } },
} satisfies Prisma.LmsCourseSelect;
export type CourseHead = Prisma.LmsCourseGetPayload<{ select: typeof COURSE_HEAD }>;

/** Everything one person may do in one course (the server checks each; the client shows / hides by it). */
export type CourseCan = {
  /** Sees the course (staff: any LMS page reaching it, or enrolled; students: enrolled, once published). */
  view: boolean;
  /** Staff view: drafts, hidden resources, answers. */
  staff: boolean;
  editDetails: boolean;
  outline: boolean;
  deleteCourse: boolean;
  addResources: boolean;
  editResources: boolean;
  deleteResources: boolean;
  addActivities: boolean;
  editActivities: boolean;
  deleteActivities: boolean;
  /** Its Curriculum page — the college's syllabus steps filled in for it. */
  seeCurriculum: boolean;
  /** Its Course structure and Program calendar — modules and topics, and the schedule from their hours. */
  seeStructure: boolean;
  /** Its Course content — the resources and exercises page (a student's lessons). */
  seeResources: boolean;
  seeSubmissions: boolean;
  grade: boolean;
  exportMarks: boolean;
  seePeople: boolean;
  enrol: boolean;
  unenrol: boolean;
  /** Hands in We Do / You Do work (enrolled as an active student). */
  submit: boolean;
  /** Sees everyone's attendance (students see their own). */
  seeAttendance: boolean;
  /** Marks and changes attendance: whoever marks work or enrols people here. */
  markAttendance: boolean;
  /** The course's Reports page — student progress and the attendance report. */
  seeReports: boolean;
  /** Its feedback forms and results. */
  seeFeedback: boolean;
  /** Writes, publishes and closes them. */
  manageFeedback: boolean;
};

export type CourseAccess = { course: CourseHead; role: CourseRole | null; status: EnrolStatus | null; caps: Cap[]; can: CourseCan };

/** Who may do what in a course — or 404 when they can't see it at all. */
export async function courseAccess(ctx: Ctx, courseId: string, settings?: LmsSettings): Promise<CourseAccess> {
  const [course, enrolment, s] = await Promise.all([
    prisma.lmsCourse.findFirst({ where: { id: courseId, collegeId: ctx.collegeId }, select: COURSE_HEAD }),
    prisma.lmsEnrolment.findUnique({ where: { courseId_userId: { courseId, userId: ctx.userId } }, select: { role: true, status: true } }),
    settings ?? settingsOf(ctx.collegeId),
  ]);
  if (!course) throw errors.notFound('Course');
  // A student who dropped the course is no longer in it.
  const enrolled = enrolment && enrolment.status !== 'DROPPED' ? enrolment : null;
  const role = (enrolled?.role ?? null) as CourseRole | null;
  const status = (enrolled?.status ?? null) as EnrolStatus | null;
  const staffHere = !!role && role !== 'STUDENT';
  const caps = capsOf(s, role);
  // A permission reaches a course their data scope covers — and every course they're staff on, whatever its department:
  // teaching a course is reason enough, as long as the permission is theirs at all. Untick it (or take it off the person
  // in LMS → People) and it's gone here too.
  const r = (key: string) => reaches(ctx, `lms.${key}`, course) || (staffHere && ctx.access.perms.has(`lms.${key}`));
  // Inactive staff (status SUSPENDED) still read the course, but hold none of its course rights until made active.
  const cap = (c: Cap) => staffHere && status === 'ACTIVE' && caps.includes(c);
  const staff = staffHere || ['courses.view', 'courses.edit', 'resources.view', 'activities.view', 'grading.view', 'enrol.view'].some(r);
  /**
   * Which of the course's pages open is the role's business alone (Settings → Roles & access): a box left unticked
   * there means that page is gone, in every course, teaching it or not. What the course role adds (LMS → Settings) is
   * what they may *do* on the pages they have — add resources, mark, enrol — inside their own courses.
   */
  const seeSubmissions = r('grading.view');
  const seeAttendance = r('enrol.view') || r('grading.view');
  const can: CourseCan = {
    staff,
    view: staff || (role === 'STUDENT' && course.status !== 'DRAFT'),
    editDetails: r('courses.edit') || cap('outline'),
    outline: r('courses.edit') || cap('outline'),
    deleteCourse: r('courses.delete'),
    addResources: r('resources.create') || cap('resources'),
    editResources: r('resources.edit') || cap('resources'),
    deleteResources: r('resources.delete') || cap('resources'),
    addActivities: r('activities.create') || cap('activities'),
    editActivities: r('activities.edit') || cap('activities'),
    deleteActivities: r('activities.delete') || cap('activities'),
    seeCurriculum: r('curriculum.view'),
    seeStructure: r('structure.view'),
    seeResources: r('resources.view') || r('activities.view'),
    seeSubmissions,
    grade: r('grading.edit') || cap('grade'),
    exportMarks: r('grading.export') || cap('grade'),
    seePeople: r('enrol.view'),
    enrol: r('enrol.create') || cap('enrol'),
    unenrol: r('enrol.delete') || cap('enrol'),
    submit: role === 'STUDENT' && status === 'ACTIVE' && course.status === 'PUBLISHED',
    seeAttendance,
    markAttendance: r('grading.edit') || r('enrol.create') || cap('grade') || cap('enrol'),
    // Reports read the marks and the attendance: it opens only for whoever may read reports and has one of them.
    seeReports: r('reports.view') && (seeSubmissions || seeAttendance),
    seeFeedback: r('feedback.view') || r('feedback.edit'),
    manageFeedback: r('feedback.edit'),
  };
  if (!can.view) throw errors.notFound('Course');
  // An archived course is read-only for everyone: nothing changes in it (it can be brought back by whoever edits details).
  if (course.status === 'ARCHIVED') {
    for (const k of ['outline', 'addResources', 'editResources', 'deleteResources', 'addActivities', 'editActivities', 'deleteActivities', 'grade', 'enrol', 'unenrol', 'markAttendance', 'manageFeedback'] as const) can[k] = false;
  }
  return { course, role, status, caps, can };
}

/** courseAccess, then 403 unless they may do this. */
export async function needCourse(ctx: Ctx, courseId: string, what: keyof CourseCan, message = 'You can’t do this in this course') {
  const a = await courseAccess(ctx, courseId);
  if (!a.can[what]) throw errors.forbidden(message);
  return a;
}

/** "B.E · CSE · 2023–2027 · Sem 4" */
export function courseGroup(c: Pick<CourseHead, 'degree' | 'department' | 'degreeName' | 'departmentName' | 'batch' | 'semester' | 'section'>): string {
  return [c.degree?.shortName ?? c.degreeName, c.department?.code ?? c.departmentName, c.batch?.label, c.semester ? `Sem ${c.semester}` : null, c.section ? `Section ${c.section.name}` : null].filter(Boolean).join(' · ');
}

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);
export { optText };

/** Files the LMS takes (resources and answers): up to 10 MB — the storage bucket's own limit. */
export const MAX_FILE = 10 * 1024 * 1024;
export type UploadedFile = { buffer: Buffer; mimetype: string; originalname: string; size: number };
