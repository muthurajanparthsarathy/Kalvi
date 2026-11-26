/**
 * LMS → Reports: the college's courses read across, rather than one course at a time. Four readings, all from the same
 * numbers the course's own Grades page shows (grades.ts cellOf — an exercise's best marked try counts, draft exercises
 * and students who dropped don't):
 *  - **Courses**: a row per course — where it sits, who teaches it, how many are enrolled, its exercises, the average
 *    mark on marked work, how many passed, and attendance.
 *  - **Enrolment**: a row per student in a course — roll number, section, their standing, when they joined.
 *  - **Marks**: a row per student in a course — what they handed in, marked, their score out of its total, passed and
 *    failed, attendance.
 *
 * **Courses** is read down rather than filtered: click a course for the teaching elements it uses (Learn, Practical,
 * Practice …), an element for what is in it, and one of those for every student's standing on it — Completed, Started
 * or Not started, with what they scored. `into`, `element` and `item` say how far down the reader has clicked; each
 * level sends back its own columns, and a row's `id` is what the next level is asked for. Material counts as done when
 * it has been opened and finished, work when it has been marked.
 *  - **Consolidated**: a row per student across every course they're in — their courses, total score, overall average,
 *    courses passed, attendance. One line per student, whatever they're enrolled in.
 *
 * Each returns its own columns alongside its rows, so the page, the CSV and the printed page all read the same shape
 * and none of them has to know which report it is. Only courses the role's data scope reaches are counted (common.ts
 * reachWhere); the marks readings need the right to see submissions, the other two only to see courses.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { ANSWERING, anyCourse, IN_COURSE, reachWhere, type Ctx } from './common.js';
import { totalOf } from './content.js';
import { ACTIVITY, cellOf, index, SUB, type Cell } from './grades.js';
import { courseTabs } from './setup.js';
import { finishOver } from './work.js';

export const REPORTS = ['courses', 'enrolment', 'marks', 'consolidated'] as const;
export type ReportKind = (typeof REPORTS)[number];

export const reportQuery = z.object({
  kind: z.enum(REPORTS).default('courses'),
  degreeId: z.string().min(1).optional(),
  departmentId: z.string().min(1).optional(),
  batchId: z.string().min(1).optional(),
  /** A section: the students in it, and — on Courses — the courses run for it. */
  sectionId: z.string().min(1).optional(),
  courseId: z.string().min(1).optional(),
  /** Reading Courses down: the course clicked, then one of its elements, then one thing inside that element. */
  into: z.string().min(1).optional(),
  element: z.string().min(1).optional(),
  item: z.string().min(1).optional(),
  status: z.enum(['ALL', 'DRAFT', 'PUBLISHED', 'ARCHIVED']).default('ALL'),
});
export type ReportQuery = z.infer<typeof reportQuery>;

/** A column of a report: how it reads, and how it lines up. `num` right-aligns; `pct` is a share from 0 to 1. */
export type Column = { key: string; label: string; kind?: 'num' | 'pct' };
type Row = Record<string, string | number | null>;

const COURSE = {
  id: true,
  code: true,
  title: true,
  status: true,
  layout: true,
  semester: true,
  startsOn: true,
  endsOn: true,
  degreeName: true,
  departmentName: true,
  degree: { select: { shortName: true } },
  department: { select: { code: true, name: true } },
  batch: { select: { label: true } },
  section: { select: { name: true } },
} as const;
type Course = { id: string; code: string; title: string; status: string; layout: string; semester: number | null; startsOn: Date | null; endsOn: Date | null; degreeName: string | null; departmentName: string | null; degree: { shortName: string } | null; department: { code: string; name: string } | null; batch: { label: string } | null; section: { name: string } | null };

const degreeOf = (c: Course) => c.degree?.shortName ?? c.degreeName ?? '';
const departmentOf = (c: Course) => c.department?.code ?? c.departmentName ?? '';
const placeOf = (c: Course) => [c.batch?.label, c.semester ? `Sem ${c.semester}` : null, c.section ? `Section ${c.section.name}` : null].filter(Boolean).join(' · ');
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (n: number) => Math.round(n * 100) / 100;

