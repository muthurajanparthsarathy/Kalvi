/**
 * LMS courses and their outline.
 *
 * A course is made by whoever has LMS → Courses → Create (an admin, an HOD for their department …). Its subject is typed
 * (a subject of the structure picked from the suggestions also links it and fills its department and semester), and it
 * may be tied to a degree / department / batch / semester, and given the dates it runs. Its code is made from its name (DME101 for
 * Design of Machine Elements) unless typed, and is unique in the college. Draft → Published (students see it) → Archived.
 *
 * The outline is a tree of one to four levels — the course picks how many and names them (Module → Submodule → Topic →
 * Subtopic, Unit → Topic, just Unit …) — added, renamed, moved and removed at any level by whoever edits the course
 * (LMS → Courses → Edit in their reach, or a course role allowed "outline" in LMS → Settings). It can start from the
 * subject's syllabus (Regulations → its units), or be copied from another course's. Fewer levels than the outline already
 * uses are refused. Its setup — level, picture, pedagogy elements, I Do resource types, test languages — and each outline
 * item's planning (difficulty, skills, planned hours per element) are in setup.ts.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { storage, tenantKey } from '../../services/storage.js';
import { actor, anyCourse, bad, capsOf, COURSE_HEAD, courseAccess, courseGroup, HANDED_IN, IN_COURSE, LIVE_ACTIVITY, needCourse, optText, reaches, reachWhere, settingsOf, type CourseHead, type Ctx, type UploadedFile } from './common.js';
import { studentFeedback } from './feedback.js';
import { removeUnused, removeUnusedPreviews } from './files.js';
import { COURSE_LEVELS, curriculumData, type Curriculum, syllabusDone, syllabusInput, syllabusOf, hoursInput, hoursOf, languagesInput, NODE_DIFFICULTY, pedagogyInput, pedagogyOf, resourceTypesInput, resourceTypesOf, STAGES, type Hours } from './setup.js';

export const MAX_LEVEL = 4;
/** How many levels this course's outline has: one per level name (1–4). */
export const depthOf = (c: { levelNames: string[] }) => Math.min(MAX_LEVEL, Math.max(1, c.levelNames.length));
const lastLevel = (c: { levelNames: string[] }) => `${c.levelNames[depthOf(c) - 1] ?? 'Item'}s are the last level of this course’s outline`;

// ───────────── Pickers ─────────────

/** The structure to tie a course (or a bulk enrolment) to: degrees, departments, batches, sections, subjects. */
export async function options(ctx: Ctx) {
  const collegeId = ctx.collegeId;
  // Every batch (upcoming and graduated too — LMS → Courses lists them under their departments; pickers keep to active
  // ones), and which departments run which.
  // Dynamic fields → Degrees & departments too: every degree the college names, with its departments (some may not be
  // in Academic Structure yet — LMS → Courses lists them, saying so).
  const [degrees, departments, batches, departmentBatches, sections, subjects, named] = await Promise.all([
    prisma.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true, name: true, durationYears: true, regulation: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.department.findMany({ where: { collegeId, degreeId: { not: null } }, select: { id: true, code: true, name: true, degreeId: true, hod: { select: { name: true } } }, orderBy: { sortOrder: 'asc' } }),
    prisma.batch.findMany({ where: { collegeId }, select: { id: true, label: true, degreeId: true, admissionYear: true, endYear: true, status: true }, orderBy: { admissionYear: 'desc' } }),
    prisma.departmentBatch.findMany({ where: { collegeId }, select: { departmentId: true, batchId: true } }),
    prisma.section.findMany({ where: { collegeId }, select: { id: true, name: true, departmentId: true, batchId: true, semester: true }, orderBy: [{ semester: 'asc' }, { name: 'asc' }] }),
    prisma.course.findMany({ where: { collegeId }, select: { id: true, code: true, name: true, departmentId: true, semesterNumber: true }, orderBy: [{ semesterNumber: 'asc' }, { code: 'asc' }] }),
    prisma.fieldOption.findMany({ where: { collegeId, kind: { in: ['degree_name', 'department_name'] }, archivedAt: null }, select: { id: true, kind: true, label: true, categories: true, semesters: true }, orderBy: { label: 'asc' } }),
  ]);
  const fieldDegrees = named
    .filter((d) => d.kind === 'degree_name')
    .map((d) => ({ id: d.id, name: d.label, semesters: d.semesters, departments: named.filter((x) => x.kind === 'department_name' && x.categories.includes(d.id)).map((x) => x.label) }));
  // The pedagogy catalogue courses pick their elements from (LMS → Settings).
  const settings = await settingsOf(collegeId);
  return { degrees, departments, batches, departmentBatches, sections, subjects, fieldDegrees, pedagogy: settings.pedagogy, curriculum: settings.curriculum };
}

// ───────────── Lists ─────────────

const COUNTS = { _count: { select: { nodes: true, resources: true, activities: true } } } as const;

async function headcounts(courseIds: string[]) {
  const rows = courseIds.length ? await prisma.lmsEnrolment.groupBy({ by: ['courseId', 'role'], where: { courseId: { in: courseIds }, ...IN_COURSE }, _count: { _all: true } }) : [];
  const out = new Map<string, { students: number; staff: number }>();
  for (const r of rows) {
    const c = out.get(r.courseId) ?? { students: 0, staff: 0 };
    if (r.role === 'STUDENT') c.students += r._count._all;
    else c.staff += r._count._all;
    out.set(r.courseId, c);
  }
  return out;
}

/** The list's row: the course's own columns only (its names, counts and people are fetched beside it). */
const LIST_ROW = {
  id: true,
  code: true,
  title: true,
  status: true,
  semester: true,
  level: true,
  layout: true,
  tabs: true,
  imageKey: true,
  followsCurriculum: true,
  syllabus: true,
  languages: true,
  takesAttendance: true,
  startsOn: true,
  endsOn: true,
  updatedAt: true,
  subjectId: true,
  subjectName: true,
  degreeId: true,
  departmentId: true,
  degreeName: true,
  departmentName: true,
  batchId: true,
  sectionId: true,
  createdById: true,
} satisfies Prisma.LmsCourseSelect;

const SCHEMA = new URL(process.env.DATABASE_URL ?? 'postgres://x').searchParams.get('schema') ?? 'public';
const T = (name: string) => Prisma.raw(`"${SCHEMA}"."${name}"`);

/** Each course's students (still in it): their ids, and how many aren't in the course's batch. One query. */
async function learnersOf(courseIds: string[]) {
  const out = new Map<string, { ids: string[]; outside: number }>();
  if (!courseIds.length) return out;
  const rows = await prisma.$queryRaw<Array<{ courseId: string; ids: string[]; outside: number }>>`
    SELECT e.course_id AS "courseId", array_agg(e.user_id) AS ids,
           (count(*) FILTER (WHERE c.batch_id IS NOT NULL AND u.batch_id IS DISTINCT FROM c.batch_id))::int AS outside
    FROM ${T('lms_enrolments')} e
    JOIN ${T('users')} u ON u.id = e.user_id
    JOIN ${T('lms_courses')} c ON c.id = e.course_id
    WHERE e.course_id = ANY(${courseIds}) AND e.role = 'STUDENT' AND e.status <> 'DROPPED'
    GROUP BY e.course_id`;
  for (const r of rows) out.set(r.courseId, { ids: r.ids, outside: r.outside });
  return out;
}

