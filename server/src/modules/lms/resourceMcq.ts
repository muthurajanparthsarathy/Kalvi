/**
 * LMS — MCQs on a resource (LMS 10-5-2026's "Add MCQ"). A teacher adds multiple-choice questions to a resource at a place:
 * a page (a PDF's page, a PowerPoint's slide, a Word document's page — `position` from 1), a second of a video, or after it
 * (position 0 — a note, image, link …). Students meet them as a pop-up when they reach that place; nothing forces them to
 * answer (as LMS).
 *
 * Unlike LMS: the right option and the explanation never reach a student before they answer — the server marks the
 * answer and only then says which was right; every answer is kept (their latest, and how many tries), for every kind of
 * resource, video included; and the questions come back every time the teacher opens the resource.
 *
 * Who: whoever may change the course's resources adds, edits and removes them; the course's students answer them (staff
 * may try one — nothing is recorded); staff see the results.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { errors } from '../../lib/errors.js';
import { actor, bad, courseAccess, needCourse, type Ctx } from './common.js';
import { mcqRule } from './setup.js';

/** Students who are learning in the course (as content.ts): their answers count. */
const LEARNING = ['ACTIVE', 'COMPLETED'];

export const mcqInput = z
  .object({
    /** The page or slide (from 1), the second of a video, or 0: after the resource. */
    position: z.coerce.number().int().min(0).max(100_000),
    question: z.string().trim().min(1, 'Write the question').max(2000, 'Up to 2,000 characters'),
    options: z.array(z.string().trim().max(500, 'Up to 500 characters an option')).min(2).max(6, 'Up to 6 options'),
    /** Which option is right (0-based). */
    correct: z.coerce.number().int().min(0),
    explanation: z.string().trim().max(2000, 'Up to 2,000 characters').nullish(),
  })
  .superRefine((v, c) => {
    // As LMS: at least two options written, and the right one is one of them.
    if (v.options.filter(Boolean).length < 2) c.addIssue({ code: 'custom', path: ['options'], message: 'Write at least 2 options' });
    if (!v.options[v.correct]) c.addIssue({ code: 'custom', path: ['correct'], message: 'Mark the right answer' });
  });
type McqInput = z.infer<typeof mcqInput>;

export const answerInput = z.object({ choice: z.coerce.number().int().min(0) });

/** The resource, in the course — and, for a student, only one they can see. `on`: it has MCQs (its tab ticked for them). */
async function resourceIn(ctx: Ctx, courseId: string, id: string) {
  const [a, r] = await Promise.all([courseAccess(ctx, courseId), prisma.lmsResource.findFirst({ where: { id, courseId }, select: { id: true, title: true, kind: true, visible: true, element: true } })]);
  if (!r || (!r.visible && !a.can.staff)) throw errors.notFound('Resource');
  return { a, r, on: mcqRule(a.course)(r.element) };
}

/** Empty options dropped, the right one's place kept. */
function cleaned(v: McqInput) {
  const kept = v.options.map((text, i) => ({ text, i })).filter((o) => o.text);
  const correct = kept.findIndex((o) => o.i === v.correct);
  if (correct < 0) throw bad('correct', 'Mark the right answer');
  return { position: v.position, question: v.question, options: kept.map((o) => o.text), correct, explanation: v.explanation || null };
}

const place = (kind: string, position: number) => (position === 0 ? 'after it' : kind === 'VIDEO' ? `at ${Math.floor(position / 60)}:${String(position % 60).padStart(2, '0')}` : `on page ${position}`);

/**
 * A resource's MCQs, by place. Staff: everything, with how many of the course's students answered each and got it right.
 * A student: the questions and options only — and, once they've answered one, their answer, whether it was right, the
 * right option and the explanation.
 */