/** Present and half-day counted, out of the days marked — the same share the course's own Grades page shows. */
const attendanceOf = (rows: Array<{ status: string; _count: { _all: number } }>) => {
  const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
  const all = n('P') + n('A') + n('H');
  return all ? (n('P') + n('H') / 2) / all : null;
};

/** The courses a report covers: those the permission reaches, narrowed by what was asked for. */
async function coursesFor(ctx: Ctx, q: ReportQuery, permKey: string) {
  const reach = reachWhere(ctx, permKey);
  if (!reach) return [];
  const rows = await prisma.lmsCourse.findMany({
    where: {
      collegeId: ctx.collegeId,
      ...anyCourse(reach),
      ...(q.status === 'ALL' ? {} : { status: q.status }),
      ...(q.courseId ? { id: q.courseId } : {}),
      ...(q.degreeId ? { OR: [{ degreeId: q.degreeId }, { department: { degreeId: q.degreeId } }] } : {}),
      ...(q.departmentId ? { departmentId: q.departmentId } : {}),
      ...(q.batchId ? { batchId: q.batchId } : {}),
      ...(q.sectionId ? { OR: [{ sectionId: q.sectionId }, { sectionId: null }] } : {}),
    },
    select: COURSE,
    orderBy: [{ code: 'asc' }],
    take: 500,
  });
  return rows as Course[];
}

/** Everything the marks readings work from: each course's exercises, its students, their hand-ins and attendance. */
async function marksData(ctx: Ctx, courses: Course[], sectionId?: string) {
  const ids = courses.map((c) => c.id);
  if (!ids.length) return { acts: [], enrolled: [], subs: [], attendance: [] };
  // Tries that are over count as handed in, as they do everywhere else.
  await finishOver({ activity: { courseId: { in: ids } } });
  const [acts, enrolled, subs, attendance] = await Promise.all([
    prisma.lmsActivity.findMany({ where: { courseId: { in: ids }, status: { not: 'DRAFT' } }, select: { ...ACTIVITY, courseId: true, element: true }, orderBy: [{ sortOrder: 'asc' }] }),
    prisma.lmsEnrolment.findMany({
      where: { courseId: { in: ids }, role: 'STUDENT', ...IN_COURSE, ...(sectionId ? { user: { sectionId } } : {}) },
      select: { courseId: true, status: true, createdAt: true, user: { select: { id: true, name: true, rollNumber: true, email: true, section: { select: { name: true } } } } },
    }),
    prisma.lmsSubmission.findMany({ where: { activity: { courseId: { in: ids }, status: { not: 'DRAFT' } } }, select: { ...SUB, activity: { select: { courseId: true } } } }),
    prisma.lmsAttendance.groupBy({ by: ['courseId', 'userId', 'status'], where: { courseId: { in: ids } }, _count: { _all: true } }),
  ]);
  return { acts, enrolled, subs, attendance };
}

/** One student's standing in one course: what they handed in, what it was marked out of, and how it went. */
function standing(acts: Array<{ id: string }>, by: Map<string, Cell | null>, totals: Map<string, number>, userId: string) {
  const cells = acts.map((a) => ({ a, c: by.get(`${a.id}:${userId}`) ?? null }));
  const handedIn = cells.filter((x) => x.c).length;
  const marked = cells.filter((x) => x.c?.score != null);
  const score = marked.reduce((n, x) => n + (x.c!.score ?? 0), 0);
  const outOf = marked.reduce((n, x) => n + (totals.get(x.a.id) ?? 0), 0);
  return {
    exercises: acts.length,
    handedIn,
    marked: marked.length,
    score: round(score),
    outOf: round(outOf),
    average: outOf ? score / outOf : null,
    passed: cells.filter((x) => x.c?.passed === true).length,
    failed: cells.filter((x) => x.c?.passed === false).length,
  };
}