async function teachersOf(courseIds: string[]) {
  const rows = courseIds.length
    ? await prisma.lmsEnrolment.findMany({ where: { courseId: { in: courseIds }, role: 'TEACHER' }, select: { courseId: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } })
    : [];
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.courseId, [...(out.get(r.courseId) ?? []), r.user.name]);
  return out;
}

/** What a course card reads (the list loads only this — no outline JSON, pedagogy or structure merges). */
type CardRow = Pick<CourseHead, 'id' | 'code' | 'title' | 'status' | 'subject' | 'subjectName' | 'department' | 'degree' | 'degreeName' | 'departmentName' | 'section' | 'semester' | 'level' | 'layout' | 'followsCurriculum' | 'syllabus' | 'tabs' | 'imageKey' | 'languages' | 'takesAttendance' | 'startsOn' | 'endsOn' | 'updatedAt'> & {
  batch: { id: string; label: string; status?: string; admissionYear?: number } | null;
  _count: { nodes: number; resources: number; activities: number };
};

function card(c: CardRow, heads: Map<string, { students: number; staff: number }>, teachers: Map<string, string[]>, curriculum?: Curriculum) {
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    status: c.status,
    group: courseGroup(c),
    subject: c.subject,
    subjectName: c.subjectName,
    department: c.department ? { id: c.department.id, code: c.department.code, name: c.department.name } : null,
    degree: c.degree,
    /** Dynamic fields' degree / department, when Academic Structure doesn't have them. */
    degreeName: c.degreeName,
    departmentName: c.departmentName,
    batch: c.batch,
    section: c.section,
    semester: c.semester,
    level: c.level,
    layout: c.layout,
    /** It follows the college's curriculum, so it has a Curriculum page and its shape comes from LMS → Settings. */
    followsCurriculum: c.followsCurriculum,
    /** Its syllabus is filled in (or it follows no curriculum) — the course hub opens the rest of it once it is. */
    syllabusDone: curriculum ? syllabusDone(c, curriculum) : true,
    /** A Learning tabs course's tabs, in order (none: I Do / We Do / You Do). */
    tabs: c.tabs,
    /** Its picture (through /lms/courses/:id/image — the key keeps a changed picture from showing the old one). */
    image: c.imageKey ? `/api/lms/courses/${c.id}/image?v=${encodeURIComponent(c.imageKey.slice(-12))}` : null,
    /** Test configuration: the languages its programs are written in (My courses shows a language's logo). */
    languages: c.languages,
    /** It takes daily attendance: its Attendance page (marking) and the Attendance report. */
    takesAttendance: c.takesAttendance,
    startsOn: c.startsOn?.toISOString().slice(0, 10) ?? null,
    endsOn: c.endsOn?.toISOString().slice(0, 10) ?? null,
    teachers: teachers.get(c.id) ?? [],
    students: heads.get(c.id)?.students ?? 0,
    staff: heads.get(c.id)?.staff ?? 0,
    outline: c._count.nodes,
    resources: c._count.resources,
    activities: c._count.activities,
    updatedAt: c.updatedAt.toISOString(),
  };
}

export const listQuery = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED', 'LIVE', 'ALL']).default('LIVE'),
  departmentId: z.string().min(1).optional(),
  q: z.string().trim().max(80).optional(),
});

/**
 * LMS → Courses: every course their Courses → View reaches, and the ones they're staff on — each with whether they may
 * enrol people in it (its Enrol button; as courseAccess: Enrolment → Create in reach, or a course role allowed "enrol").
 */
export async function listCourses(ctx: Ctx, q: z.infer<typeof listQuery>) {
  const reach = reachWhere(ctx, 'lms.courses.view');
  const staffOn: Prisma.LmsCourseWhereInput = { enrolments: { some: { userId: ctx.userId, role: { not: 'STUDENT' } } } };
  const where: Prisma.LmsCourseWhereInput = {
    collegeId: ctx.collegeId,
    AND: [
      anyCourse(reach, staffOn),
      q.status === 'LIVE' ? { status: { not: 'ARCHIVED' } } : q.status === 'ALL' ? {} : { status: q.status },
      q.departmentId ? { departmentId: q.departmentId } : {},
      q.q ? { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] } : {},
    ],
  };
  // Fast: the course rows alone first, then everything they point to at once — names (subject, degree, department,
  // batch, section), counts, teachers, students — instead of Prisma's one-after-another relation queries (2–5 s → <1 s).
  const base = await prisma.lmsCourse.findMany({ where, select: LIST_ROW, orderBy: [{ updatedAt: 'desc' }], take: 500 });
  const ids = base.map((r) => r.id);
  const idsOf = (k: 'subjectId' | 'degreeId' | 'departmentId' | 'batchId' | 'sectionId') => [...new Set(base.map((r) => r[k]).filter((x): x is string => !!x))];
  const count = async (model: 'lmsOutlineNode' | 'lmsResource' | 'lmsActivity') =>
    new Map(
      ids.length
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ((await (prisma[model] as any).groupBy({ by: ['courseId'], where: { courseId: { in: ids } }, _count: { _all: true } })) as Array<{ courseId: string; _count: { _all: number } }>).map((g) => [g.courseId, g._count._all])
        : [],
    );
  const [subjects, degrees, departments, batches, sections, nodes, resources, activities, heads, teachers, learners, mine, settings] = await Promise.all([
    prisma.course.findMany({ where: { id: { in: idsOf('subjectId') } }, select: { id: true, code: true, name: true } }),
    prisma.degree.findMany({ where: { id: { in: idsOf('degreeId') } }, select: { id: true, shortName: true } }),
    prisma.department.findMany({ where: { id: { in: idsOf('departmentId') } }, select: { id: true, code: true, name: true, degreeId: true } }),
    prisma.batch.findMany({ where: { id: { in: idsOf('batchId') } }, select: { id: true, label: true, status: true, admissionYear: true } }),
    prisma.section.findMany({ where: { id: { in: idsOf('sectionId') } }, select: { id: true, name: true } }),
    count('lmsOutlineNode'),
    count('lmsResource'),
    count('lmsActivity'),
    headcounts(ids),
    teachersOf(ids),
    learnersOf(ids),
    ids.length ? prisma.lmsEnrolment.findMany({ where: { userId: ctx.userId, courseId: { in: ids }, ...IN_COURSE }, select: { courseId: true, role: true } }) : [],
    settingsOf(ctx.collegeId),
  ]);
  const by = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const [S, D, Dp, B, Sc] = [by(subjects), by(degrees), by(departments), by(batches), by(sections)];
  const rows = base.map((r) => ({
    ...r,
    subject: r.subjectId ? (S.get(r.subjectId) ?? null) : null,
    degree: r.degreeId ? (D.get(r.degreeId) ?? null) : null,
    department: r.departmentId ? (Dp.get(r.departmentId) ?? null) : null,
    batch: r.batchId ? (B.get(r.batchId) ?? null) : null,
    section: r.sectionId ? (Sc.get(r.sectionId) ?? null) : null,
    _count: { nodes: nodes.get(r.id) ?? 0, resources: resources.get(r.id) ?? 0, activities: activities.get(r.id) ?? 0 },
  }));
  const roleIn = new Map(mine.map((m) => [m.courseId, m.role]));
  // What these checks read of a course (its status, id, and what permissions reach by).
  type Row = (typeof rows)[number];
  const canEnrol = (r: Row) => r.status !== 'ARCHIVED' && (reaches(ctx, 'lms.enrol.create', r) || capsOf(settings, roleIn.get(r.id)).includes('enrol'));
  // Its row's ⋮: Edit and Delete, as the course page allows them.
  const staffRole = (r: Row) => { const role = roleIn.get(r.id); return role && role !== 'STUDENT' ? role : undefined; };
  const canEdit = (r: Row) => reaches(ctx, 'lms.courses.edit', r) || capsOf(settings, staffRole(r)).includes('outline');
  const canDelete = (r: Row) => reaches(ctx, 'lms.courses.delete', r);
  return {
    items: rows.map((r) => ({
      ...card(r, heads, teachers, settings.curriculum),
      /** Its students (ids), so LMS → Courses counts each person once across the courses shown. */
      studentIds: learners.get(r.id)?.ids ?? [],
      /** Of them, how many aren't in the course's batch (a course for one batch, with students from another). */
      outsideBatch: learners.get(r.id)?.outside ?? 0,
      canEnrol: canEnrol(r),
      canEdit: canEdit(r),
      canDelete: canDelete(r),
    })),
  };
}