export async function listMcqs(ctx: Ctx, courseId: string, resourceId: string) {
  const { a, on } = await resourceIn(ctx, courseId, resourceId);
  // MCQs off for its tab (course details): a student gets none; staff still see any written, to tidy or keep.
  if (!a.can.staff && !on) return { staff: false as const, items: [] };
  const rows = await prisma.lmsResourceMcq.findMany({ where: { resourceId }, orderBy: [{ position: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] });
  const ids = rows.map((m) => m.id);
  if (a.can.staff) {
    const stats = ids.length
      ? await prisma.lmsResourceMcqAnswer.groupBy({ by: ['mcqId', 'correct'], where: { mcqId: { in: ids }, user: { lmsEnrolments: { some: { courseId, role: 'STUDENT', status: { in: LEARNING } } } } }, _count: { _all: true } })
      : [];
    const tally = (id: string, right?: boolean) => stats.filter((s) => s.mcqId === id && (right === undefined || s.correct === right)).reduce((n, s) => n + s._count._all, 0);
    return {
      staff: true as const,
      items: rows.map((m) => ({ id: m.id, position: m.position, question: m.question, options: m.options, correct: m.correct, explanation: m.explanation, answered: tally(m.id), right: tally(m.id, true) })),
    };
  }
  const mine = ids.length ? await prisma.lmsResourceMcqAnswer.findMany({ where: { userId: ctx.userId, mcqId: { in: ids } }, select: { mcqId: true, choice: true, correct: true, tries: true } }) : [];
  const own = new Map(mine.map((x) => [x.mcqId, x]));
  return {
    staff: false as const,
    items: rows.map((m) => {
      const x = own.get(m.id);
      return {
        id: m.id,
        position: m.position,
        question: m.question,
        options: m.options,
        // Only once they've answered it.
        mine: x ? { choice: x.choice, correct: x.correct, tries: x.tries, answer: m.correct, explanation: m.explanation } : null,
      };
    }),
  };
}

export async function addMcq(ctx: Ctx, courseId: string, resourceId: string, v: McqInput) {
  const a = await needCourse(ctx, courseId, 'editResources', 'You can’t change this course’s resources');
  const { r, on } = await resourceIn(ctx, courseId, resourceId);
  if (!on) throw errors.badRequest('MCQs are off here — tick MCQs for this tab in the course’s details first');
  const data = cleaned(v);
  const last = await prisma.lmsResourceMcq.findFirst({ where: { resourceId, position: data.position }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const m = await prisma.lmsResourceMcq.create({ data: { collegeId: ctx.collegeId, resourceId, ...data, sortOrder: (last?.sortOrder ?? -1) + 1, createdById: ctx.userId }, select: { id: true } });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_resource', entityId: resourceId, summary: `added an MCQ to “${r.title}” (${place(r.kind, data.position)}) in ${a.course.code}` });
  return { id: m.id };
}

async function mcqOf(resourceId: string, id: string) {
  const m = await prisma.lmsResourceMcq.findFirst({ where: { id, resourceId } });
  if (!m) throw errors.notFound('Question');
  return m;
}

/** Change a question. Answers already given keep their mark (a changed right answer doesn't re-mark them). */
export async function updateMcq(ctx: Ctx, courseId: string, resourceId: string, id: string, v: McqInput) {
  const a = await needCourse(ctx, courseId, 'editResources', 'You can’t change this course’s resources');
  const [{ r }] = await Promise.all([resourceIn(ctx, courseId, resourceId), mcqOf(resourceId, id)]);
  const data = cleaned(v);
  await prisma.lmsResourceMcq.update({ where: { id }, data });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_resource', entityId: resourceId, summary: `changed an MCQ on “${r.title}” (${place(r.kind, data.position)}) in ${a.course.code}` });
  return { ok: true };
}

/** Remove a question — and students' answers to it. */
export async function deleteMcq(ctx: Ctx, courseId: string, resourceId: string, id: string) {
  const a = await needCourse(ctx, courseId, 'editResources', 'You can’t change this course’s resources');
  const [{ r }, m] = await Promise.all([resourceIn(ctx, courseId, resourceId), mcqOf(resourceId, id)]);
  await prisma.lmsResourceMcq.delete({ where: { id } });
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_resource', entityId: resourceId, summary: `removed an MCQ from “${r.title}” (${place(r.kind, m.position)}) in ${a.course.code}` });
  return { ok: true };
}

/**
 * Answer a question: the server marks it, keeps a student's answer (their latest, and how many times they answered), and
 * says whether it was right, which option was, and why. Staff trying it get the same reply, and nothing is kept.
 */
export async function answerMcq(ctx: Ctx, courseId: string, resourceId: string, id: string, choice: number) {
  const [{ a, on }, m] = await Promise.all([resourceIn(ctx, courseId, resourceId), mcqOf(resourceId, id)]);
  if (!on) throw errors.badRequest('MCQs are off here');
  if (choice >= m.options.length) throw bad('choice', 'Pick one of the options');
  const correct = choice === m.correct;
  const learning = a.role === 'STUDENT' && !!a.status && LEARNING.includes(a.status);
  if (learning) {
    await prisma.lmsResourceMcqAnswer.upsert({
      where: { mcqId_userId: { mcqId: id, userId: ctx.userId } },
      create: { collegeId: ctx.collegeId, mcqId: id, userId: ctx.userId, choice, correct },
      update: { choice, correct, tries: { increment: 1 } },
    });
  }
  return { correct, answer: m.correct, explanation: m.explanation, saved: learning };
}

/** Each student's MCQ score on a resource (staff): how many of its questions they answered, and got right. */
export async function mcqResults(ctx: Ctx, courseId: string, resourceId: string) {
  await needCourse(ctx, courseId, 'staff', 'You can’t see this course’s progress');
  const { r } = await resourceIn(ctx, courseId, resourceId);
  const [questions, students, answers] = await Promise.all([
    prisma.lmsResourceMcq.count({ where: { resourceId } }),
    prisma.lmsEnrolment.findMany({ where: { courseId, role: 'STUDENT', status: { in: LEARNING } }, select: { user: { select: { id: true, name: true, rollNumber: true } } } }),
    prisma.lmsResourceMcqAnswer.findMany({ where: { mcq: { resourceId } }, select: { userId: true, correct: true } }),
  ]);
  const by = new Map<string, { answered: number; right: number }>();
  for (const x of answers) {
    const t = by.get(x.userId) ?? { answered: 0, right: 0 };
    t.answered += 1;
    if (x.correct) t.right += 1;
    by.set(x.userId, t);
  }
  return {
    resource: { id: r.id, title: r.title, kind: r.kind },
    questions,
    items: students
      .map(({ user: u }) => ({ id: u.id, name: u.name, number: u.rollNumber, answered: by.get(u.id)?.answered ?? 0, right: by.get(u.id)?.right ?? 0 }))
      .sort((x, y) => (x.number ?? '~').localeCompare(y.number ?? '~') || x.name.localeCompare(y.name)),
  };
}