/** Items filed under none of the course's elements, or under one it no longer has. */
const OTHER = '__other';
const elementIs = (on: string | null, name: string, named: string[]) => (name === OTHER ? !on || !named.includes(on) : on === name);
/** What a course files its content under: a structure grid's teaching elements, a Learning tabs course's tabs. */
const elementsFor = async (courseId: string) => {
  const c = await prisma.lmsCourse.findUnique({ where: { id: courseId }, select: { layout: true, tabs: true, pedagogy: true } });
  return c ? courseTabs(c) : [];
};
/** Reading a course down: its elements, then what is in one, then how each student stands on that. */
const ELEMENT_COLUMNS: Column[] = [
  { key: 'name', label: 'Element' },
  { key: 'holds', label: 'Holds' },
  { key: 'items', label: 'Items', kind: 'num' },
  { key: 'students', label: 'Students', kind: 'num' },
  { key: 'completed', label: 'Completed', kind: 'num' },
  { key: 'started', label: 'Started', kind: 'num' },
  { key: 'notStarted', label: 'Not started', kind: 'num' },
  { key: 'average', label: 'Average', kind: 'pct' },
];
const ITEM_COLUMNS: Column[] = [
  { key: 'name', label: 'Name' },
  { key: 'holds', label: 'What it is' },
  { key: 'students', label: 'Students', kind: 'num' },
  { key: 'completed', label: 'Completed', kind: 'num' },
  { key: 'started', label: 'Started', kind: 'num' },
  { key: 'notStarted', label: 'Not started', kind: 'num' },
  { key: 'outOf', label: 'Out of', kind: 'num' },
  { key: 'average', label: 'Average', kind: 'pct' },
];
const STUDENT_COLUMNS: Column[] = [
  { key: 'number', label: 'Roll number' },
  { key: 'name', label: 'Name' },
  { key: 'section', label: 'Section' },
  { key: 'status', label: 'Status' },
  { key: 'score', label: 'Score', kind: 'num' },
  { key: 'outOf', label: 'Out of', kind: 'num' },
  { key: 'average', label: 'Average', kind: 'pct' },
  { key: 'tries', label: 'Tries', kind: 'num' },
  { key: 'last', label: 'Last worked on' },
  { key: 'attendance', label: 'Attendance', kind: 'pct' },
];
/** How far one student has got with one thing: what it says, and what counts as done. */
type Standing = 'Completed' | 'Handed in' | 'Started' | 'Not started';

