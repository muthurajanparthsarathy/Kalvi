/**
 * LMS — course feedback. A course's teachers put feedback forms to its students — at the beginning, middle or end of the
 * course, or any time: rating questions on the form's scale (numbers, stars or emoji, labelled at the ends) and text
 * questions, grouped into categories (Teaching, Content …), some required. Published, a form takes answers from its
 * opening to its closing, plus any grace days; each student answers once. Results: how many answered, the average on
 * each question and category, how the ratings split, and every comment — never who said what on an anonymous form
 * (who answered is kept only so nobody answers twice).
 *
 * Who: forms are made and changed by whoever edits the course (its outline); results are seen by them and by whoever
 * marks its work. Active and completed students answer.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { actor, bad, courseAccess, needCourse, optText, settingsOf, type CourseAccess, type Ctx } from './common.js';

export const TERMS = ['BEGINNING', 'MID', 'END', 'OTHER'] as const;
const STYLES = ['NUMBER', 'STAR', 'EMOJI'] as const;
/** Students who answer feedback. */
const ANSWERING = ['ACTIVE', 'COMPLETED'];
const MAX_TEXT = 500;

export const scaleInput = z
  .object({
    style: z.enum(STYLES).default('NUMBER'),
    min: z.coerce.number().int().min(0).max(1).default(1),
    max: z.coerce.number().int().min(2).max(10).default(5),
    minLabel: optText(40),
    maxLabel: optText(40),
  })
  // Stars and emoji count from 1; emoji come five to a scale.
  .transform((v) => (v.style === 'EMOJI' ? { ...v, min: 1, max: 5 } : v.style === 'STAR' ? { ...v, min: 1 } : v));
export type Scale = z.infer<typeof scaleInput>;
const DEFAULT_SCALE: Scale = { style: 'NUMBER', min: 1, max: 5, minLabel: 'Poor', maxLabel: 'Excellent' };

const questionInput = z.object({
  id: z.string().trim().min(1).max(20),
  kind: z.enum(['RATING', 'TEXT']),
  text: z.string().trim().min(1, 'Write the question').max(MAX_TEXT),
  category: optText(60),
  required: z.boolean().default(true),
});
type Question = z.infer<typeof questionInput>;

const when = z
  .string()
  .datetime({ offset: true, message: 'Pick a date and time' })
  .nullish()
  .transform((v) => (v ? new Date(v) : null));

export const formInput = z
  .object({
    title: z.string().trim().min(1, 'Give it a title').max(120),
    term: z.enum(TERMS).default('END'),
    description: optText(1000),
    scale: scaleInput.default(DEFAULT_SCALE),
    questions: z.array(questionInput).min(1, 'Add at least one question').max(60),
    opensAt: when,
    closesAt: when,
    graceDays: z.coerce.number().int().min(0).max(30).default(0),
    anonymous: z.boolean().default(false),
    /** It publishes itself at `opensAt` and stops taking answers at `closesAt` — staff can still publish or close it by hand. */
    autoPublish: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (v.opensAt && v.closesAt && v.closesAt <= v.opensAt) c.addIssue({ code: 'custom', path: ['closesAt'], message: 'Closes after it opens' });
    if (v.autoPublish && !v.opensAt) c.addIssue({ code: 'custom', path: ['opensAt'], message: 'Give a start time — it publishes itself then' });
    const ids = v.questions.map((q) => q.id);
    if (new Set(ids).size !== ids.length) c.addIssue({ code: 'custom', path: ['questions'], message: 'Two questions share an id' });
  });
export type FormInput = z.infer<typeof formInput>;

const scaleOf = (v: unknown): Scale => {
  const r = scaleInput.safeParse(v ?? {});
  return r.success ? r.data : DEFAULT_SCALE;
};
const questionsOf = (v: unknown): Question[] => {
  const r = z.array(questionInput).safeParse(v ?? []);
  return r.success ? r.data : [];
};

type Row = Prisma.LmsFeedbackFormGetPayload<{ include: { _count: { select: { responses: true } } } }>;

/**
 * A form's status, as it is kept: DRAFT (being written) · SCHEDULED (it publishes itself at its start time and stops at
 * its end time) · PUBLISHED (published by hand, now) · CLOSED (switched off by hand). SCHEDULED and PUBLISHED read the
 * same from here on — the dates say when answers are taken either way; the difference is only how it got there, so
 * staff can tell a form that will go out by itself from one someone put out.
 */