/** My courses: the ones they're enrolled in — teaching (any staff role) or learning (published ones), with progress. */
export async function myCourses(ctx: Ctx) {
  const mine = await prisma.lmsEnrolment.findMany({
    where: { collegeId: ctx.collegeId, userId: ctx.userId, ...IN_COURSE, course: { status: { not: 'ARCHIVED' } } },
    select: { role: true, course: { select: { ...COURSE_HEAD, ...COUNTS } } },
    orderBy: { createdAt: 'desc' },
  });
  const rows = mine.filter((m) => m.role !== 'STUDENT' || m.course.status === 'PUBLISHED');
  const ids = rows.map((r) => r.course.id);
  const [heads, teachers] = await Promise.all([headcounts(ids), teachersOf(ids)]);
  // Learners: published activities, how many they've handed in, and what's due next.
  const learning = rows.filter((r) => r.role === 'STUDENT').map((r) => r.course.id);
  const acts = learning.length
    ? await prisma.lmsActivity.findMany({
        where: { courseId: { in: learning }, status: LIVE_ACTIVITY },
        select: { id: true, courseId: true, title: true, phase: true, dueAt: true, submissions: { where: { userId: ctx.userId, ...HANDED_IN }, select: { id: true }, take: 1 } },
      })
    : [];
  // Teachers: work waiting to be marked.
  const teaching = rows.filter((r) => r.role !== 'STUDENT').map((r) => r.course.id);
  const toMark = teaching.length
    ? await prisma.lmsSubmission.groupBy({ by: ['activityId'], where: { status: 'SUBMITTED', activity: { courseId: { in: teaching } } }, _count: { _all: true } })
    : [];
  const actCourse = teaching.length ? new Map((await prisma.lmsActivity.findMany({ where: { id: { in: toMark.map((t) => t.activityId) } }, select: { id: true, courseId: true } })).map((a) => [a.id, a.courseId])) : new Map<string, string>();
  const now = Date.now();
  // Learners: the feedback their teachers have published in each course (the card's Feedback button).
  const feedback = await studentFeedback(ctx.userId, learning);
  return {
    items: rows.map((r) => {
      const mineActs = acts.filter((a) => a.courseId === r.course.id);
      const open = mineActs.filter((a) => !a.submissions.length).sort((a, b) => (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity));
      const next = open.find((a) => !a.dueAt || a.dueAt.getTime() >= now) ?? null;
      return {
        ...card(r.course, heads, teachers),
        role: r.role,
        progress: r.role === 'STUDENT' ? { done: mineActs.length - open.length, total: mineActs.length } : null,
        next: next ? { id: next.id, title: next.title, phase: next.phase, dueAt: next.dueAt?.toISOString() ?? null } : null,
        toMark: r.role === 'STUDENT' ? 0 : toMark.filter((t) => actCourse.get(t.activityId) === r.course.id).reduce((n, t) => n + t._count._all, 0),
        /** Feedback open to them here, if any — null for staff, who see it inside the course. */
        feedback: r.role === 'STUDENT' ? (feedback.get(r.course.id) ?? { open: 0, toAnswer: 0 }) : null,
      };
    }),
  };
}

// ───────────── One course ─────────────