export async function lmsReport(ctx: Ctx, q: ReportQuery): Promise<{ kind: ReportKind; columns: Column[]; rows: Row[] }> {
  const drilled = q.kind === 'courses' && !!q.into;
  const marksRead = q.kind === 'marks' || q.kind === 'consolidated' || drilled;
  const courses = await coursesFor(ctx, q, marksRead ? 'lms.grading.view' : 'lms.courses.view');

  if (q.kind === 'enrolment') {
    const enrolled = courses.length
      ? await prisma.lmsEnrolment.findMany({
          where: { courseId: { in: courses.map((c) => c.id) }, ...IN_COURSE, ...(q.sectionId ? { user: { sectionId: q.sectionId } } : {}) },
          select: { courseId: true, role: true, status: true, createdAt: true, user: { select: { name: true, rollNumber: true, email: true, section: { select: { name: true } } } } },
          orderBy: [{ createdAt: 'asc' }],
        })
      : [];
    const byId = new Map(courses.map((c) => [c.id, c]));
    return {
      kind: q.kind,
      columns: [
        { key: 'code', label: 'Course' },
        { key: 'title', label: 'Title' },
        { key: 'degree', label: 'Degree' },
        { key: 'department', label: 'Department' },
        { key: 'place', label: 'Batch · semester · section' },
        { key: 'number', label: 'Roll number' },
        { key: 'name', label: 'Name' },
        { key: 'email', label: 'Email' },
        { key: 'section', label: 'Section' },
        { key: 'role', label: 'Role' },
        { key: 'state', label: 'Standing' },
        { key: 'joined', label: 'Enrolled on' },
      ],
      rows: enrolled.flatMap((e) => {
        const c = byId.get(e.courseId);
        if (!c) return [];
        return [
          {
            code: c.code,
            title: c.title,
            degree: degreeOf(c),
            department: departmentOf(c),
            place: placeOf(c),
            number: e.user.rollNumber,
            name: e.user.name,
            email: e.user.email,
            section: e.user.section?.name ?? null,
            role: e.role,
            state: e.status,
            joined: day(e.createdAt),
          },
        ];
      }),
    };
  }

  const { acts, enrolled, subs, attendance } = await marksData(ctx, courses, q.sectionId);
  const totals = new Map(acts.map((a) => [a.id, totalOf(a)]));
  const subsIndex = index(subs);
  const cells = new Map<string, Cell | null>();
  for (const a of acts) for (const e of enrolled.filter((x) => x.courseId === a.courseId)) cells.set(`${a.id}:${e.user.id}`, cellOf(a, subsIndex.get(`${a.id}:${e.user.id}`) ?? []));
  const actsOf = (courseId: string) => acts.filter((a) => a.courseId === courseId);
  const attendanceIn = (courseId: string, userId: string) => attendanceOf(attendance.filter((r) => r.courseId === courseId && r.userId === userId));

  // Reading one course down: its elements, what is in one of them, then every student's standing on one of those.
  if (drilled) {
    const c = courses.find((x) => x.id === q.into);
    if (!c) return { kind: q.kind, columns: ELEMENT_COLUMNS, rows: [] };
    const [resources, progress] = await Promise.all([
      prisma.lmsResource.findMany({ where: { courseId: c.id, visible: true }, select: { id: true, title: true, kind: true, element: true }, orderBy: { createdAt: 'asc' } }),
      prisma.lmsResourceProgress.findMany({ where: { resource: { courseId: c.id, visible: true } }, select: { userId: true, resourceId: true, openedAt: true, doneAt: true, lastAt: true } }),
    ]);
    const mine = actsOf(c.id);
    const students = enrolled.filter((e) => e.courseId === c.id);
    const named = await elementsFor(c.id);
    const seen = new Map(progress.map((pr) => [`${pr.resourceId}:${pr.userId}`, pr]));

    /** How far one student has got with one exercise, and what they have to show for it. */
    const onWork = (activityId: string, userId: string) => {
      const subs = subsIndex.get(`${activityId}:${userId}`) ?? [];
      const cell = cells.get(`${activityId}:${userId}`) ?? null;
      const status: Standing = cell?.score != null ? 'Completed' : subs.some((x) => x.status !== ANSWERING) ? 'Handed in' : subs.length ? 'Started' : 'Not started';
      return { status, score: cell?.score ?? null, tries: subs.length, last: subs[0]?.submittedAt?.toISOString().slice(0, 10) ?? null };
    };
    /** The same for one resource: finished, opened, or untouched. */
    const onMaterial = (resourceId: string, userId: string) => {
      const pr = seen.get(`${resourceId}:${userId}`);
      const status: Standing = pr?.doneAt ? 'Completed' : pr?.openedAt ? 'Started' : 'Not started';
      return { status, score: null, tries: pr?.openedAt ? 1 : 0, last: (pr?.lastAt ?? pr?.doneAt ?? pr?.openedAt)?.toISOString().slice(0, 10) ?? null };
    };
    const standingOn = (id: string, isWork: boolean, userId: string) => (isWork ? onWork(id, userId) : onMaterial(id, userId));

    // The deepest level: one exercise or one resource, and where every student has got to with it.
    if (q.item) {
      const act = mine.find((a) => a.id === q.item);
      const res = resources.find((r) => r.id === q.item);
      if (!act && !res) return { kind: q.kind, columns: STUDENT_COLUMNS, rows: [] };
      const outOf = act ? (totals.get(act.id) ?? 0) : 0;
      return {
        kind: q.kind,
        columns: STUDENT_COLUMNS,
        rows: students.map((e) => {
          const st = standingOn(q.item!, !!act, e.user.id);
          return {
            id: e.user.id,
            number: e.user.rollNumber,
            name: e.user.name,
            section: e.user.section?.name ?? null,
            status: st.status,
            score: st.score,
            outOf: act ? outOf : null,
            average: act && outOf && st.score != null ? st.score / outOf : null,
            tries: st.tries,
            last: st.last,
            attendance: attendanceIn(c.id, e.user.id),
          };
        }),
      };
    }

    // What is inside one element: its exercises and its material, each with how the class is getting on.
    if (q.element) {
      const work = mine.filter((a) => elementIs(a.element, q.element!, named));
      const material = resources.filter((r) => elementIs(r.element, q.element!, named));
      const items = [...work.map((a) => ({ id: a.id, name: a.title, holds: a.code ? `Exercise · ${a.code}` : 'Exercise', isWork: true, outOf: totals.get(a.id) ?? 0 })), ...material.map((r) => ({ id: r.id, name: r.title, holds: `Material · ${r.kind.toLowerCase()}`, isWork: false, outOf: 0 }))];
      return {
        kind: q.kind,
        columns: ITEM_COLUMNS,
        rows: items.map((it) => {
          const each = students.map((e) => standingOn(it.id, it.isWork, e.user.id));
          const scored = each.filter((x) => x.score != null);
          return {
            id: it.id,
            name: it.name,
            holds: it.holds,
            students: students.length,
            completed: each.filter((x) => x.status === 'Completed').length,
            started: each.filter((x) => x.status === 'Started' || x.status === 'Handed in').length,
            notStarted: each.filter((x) => x.status === 'Not started').length,
            outOf: it.isWork ? it.outOf : null,
            average: it.isWork && it.outOf && scored.length ? mean(scored.map((x) => x.score! / it.outOf)) : null,
          };
        }),
      };
    }

    // The course's own elements — only those with something filed under them.
    const used = [...named, OTHER].filter((name) => mine.some((a) => elementIs(a.element, name, named)) || resources.some((r) => elementIs(r.element, name, named)));
    return {
      kind: q.kind,
      columns: ELEMENT_COLUMNS,
      rows: used.map((name) => {
        const work = mine.filter((a) => elementIs(a.element, name, named));
        const material = resources.filter((r) => elementIs(r.element, name, named));
        const items = [...work.map((a) => ({ id: a.id, isWork: true, outOf: totals.get(a.id) ?? 0 })), ...material.map((r) => ({ id: r.id, isWork: false, outOf: 0 }))];
        // A student counts as done with the element when every one of its items is done, and started once any is.
        const per = students.map((e) => {
          const states = items.map((it) => standingOn(it.id, it.isWork, e.user.id));
          const done = states.filter((x) => x.status === 'Completed').length;
          const touched = states.filter((x) => x.status !== 'Not started').length;
          return { done, touched, pcts: states.map((x, i) => (items[i]!.outOf && x.score != null ? x.score / items[i]!.outOf : null)).filter((x): x is number => x !== null) };
        });
        return {
          id: name === OTHER ? 'Other' : name,
          name: name === OTHER ? 'Other' : name,
          holds: work.length && material.length ? 'Exercises and material' : work.length ? 'Exercises' : 'Material',
          items: items.length,
          students: students.length,
          completed: per.filter((x) => items.length > 0 && x.done === items.length).length,
          started: per.filter((x) => x.touched > 0 && x.done < items.length).length,
          notStarted: per.filter((x) => x.touched === 0).length,
          average: mean(per.flatMap((x) => x.pcts)),
        };
      }),
    };
  }

  if (q.kind === 'courses') {
    const staff = courses.length
      ? await prisma.lmsEnrolment.findMany({ where: { courseId: { in: courses.map((c) => c.id) }, role: { in: ['TEACHER', 'EDITOR'] }, ...IN_COURSE }, select: { courseId: true, role: true, user: { select: { name: true } } } })
      : [];
    return {
      kind: q.kind,
      columns: [
        { key: 'code', label: 'Course' },
        { key: 'title', label: 'Title' },
        { key: 'degree', label: 'Degree' },
        { key: 'department', label: 'Department' },
        { key: 'place', label: 'Batch · semester · section' },
        { key: 'teachers', label: 'Teachers' },
        { key: 'state', label: 'Status' },
        { key: 'runs', label: 'Runs' },
        { key: 'students', label: 'Students', kind: 'num' },
        { key: 'exercises', label: 'Exercises', kind: 'num' },
        { key: 'handedIn', label: 'Hand-ins', kind: 'num' },
        { key: 'marked', label: 'Marked', kind: 'num' },
        { key: 'average', label: 'Average', kind: 'pct' },
        { key: 'passRate', label: 'Passed', kind: 'pct' },
        { key: 'attendance', label: 'Attendance', kind: 'pct' },
      ],
      rows: courses.map((c) => {
        const mine = actsOf(c.id);
        const students = enrolled.filter((e) => e.courseId === c.id);
        const rows = students.map((e) => standing(mine, cells, totals, e.user.id));
        const judged = rows.filter((r) => r.passed + r.failed > 0);
        return {
          id: c.id,
          code: c.code,
          title: c.title,
          degree: degreeOf(c),
          department: departmentOf(c),
          place: placeOf(c),
          teachers: staff.filter((s) => s.courseId === c.id && s.role === 'TEACHER').map((s) => s.user.name).join(', '),
          state: c.status,
          runs: [day(c.startsOn), day(c.endsOn)].filter(Boolean).join(' → '),
          students: students.length,
          exercises: mine.length,
          handedIn: rows.reduce((n, r) => n + r.handedIn, 0),
          marked: rows.reduce((n, r) => n + r.marked, 0),
          average: mean(rows.map((r) => r.average).filter((x): x is number => x !== null)),
          passRate: judged.length ? judged.filter((r) => r.failed === 0).length / judged.length : null,
          attendance: mean(students.map((e) => attendanceIn(c.id, e.user.id)).filter((x): x is number => x !== null)),
        };
      }),
    };
  }

  if (q.kind === 'marks') {
    const byId = new Map(courses.map((c) => [c.id, c]));
    return {
      kind: q.kind,
      columns: [
        { key: 'code', label: 'Course' },
        { key: 'title', label: 'Title' },
        { key: 'degree', label: 'Degree' },
        { key: 'department', label: 'Department' },
        { key: 'number', label: 'Roll number' },
        { key: 'name', label: 'Name' },
        { key: 'section', label: 'Section' },
        { key: 'state', label: 'Standing' },
        { key: 'exercises', label: 'Exercises', kind: 'num' },
        { key: 'handedIn', label: 'Handed in', kind: 'num' },
        { key: 'marked', label: 'Marked', kind: 'num' },
        { key: 'score', label: 'Score', kind: 'num' },
        { key: 'outOf', label: 'Out of', kind: 'num' },
        { key: 'average', label: 'Average', kind: 'pct' },
        { key: 'passed', label: 'Passed', kind: 'num' },
        { key: 'failed', label: 'Failed', kind: 'num' },
        { key: 'attendance', label: 'Attendance', kind: 'pct' },
      ],
      rows: enrolled.flatMap((e) => {
        const c = byId.get(e.courseId);
        if (!c) return [];
        const s = standing(actsOf(c.id), cells, totals, e.user.id);
        return [
          {
            code: c.code,
            title: c.title,
            degree: degreeOf(c),
            department: departmentOf(c),
            number: e.user.rollNumber,
            name: e.user.name,
            section: e.user.section?.name ?? null,
            state: e.status,
            ...s,
            attendance: attendanceIn(c.id, e.user.id),
          },
        ];
      }),
    };
  }

  // Consolidated: one line per student, across every course of theirs the report covers.
  const people = new Map<string, { name: string; number: string | null; email: string; section: string | null }>();
  for (const e of enrolled) people.set(e.user.id, { name: e.user.name, number: e.user.rollNumber, email: e.user.email, section: e.user.section?.name ?? null });
  return {
    kind: q.kind,
    columns: [
      { key: 'number', label: 'Roll number' },
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'section', label: 'Section' },
      { key: 'courses', label: 'Courses', kind: 'num' },
      { key: 'exercises', label: 'Exercises', kind: 'num' },
      { key: 'handedIn', label: 'Handed in', kind: 'num' },
      { key: 'marked', label: 'Marked', kind: 'num' },
      { key: 'score', label: 'Total score', kind: 'num' },
      { key: 'outOf', label: 'Out of', kind: 'num' },
      { key: 'average', label: 'Overall average', kind: 'pct' },
      { key: 'passed', label: 'Exercises passed', kind: 'num' },
      { key: 'failed', label: 'Exercises failed', kind: 'num' },
      { key: 'attendance', label: 'Attendance', kind: 'pct' },
      { key: 'courseList', label: 'Their courses' },
    ],
    rows: [...people]
      .map(([userId, p]) => {
        const mine = enrolled.filter((e) => e.user.id === userId);
        const each = mine.map((e) => ({ courseId: e.courseId, s: standing(actsOf(e.courseId), cells, totals, userId) }));
        const score = each.reduce((n, x) => n + x.s.score, 0);
        const outOf = each.reduce((n, x) => n + x.s.outOf, 0);
        const byId = new Map(courses.map((c) => [c.id, c]));
        return {
          ...p,
          courses: mine.length,
          exercises: each.reduce((n, x) => n + x.s.exercises, 0),
          handedIn: each.reduce((n, x) => n + x.s.handedIn, 0),
          marked: each.reduce((n, x) => n + x.s.marked, 0),
          score: round(score),
          outOf: round(outOf),
          average: outOf ? score / outOf : null,
          passed: each.reduce((n, x) => n + x.s.passed, 0),
          failed: each.reduce((n, x) => n + x.s.failed, 0),
          attendance: mean(mine.map((e) => attendanceIn(e.courseId, userId)).filter((x): x is number => x !== null)),
          courseList: mine.map((e) => byId.get(e.courseId)?.code).filter(Boolean).join(', '),
        };
      })
      .sort((a, b) => (a.number ?? '~').localeCompare(b.number ?? '~') || a.name.localeCompare(b.name)),
  };
}

