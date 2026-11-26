/**
 * Test your skill — LMS 10-5-2026's "Test Your Skills", on an outline item's Test your skill tab: the item's own pool of
 * questions, added straight onto the tab (written there, or picked from the course's other questions), with no exercise
 * around them and no settings. Students take them all at once on the page — a try, marked here — and see their score,
 * passed at 70%, and each question's right answer and explanation; they may try again as often as they like.
 *
 * Unlike LMS (where nothing is kept and the browser marks it, answers in hand): the server marks it, so the answers reach
 * students only after they hand in; and each student's try is kept (LmsSkillAttempt) — their best shows, and a tried tab
 * counts as done. Questions are stored and checked as an exercise's are (questions.ts), all or nothing per question as
 * LMS marks them, one mark each.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { errors } from '../../lib/errors.js';
import { actor, courseAccess, needCourse, type Ctx } from './common.js';
import { questionData, questionInput, questionView, type QuestionInput } from './questions.js';
import { forCourseWhere, promptKey } from './bank.js';
import { autoMark } from './work.js';

/** The kinds a skill test takes — LMS's: choices, true / false, a short answer, a number, matching and ordering (no programs, files or essays). */
export const SKILL_TYPES = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'DROPDOWN', 'SHORT', 'NUMERIC', 'MATCHING', 'ORDERING'] as const;
/** Passed: 70% and over (LMS's fixed passing score). */
export const SKILL_PASS = 70;
/** Marked by the server's own rules — no exercise plan behind them. */
const NO_PLAN = { plan: {} };

const bad = (message: string) => errors.badRequest(message);

async function nodeOr404(courseId: string, nodeId: string) {
  const n = await prisma.lmsOutlineNode.findFirst({ where: { id: nodeId, courseId }, select: { id: true, title: true } });
  if (!n) throw errors.notFound('Outline item');
  return n;
}