/** A course with its outline, what this person may do in it, and its counts. */
export async function getCourse(ctx: Ctx, id: string) {
  const a = await courseAccess(ctx, id);
  const [nodes, heads, teachers, counts, calendar] = await Promise.all([
    prisma.lmsOutlineNode.findMany({ where: { courseId: id }, select: { id: true, parentId: true, level: true, title: true, summary: true, difficulty: true, skills: true, hours: true, sortOrder: true }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    headcounts([id]),
    teachersOf([id]),
    prisma.lmsCourse.findUniqueOrThrow({ where: { id }, select: COUNTS }),
    prisma.lmsCalendar.findUnique({ where: { courseId: id }, select: { published: true } }),
  ]);
  return {
    course: {
      ...card({ ...a.course, ...counts }, heads, teachers),
      description: a.course.description,
      levelNames: a.course.levelNames,
      subjectId: a.course.subjectId,
      degreeId: a.course.degreeId,
      departmentId: a.course.departmentId,
      batchId: a.course.batchId,
      sectionId: a.course.sectionId,
      createdAt: a.course.createdAt.toISOString(),
      imageName: a.course.imageName,
      pedagogy: pedagogyOf(a.course.pedagogy),
      followsCurriculum: a.course.followsCurriculum,
      syllabus: syllabusOf(a.course.syllabus),
      syllabusDone: syllabusDone(a.course, (await settingsOf(ctx.collegeId)).curriculum),
      resourceTypes: resourceTypesOf(a.course.resourceTypes),
      languages: a.course.languages,
      takesAttendance: a.course.takesAttendance,
      merges: mergesOf(a.course.structureMerges),
      calendar: calendar ? (calendar.published ? ('PUBLISHED' as const) : ('DRAFT' as const)) : null,
    },
    outline: nodes.map((n) => ({ ...n, hours: hoursOf(n.hours) })),
    role: a.role,
    /** Their standing as a student here (Active / Suspended / Completed), null for staff. */
    status: a.status,
    caps: a.caps,
    can: a.can,
  };
}

// ───────────── Create / edit ─────────────

const SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'in', 'to', 'a', 'an', 'with', 'on', 'at', 'by']);
/** A code's letters from the course name: the words' initials (Design of Machine Elements → DME), or one word's first three. */
export function codeBase(title: string) {
  const words = title.replace(/[^A-Za-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !SMALL_WORDS.has(w.toLowerCase()));
  const use = main.length ? main : words;
  const base = (use.length === 1 ? use[0]!.slice(0, 3) : use.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').slice(0, 5)).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return base || 'CRS';
}

/** The first free code for a course name in this college: DME101, then DME102 … */
export async function suggestCode(collegeId: string, title: string, exceptId?: string | null) {
  const base = codeBase(title);
  const taken = new Set(
    (await prisma.lmsCourse.findMany({ where: { collegeId, code: { startsWith: base, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { code: true } })).map((c) => c.code.toUpperCase()),
  );
  for (let n = 101; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}
export const codeQuery = z.object({ title: z.string().trim().min(1).max(140), except: z.string().min(1).optional() });

/** A code another course of the college has: refused, with a free one to use. */
async function checkCode(ctx: Ctx, code: string, title: string, exceptId?: string) {
  const other = await prisma.lmsCourse.findFirst({ where: { collegeId: ctx.collegeId, code: { equals: code, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { title: true } });
  if (other) throw bad('code', `${code} is taken (${other.title}) — try ${await suggestCode(ctx.collegeId, title, exceptId)}`);
}
/** Two saves racing for one code: the database's unique index answers the second. */
const takenRace = (e: unknown) => (e as { code?: string })?.code === 'P2002';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
  .nullish()
  .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null));

export const courseInput = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Give it a short code')
    .max(30)
    .regex(/^[A-Za-z0-9][A-Za-z0-9 _./-]*$/, 'Letters, numbers, - / . _ only'),
  title: z.string().trim().min(2, 'Give the course a name').max(140),
  description: optText(2000),
  subjectId: z.string().min(1).nullish(),
  /** The subject as typed. */
  subjectName: optText(160),
  degreeId: z.string().min(1).nullish(),
  departmentId: z.string().min(1).nullish(),
  /** Dynamic fields → Degrees & departments, for a degree / department Academic Structure doesn't have. */
  degreeName: optText(120),
  departmentName: optText(120),
  batchId: z.string().min(1).nullish(),
  /** One section of the batch (none: all of them). */
  sectionId: z.string().min(1).nullish(),
  semester: z.coerce.number().int().min(1).max(12).nullish(),
  /** When it runs: "2026-07-01" (optional). */
  startsOn: day,
  endsOn: day,
  level: z.enum(COURSE_LEVELS).nullish(),
  /** How it runs: the structure grid, a plain tree, or Learning tabs. */
  layout: z.enum(['GRID', 'TREE', 'TABS']).optional(),
  /** Learning tabs: the tabs each item opens on, in order. */
  tabs: z.array(z.string().trim().min(1, 'Name every tab').max(30, 'Up to 30 letters').refine((t) => t.toLowerCase() !== 'overview', 'Overview is the whole course’s — name the tab something else')).max(20, 'Up to 20 tabs').optional(),
  /** I Do / We Do / You Do elements it uses (from LMS → Settings → Pedagogy, or typed). */
  pedagogy: pedagogyInput.nullish(),
  /** Follow the college's curriculum rather than setting this course's own shape. */
  followsCurriculum: z.boolean().optional(),
  /** Its syllabus, as the curriculum's steps ask for it. */
  syllabus: syllabusInput.nullish(),
  /** I Do resource types and their largest file. */
  resourceTypes: resourceTypesInput.nullish(),
  /** Test configuration: languages its programs may use (none = any). */
  languages: languagesInput.optional(),
  /** One name a level, top first — how many levels the outline has (1–4). */
  levelNames: z.array(z.string().trim().min(1, 'Name every hierarchy level').max(30)).min(1, 'Keep at least one level').max(MAX_LEVEL, `Up to ${MAX_LEVEL} levels`).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  /** Enrol the person making it as the course's teacher. */
  teachIt: z.boolean().optional(),
  /** It takes daily attendance (its Attendance page and report). */
  takesAttendance: z.boolean().optional(),
}).superRefine((v, c) => {
  if (v.startsOn && v.endsOn && v.endsOn < v.startsOn) c.addIssue({ code: 'custom', path: ['endsOn'], message: 'Ends on or after the day it starts' });
  if (v.layout === 'TABS' && v.tabs && !v.tabs.length) c.addIssue({ code: 'custom', path: ['tabs'], message: 'Pick at least one tab' });
  if (v.tabs && new Set(v.tabs.map((t) => t.toLowerCase())).size < v.tabs.length) c.addIssue({ code: 'custom', path: ['tabs'], message: 'Each tab once' });
});

/** The course setup as stored (`undefined` leaves a field as it is). */
function setupData(v: z.infer<typeof courseInput>, curriculum?: Curriculum) {
  const json = (x: unknown) => (x === undefined ? undefined : x === null ? Prisma.DbNull : (x as Prisma.InputJsonValue));
  const own = { level: v.level === undefined ? undefined : v.level, layout: v.layout, tabs: v.tabs, pedagogy: json(v.pedagogy), resourceTypes: json(v.resourceTypes), languages: v.languages, syllabus: json(v.syllabus), takesAttendance: v.takesAttendance };
  // Following the college's curriculum: its layout, levels and elements are written here and kept in step with it.
  return v.followsCurriculum && curriculum ? { ...own, ...curriculumData(curriculum), followsCurriculum: true } : { ...own, ...(v.followsCurriculum === false ? { followsCurriculum: false } : {}) };
}

/** The college's curriculum, when the course being written follows it. */
const curriculumFor = async (ctx: Ctx, v: z.infer<typeof courseInput>) => (v.followsCurriculum ? (await settingsOf(ctx.collegeId)).curriculum : undefined);

/** Fills and checks the course's links: a subject gives its department and semester; a department its degree. */
async function placement(ctx: Ctx, v: z.infer<typeof courseInput>) {
  const collegeId = ctx.collegeId;
  let { degreeId = null, departmentId = null, batchId = null, semester = null } = v;
  const subjectId = v.subjectId ?? null;
  let subjectName = v.subjectName ?? null;
  if (subjectId) {
    const s = await prisma.course.findFirst({ where: { id: subjectId, collegeId }, select: { code: true, name: true, departmentId: true, semesterNumber: true } });
    if (!s) throw bad('subjectId', 'Pick a subject from the suggestions, or just type it');
    departmentId ??= s.departmentId;
    semester ??= s.semesterNumber;
    subjectName ??= `${s.code} — ${s.name}`;
  }
  if (departmentId) {
    const d = await prisma.department.findFirst({ where: { id: departmentId, collegeId }, select: { degreeId: true } });
    if (!d) throw bad('departmentId', 'Pick a department from the list');
    if (degreeId && d.degreeId && d.degreeId !== degreeId) throw bad('departmentId', 'That department isn’t in the degree picked');
    degreeId ??= d.degreeId;
  }
  if (batchId) {
    const b = await prisma.batch.findFirst({ where: { id: batchId, collegeId }, select: { degreeId: true } });
    if (!b) throw bad('batchId', 'Pick a batch from the list');
    if (degreeId && b.degreeId !== degreeId) throw bad('batchId', 'That batch isn’t of the degree picked');
    degreeId ??= b.degreeId;
  }
  if (degreeId && !(await prisma.degree.count({ where: { id: degreeId, collegeId } }))) throw bad('degreeId', 'Pick a degree from the list');
  // One section of the batch: it has to be this department's and batch's.
  const sectionId = v.sectionId ?? null;
  if (sectionId) {
    const s = await prisma.section.findFirst({ where: { id: sectionId, collegeId }, select: { departmentId: true, batchId: true, semester: true } });
    if (!s) throw bad('sectionId', 'Pick a section from the list');
    if (s.departmentId !== departmentId || s.batchId !== batchId) throw bad('sectionId', 'That section isn’t in the department and batch picked');
    semester ??= s.semester;
    // Its own section, or one it's carrying on from an earlier semester.
    const from = (await prisma.section.aggregate({ where: { departmentId: s.departmentId, batchId: s.batchId, semester: { lte: semester } }, _max: { semester: true } }))._max.semester;
    if (s.semester !== from) throw bad('sectionId', 'That section isn’t in the semester picked');
  }
  // A degree / department only Dynamic fields names (Academic Structure doesn't have it): kept by name. An Academic
  // Structure one wins — its link says it all.
  let degreeName = degreeId ? null : (v.degreeName ?? null);
  let departmentName = departmentId ? null : (v.departmentName ?? null);
  if (degreeName || departmentName) {
    const named = await prisma.fieldOption.findMany({ where: { collegeId, kind: { in: ['degree_name', 'department_name'] }, archivedAt: null }, select: { id: true, kind: true, label: true, categories: true } });
    const find = (kind: string, label: string) => named.find((x) => x.kind === kind && x.label.trim().toLowerCase() === label.trim().toLowerCase());
    const deg = degreeName ? find('degree_name', degreeName) : undefined;
    if (degreeName && !deg) throw bad('degreeId', 'Pick a degree from the list');
    const dep = departmentName ? find('department_name', departmentName) : undefined;
    if (departmentName && !dep) throw bad('departmentId', 'Pick a department from the list');
    if (deg && dep && !dep.categories.includes(deg.id)) throw bad('departmentId', 'That department isn’t in the degree picked');
    degreeName = deg?.label ?? null;
    departmentName = dep?.label ?? null;
    if (departmentName && batchId) throw bad('batchId', 'Batches come from Academic Structure — this department isn’t there yet');
  }
  return { subjectId, subjectName, degreeId, departmentId, degreeName, departmentName, batchId, sectionId, semester };
}

/** A Degree / Department-scoped permission only places courses inside its reach. */
function checkReach(ctx: Ctx, permKey: string, p: { degreeId: string | null; departmentId: string | null }) {
  const scope = ctx.access.perms.get(permKey);
  const a = ctx.access.anchors;
  if (scope === 'DEPARTMENT' && (!p.departmentId || !a.departmentIds.includes(p.departmentId))) throw bad('departmentId', 'Pick one of your departments');
  if (scope === 'DEGREE' && (!p.degreeId || !a.degreeIds.includes(p.degreeId))) throw bad('degreeId', 'Pick one of your degrees');
}

export async function createCourse(ctx: Ctx, v: z.infer<typeof courseInput>) {
  if (!ctx.access.perms.has('lms.courses.create')) throw errors.forbidden('You can’t make courses');
  const p = await placement(ctx, v);
  const curriculum = await curriculumFor(ctx, v);
  checkReach(ctx, 'lms.courses.create', p);
  await checkCode(ctx, v.code.toUpperCase(), v.title);
  const c = await prisma.$transaction(async (tx) => {
    const c = await tx.lmsCourse.create({
      data: {
        collegeId: ctx.collegeId,
        code: v.code.toUpperCase(),
        title: v.title,
        description: v.description,
        ...p,
        startsOn: v.startsOn,
        endsOn: v.endsOn,
        ...setupData(v, curriculum),
        ...(v.followsCurriculum ? {} : v.levelNames ? { levelNames: v.levelNames } : {}),
        status: v.status ?? 'DRAFT',
        createdById: ctx.userId,
      },
    });
    if (v.teachIt) await tx.lmsEnrolment.create({ data: { collegeId: ctx.collegeId, courseId: c.id, userId: ctx.userId, role: 'TEACHER', addedById: ctx.userId } });
    return c;
  }).catch(async (e) => {
    if (takenRace(e)) throw bad('code', `${v.code.toUpperCase()} was just taken — try ${await suggestCode(ctx.collegeId, v.title)}`);
    throw e;
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_course', entityId: c.id, summary: `made the course ${c.code} · ${c.title}` });
  return { id: c.id };
}

export async function updateCourse(ctx: Ctx, id: string, v: z.infer<typeof courseInput>) {
  // An archived course keeps Edit details, so it can be brought back.
  const a = await needCourse(ctx, id, 'editDetails', 'You can’t change this course');
  const p = await placement(ctx, v);
  // Their reach comes from Courses → Edit (not a course role): keep the course inside it.
  if (a.role === null || a.role === 'STUDENT') checkReach(ctx, 'lms.courses.edit', p);
  const before = a.course;
  if (v.code.toUpperCase() !== before.code.toUpperCase()) await checkCode(ctx, v.code.toUpperCase(), v.title, id);
  if (v.levelNames && v.levelNames.length < before.levelNames.length) {
    const deepest = await prisma.lmsOutlineNode.findFirst({ where: { courseId: id }, orderBy: { level: 'desc' }, select: { level: true } });
    if (deepest && deepest.level > v.levelNames.length)
      throw bad('levelNames', `The outline already goes ${deepest.level} levels deep — move or remove its ${before.levelNames[deepest.level - 1] ?? 'deepest'} items first`);
  }
  await prisma.lmsCourse
    .update({
      where: { id },
      data: { code: v.code.toUpperCase(), title: v.title, description: v.description, ...p, startsOn: v.startsOn, endsOn: v.endsOn, ...setupData(v, await curriculumFor(ctx, v)), ...(v.followsCurriculum ? {} : v.levelNames ? { levelNames: v.levelNames } : {}), ...(v.status ? { status: v.status } : {}) },
    })
    .catch(async (e) => {
      if (takenRace(e)) throw bad('code', `${v.code.toUpperCase()} was just taken — try ${await suggestCode(ctx.collegeId, v.title, id)}`);
      throw e;
    });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: id, summary: `changed the course ${before.code}${v.status && v.status !== before.status ? ` — now ${v.status.toLowerCase()}` : ''}` });
  // Published from its form (Status → Published): its people are told, as with Publish.
  if (v.status === 'PUBLISHED' && before.status !== 'PUBLISHED') await tellPublished(ctx, { id, code: v.code.toUpperCase(), title: v.title });
  return { ok: true };
}

/**
 * A course just published (from a draft, or back from the archive): its people are told — in their inbox and as a pop-up.
 * Students (when LMS → Settings sends student notices) that it's open; its teachers and other staff that students see it
 * now. Whoever published it isn't told.
 */
async function tellPublished(ctx: Ctx, course: { id: string; code: string; title: string }) {
  const [people, settings] = await Promise.all([prisma.lmsEnrolment.findMany({ where: { courseId: course.id, status: 'ACTIVE' }, select: { userId: true, role: true } }), settingsOf(ctx.collegeId)]);
  const others = people.filter((p) => p.userId !== ctx.userId);
  const students = settings.notifyStudents ? others.filter((p) => p.role === 'STUDENT').map((p) => p.userId) : [];
  const staff = others.filter((p) => p.role !== 'STUDENT').map((p) => p.userId);
  const name = `${course.code} · ${course.title}`;
  await Promise.all([
    notify({ collegeId: ctx.collegeId, moduleKey: 'lms', eventKey: 'lms.coursePublished', userIds: students, title: `New course: ${name}`, body: 'It’s open now — find it in My courses: its outline, resources and work.', href: `/lms/courses/${course.id}` }),
    notify({ collegeId: ctx.collegeId, moduleKey: 'lms', eventKey: 'lms.coursePublished', userIds: staff, title: `Published: ${name}`, body: `${ctx.user.name} published it — its students can see it now.`, href: `/lms/courses/${course.id}` }),
  ]).catch(() => null);
}

export async function setStatus(ctx: Ctx, id: string, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') {
  const a = await needCourse(ctx, id, 'editDetails', 'You can’t change this course');
  await prisma.lmsCourse.update({ where: { id }, data: { status } });
  if (status === 'PUBLISHED' && a.course.status !== 'PUBLISHED') await tellPublished(ctx, a.course);
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: id, summary: `${status === 'PUBLISHED' ? 'published' : status === 'ARCHIVED' ? 'archived' : 'moved back to draft'} the course ${a.course.code}` });
  return { ok: true, status };
}

export async function deleteCourse(ctx: Ctx, id: string) {
  const a = await needCourse(ctx, id, 'deleteCourse', 'You can’t remove this course');
  // Its stored files — but a file another course still uses (a duplicate's, or the course it was copied from) stays.
  const [files, answers, questions, skills, assets, animations] = await Promise.all([
    prisma.lmsResource.findMany({ where: { courseId: id }, select: { fileKey: true, previewKey: true } }),
    prisma.lmsSubmission.findMany({ where: { activity: { courseId: id } }, select: { fileKey: true, files: true } }),
    prisma.lmsQuestion.findMany({ where: { activity: { courseId: id }, imageKey: { not: null } }, select: { imageKey: true } }),
    prisma.lmsSkillQuestion.findMany({ where: { courseId: id, imageKey: { not: null } }, select: { imageKey: true } }),
    prisma.lmsAnimationAsset.findMany({ where: { animation: { courseId: id } }, select: { fileKey: true } }),
    prisma.lmsAnimation.findMany({ where: { courseId: id }, select: { outputKey: true, renders: { select: { outputKey: true } } } }),
  ]);
  await prisma.lmsCourse.delete({ where: { id } });
  await removeUnused([
    ...files.map((f) => f.fileKey),
    ...answers.flatMap((x) => [x.fileKey, ...Object.values((x.files ?? {}) as Record<string, Array<{ key: string }>>).flat().map((f) => f.key)]),
    ...questions.map((q) => q.imageKey),
    ...skills.map((q) => q.imageKey),
    ...assets.map((x) => x.fileKey),
    ...animations.flatMap((m) => [m.outputKey, ...m.renders.map((r) => r.outputKey)]),
    a.course.imageKey,
  ]);
  await removeUnusedPreviews(files.map((f) => f.previewKey));
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_course', entityId: id, summary: `removed the course ${a.course.code} · ${a.course.title}` });
  return { ok: true };
}

// ───────────── Its picture ─────────────

const PICTURE = /^image\/(png|jpe?g|webp)$/;
/** The course's picture: PNG, JPG or WebP up to 3 MB. */
export async function setCourseImage(ctx: Ctx, id: string, file: UploadedFile | undefined) {
  const a = await needCourse(ctx, id, 'editDetails', 'You can’t change this course');
  if (!file) throw bad('image', 'Choose a picture');
  if (!PICTURE.test(file.mimetype)) throw bad('image', 'A PNG, JPG or WebP picture');
  if (file.size > 3 * 1024 * 1024) throw bad('image', 'Keep the picture under 3 MB');
  const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
  await storage.put(key, file.buffer, file.mimetype);
  await prisma.lmsCourse.update({ where: { id }, data: { imageKey: key, imageName: file.originalname.slice(0, 200) } });
  // The old picture goes once nothing uses it — a duplicated course may still show it.
  await removeUnused([a.course.imageKey]);
  return { ok: true };
}

export async function removeCourseImage(ctx: Ctx, id: string) {
  const a = await needCourse(ctx, id, 'editDetails', 'You can’t change this course');
  await prisma.lmsCourse.update({ where: { id }, data: { imageKey: null, imageName: null } });
  await removeUnused([a.course.imageKey]);
  return { ok: true };
}

/** Where its picture is now (a short-lived link) — for anyone who can see the course. */
export async function courseImageUrl(ctx: Ctx, id: string) {
  const a = await courseAccess(ctx, id);
  return a.course.imageKey ? storage.signedUrl(a.course.imageKey, 3600, a.course.imageName ?? undefined) : null;
}

// ───────────── Outline ─────────────

const outlineNode = (courseId: string, nodeId: string) => prisma.lmsOutlineNode.findFirst({ where: { id: nodeId, courseId }, select: { id: true, parentId: true, level: true, title: true } });

async function nextOrder(courseId: string, parentId: string | null) {
  const last = await prisma.lmsOutlineNode.findFirst({ where: { courseId, parentId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return (last?.sortOrder ?? -1) + 1;
}

/** An outline item's planning: difficulty, skills, planned hours by element. */
const planning = {
  difficulty: z.array(z.enum(NODE_DIFFICULTY)).max(4).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  hours: hoursInput.nullish(),
};
/** Planned hours kept only for the course's own elements. */
function hoursFor(course: { pedagogy: unknown }, h: Hours | null | undefined) {
  if (h === undefined) return undefined;
  if (h === null) return Prisma.DbNull;
  const p = pedagogyOf(course.pedagogy);
  const out = Object.fromEntries(STAGES.map((s) => [s, Object.fromEntries(Object.entries(h[s]).filter(([k, n]) => p[s].includes(k) && n > 0))]));
  return out as Prisma.InputJsonValue;
}

export const nodeInput = z.object({
  parentId: z.string().min(1).nullish(),
  title: z.string().trim().min(1, 'Give it a name').max(200),
  summary: optText(1000),
  ...planning,
});

export async function addNode(ctx: Ctx, courseId: string, v: z.infer<typeof nodeInput>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const parent = v.parentId ? await outlineNode(courseId, v.parentId) : null;
  if (v.parentId && !parent) throw errors.notFound('Outline item');
  const level = parent ? parent.level + 1 : 1;
  if (level > depthOf(a.course)) throw bad('parentId', lastLevel(a.course));
  const n = await prisma.lmsOutlineNode.create({
    data: { collegeId: ctx.collegeId, courseId, parentId: parent?.id ?? null, level, title: v.title, summary: v.summary, difficulty: v.difficulty ?? [], skills: v.skills ?? [], hours: hoursFor(a.course, v.hours), sortOrder: await nextOrder(courseId, parent?.id ?? null) },
  });
  await prisma.lmsCourse.update({ where: { id: courseId }, data: { updatedAt: clock.now() } });
  return { id: n.id, level };
}

/** Several items at once (one per line) under the same parent. */
export const bulkNodesInput = z.object({ parentId: z.string().min(1).nullish(), titles: z.array(z.string().trim().min(1).max(200)).min(1, 'Add at least one line').max(200) });
export async function addNodes(ctx: Ctx, courseId: string, v: z.infer<typeof bulkNodesInput>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const parent = v.parentId ? await outlineNode(courseId, v.parentId) : null;
  if (v.parentId && !parent) throw errors.notFound('Outline item');
  const level = parent ? parent.level + 1 : 1;
  if (level > depthOf(a.course)) throw bad('parentId', lastLevel(a.course));
  const start = await nextOrder(courseId, parent?.id ?? null);
  await prisma.lmsOutlineNode.createMany({ data: v.titles.map((title, i) => ({ collegeId: ctx.collegeId, courseId, parentId: parent?.id ?? null, level, title, sortOrder: start + i })) });
  return { added: v.titles.length };
}

/** How deep the items under a node go (0 = none). */
async function depthBelow(courseId: string, nodeId: string): Promise<number> {
  const all = await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true } });
  const kids = new Map<string, string[]>();
  for (const n of all) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n.id]);
  const walk = (id: string): number => Math.max(0, ...(kids.get(id) ?? []).map((k) => 1 + walk(k)));
  return walk(nodeId);
}