/** What the report's filters offer: the degrees, departments, batches and courses the reader reaches. */
/**
 * What the filters offer, drawn from the courses the reader reaches rather than from the college's whole list — and
 * narrowed by whatever is already picked, so the lists agree with each other. Each list leaves out its own filter, so
 * picking a degree narrows the departments, batches, sections and courses without hiding the other degrees; the
 * sections are the ones the students on those courses are actually in, which is what makes picking a course leave only
 * its own sections. Whatever is picked stays in its list even when nothing matches it, so a filter can always be undone.
 */
export async function reportOptions(ctx: Ctx, q: Partial<ReportQuery> = {}) {
  const reach = reachWhere(ctx, 'lms.courses.view');
  const courses = reach
    ? ((await prisma.lmsCourse.findMany({
        where: { collegeId: ctx.collegeId, ...anyCourse(reach) },
        select: { ...COURSE, degreeId: true, departmentId: true, batchId: true, department: { select: { code: true, name: true, degreeId: true } } },
        orderBy: [{ code: 'asc' }],
        take: 1000,
      })) as Array<Course & { degreeId: string | null; departmentId: string | null; batchId: string | null; department: { code: string; name: string; degreeId: string | null } | null }>)
    : [];

  /** Whether a course survives what is picked — leaving out one filter, so that filter's own list keeps its choices. */
  const passes = (c: (typeof courses)[number], except: 'degree' | 'department' | 'batch' | 'course' | null) =>
    (except === 'degree' || !q.degreeId || c.degreeId === q.degreeId || c.department?.degreeId === q.degreeId) &&
    (except === 'department' || !q.departmentId || c.departmentId === q.departmentId) &&
    (except === 'batch' || !q.batchId || c.batchId === q.batchId) &&
    (except === 'course' || !q.courseId || c.id === q.courseId);

  /** One of each, in the order they came, with whatever is picked kept even when nothing matches it. */
  const list = (rows: Array<{ id: string; label: string } | null>, keep?: string) => {
    const out = new Map<string, string>();
    for (const r of rows) if (r && !out.has(r.id)) out.set(r.id, r.label);
    return { items: [...out].map(([id, label]) => ({ id, label })), missing: !!keep && !out.has(keep) };
  };

  const degreeOf2 = (c: (typeof courses)[number]) => (c.degreeId ?? c.department?.degreeId ?? null);
  const degrees = list(courses.filter((c) => passes(c, 'degree')).map((c) => (degreeOf2(c) && c.degree ? { id: degreeOf2(c)!, label: c.degree.shortName } : null)), q.degreeId);
  const departments = list(courses.filter((c) => passes(c, 'department')).map((c) => (c.departmentId && c.department ? { id: c.departmentId, label: `${c.department.code} — ${c.department.name}` } : null)), q.departmentId);
  const batches = list(courses.filter((c) => passes(c, 'batch')).map((c) => (c.batchId && c.batch ? { id: c.batchId, label: c.batch.label } : null)), q.batchId);
  const shown = courses.filter((c) => passes(c, 'course'));

  // The sections the students on the courses in scope are in — not every section the college has.
  const inScope = courses.filter((c) => passes(c, null)).map((c) => c.id);
  const enrolled = inScope.length
    ? await prisma.lmsEnrolment.findMany({
        where: { courseId: { in: inScope }, role: 'STUDENT', ...IN_COURSE, user: { sectionId: { not: null } } },
        select: { user: { select: { section: { select: { id: true, name: true, semester: true, batch: { select: { label: true } }, department: { select: { code: true } } } } } } },
        take: 5000,
      })
    : [];
  // Named by where it sits, since a college has an "A" in every batch and department.
  const sections = list(
    enrolled.map((e) => (e.user.section ? { id: e.user.section.id, label: `${e.user.section.department.code} · ${e.user.section.batch.label} · Sem ${e.user.section.semester} · ${e.user.section.name}` } : null)),
    q.sectionId,
  );
  // Anything picked that no longer appears is fetched by name, so the filter still reads and can be cleared.
  const kept = await Promise.all([
    degrees.missing ? prisma.degree.findUnique({ where: { id: q.degreeId! }, select: { id: true, shortName: true } }) : null,
    departments.missing ? prisma.department.findUnique({ where: { id: q.departmentId! }, select: { id: true, code: true, name: true } }) : null,
    batches.missing ? prisma.batch.findUnique({ where: { id: q.batchId! }, select: { id: true, label: true } }) : null,
    sections.missing ? prisma.section.findUnique({ where: { id: q.sectionId! }, select: { id: true, name: true, semester: true, batch: { select: { label: true } }, department: { select: { code: true } } } }) : null,
  ]);
  const [keptDegree, keptDepartment, keptBatch, keptSection] = kept;
  return {
    degrees: [...(keptDegree ? [{ id: keptDegree.id, label: keptDegree.shortName }] : []), ...degrees.items].sort((a, b) => a.label.localeCompare(b.label)),
    departments: [...(keptDepartment ? [{ id: keptDepartment.id, label: `${keptDepartment.code} — ${keptDepartment.name}` }] : []), ...departments.items].sort((a, b) => a.label.localeCompare(b.label)),
    batches: [...(keptBatch ? [{ id: keptBatch.id, label: keptBatch.label }] : []), ...batches.items].sort((a, b) => b.label.localeCompare(a.label)),
    sections: [...(keptSection ? [{ id: keptSection.id, label: `${keptSection.department.code} · ${keptSection.batch.label} · Sem ${keptSection.semester} · ${keptSection.name}` }] : []), ...sections.items].sort((a, b) => a.label.localeCompare(b.label)),
    courses: shown.map((c) => ({ id: c.id, label: `${c.code} — ${c.title}` })),
  };
}