const LIVE_STATUS = ['SCHEDULED', 'PUBLISHED'];
/** Where a form stands now: DRAFT · UPCOMING · OPEN · GRACE (closed, late answers still taken) · ENDED · CLOSED (by hand). */
function stateOf(f: Pick<Row, 'status' | 'opensAt' | 'closesAt' | 'graceDays'>, now = clock.now()) {
  if (f.status === 'DRAFT') return 'DRAFT' as const;
  if (f.status === 'CLOSED') return 'CLOSED' as const;
  if (f.opensAt && now < f.opensAt) return 'UPCOMING' as const;
  if (f.closesAt && now > f.closesAt) return now <= clock.addDays(f.closesAt, f.graceDays) ? ('GRACE' as const) : ('ENDED' as const);
  return 'OPEN' as const;
}
const answerable = (state: ReturnType<typeof stateOf>) => state === 'OPEN' || state === 'GRACE';

function formView(f: Row) {
  const questions = questionsOf(f.questions);
  return {
    id: f.id,
    title: f.title,
    term: f.term,
    description: f.description,
    status: f.status,
    state: stateOf(f),
    /** It goes out by itself at its start time, and stops at its end time. */
    autoPublish: f.status === 'SCHEDULED',
    scale: scaleOf(f.scale),
    questions,
    opensAt: f.opensAt?.toISOString() ?? null,
    closesAt: f.closesAt?.toISOString() ?? null,
    lateUntil: f.closesAt && f.graceDays ? clock.addDays(f.closesAt, f.graceDays).toISOString() : null,
    graceDays: f.graceDays,
    anonymous: f.anonymous,
    responses: f._count.responses,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

const canManage = (a: CourseAccess) => a.can.manageFeedback;
const canSeeResults = (a: CourseAccess) => a.can.seeFeedback;

async function formOr404(ctx: Ctx, id: string) {
  const f = await prisma.lmsFeedbackForm.findFirst({ where: { id, collegeId: ctx.collegeId }, include: { _count: { select: { responses: true } } } });
  if (!f) throw errors.notFound('Feedback form');
  return f;
}

/** A course's forms: all of them for its staff (with how many answered); published ones for its students (and whether they have). */
export async function listForms(ctx: Ctx, courseId: string) {
  const [a, rows, expected] = await Promise.all([
    courseAccess(ctx, courseId),
    prisma.lmsFeedbackForm.findMany({ where: { courseId }, include: { _count: { select: { responses: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.lmsEnrolment.count({ where: { courseId, role: 'STUDENT', status: { in: ANSWERING } } }),
  ]);
  const staff = canSeeResults(a);
  const forms = staff ? rows : rows.filter((f) => f.status !== 'DRAFT');
  const mine = !staff && forms.length ? await prisma.lmsFeedbackResponse.findMany({ where: { userId: ctx.userId, formId: { in: forms.map((f) => f.id) } }, select: { formId: true, submittedAt: true } }) : [];
  const answeredAt = new Map(mine.map((m) => [m.formId, m.submittedAt.toISOString()]));
  return {
    can: { manage: canManage(a), results: staff, answer: a.role === 'STUDENT' && !!a.status && ANSWERING.includes(a.status) },
    expected,
    items: forms.map((f) => {
      const v = formView(f);
      // Students see the questions when they answer (getForm), not in the list.
      return staff ? v : { ...v, questions: [], responses: 0, answeredAt: answeredAt.get(f.id) ?? null };
    }),
  };
}

/** One form to answer (students: published ones) or to change (staff), with the student's own answers if they've sent them. */
export async function getForm(ctx: Ctx, id: string) {
  const f = await formOr404(ctx, id);
  const a = await courseAccess(ctx, f.courseId);
  if (!canSeeResults(a) && f.status === 'DRAFT') throw errors.notFound('Feedback form');
  const mine = a.role === 'STUDENT' ? await prisma.lmsFeedbackResponse.findUnique({ where: { formId_userId: { formId: id, userId: ctx.userId } }, select: { answers: true, submittedAt: true } }) : null;
  return { ...formView(f), courseId: f.courseId, mine: mine ? { answers: mine.answers as Record<string, number | string>, submittedAt: mine.submittedAt.toISOString() } : null };
}

/**
 * What a save leaves the status as. "Publish automatically" on means SCHEDULED: nobody has to come back and press
 * Publish — the start time does it, and the end time stops it. Turning it off puts a form that was only scheduled
 * back to a draft. A form published or closed by hand stays that way until the toggle is used again.
 */
const statusAfterSave = (v: FormInput, was: string) => (v.autoPublish ? 'SCHEDULED' : was === 'SCHEDULED' ? 'DRAFT' : was);

const dataOf = (v: FormInput) => ({
  title: v.title,
  term: v.term,
  description: v.description,
  scale: v.scale as unknown as Prisma.InputJsonValue,
  questions: v.questions as unknown as Prisma.InputJsonValue,
  opensAt: v.opensAt,
  closesAt: v.closesAt,
  graceDays: v.graceDays,
  anonymous: v.anonymous,
});

const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * A form just went out — published now, or set to publish itself at its start time: everyone who answers it is told,
 * in their inbox and as a live pop-up, with a link straight to the course's feedback under My courses. Only from a
 * published course, only while LMS → Settings sends students notices, and never to whoever put it out.
 */
async function tellStudents(ctx: Ctx, f: { title: string; opensAt: Date | null; closesAt: Date | null; anonymous: boolean }, course: { id: string; code: string; title: string; status: string }, scheduled: boolean) {
  if (course.status !== 'PUBLISHED' || !(await settingsOf(ctx.collegeId)).notifyStudents) return;
  const students = await prisma.lmsEnrolment.findMany({ where: { courseId: course.id, role: 'STUDENT', status: { in: ANSWERING } }, select: { userId: true } });
  const userIds = students.map((s) => s.userId).filter((id) => id !== ctx.userId);
  const opens = scheduled ? day(f.opensAt) : null;
  const closes = day(f.closesAt);
  await notify({
    collegeId: ctx.collegeId,
    moduleKey: 'lms',
    eventKey: 'lms.feedback',
    userIds,
    title: `Feedback: ${f.title}`,
    body: `${course.code} · ${course.title}${opens ? ` — opens ${opens}` : ''}${closes ? ` — open till ${closes}` : ''}${f.anonymous ? ' (anonymous)' : ''}`,
    href: `/lms/my/${course.id}/feedback`,
  }).catch(() => null);
}

export async function createForm(ctx: Ctx, courseId: string, v: FormInput) {
  const a = await needCourse(ctx, courseId, 'manageFeedback', 'You can’t add feedback forms to this course');
  const status = statusAfterSave(v, 'DRAFT');
  const f = await prisma.lmsFeedbackForm.create({ data: { collegeId: ctx.collegeId, courseId, createdById: ctx.userId, status, ...dataOf(v) } });
  await audit(actor(ctx), { action: 'create', entityType: 'lms_course', entityId: courseId, summary: `added the feedback form “${v.title}” to ${a.course.code}` });
  // Made to publish itself: its students hear about it now, with the day it opens.
  if (LIVE_STATUS.includes(status)) await tellStudents(ctx, v, a.course, status === 'SCHEDULED');
  return { id: f.id };
}

/** Change a form. Once answers are in, its questions, scale and anonymity stay as they were answered. */
export async function updateForm(ctx: Ctx, id: string, v: FormInput) {
  const f = await formOr404(ctx, id);
  const a = await needCourse(ctx, f.courseId, 'manageFeedback', 'You can’t change this course’s feedback forms');
  if (f._count.responses) {
    const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
    if (!same(questionsOf(f.questions), v.questions)) throw bad('questions', 'Answers are in — the questions can’t change now');
    if (!same(scaleOf(f.scale), v.scale)) throw bad('scale', 'Answers are in — the rating scale can’t change now');
    if (f.anonymous !== v.anonymous) throw bad('anonymous', 'Answers are in — whether it’s anonymous can’t change now');
  }
  const status = statusAfterSave(v, f.status);
  await prisma.lmsFeedbackForm.update({ where: { id }, data: { status, ...dataOf(v) } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: f.courseId, summary: `changed the feedback form “${v.title}” in ${a.course.code}` });
  // The save itself put it out (its dates were given to it, say): its students hear about it, as they would from Publish.
  if (LIVE_STATUS.includes(status) && !LIVE_STATUS.includes(f.status)) await tellStudents(ctx, v, a.course, status === 'SCHEDULED');
  return { ok: true };
}

export const statusInput = z.object({ status: z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'CLOSED']) });

/**
 * Publish now, hand it back to its start time (SCHEDULED), close, reopen — or back to a draft while nobody has
 * answered. Whatever the schedule says, staff can put a form out or take it down at any time from here.
 */
export async function setStatus(ctx: Ctx, id: string, status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'CLOSED') {
  const f = await formOr404(ctx, id);
  const a = await needCourse(ctx, f.courseId, 'manageFeedback', 'You can’t change this course’s feedback forms');
  if (status === 'DRAFT' && f._count.responses) throw bad('status', 'Answers are in — close it instead');
  if (LIVE_STATUS.includes(status) && !questionsOf(f.questions).length) throw bad('status', 'Add a question first');
  if (status === 'SCHEDULED' && !f.opensAt) throw bad('status', 'Give it a start time first — that’s when it publishes itself');
  await prisma.lmsFeedbackForm.update({ where: { id }, data: { status } });
  const said = status === 'PUBLISHED' ? (f.status === 'CLOSED' ? 'reopened' : 'published') : status === 'SCHEDULED' ? 'set to publish itself at its start time' : status === 'CLOSED' ? 'closed' : 'unpublished';
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: f.courseId, summary: `${said} the feedback form “${f.title}” in ${a.course.code}` });
  // Out it goes — from a draft, from closed, or handed to its start time: its students are told each time it goes live.
  if (LIVE_STATUS.includes(status) && !LIVE_STATUS.includes(f.status)) await tellStudents(ctx, f, a.course, status === 'SCHEDULED');
  return { ok: true };
}

export async function removeForm(ctx: Ctx, id: string) {
  const f = await formOr404(ctx, id);
  const a = await needCourse(ctx, f.courseId, 'manageFeedback', 'You can’t change this course’s feedback forms');
  await prisma.lmsFeedbackForm.delete({ where: { id } });
  await audit(actor(ctx), { action: 'delete', entityType: 'lms_course', entityId: f.courseId, summary: `removed the feedback form “${f.title}” from ${a.course.code}${f._count.responses ? ` (with ${f._count.responses} answers)` : ''}` });
  return { ok: true };
}

// ───────────── Answering ─────────────

export const answerInput = z.object({ answers: z.record(z.string().max(20), z.union([z.number(), z.string().max(MAX_TEXT + 50)])) });

/** A student's answers — once, while the form takes them. */
export async function answer(ctx: Ctx, id: string, v: z.infer<typeof answerInput>) {
  const f = await formOr404(ctx, id);
  const a = await courseAccess(ctx, f.courseId);
  if (a.role !== 'STUDENT' || !a.status || !ANSWERING.includes(a.status)) throw errors.forbidden('Only the course’s students answer its feedback');
  const state = stateOf(f);
  if (!answerable(state)) throw bad('answers', state === 'UPCOMING' ? 'It isn’t open yet' : 'It’s closed — answers aren’t taken now');
  if (await prisma.lmsFeedbackResponse.findUnique({ where: { formId_userId: { formId: id, userId: ctx.userId } }, select: { id: true } })) throw bad('answers', 'You’ve answered this one already');
  const scale = scaleOf(f.scale);
  const out: Record<string, number | string> = {};
  for (const q of questionsOf(f.questions)) {
    const given = v.answers[q.id];
    const empty = given === undefined || given === null || (typeof given === 'string' && !given.trim());
    if (empty) {
      if (q.required) throw bad(`answers.${q.id}`, 'Answer this one');
      continue;
    }
    if (q.kind === 'RATING') {
      const n = Number(given);
      if (!Number.isInteger(n) || n < scale.min || n > scale.max) throw bad(`answers.${q.id}`, `Pick ${scale.min} to ${scale.max}`);
      out[q.id] = n;
    } else {
      const t = String(given).trim();
      if (t.length > MAX_TEXT) throw bad(`answers.${q.id}`, `Up to ${MAX_TEXT} characters`);
      out[q.id] = t;
    }
  }
  try {
    await prisma.lmsFeedbackResponse.create({ data: { collegeId: ctx.collegeId, formId: id, userId: ctx.userId, answers: out as Prisma.InputJsonValue } });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') throw bad('answers', 'You’ve answered this one already');
    throw e;
  }
  return { ok: true };
}

// ───────────── Results ─────────────

/** A stable, meaningless order for an anonymous form's answers (not the order they came in). */
const scramble = (id: string) => [...id].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

export async function results(ctx: Ctx, id: string) {
  const f = await formOr404(ctx, id);
  const a = await courseAccess(ctx, f.courseId);
  if (!canSeeResults(a)) throw errors.forbidden('You can’t see this course’s feedback');
  const [rows, students] = await Promise.all([
    prisma.lmsFeedbackResponse.findMany({ where: { formId: id }, select: { id: true, answers: true, submittedAt: true, user: { select: { id: true, name: true, rollNumber: true } } }, orderBy: { submittedAt: 'asc' } }),
    prisma.lmsEnrolment.findMany({ where: { courseId: f.courseId, role: 'STUDENT', status: { in: ANSWERING } }, select: { user: { select: { id: true, name: true, rollNumber: true } } } }),
  ]);
  const scale = scaleOf(f.scale);
  const qs = questionsOf(f.questions);
  const responses = f.anonymous ? [...rows].sort((x, y) => scramble(x.id) - scramble(y.id)) : rows;
  const value = (r: (typeof rows)[number], q: Question) => (r.answers as Record<string, number | string>)[q.id];
  const questions = qs.map((q) => {
    if (q.kind === 'RATING') {
      const got = responses.map((r) => value(r, q)).filter((x): x is number => typeof x === 'number');
      const counts = Array.from({ length: scale.max - scale.min + 1 }, (_, i) => ({ value: scale.min + i, count: got.filter((x) => x === scale.min + i).length }));
      return { ...q, answered: got.length, average: avg(got), counts, comments: [] as Array<{ text: string; name: string | null }> };
    }
    const comments = responses.map((r) => ({ text: value(r, q), name: f.anonymous ? null : `${r.user.name}${r.user.rollNumber ? ` (${r.user.rollNumber})` : ''}` })).filter((c): c is { text: string; name: string | null } => typeof c.text === 'string' && !!c.text);
    return { ...q, answered: comments.length, average: null, counts: [], comments };
  });
  // Each category's average over its rating questions' answers.
  const cats = new Map<string, number[]>();
  for (const q of qs.filter((x) => x.kind === 'RATING')) {
    const k = q.category || 'General';
    cats.set(k, [...(cats.get(k) ?? []), ...responses.map((r) => value(r, q)).filter((x): x is number => typeof x === 'number')]);
  }
  const all = [...cats.values()].flat();
  const answered = new Set(rows.map((r) => r.user.id));
  return {
    form: { ...formView(f), courseId: f.courseId },
    course: { code: a.course.code, title: a.course.title },
    expected: students.length,
    answered: rows.length,
    average: avg(all),
    categories: [...cats].map(([name, xs]) => ({ name, average: avg(xs), answers: xs.length })),
    questions,
    // Who answered and who hasn't: only when it isn't anonymous.
    people: f.anonymous
      ? null
      : {
          answered: rows.map((r) => ({ id: r.user.id, name: r.user.name, number: r.user.rollNumber, at: r.submittedAt.toISOString() })),
          waiting: students
            .map((s) => s.user)
            .filter((u) => !answered.has(u.id))
            .map((u) => ({ id: u.id, name: u.name, number: u.rollNumber }))
            .sort((x, y) => (x.number ?? '~').localeCompare(y.number ?? '~')),
        },
    // Every response, for the CSV (no names or times on an anonymous form).
    rows: responses.map((r) => ({ name: f.anonymous ? null : r.user.name, number: f.anonymous ? null : r.user.rollNumber, at: f.anonymous ? null : r.submittedAt.toISOString(), answers: r.answers as Record<string, number | string> })),
  };
}

// ───────────── For My courses ─────────────

/** What a card goes by: the published forms taking answers now, and how many of them this student still owes. */
export type FeedbackStanding = { open: number; toAnswer: number };

/**
 * My courses: each of these courses' published feedback for this student — the forms taking answers right now (open,
 * or in their grace days) and how many of those they haven't answered. A course whose feedback is all answered, shut
 * or not yet open is left out, so its card shows no Feedback button.
 */
export async function studentFeedback(userId: string, courseIds: string[]) {
  const out = new Map<string, FeedbackStanding>();
  if (!courseIds.length) return out;
  const forms = await prisma.lmsFeedbackForm.findMany({
    where: { courseId: { in: courseIds }, status: { in: LIVE_STATUS } },
    select: { id: true, courseId: true, status: true, opensAt: true, closesAt: true, graceDays: true },
  });
  const open = forms.filter((f) => answerable(stateOf(f)));
  if (!open.length) return out;
  const mine = await prisma.lmsFeedbackResponse.findMany({ where: { userId, formId: { in: open.map((f) => f.id) } }, select: { formId: true } });
  const answered = new Set(mine.map((m) => m.formId));
  for (const f of open) {
    const s = out.get(f.courseId) ?? { open: 0, toAnswer: 0 };
    s.open += 1;
    if (!answered.has(f.id)) s.toAnswer += 1;
    out.set(f.courseId, s);
  }
  return out;
}