async function descendants(courseId: string, nodeId: string): Promise<string[]> {
  const all = await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true } });
  const out: string[] = [];
  const walk = (id: string) => {
    for (const n of all) if (n.parentId === id) (out.push(n.id), walk(n.id));
  };
  walk(nodeId);
  return out;
}

export const nodeUpdate = z.object({
  title: z.string().trim().min(1, 'Give it a name').max(200).optional(),
  summary: optText(1000),
  /** Move under another item (null = to the top level). */
  parentId: z.string().min(1).nullable().optional(),
  ...planning,
});

export async function updateNode(ctx: Ctx, courseId: string, nodeId: string, v: z.infer<typeof nodeUpdate>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const n = await outlineNode(courseId, nodeId);
  if (!n) throw errors.notFound('Outline item');
  const data: Prisma.LmsOutlineNodeUncheckedUpdateInput = {};
  if (v.title !== undefined) data.title = v.title;
  if (v.summary !== undefined) data.summary = v.summary;
  if (v.difficulty !== undefined) data.difficulty = v.difficulty;
  if (v.skills !== undefined) data.skills = v.skills;
  if (v.hours !== undefined) data.hours = hoursFor(a.course, v.hours);
  if (v.parentId !== undefined && v.parentId !== n.parentId) {
    const parent = v.parentId ? await outlineNode(courseId, v.parentId) : null;
    if (v.parentId && !parent) throw errors.notFound('Outline item');
    if (parent && (parent.id === nodeId || (await descendants(courseId, nodeId)).includes(parent.id))) throw bad('parentId', 'It can’t go under itself');
    const level = parent ? parent.level + 1 : 1;
    if (level + (await depthBelow(courseId, nodeId)) > depthOf(a.course)) throw bad('parentId', `That would go deeper than this course’s ${depthOf(a.course)} level${depthOf(a.course) === 1 ? '' : 's'} (${a.course.levelNames.join(' → ')})`);
    const shift = level - n.level;
    await prisma.$transaction(async (tx) => {
      await tx.lmsOutlineNode.update({ where: { id: nodeId }, data: { parentId: parent?.id ?? null, level, sortOrder: await nextOrder(courseId, parent?.id ?? null) } });
      if (shift) {
        const below = await descendants(courseId, nodeId);
        if (below.length) await tx.lmsOutlineNode.updateMany({ where: { id: { in: below } }, data: { level: { increment: shift } } });
      }
    });
  }
  if (Object.keys(data).length) await prisma.lmsOutlineNode.update({ where: { id: nodeId }, data });
  return { ok: true };
}