const pool = (courseId: string, nodeId: string) => prisma.lmsSkillQuestion.findMany({ where: { courseId, nodeId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });

/** A question for the pool: one the skill test takes, written out fully (as an exercise's question is checked), one mark. */
export const skillQuestionInput = questionInput.superRefine((v, c) => {
  if (!(SKILL_TYPES as readonly string[]).includes(v.type)) c.addIssue({ code: 'custom', path: ['type'], message: 'Test your skill takes choices, true / false, short answers, numbers, matching and ordering' });
  if (v.type === 'SHORT' && !(Array.isArray(v.answer) ? v.answer.some((x) => x.trim()) : typeof v.answer === 'string' && v.answer.trim())) c.addIssue({ code: 'custom', path: ['answer'], message: 'Give the expected answer' });
});
const dataOf = (v: QuestionInput) => ({ ...questionData(v), marks: 1, required: false });

/**
 * The item's Test your skill. Staff: every question with its answer. A student: the questions without answers, and their
 * own tries — how many, their best and their last.
 */
export async function skillTest(ctx: Ctx, courseId: string, nodeId: string) {
  const a = await courseAccess(ctx, courseId);
  await nodeOr404(courseId, nodeId);
  const rows = await pool(courseId, nodeId);
  const staff = a.can.staff;
  const questions = await Promise.all(rows.map(async (q) => ({ ...(await questionView(q, { withAnswers: staff, staff })), ...(staff ? { createdAt: q.createdAt.toISOString(), updatedAt: q.updatedAt.toISOString() } : {}) })));
  if (staff) {
    // Who has tried it: students of the course with a try in.
    const tried = await prisma.lmsSkillAttempt.groupBy({ by: ['userId'], where: { courseId, nodeId } });
    return { staff: true, pass: SKILL_PASS, questions, tried: tried.length, mine: null };
  }
  const tries = await prisma.lmsSkillAttempt.findMany({ where: { courseId, nodeId, userId: ctx.userId }, orderBy: { createdAt: 'desc' }, select: { score: true, total: true, correct: true, questions: true, passed: true, createdAt: true } });
  const view = (t: (typeof tries)[number]) => ({ score: t.score, total: t.total, correct: t.correct, questions: t.questions, pct: t.total ? Math.round((t.score / t.total) * 100) : 0, passed: t.passed, at: t.createdAt.toISOString() });
  const best = tries.reduce<(typeof tries)[number] | null>((b, t) => (!b || t.score / (t.total || 1) > b.score / (b.total || 1) ? t : b), null);
  return { staff: false, pass: SKILL_PASS, questions, tried: null, mine: { tries: tries.length, best: best ? view(best) : null, last: tries[0] ? view(tries[0]) : null } };
}

export async function addSkillQuestion(ctx: Ctx, courseId: string, nodeId: string, v: QuestionInput) {
  const a = await needCourse(ctx, courseId, 'addActivities', 'You can’t add questions to this course');
  const n = await nodeOr404(courseId, nodeId);
  const last = await prisma.lmsSkillQuestion.findFirst({ where: { courseId, nodeId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const q = await prisma.lmsSkillQuestion.create({ data: { collegeId: ctx.collegeId, courseId, nodeId, ...dataOf(v), sortOrder: (last?.sortOrder ?? -1) + 1, createdById: ctx.userId } });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_skill_question', entityId: q.id, summary: `added a Test your skill question to “${n.title}” in ${a.course.code}` });
  return { id: q.id };
}

export async function updateSkillQuestion(ctx: Ctx, courseId: string, nodeId: string, id: string, v: QuestionInput) {
  const a = await needCourse(ctx, courseId, 'editActivities', 'You can’t change this course’s questions');
  const n = await nodeOr404(courseId, nodeId);
  const was = await prisma.lmsSkillQuestion.findFirst({ where: { id, courseId, nodeId }, select: { id: true } });
  if (!was) throw errors.notFound('Question');
  await prisma.lmsSkillQuestion.update({ where: { id }, data: dataOf(v) });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_skill_question', entityId: id, summary: `changed a Test your skill question of “${n.title}” in ${a.course.code}` });
  return { id };
}

export const skillIds = z.object({ ids: z.array(z.string().trim().min(1).max(40)).min(1, 'Pick at least one').max(500) });

export async function deleteSkillQuestions(ctx: Ctx, courseId: string, nodeId: string, ids: string[]) {
  const a = await needCourse(ctx, courseId, 'deleteActivities', 'You can’t remove this course’s questions');
  const n = await nodeOr404(courseId, nodeId);
  const r = await prisma.lmsSkillQuestion.deleteMany({ where: { id: { in: ids }, courseId, nodeId } });
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_skill_question', entityId: nodeId, summary: `removed ${r.count} Test your skill question${r.count === 1 ? '' : 's'} from “${n.title}” in ${a.course.code}` });
  return { removed: r.count };
}

/** Words of a question, for comparing and listing: no markup, spaces folded, lower case. */
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
const sameWords = (a: string, b: string) => plain(a).toLowerCase() === plain(b).toLowerCase();
/** One the server can mark: a short answer needs its accepted answers (an exercise's may have none — marked by hand there). */
const markable = (q: { type: string; answer: unknown }) => q.type !== 'SHORT' || (Array.isArray(q.answer) && q.answer.length > 0);

/**
 * Choose from question bank: the course's own questions — those of its exercises — of the kinds a skill test takes, each
 * with its exercise; `already`: this item's pool has it (the same words, the same kind).
 */
export async function skillBank(ctx: Ctx, courseId: string, nodeId: string) {
  const a = await needCourse(ctx, courseId, 'addActivities', 'You can’t add questions to this course');
  await nodeOr404(courseId, nodeId);
  const [rows, bank, mine] = await Promise.all([
    prisma.lmsQuestion.findMany({
      where: { activity: { courseId }, type: { in: [...SKILL_TYPES] } },
      orderBy: [{ activity: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
      take: 1000,
      select: { id: true, type: true, prompt: true, answer: true, difficulty: true, activity: { select: { id: true, title: true, code: true } } },
    }),
    // The college's own Question bank, as far as this course reaches it (bank.ts forCourseWhere): General, its degree's
    // and its department's, never another department's — and only the kinds a Test your skill can mark.
    prisma.lmsBankQuestion.findMany({
      where: { collegeId: ctx.collegeId, isActive: true, type: { in: [...SKILL_TYPES] }, AND: [forCourseWhere(a.course)] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 1000,
      select: { id: true, type: true, prompt: true, answer: true, difficulty: true, category: true },
    }),
    pool(courseId, nodeId),
  ]);
  const here = (q: { type: string; prompt: string }) => mine.some((m) => m.type === q.type && sameWords(m.prompt, q.prompt));
  // A bank question already copied into one of this course's exercises is offered once, from the bank.
  const fromBank = new Set(bank.filter(markable).map(promptKey));
  return {
    items: [
      ...bank.filter(markable).map((q) => ({ source: 'bank' as const, id: q.id, type: q.type, text: plain(q.prompt).slice(0, 300), difficulty: q.difficulty, from: q.category ?? 'Question bank', already: here(q) })),
      ...rows
        .filter((q) => markable(q) && !fromBank.has(promptKey(q)))
        .map((q) => ({ source: 'course' as const, id: q.id, type: q.type, text: plain(q.prompt).slice(0, 300), difficulty: q.difficulty, from: [q.activity.code, q.activity.title].filter(Boolean).join(' · '), already: here(q) })),
    ],
  };
}

/** Add Selected: the picked questions copied into the item's pool (each its own copy — changing it here leaves the exercise's alone). */
export async function importSkillQuestions(ctx: Ctx, courseId: string, nodeId: string, ids: string[]) {
  const a = await needCourse(ctx, courseId, 'addActivities', 'You can’t add questions to this course');
  const n = await nodeOr404(courseId, nodeId);
  const [picked, fromBank, mine, last] = await Promise.all([
    prisma.lmsQuestion.findMany({ where: { id: { in: ids }, activity: { courseId }, type: { in: [...SKILL_TYPES] } }, orderBy: { sortOrder: 'asc' } }),
    // A bank question comes with no picture: that one stays in the bank, as it does for an exercise's copy.
    prisma.lmsBankQuestion
      .findMany({ where: { id: { in: ids }, collegeId: ctx.collegeId, isActive: true, type: { in: [...SKILL_TYPES] }, AND: [forCourseWhere(a.course)] } })
      .then((rows) => rows.map((r) => ({ ...r, imageKey: null as string | null, imageName: null as string | null }))),
    pool(courseId, nodeId),
    prisma.lmsSkillQuestion.findFirst({ where: { courseId, nodeId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } }),
  ]);
  // Keep the order they were picked in; leave out any the pool has already, whichever it came from.
  const all = new Map<string, (typeof picked)[number] | (typeof fromBank)[number]>([...picked, ...fromBank].map((q) => [q.id, q]));
  const fresh = ids.map((id) => all.get(id)).filter((q): q is NonNullable<typeof q> => !!q && markable(q) && !mine.some((m) => m.type === q.type && sameWords(m.prompt, q.prompt)));
  if (!fresh.length) throw bad('These questions are in this Test your skill already');
  let at = (last?.sortOrder ?? -1) + 1;
  await prisma.lmsSkillQuestion.createMany({
    data: fresh.map((q) => ({
      collegeId: ctx.collegeId,
      courseId,
      nodeId,
      type: q.type,
      prompt: q.prompt,
      options: q.options ?? undefined,
      answer: q.answer ?? undefined,
      marks: 1,
      difficulty: q.difficulty,
      explanation: q.explanation,
      config: q.config ?? undefined,
      required: false,
      imageKey: q.imageKey,
      imageName: q.imageName,
      sortOrder: at++,
      createdById: ctx.userId,
    })),
  });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_skill_question', entityId: nodeId, summary: `added ${fresh.length} question${fresh.length === 1 ? '' : 's'} from the question bank to Test your skill of “${n.title}” in ${a.course.code}` });
  return { added: fresh.length, skipped: ids.length - fresh.length };
}

export const skillCheckInput = z.object({ answers: z.record(z.string(), z.union([z.string().max(2000), z.array(z.string().max(500)).max(50)])).default({}) });

/**
 * Submit: their answers marked here — each question right or wrong, all or nothing (as LMS marks it), one mark each —
 * and every question back with its right answer and explanation for the review. A student's try is kept (Retry makes
 * another); staff checking it keep nothing.
 */
export async function checkSkillTest(ctx: Ctx, courseId: string, nodeId: string, v: z.infer<typeof skillCheckInput>) {
  const a = await courseAccess(ctx, courseId);
  await nodeOr404(courseId, nodeId);
  const rows = await pool(courseId, nodeId);
  if (!rows.length) throw bad('There are no questions here yet');
  let score = 0;
  let total = 0;
  let correct = 0;
  const review = await Promise.all(
    rows.map(async (q) => {
      const given = v.answers[q.id];
      const got = autoMark(q, given, NO_PLAN) ?? 0;
      const ok = got >= q.marks - 1e-9;
      total += q.marks;
      if (ok) {
        score += q.marks;
        correct += 1;
      }
      return { ...(await questionView(q, { withAnswers: true, staff: false })), given: given ?? null, ok };
    }),
  );
  const pct = total ? Math.round((score / total) * 100) : 0;
  const passed = pct >= SKILL_PASS;
  const keep = a.role === 'STUDENT' && a.can.submit;
  if (keep) await prisma.lmsSkillAttempt.create({ data: { collegeId: ctx.collegeId, courseId, nodeId, userId: ctx.userId, answers: v.answers, score, total, correct, questions: rows.length, passed } });
  return { score, total, correct, wrong: rows.length - correct, pct, passed, pass: SKILL_PASS, saved: keep, review };
}
