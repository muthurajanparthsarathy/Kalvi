/**
 * LMS — grades and reports, all worked out from a course's exercises and its students' hand-ins:
 *  - by exercise: handed in, marked, waiting, average / highest / lowest, passed and failed → its students (best marked
 *    try, tries, pass / fail, grade band) → one student's questions (marks given, right / partly / wrong);
 *  - by student: We Do / You Do handed in, marks, average on marked work, exercises passed, attendance;
 *  - every mark in one grid.
 * An exercise's best marked try counts. Its pass mark and grade bands are its own (exercise settings → Grade); a combined
 * exercise with a pass mark per part passes when each part does. Draft exercises aren't in it. Students who dropped the
 * course aren't either. An anonymously marked exercise hides who's who in its drill-down while work waits to be marked.
 * Students get the same for themselves (My grades): only what they see, scores once marked — and an exercise's own page,
 * their tries question by question, its marks shown as on the exercise itself (once marked, or after the due time).
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import { courseAccess, HANDED_IN, IN_COURSE, LIVE_ACTIVITY, needCourse, type Ctx } from './common.js';
import { exerciseNumbers, resultsOpen, totalOf } from './content.js';
import { anonymousName, gradingOf, partOf } from './plan.js';
import { autoMark, finishOver } from './work.js';
import { caseForStudent, judged, type Results } from './results.js';
import { activityNamer } from './setup.js';

export { activityNamer };

export const ACTIVITY = {
  id: true,
  code: true,
  title: true,
  phase: true,
  /** Where it sits: the outline item it was filed under, and which teaching element of the course it is. */
  nodeId: true,
  element: true,
  kind: true,
  content: true,
  status: true,
  opensAt: true,
  dueAt: true,
  maxMarks: true,
  grading: true,
  plan: true,
  showResults: true,
  questions: { select: { id: true, type: true, answer: true, marks: true, config: true, options: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.LmsActivitySelect;
type Act = Prisma.LmsActivityGetPayload<{ select: typeof ACTIVITY }>;
export const SUB = { id: true, activityId: true, userId: true, attempt: true, status: true, score: true, marks: true, answers: true, results: true, late: true, feedback: true, submittedAt: true } satisfies Prisma.LmsSubmissionSelect;
type Sub = Prisma.LmsSubmissionGetPayload<{ select: typeof SUB }>;
type Answers = Record<string, string | string[]>;
type Prompt = { id: string; prompt: string; difficulty: string | null };

/** A question's marks in a hand-in: what was given by hand, else what it marks itself as (null = still to be marked by hand). */
const markOf = (act: Act, q: Act['questions'][number], s: Sub) => ((s.marks as Record<string, number> | null) ?? {})[q.id] ?? autoMark(q, ((s.answers as Answers | null) ?? {})[q.id], act, ((s.results as Results | null) ?? {})[q.id]);

/** Passed or not (null: no pass mark), and the grade band, for a marked hand-in. */
function outcomeOf(act: Act, s: Sub) {
  const g = gradingOf(act.grading);
  const total = totalOf(act);
  const score = s.score ?? 0;
  const pct = total ? (score / total) * 100 : 0;
  const band = g.bands.find((b, i) => pct >= b.from && (pct < b.to || (i === g.bands.length - 1 && pct <= b.to)))?.label ?? null;
  let passed: boolean | null = null;
  if (g.separate && (g.quizPass != null || g.programPass != null)) {
    const part = (p: 'quiz' | 'program') => act.questions.filter((q) => partOf(act.content, q.type) === p).reduce((n, q) => n + (markOf(act, q, s) ?? 0), 0);
    passed = (g.quizPass == null || part('quiz') >= g.quizPass) && (g.programPass == null || part('program') >= g.programPass);
  } else if (g.pass != null) passed = score >= g.pass;
  return { passed, band };
}

export type Cell = {
  /** MARKED (a try is marked — a later one may wait) · WAITING (handed in, not marked) · RETURNED (sent back to redo). */
  state: 'MARKED' | 'WAITING' | 'RETURNED';
  score: number | null;
  pct: number | null;
  passed: boolean | null;
  band: string | null;
  tries: number;
  waiting: boolean;
  late: boolean;
  at: string;
  /** Questions answered in the try that counts (the best marked, else the latest) — Reports' "Attempted". */
  answered: number;
};

/** How many of its questions a hand-in answered (anything written, picked or uploaded). */
function answeredIn(act: Act, s: Sub) {
  const a = (s.answers as Answers | null) ?? {};
  return act.questions.filter((q) => {
    const v = a[q.id];
    return Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : v != null;
  }).length;
}

/** One student's standing in one exercise from their hand-ins (latest try first). */
export function cellOf(act: Act, subs: Sub[]): Cell | null {
  if (!subs.length) return null;
  const marked = subs.filter((s) => s.status === 'GRADED' && s.score !== null);
  const best = marked.length ? marked.reduce((a, b) => (b.score! > a.score! ? b : a)) : null;
  const total = totalOf(act);
  const o = best ? outcomeOf(act, best) : null;
  return {
    state: best ? 'MARKED' : subs[0]!.status === 'RETURNED' ? 'RETURNED' : 'WAITING',
    score: best?.score ?? null,
    pct: best && total ? best.score! / total : null,
    passed: o?.passed ?? null,
    band: o?.band ?? null,
    tries: subs.length,
    waiting: subs.some((s) => s.status === 'SUBMITTED'),
    late: subs[0]!.late,
    at: subs[0]!.submittedAt.toISOString(),
    answered: answeredIn(act, best ?? subs[0]!),
  };
}

/** Hand-ins by exercise and student, latest try first. */
export function index(subs: Sub[]) {
  const out = new Map<string, Sub[]>();
  for (const s of [...subs].sort((a, b) => b.attempt - a.attempt)) {
    const k = `${s.activityId}:${s.userId}`;
    out.set(k, [...(out.get(k) ?? []), s]);
  }
  return out;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const attendancePct = (rows: Array<{ status: string; _count: { _all: number } }>) => {
  const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
  const all = n('P') + n('A') + n('H');
  return all ? (n('P') + n('H') / 2) / all : null;
};

function exerciseView(act: Act) {
  const g = gradingOf(act.grading);
  return {
    id: act.id,
    code: act.code,
    title: act.title,
    phase: act.phase,
    kind: act.kind,
    /** The course tab (teaching element) it was made under — null for one made without one (a common exercise). */
    element: act.element,
    /** Made on a module or topic (its outline item) — null: common to the whole course. */
    nodeId: act.nodeId,
    /** QUIZ · PROGRAM · COMBINED · OTHER — My grades shows each with its own icon. */
    content: act.content,
    status: act.status,
    /** When it opens — Reports' "Assessment date". */
    opensAt: act.opensAt?.toISOString() ?? null,
    dueAt: act.dueAt?.toISOString() ?? null,
    total: totalOf(act),
    questions: act.questions.length,
    pass: g.separate ? null : (g.pass ?? null),
    partPass: g.separate ? { quiz: g.quizPass ?? null, program: g.programPass ?? null } : null,
    bands: g.bands,
    anonymous: g.anonymous,
  };
}

/**
 * Every outline item's titles from the top — Module › Topic — by its id, so an exercise can say where in the course it
 * sits. One query for the course, however many exercises read from it.
 */
async function trailsOf(courseId: string) {
  const nodes = await prisma.lmsOutlineNode.findMany({ where: { courseId }, select: { id: true, parentId: true, title: true } });
  const by = new Map(nodes.map((n) => [n.id, n]));
  const trail = (nodeId: string | null) => {
    if (!nodeId) return [];
    const out: string[] = [];
    for (let n = by.get(nodeId), i = 0; n && i < 20; n = n.parentId ? by.get(n.parentId) : undefined, i++) out.unshift(n.title);
    return out;
  };
  return trail;
}

/** The whole course: exercises with their numbers, students with theirs, and every cell. */
export async function gradesOf(ctx: Ctx, courseId: string) {
  // Tries that are over count as handed in (work.ts → Answering).
  await finishOver({ activity: { courseId } });
  // All at once — the database is a round trip away; nothing is returned unless the check passes.
  const [a, acts, enrolled, attendance, subs, resources, done, trailOf, numbers] = await Promise.all([
    needCourse(ctx, courseId, 'seeSubmissions', 'You can’t see this course’s grades'),
    prisma.lmsActivity.findMany({ where: { courseId, status: { not: 'DRAFT' } }, select: ACTIVITY, orderBy: [{ phase: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.lmsEnrolment.findMany({ where: { courseId, role: 'STUDENT', ...IN_COURSE }, select: { status: true, user: { select: { id: true, name: true, rollNumber: true, department: { select: { code: true, degree: { select: { shortName: true } } } }, batch: { select: { label: true, degree: { select: { shortName: true } } } }, section: { select: { name: true, department: { select: { code: true, degree: { select: { shortName: true } } } }, batch: { select: { label: true, degree: { select: { shortName: true } } } } } } } } } }),
    prisma.lmsAttendance.groupBy({ by: ['userId', 'status'], where: { courseId }, _count: { _all: true } }),
    prisma.lmsSubmission.findMany({ where: { activity: { courseId, status: { not: 'DRAFT' } }, ...HANDED_IN }, select: SUB }),
    prisma.lmsResource.count({ where: { courseId, visible: true } }),
    prisma.lmsResourceProgress.groupBy({ by: ['userId'], where: { resource: { courseId, visible: true }, doneAt: { not: null } }, _count: { _all: true } }),
    trailsOf(courseId),
    exerciseNumbers(courseId),
  ]);
  const by = index(subs);
  const doneBy = new Map(done.map((d) => [d.userId, d._count._all]));
  const students = enrolled.map((e) => e.user).sort((x, y) => (x.rollNumber ?? '~').localeCompare(y.rollNumber ?? '~') || x.name.localeCompare(y.name));
  const statusOf = new Map(enrolled.map((e) => [e.user.id, e.status]));
  const cells = students.map((u) => acts.map((x) => cellOf(x, by.get(`${x.id}:${u.id}`) ?? [])));

  const named = activityNamer(a.course);
  const exercises = acts.map((x, j) => {
    const col = cells.map((row) => row[j]).filter((c): c is Cell => !!c);
    const marked = col.filter((c) => c.score !== null);
    const pcts = marked.map((c) => c.pct ?? 0);
    const waiting = col.filter((c) => c.waiting).length;
    return {
      ...exerciseView(x),
      /** Its number in the course: Assessment 1, 2 … or, in another tab, Practice 1, Practical 2 … (exerciseNumbers). */
      seq: numbers.get(x.id) ?? null,
      /** The course tab it's listed under (activityNamer). */
      activity: named.name(x),
      /** Module › Topic — where it sits in the course, for the breadcrumbs over its marks. */
      trail: trailOf(x.nodeId),
      students: students.length,
      handedIn: col.length,
      marked: marked.length,
      waiting,
      returned: col.filter((c) => c.state === 'RETURNED').length,
      average: mean(pcts),
      highest: marked.length ? Math.max(...marked.map((c) => c.score!)) : null,
      lowest: marked.length ? Math.min(...marked.map((c) => c.score!)) : null,
      passed: marked.filter((c) => c.passed === true).length,
      failed: marked.filter((c) => c.passed === false).length,
      /** Anonymous marking still under way: the drill-down doesn't name anyone. */
      hideNames: gradingOf(x.grading).anonymous && waiting > 0,
    };
  });

  return {
    course: { id: a.course.id, code: a.course.code, title: a.course.title },
    can: { export: a.can.exportMarks, grade: a.can.grade },
    /** The course's tabs that have exercises, in its order — Reports' activities. */
    activities: named.order(exercises.map((x) => x.activity)),
    exercises,
    students: students.map((u, i) => {
      const row = cells[i]!;
      const phase = (p: string) => {
        const idx = acts.map((x, j) => (x.phase === p ? j : -1)).filter((j) => j >= 0);
        const done = idx.filter((j) => row[j]);
        return { of: idx.length, handedIn: done.length, marked: done.filter((j) => row[j]!.score !== null).length, average: mean(done.map((j) => row[j]!.pct).filter((p): p is number => p !== null)) };
      };
      const marked = row.map((c, j) => ({ c, total: totalOf(acts[j]!) })).filter((x) => x.c?.score != null);
      const score = marked.reduce((n, x) => n + x.c!.score!, 0);
      const outOf = marked.reduce((n, x) => n + x.total, 0);
      return {
        id: u.id,
        name: u.name,
        number: u.rollNumber,
        /** Degree (B.E., MCA …), branch (department code) and batch — the student's own, else their section's. */
        degree: u.department?.degree?.shortName ?? u.section?.department.degree?.shortName ?? u.batch?.degree.shortName ?? u.section?.batch.degree.shortName ?? null,
        branch: u.department?.code ?? u.section?.department.code ?? null,
        batch: u.batch?.label ?? u.section?.batch.label ?? null,
        section: u.section?.name ?? null,
        status: statusOf.get(u.id) ?? 'ACTIVE',
        iDo: { of: resources, done: doneBy.get(u.id) ?? 0 },
        weDo: phase('WE_DO'),
        youDo: phase('YOU_DO'),
        score,
        outOf,
        average: outOf ? score / outOf : null,
        passed: row.filter((c) => c?.passed === true).length,
        failed: row.filter((c) => c?.passed === false).length,
        attendance: attendancePct(attendance.filter((r) => r.userId === u.id)),
        lastAt: row.reduce<string | null>((m, c) => (c && (!m || c.at > m) ? c.at : m), null),
        cells: row,
      };
    }),
  };
}

// ───────────── One student's questions ─────────────

export const workQuery = z.object({ attempt: z.coerce.number().int().min(1).optional() });

/** A student's hand-in for one exercise, question by question (their best marked try, or the latest, or the one asked for). */
export async function studentWork(ctx: Ctx, courseId: string, activityId: string, userId: string, attempt?: number) {
  const [a, act, prompts, subs, user] = await Promise.all([
    needCourse(ctx, courseId, 'seeSubmissions', 'You can’t see this course’s grades'),
    prisma.lmsActivity.findFirst({ where: { id: activityId, courseId, status: { not: 'DRAFT' } }, select: ACTIVITY }),
    prisma.lmsQuestion.findMany({ where: { activityId }, select: { id: true, prompt: true, difficulty: true } }),
    prisma.lmsSubmission.findMany({ where: { activityId, userId, ...HANDED_IN }, select: { ...SUB, gradedAt: true }, orderBy: { attempt: 'desc' } }),
    prisma.user.findFirst({ where: { id: userId, collegeId: ctx.collegeId }, select: { id: true, name: true, rollNumber: true } }),
  ]);
  if (!act || !user) throw errors.notFound('Exercise or student');
  const cell = cellOf(act, subs);
  const best = subs.filter((s) => s.status === 'GRADED' && s.score !== null).sort((x, y) => y.score! - x.score!)[0];
  const s = (attempt ? subs.find((x) => x.attempt === attempt) : null) ?? best ?? subs[0] ?? null;
  const g = gradingOf(act.grading);
  const hide = g.anonymous && subs.some((x) => x.status === 'SUBMITTED');
  return {
    course: { id: a.course.id, code: a.course.code },
    exercise: exerciseView(act),
    student: hide ? { id: user.id, name: anonymousName(user.id), number: null } : { id: user.id, name: user.name, number: user.rollNumber },
    cell,
    attempts: subs.map((x) => ({ attempt: x.attempt, status: x.status, score: x.score, late: x.late, submittedAt: x.submittedAt.toISOString(), submissionId: x.id })),
    attempt: s ? { attempt: s.attempt, status: s.status, score: s.score, feedback: s.feedback, submissionId: s.id, outcome: s.status === 'GRADED' && s.score !== null ? outcomeOf(act, s) : null, gradedAt: s.gradedAt?.toISOString() ?? null } : null,
    questions: questionsOf(act, prompts, s),
  };
}

export const questionSheetInput = z.object({ users: z.array(z.string().min(1)).min(1).max(1000), exercises: z.array(z.string().min(1)).max(500).optional() });

/**
 * Reports → "With question details" (LMS 10-5-2026's Course Report print): for each picked student and exercise, the
 * questions of the try that counts (best marked, else the latest) — or all unanswered when nothing was handed in.
 */
export async function questionSheet(ctx: Ctx, courseId: string, input: z.infer<typeof questionSheetInput>) {
  const only = input.exercises?.length ? { id: { in: input.exercises } } : {};
  const [, acts, prompts, subs] = await Promise.all([
    needCourse(ctx, courseId, 'seeSubmissions', 'You can’t see this course’s grades'),
    prisma.lmsActivity.findMany({ where: { courseId, status: { not: 'DRAFT' }, ...only }, select: ACTIVITY, orderBy: [{ phase: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.lmsQuestion.findMany({ where: { activity: { courseId, status: { not: 'DRAFT' }, ...only } }, select: { id: true, prompt: true, difficulty: true } }),
    prisma.lmsSubmission.findMany({ where: { activity: { courseId, status: { not: 'DRAFT' }, ...only }, userId: { in: input.users }, ...HANDED_IN }, select: SUB }),
  ]);
  const by = index(subs);
  return {
    rows: acts.flatMap((act) =>
      input.users.map((userId) => {
        const list = by.get(`${act.id}:${userId}`) ?? [];
        const best = list.filter((s) => s.status === 'GRADED' && s.score !== null).sort((x, y) => y.score! - x.score!)[0];
        return { exerciseId: act.id, userId, questions: questionsOf(act, prompts, best ?? list[0] ?? null) };
      }),
    ),
  };
}

/**
 * One try's questions: the marks each got and right / partly / wrong. With `open` false (a student's own try whose results
 * aren't out yet) only whether each was answered.
 */
function questionsOf(act: Act, prompts: Prompt[], s: Sub | null, open = true) {
  const text = new Map(prompts.map((p) => [p.id, p]));
  const answers = (s?.answers as Answers | null) ?? {};
  return act.questions.map((q, i) => {
    const given = answers[q.id];
    const answered = !(given === undefined || given === '' || (Array.isArray(given) && !given.length)) || judged(((s?.results as Results | null) ?? {})[q.id]);
    const got = s && open ? markOf(act, q, s) : null;
    return {
      id: q.id,
      n: i + 1,
      type: q.type,
      prompt: (text.get(q.id)?.prompt ?? '').slice(0, 300),
      difficulty: text.get(q.id)?.difficulty ?? null,
      marks: q.marks,
      got,
      /** RIGHT · PARTLY · WRONG · UNANSWERED · TO_MARK (by hand, not yet) · ANSWERED (results not out yet). */
      result: !s ? 'UNANSWERED' : !open ? (answered ? 'ANSWERED' : 'UNANSWERED') : got === null ? 'TO_MARK' : !answered && got === 0 ? 'UNANSWERED' : got >= q.marks ? 'RIGHT' : got > 0 ? 'PARTLY' : 'WRONG',
    };
  });
}

const TF = [
  { id: 'T', text: 'True' },
  { id: 'F', text: 'False' },
];
const given = (v: string | string[] | undefined) => !(v === undefined || v === '' || (Array.isArray(v) && !v.length));

/**
 * A question of a student's own try in full, for its "Question & answer" (LMS 10-5-2026's QuestionAnswerDrawer): what they
 * answered (their code, their choices marked, their text), its test cases (hidden ones say only whether they passed),
 * the teacher's feedback on it, and how many of their tries answered it. Right answers and test results only once its
 * results are out (`open`).
 */
function answerOf(q: Act['questions'][number], s: Sub, subs: Sub[], open: boolean) {
  const v = ((s.answers as Answers | null) ?? {})[q.id];
  const r = ((s.results as Results | null) ?? {})[q.id];
  const cfg = (q.config ?? {}) as { title?: string; language?: string };
  const options = q.type === 'TRUE_FALSE' ? TF : ((q.options as Array<{ id: string; text: string }> | null) ?? []);
  const chosen = new Set(Array.isArray(v) ? v : v !== undefined ? [v] : []);
  const right = open ? new Set(Array.isArray(q.answer) ? (q.answer as string[]) : q.answer != null ? [String(q.answer)] : []) : null;
  const choice = ['SINGLE', 'MULTIPLE', 'DROPDOWN', 'TRUE_FALSE'].includes(q.type);
  return {
    title: cfg.title?.trim() || null,
    language: q.type === 'CODE' ? (cfg.language ?? null) : null,
    code: q.type === 'CODE' && typeof v === 'string' ? v : null,
    text: !choice && q.type !== 'CODE' && v !== undefined ? (Array.isArray(v) ? v.join(', ') : v) : null,
    options: choice ? options.map((o) => ({ text: o.text, chosen: chosen.has(o.id), right: right ? right.has(o.id) : null })) : [],
    tests: open && judged(r) ? { passed: r.passed, total: r.total, cases: (r.cases ?? []).map(caseForStudent) } : null,
    feedback: r?.feedback ?? null,
    attempts: subs.filter((x) => given(((x.answers as Answers | null) ?? {})[q.id])).length,
  };
}

// ───────────── A student's own ─────────────

export async function myGrades(ctx: Ctx, courseId: string) {
  const a = await courseAccess(ctx, courseId);
  if (a.role !== 'STUDENT') throw errors.forbidden('Only students have grades here');
  await finishOver({ userId: ctx.userId, activity: { courseId } });
  const [acts, subs, attendance, resources, done] = await Promise.all([
    prisma.lmsActivity.findMany({ where: { courseId, status: LIVE_ACTIVITY }, select: ACTIVITY, orderBy: [{ phase: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.lmsSubmission.findMany({ where: { userId: ctx.userId, activity: { courseId }, ...HANDED_IN }, select: SUB }),
    prisma.lmsAttendance.groupBy({ by: ['userId', 'status'], where: { courseId, userId: ctx.userId }, _count: { _all: true } }),
    prisma.lmsResource.count({ where: { courseId, visible: true } }),
    prisma.lmsResourceProgress.count({ where: { userId: ctx.userId, resource: { courseId, visible: true }, doneAt: { not: null } } }),
  ]);
  const by = index(subs);
  const rows = acts.map((x) => {
    const mine = by.get(`${x.id}:${ctx.userId}`) ?? [];
    const cell = cellOf(x, mine);
    const best = mine.filter((s) => s.status === 'GRADED' && s.score !== null).sort((p, q) => q.score! - p.score!)[0];
    const latest = mine.find((s) => s.feedback);
    return { ...exerciseView(x), opensAt: x.opensAt?.toISOString() ?? null, cell, feedback: (best ?? latest)?.feedback ?? null };
  });
  const phase = (p: string) => {
    const list = rows.filter((r) => r.phase === p);
    return { of: list.length, handedIn: list.filter((r) => r.cell).length, marked: list.filter((r) => r.cell?.score != null).length, average: mean(list.map((r) => r.cell?.pct).filter((x): x is number => x != null)) };
  };
  const marked = rows.filter((r) => r.cell?.score != null);
  const score = marked.reduce((n, r) => n + r.cell!.score!, 0);
  const outOf = marked.reduce((n, r) => n + r.total, 0);
  return {
    iDo: { of: resources, done },
    weDo: phase('WE_DO'),
    youDo: phase('YOU_DO'),
    score,
    outOf,
    average: outOf ? score / outOf : null,
    passed: rows.filter((r) => r.cell?.passed === true).length,
    failed: rows.filter((r) => r.cell?.passed === false).length,
    attendance: attendancePct(attendance),
    exercises: rows.map(({ anonymous: _a, ...r }) => r),
  };
}

/**
 * My grades → one exercise: the student's own tries, question by question — the try asked for, else their best marked
 * one, else the latest. A try's marks show as on the exercise itself (once marked, or after the due time when set so);
 * its questions only once they've handed something in.
 */
export async function myWork(ctx: Ctx, courseId: string, activityId: string, attempt?: number) {
  const a = await courseAccess(ctx, courseId);
  if (a.role !== 'STUDENT') throw errors.forbidden('Only students have grades here');
  const [act, subs] = await Promise.all([
    prisma.lmsActivity.findFirst({ where: { id: activityId, courseId, status: LIVE_ACTIVITY }, select: ACTIVITY }),
    prisma.lmsSubmission.findMany({ where: { activityId, userId: ctx.userId, ...HANDED_IN }, select: { ...SUB, gradedAt: true }, orderBy: { attempt: 'desc' } }),
  ]);
  if (!act) throw errors.notFound('Exercise');
  const prompts = subs.length ? await prisma.lmsQuestion.findMany({ where: { activityId }, select: { id: true, prompt: true, difficulty: true } }) : [];
  const best = subs.filter((s) => s.status === 'GRADED' && s.score !== null).sort((x, y) => y.score! - x.score!)[0];
  const s = (attempt ? subs.find((x) => x.attempt === attempt) : null) ?? best ?? subs[0] ?? null;
  const open = (x: { status: string }) => resultsOpen(act, x);
  const { anonymous: _a, ...exercise } = exerciseView(act);
  return {
    course: { id: a.course.id, code: a.course.code },
    exercise: { ...exercise, opensAt: act.opensAt?.toISOString() ?? null, showResults: act.showResults },
    cell: cellOf(act, subs),
    attempts: subs.map((x) => ({ attempt: x.attempt, status: x.status, score: open(x) ? x.score : null, late: x.late, submittedAt: x.submittedAt.toISOString() })),
    attempt: s
      ? {
          attempt: s.attempt,
          status: s.status,
          open: open(s),
          score: open(s) ? s.score : null,
          feedback: s.status === 'GRADED' || s.status === 'RETURNED' ? s.feedback : null,
          outcome: open(s) && s.score !== null ? outcomeOf(act, s) : null,
          late: s.late,
          submittedAt: s.submittedAt.toISOString(),
          gradedAt: s.gradedAt?.toISOString() ?? null,
        }
      : null,
    // Each with its answer in full (answerOf) — the grades page's "Question & answer".
    questions: s ? questionsOf(act, prompts, s, open(s)).map((x, i) => ({ ...x, prompt: prompts.find((p) => p.id === x.id)?.prompt ?? x.prompt, ...answerOf(act.questions[i]!, s, subs, open(s)) })) : [],
  };
}