/** Another course's outline copied in after this one's own items — titles, descriptions and planning (no resources or work). */
export const copyInput = z.object({ fromId: z.string().min(1, 'Pick a course') });
export async function copyOutline(ctx: Ctx, courseId: string, v: z.infer<typeof copyInput>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  if (v.fromId === courseId) throw bad('fromId', 'Pick another course');
  await courseAccess(ctx, v.fromId);
  const from = await prisma.lmsOutlineNode.findMany({ where: { courseId: v.fromId }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] });
  if (!from.length) throw bad('fromId', 'That course’s outline is empty');
  const deepest = Math.max(...from.map((n) => n.level));
  if (deepest > depthOf(a.course)) throw bad('fromId', `That outline goes ${deepest} levels deep — this course has ${depthOf(a.course)} (${a.course.levelNames.join(' → ')}); add levels in its details first`);
  const start = await nextOrder(courseId, null);
  const ids = new Map<string, string>();
  await prisma.$transaction(async (tx) => {
    // Parents first (by level), each item keeping its place among its siblings.
    for (const n of from) {
      const made = await tx.lmsOutlineNode.create({
        data: {
          collegeId: ctx.collegeId,
          courseId,
          parentId: n.parentId ? (ids.get(n.parentId) ?? null) : null,
          level: n.level,
          title: n.title,
          summary: n.summary,
          difficulty: n.difficulty,
          skills: n.skills,
          hours: hoursFor(a.course, hoursOf(n.hours)),
          sortOrder: n.parentId ? n.sortOrder : start + n.sortOrder,
        },
      });
      ids.set(n.id, made.id);
    }
  });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `copied ${from.length} outline items into ${a.course.code}` });
  return { added: from.length };
}

/** The new order of one parent's items (top to bottom). */
export const orderInput = z.object({ parentId: z.string().min(1).nullable(), ids: z.array(z.string().min(1)).min(1).max(500) });
export async function orderNodes(ctx: Ctx, courseId: string, v: z.infer<typeof orderInput>) {
  await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const siblings = await prisma.lmsOutlineNode.findMany({ where: { courseId, parentId: v.parentId }, select: { id: true } });
  const ids = new Set(siblings.map((s) => s.id));
  if (v.ids.length !== ids.size || v.ids.some((id) => !ids.has(id))) throw errors.badRequest('The outline changed — reload and try again');
  await prisma.$transaction(v.ids.map((id, i) => prisma.lmsOutlineNode.update({ where: { id }, data: { sortOrder: i } })));
  return { ok: true };
}

export async function deleteNode(ctx: Ctx, courseId: string, nodeId: string) {
  await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const n = await outlineNode(courseId, nodeId);
  if (!n) throw errors.notFound('Outline item');
  const below = await descendants(courseId, nodeId);
  // Items under it go with it (cascade); resources and activities on them stay in the course, unattached.
  await prisma.lmsOutlineNode.delete({ where: { id: nodeId } });
  return { ok: true, removed: below.length + 1 };
}

// ───────────── Merging cells (the structure grid) ─────────────

/**
 * Merged value cells: one Skills, Level or element-hours cell spanning several rows. Skills and level are set on every
 * row's item alike; a merged hours figure is shared out among them (so totals and the program calendar still add up).
 */
const mergeShape = z.object({ id: z.string().trim().min(1).max(40), column: z.string().trim().min(1).max(80), nodeIds: z.array(z.string().min(1)).min(2).max(200) });
export const mergesInput = z.object({ merges: z.array(mergeShape).max(500) });
export const mergesOf = (v: unknown) => {
  const r = z.array(mergeShape).safeParse(v ?? []);
  return r.success ? r.data : [];
};

export async function saveMerges(ctx: Ctx, courseId: string, v: z.infer<typeof mergesInput>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const nodes = new Set((await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true } })).map((n) => n.id));
  const p = pedagogyOf(a.course.pedagogy);
  const columns = new Set(['skills', 'level', ...STAGES.flatMap((s) => p[s].map((el) => `${s}:${el}`))]);
  // Only columns the course has and items it still has; one cell per row in each column.
  const taken = new Set<string>();
  const clean = v.merges.filter((m) => {
    if (!columns.has(m.column) || !m.nodeIds.every((id) => nodes.has(id)) || m.nodeIds.some((id) => taken.has(`${m.column}|${id}`))) return false;
    m.nodeIds.forEach((id) => taken.add(`${m.column}|${id}`));
    return true;
  });
  await prisma.lmsCourse.update({ where: { id: courseId }, data: { structureMerges: clean as unknown as Prisma.InputJsonValue } });
  return { merges: clean };
}

/** Several row updates one after another: give the transaction time (the database is a round trip away). */
const LONG_TX = { maxWait: 10_000, timeout: 60_000 };

/** The whole outline as parent → children (in order), to work out levels and positions. */
async function treeOf(courseId: string) {
  const all = await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true, level: true, sortOrder: true, title: true } });
  const kids = new Map<string | null, typeof all>();
  for (const n of all) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  for (const list of kids.values()) list.sort((x, y) => x.sortOrder - y.sortOrder);
  const under = (id: string): string[] => (kids.get(id) ?? []).flatMap((k) => [k.id, ...under(k.id)]);
  const depth = (id: string): number => Math.max(0, ...(kids.get(id) ?? []).map((k) => 1 + depth(k.id)));
  return { all, kids, under, depth };
}

export const groupInput = z.object({ nodeIds: z.array(z.string().min(1)).min(1, 'Select the rows to merge').max(200), title: z.string().trim().min(1, 'Name it').max(200) });

/**
 * Merge rows: items side by side (one parent) go under a new item at their level, named here — in the grid, one cell
 * spanning their rows. They and everything under them move one level down.
 */
export async function groupNodes(ctx: Ctx, courseId: string, v: z.infer<typeof groupInput>) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const t = await treeOf(courseId);
  const picked = t.all.filter((n) => v.nodeIds.includes(n.id)).sort((x, y) => x.sortOrder - y.sortOrder);
  if (picked.length !== new Set(v.nodeIds).size) throw errors.notFound('Outline item');
  const parentId = picked[0]!.parentId;
  if (picked.some((n) => n.parentId !== parentId)) throw bad('nodeIds', 'Pick items under the same parent to merge them');
  const level = picked[0]!.level;
  if (level + 1 + Math.max(...picked.map((n) => t.depth(n.id))) > depthOf(a.course))
    throw bad('nodeIds', `That would go deeper than this course’s ${depthOf(a.course)} level${depthOf(a.course) === 1 ? '' : 's'} (${a.course.levelNames.join(' → ')}) — add a level in its details first`);
  const id = await prisma.$transaction(async (tx) => {
    const g = await tx.lmsOutlineNode.create({ data: { collegeId: ctx.collegeId, courseId, parentId, level, title: v.title, sortOrder: picked[0]!.sortOrder } });
    for (const [i, n] of picked.entries()) await tx.lmsOutlineNode.update({ where: { id: n.id }, data: { parentId: g.id, level: level + 1, sortOrder: i } });
    const below = picked.flatMap((n) => t.under(n.id));
    if (below.length) await tx.lmsOutlineNode.updateMany({ where: { id: { in: below } }, data: { level: { increment: 1 } } });
    // The new item sits where the first picked one was; its siblings keep their order around it.
    const siblings = (t.kids.get(parentId) ?? []).filter((n) => !v.nodeIds.includes(n.id));
    const order = [...siblings.filter((n) => n.sortOrder < picked[0]!.sortOrder), { id: g.id }, ...siblings.filter((n) => n.sortOrder >= picked[0]!.sortOrder)];
    for (const [i, n] of order.entries()) await tx.lmsOutlineNode.update({ where: { id: n.id }, data: { sortOrder: i } });
    await tx.lmsCourse.update({ where: { id: courseId }, data: { updatedAt: clock.now() } });
    return g.id;
  }, LONG_TX);
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `merged ${picked.length} outline item${picked.length === 1 ? '' : 's'} under “${v.title}” in ${a.course.code}` });
  return { id };
}

/**
 * Split a merged cell: the item's children take its place (one level up) and it goes. Its resources and activities move
 * to its parent (or the whole course).
 */
export async function splitNode(ctx: Ctx, courseId: string, nodeId: string) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const t = await treeOf(courseId);
  const n = t.all.find((x) => x.id === nodeId);
  if (!n) throw errors.notFound('Outline item');
  const children = t.kids.get(nodeId) ?? [];
  if (!children.length) throw bad('nodeId', 'Nothing under it to split');
  await prisma.$transaction(async (tx) => {
    const siblings = (t.kids.get(n.parentId) ?? []).filter((x) => x.id !== nodeId);
    const order = [...siblings.filter((x) => x.sortOrder < n.sortOrder), ...children, ...siblings.filter((x) => x.sortOrder > n.sortOrder)];
    for (const [i, x] of order.entries()) await tx.lmsOutlineNode.update({ where: { id: x.id }, data: { sortOrder: i, ...(children.includes(x) ? { parentId: n.parentId, level: n.level } : {}) } });
    const below = children.flatMap((c) => t.under(c.id));
    if (below.length) await tx.lmsOutlineNode.updateMany({ where: { id: { in: below } }, data: { level: { decrement: 1 } } });
    await tx.lmsResource.updateMany({ where: { courseId, nodeId }, data: { nodeId: n.parentId } });
    await tx.lmsActivity.updateMany({ where: { courseId, nodeId }, data: { nodeId: n.parentId } });
    await tx.lmsOutlineNode.delete({ where: { id: nodeId } });
    await tx.lmsCourse.update({ where: { id: courseId }, data: { updatedAt: clock.now() } });
  }, LONG_TX);
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `split “${n.title}” in ${a.course.code} (its ${children.length} item${children.length === 1 ? '' : 's'} moved up)` });
  return { ok: true, moved: children.length };
}

/**
 * Start (or add to) the outline from the subject's syllabus — Regulations → the curriculum's course with the same code:
 * one top-level item per unit, its topics under it.
 */
export async function fromSyllabus(ctx: Ctx, courseId: string) {
  const a = await needCourse(ctx, courseId, 'outline', 'You can’t change this course’s outline');
  const code = a.course.subject?.code ?? a.course.code;
  const rows = await prisma.curriculumCourse.findMany({
    where: { code: { equals: code, mode: 'insensitive' }, curriculum: { collegeId: ctx.collegeId }, syllabus: { not: Prisma.DbNull } },
    select: { syllabus: true, curriculum: { select: { departmentId: true, updatedAt: true } } },
  });
  type Unit = { no?: number; title?: string; topics?: string | null };
  const pick = rows.sort((x, y) => Number(y.curriculum.departmentId === a.course.departmentId) - Number(x.curriculum.departmentId === a.course.departmentId) || y.curriculum.updatedAt.getTime() - x.curriculum.updatedAt.getTime())[0];
  const units = ((pick?.syllabus as { units?: Unit[] } | null)?.units ?? []).filter((u) => u.title || u.topics);
  if (!units.length) throw errors.badRequest(`No syllabus units found for ${code} — read its syllabus in Regulations first, or add the outline by hand`);
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  let order = await nextOrder(courseId, null);
  let topics = 0;
  await prisma.$transaction(async (tx) => {
    for (const [i, u] of units.entries()) {
      const no = u.no ?? i + 1;
      const title = `${a.course.levelNames[0] ?? 'Unit'} ${roman[no - 1] ?? no}${u.title ? ` — ${u.title.trim()}` : ''}`.slice(0, 200);
      const m = await tx.lmsOutlineNode.create({ data: { collegeId: ctx.collegeId, courseId, level: 1, title, sortOrder: order++ } });
      const parts = (u.topics ?? '')
        .split(/\s*[–;]\s*|\s*,\s*(?![^()]*\))|\.\s+/)
        .map((t) => t.replace(/\s+/g, ' ').replace(/\.$/, '').trim())
        .filter((t) => t.length > 1)
        .slice(0, 40);
      if (parts.length && depthOf(a.course) > 1) await tx.lmsOutlineNode.createMany({ data: parts.map((t, j) => ({ collegeId: ctx.collegeId, courseId, parentId: m.id, level: 2, title: t.slice(0, 200), sortOrder: j })) });
      if (depthOf(a.course) > 1) topics += parts.length;
    }
  });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `filled the outline of ${a.course.code} from its syllabus (${units.length} units)` });
  return { units: units.length, topics };
}
