/**
 * LMS — students hand in We Do / You Do work, staff mark it.
 *
 * Answering, as SmartCliff LMS does it: Start opens a try kept here — saved as they go, its time counted from when it
 * started, carried on after a reload or in another window, and handed in as last saved when it's over (time up, or the
 * exercise closed) even with the browser gone. See "Answering" below.
 *
 * Handing in: an assignment or a program once (changed freely until it's marked, or when it's sent back to redo); a quiz
 * once per try (or as often as they like, with no limit). A program question's code comes with the tests it passed in the
 * student's browser — a guide for the teacher, who marks it, or its marks when the exercise is marked from test cases.
 * Late answers are taken when the activity allows it (until its cut-off), and marked late; every question must be
 * answered when its plan says so (a required question, always). A FILE question's uploads come as `q_<question id>`
 * files, checked against its kinds, number and size. Objective questions (single / multiple choice, dropdown, true /
 * false, short answers with accepted answers, numbers within their tolerance; matching and ordering earn their share of
 * the pairs / places right) are marked straight away; when nothing else needs a person, the work is marked at once. Otherwise it
 * waits in Submissions for whoever marks the course (LMS → Submissions & marks → Edit in their reach, or a course role
 * allowed "grade") — told on each hand-in when the exercise says so; names hidden while its marking is anonymous.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { storage, tenantKey } from '../../services/storage.js';
import { actor, ANSWERING, anyCourse, capsOf, courseAccess, HANDED_IN, IN_COURSE, MAX_FILE, needCourse, optText, reachWhere, settingsOf, type Ctx, type UploadedFile } from './common.js';
import { judgeAnswers } from './code.js';
import { activityOr404, resultsOpen, totalOf, type ActivityRow } from './content.js';
import { anonymousName, gradingOf, notifyOf, planOf, proctorInput, securityOf, testsMarked } from './plan.js';
import { configOf, fileAllowed, filesView, type StoredFile } from './questions.js';
import { judged, type QResult, type Results } from './results.js';

type Answers = Record<string, string | string[]>;
type Question = ActivityRow['questions'][number];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

type Planned = { plan: unknown };
/** Marked by hand: long answers, files, programs (unless marked from their test cases), and short answers with no accepted answers. */
export const manual = (q: Pick<Question, 'type' | 'answer' | 'config'>, act: Planned) =>
  q.type === 'LONG' || q.type === 'FILE' || (q.type === 'CODE' && !testsMarked(act, q)) || (q.type === 'SHORT' && !(Array.isArray(q.answer) && q.answer.length));
const share = (marks: number, right: number, of: number) => (of ? Math.round((marks * right * 100) / of) / 100 : 0);
type Result = QResult;
const json = (v: unknown) => {
  if (typeof v !== 'string' || !v) return v ?? {};
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/**
 * Marks for one question marked automatically (null = marked by hand). All or nothing: multiple choice needs exactly the
 * right set. A program marked from its tests: its share of the tests passed.
 */
export function autoMark(q: Pick<Question, 'type' | 'answer' | 'marks' | 'config' | 'options'>, given: string | string[] | undefined, act: Planned, result?: Result | null): number | null {
  if (manual(q, act)) return null;
  if (given === undefined || given === '' || (Array.isArray(given) && !given.length)) return 0;
  // Run here at hand-in (code.ts): its share of the tests passed, as LMS's Automation scores it (passed ÷ total × its
  // marks, hidden cases counting as much as the rest). Not run (the runner was down): marked by hand.
  if (q.type === 'CODE') return judged(result) ? (result.total ? share(q.marks, result.passed, result.total) : 0) : null;
  if (q.type === 'SINGLE' || q.type === 'TRUE_FALSE' || q.type === 'DROPDOWN') return given === q.answer ? q.marks : 0;
  if (q.type === 'NUMERIC') {
    const n = Number(String(given).trim());
    return Number.isFinite(n) && Math.abs(n - Number(q.answer)) <= (configOf(q).tolerance ?? 0) + 1e-9 ? q.marks : 0;
  }
  // Ordering: the items in their right places · matching: each left side given its own right side.
  if (q.type === 'ORDERING') {
    const right = ((q.options as Array<{ id: string }> | null) ?? []).map((o) => o.id);
    const got = Array.isArray(given) ? given : [];
    return share(q.marks, right.filter((id, i) => got[i] === id).length, right.length);
  }
  if (q.type === 'MATCHING') {
    const pairs = configOf(q).pairs ?? [];
    const got = Array.isArray(given) ? given : [];
    return share(q.marks, pairs.filter((pr, i) => got[i] === pr.id).length, pairs.length);
  }
  if (q.type === 'MULTIPLE') {
    const want = new Set((q.answer as string[] | null) ?? []);
    const got = new Set(Array.isArray(given) ? given : [given]);
    return want.size === got.size && [...want].every((x) => got.has(x)) ? q.marks : 0;
  }
  if (q.type === 'SHORT') return ((q.answer as string[] | null) ?? []).some((x) => norm(x) === norm(String(given))) ? q.marks : 0;
  return null;
}

/** Auto marks, and whether a person still has to mark it. */
function scoreOf(act: Pick<ActivityRow, 'questions' | 'answerText' | 'answerFile' | 'plan'>, answers: Answers, handIn: { text: string | null; file: boolean }, results: Results) {
  let auto = 0;
  let needsPerson = false;
  for (const q of act.questions) {
    const m = autoMark(q, answers[q.id], act, results[q.id]);
    if (m === null) needsPerson = true;
    else auto += m;
  }
  // A written answer or a file is always read by a person; so is an assignment without questions.
  if (handIn.text || handIn.file || !act.questions.length) needsPerson = true;
  return { auto, needsPerson };
}

/** After the questions or marks change: auto marks again, and work that was marked automatically gets its new marks. */
export async function rescore(activityId: string) {
  const act = await prisma.lmsActivity.findUnique({ where: { id: activityId }, include: { questions: true } });
  if (!act) return;
  const subs = await prisma.lmsSubmission.findMany({ where: { activityId, ...HANDED_IN }, select: { id: true, answers: true, results: true, text: true, fileKey: true, status: true, gradedById: true } });
  for (const s of subs) {
    const r = scoreOf(act, (s.answers as Answers | null) ?? {}, { text: s.text, file: !!s.fileKey }, (s.results as Results | null) ?? {});
    const auto = s.status === 'GRADED' && !s.gradedById;
    await prisma.lmsSubmission.update({ where: { id: s.id }, data: { autoScore: r.auto, ...(auto ? (r.needsPerson ? { status: 'SUBMITTED', score: null, gradedAt: null } : { score: r.auto }) : {}) } });
  }
}

// ───────────── Answering: a try kept on the server ─────────────

/**
 * A try being answered, kept as SmartCliff LMS keeps one. Start makes it — a row IN_PROGRESS, started when the row was
 * made — and what the student answers is saved as they go, so a reload, a closed window or a lost connection loses
 * nothing and the time keeps running; Hand in turns it into the hand-in. A timed exercise's try ends when its time is up,
 * and every try when the exercise stops taking answers. A try that's over is handed in as last saved: by the browser at
 * its end — or, the browser gone, here (every few minutes, manifest.ts, and whenever its exercise's tries are read).
 */
/** Handed in this long after its end, a try is still on time: the network, and the browser's clock. */
const GRACE_MS = 30_000;

/** What a try keeps besides its answers (its proctor field, until it's handed in): when its time is up, and what its browser has seen. */
type Live = { endsAt: string | null; tabSwitches: number; copyBlocked: number; fullscreenExits: number };
const liveOf = (v: unknown): Live => {
  const p = (v && typeof v === 'object' ? v : {}) as Partial<Live>;
  return { endsAt: p.endsAt ?? null, tabSwitches: p.tabSwitches ?? 0, copyBlocked: p.copyBlocked ?? 0, fullscreenExits: p.fullscreenExits ?? 0 };
};
type Counts = { tabSwitches?: number; copyBlocked?: number; fullscreenExits?: number };
/** What a try's browser saw: never less than it said before. */
const seenOf = (was: Counts | null, now: Counts) => ({
  tabSwitches: Math.max(was?.tabSwitches ?? 0, now.tabSwitches ?? 0),
  copyBlocked: Math.max(was?.copyBlocked ?? 0, now.copyBlocked ?? 0),
  fullscreenExits: Math.max(was?.fullscreenExits ?? 0, now.fullscreenExits ?? 0),
});

type Timing = Pick<ActivityRow, 'kind' | 'timeLimit' | 'security' | 'dueAt' | 'allowLate' | 'cutOffAt' | 'status'>;
/** Timed: an assessment with a time limit, or an assignment handed in by itself when its time is up. */
const timedOf = (act: Timing) => !!act.timeLimit && (act.kind === 'ASSESSMENT' || securityOf(act.security).autoSubmit);
/** When the exercise stops taking answers: its end time — with late answers on, their cut-off (null: never). */
const closingOf = (act: Timing) => (act.allowLate ? act.cutOffAt : act.dueAt);
/**
 * A try's end as things stand: when its time is up, never after the exercise stops taking answers (as its dates are now —
 * a teacher may move them). `auto`: it's handed in by itself then — at the close always (nothing is taken after it), at
 * the end of its time when the exercise says so (Security → hand in when time is up).
 */
function endOf(act: Timing, live: Live) {
  const limit = live.endsAt ? Date.parse(live.endsAt) : null;
  const closes = closingOf(act)?.getTime() ?? null;
  if (closes !== null && (limit === null || closes <= limit)) return { at: closes, auto: true };
  return { at: limit, auto: limit !== null && securityOf(act.security).autoSubmit };
}
/** Over, so handed in as last saved: the exercise closed, or past its end (and a moment) when that hands it in. */
function over(act: Timing, live: Live, now: number) {
  if (act.status === 'CLOSED') return true;
  const end = endOf(act, live);
  return end.auto && end.at !== null && now > end.at + GRACE_MS;
}

/** Answers are taken at `at`: it's published and open, and not past its end — late answers until their cut-off, when it takes them. */
function takesAnswers(act: ActivityRow, at: Date) {
  if (act.status !== 'PUBLISHED') throw errors.badRequest(act.status === 'CLOSED' ? 'This is closed — answers aren’t taken any more' : act.status === 'INACTIVE' ? 'This isn’t available right now' : 'This isn’t open yet');
  if (act.opensAt && act.opensAt > at) throw errors.badRequest('This isn’t open yet');
  const late = !!act.dueAt && act.dueAt < at;
  if (late && !act.allowLate) throw errors.badRequest('The end time has passed — late answers aren’t taken');
  if (late && act.cutOffAt && act.cutOffAt < at) throw errors.badRequest('The cut-off has passed — answers aren’t taken any more');
}

type Row = { id: string; attempt: number; createdAt: Date; answers: Prisma.JsonValue; results: Prisma.JsonValue; text: string | null; proctor: Prisma.JsonValue };
/** A try, for its window: its answers so far, its time, and the server's clock (the browser's may be off). */
function tryView(act: ActivityRow, row: Row) {
  const live = liveOf(row.proctor);
  const end = endOf(act, live);
  return {
    id: row.id,
    attempt: row.attempt,
    startedAt: row.createdAt.toISOString(),
    endsAt: end.at === null ? null : new Date(end.at).toISOString(),
    autoSubmit: end.auto,
    now: clock.now().toISOString(),
    answers: (row.answers as Answers | null) ?? {},
    results: (row.results as Results | null) ?? {},
    text: row.text,
    counts: { tabSwitches: live.tabSwitches, copyBlocked: live.copyBlocked, fullscreenExits: live.fullscreenExits },
  };
}
/** A try being answered, in brief (the exercise's page and lists: Continue). */
export function answeringOf(act: Timing, row: { id: string; attempt: number; createdAt: Date; proctor: Prisma.JsonValue }) {
  const end = endOf(act, liveOf(row.proctor));
  return { id: row.id, attempt: row.attempt, startedAt: row.createdAt.toISOString(), endsAt: end.at === null ? null : new Date(end.at).toISOString(), autoSubmit: end.auto };
}

/**
 * Start — or carry on with the try already started (another window, a reload): a new one only while it takes answers and
 * with a try left. An assignment being changed starts from what was handed in.
 */
export async function startTry(ctx: Ctx, activityId: string) {
  const act = await activityOr404(ctx, activityId);
  const a = await courseAccess(ctx, act.courseId);
  if (!a.can.submit) throw errors.forbidden('Only the course’s students answer its work');
  await finishOver({ activityId, userId: ctx.userId });
  const mine = await prisma.lmsSubmission.findMany({ where: { activityId, userId: ctx.userId }, orderBy: { attempt: 'desc' } });
  const open = mine.find((s) => s.status === ANSWERING);
  if (open) return tryView(act, open);
  const now = clock.now();
  takesAnswers(act, now);
  const handed = mine.filter((s) => s.status !== ANSWERING);
  if (act.kind === 'ASSESSMENT' && act.attempts > 0 && handed.length >= act.attempts) throw errors.badRequest(act.attempts === 1 ? 'You’ve handed this in already' : `You’ve used all ${act.attempts} tries`);
  if (act.kind !== 'ASSESSMENT' && handed[0]?.status === 'GRADED') throw errors.badRequest('It’s marked already — ask your teacher to send it back if you need to change it');
  const from = act.kind !== 'ASSESSMENT' ? handed[0] : undefined;
  const live: Live = { endsAt: timedOf(act) ? new Date(now.getTime() + act.timeLimit! * 60_000).toISOString() : null, tabSwitches: 0, copyBlocked: 0, fullscreenExits: 0 };
  const asJson = (v: Prisma.JsonValue | undefined) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));
  try {
    const row = await prisma.lmsSubmission.create({
      data: {
        collegeId: ctx.collegeId,
        activityId,
        userId: ctx.userId,
        attempt: (mine[0]?.attempt ?? 0) + 1,
        status: ANSWERING,
        answers: asJson(from?.answers),
        results: asJson(from?.results),
        text: from?.text ?? null,
        proctor: live as Prisma.InputJsonValue,
        submittedAt: now,
      },
    });
    return tryView(act, row);
  } catch (e) {
    // Started twice at once (two windows): the one that got in is the try.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const row = await prisma.lmsSubmission.findFirst({ where: { activityId, userId: ctx.userId, status: ANSWERING } });
      if (row) return tryView(act, row);
    }
    throw e;
  }
}

const answersInput = z.record(z.string().max(40), z.union([z.string().max(100_000), z.array(z.string().max(40)).max(20)]), { message: 'Answers didn’t come through — try again' });
const resultsInput = z.record(z.string().max(40), z.object({ passed: z.number().int().min(0).max(100), total: z.number().int().min(0).max(100) }));
const countsInput = z.object({ tabSwitches: z.coerce.number().int().min(0).max(1000), copyBlocked: z.coerce.number().int().min(0).max(1000), fullscreenExits: z.coerce.number().int().min(0).max(1000) }).partial();

/** Saved as they go (a FILE question's uploads come with the hand-in). */
export const saveInput = z.object({ attempt: z.string().min(1).max(40), answers: answersInput, results: resultsInput.default({}), text: optText(50000), counts: countsInput.optional() });

/** A try's answers so far. Over (time up, or closed): it's handed in as last saved, and the window is told so (409). */
export async function saveTry(ctx: Ctx, activityId: string, v: z.infer<typeof saveInput>) {
  const act = await activityOr404(ctx, activityId);
  const row = await prisma.lmsSubmission.findFirst({ where: { id: v.attempt, activityId, userId: ctx.userId } });
  if (!row) throw errors.notFound('Try');
  if (row.status !== ANSWERING) throw errors.conflict('This try has been handed in');
  const now = clock.now();
  const live = liveOf(row.proctor);
  if (over(act, live, now.getTime())) {
    await handInAsSaved(act, row, now);
    throw errors.conflict(act.status === 'CLOSED' ? 'It was closed — handed in as last saved' : 'Time is up — handed in as last saved');
  }
  const answers = cleanAnswers(act, v.answers);
  const results = cleanResults(act, v.results, answers);
  const { count } = await prisma.lmsSubmission.updateMany({
    where: { id: row.id, status: ANSWERING },
    data: {
      answers: answers as Prisma.InputJsonValue,
      results: Object.keys(results).length ? (results as Prisma.InputJsonValue) : Prisma.DbNull,
      text: act.answerText ? v.text : null,
      proctor: { ...live, ...seenOf(live, v.counts ?? {}) } as Prisma.InputJsonValue,
    },
  });
  if (!count) throw errors.conflict('This try has been handed in');
  const end = endOf(act, live);
  return { savedAt: now.toISOString(), now: now.toISOString(), endsAt: end.at === null ? null : new Date(end.at).toISOString(), autoSubmit: end.auto };
}

/** Tries that are over, handed in as last saved — every few minutes (manifest.ts), and before an exercise's tries are read. */
export async function finishOver(where: Prisma.LmsSubmissionWhereInput = {}) {
  const rows = await prisma.lmsSubmission.findMany({ where: { ...where, status: ANSWERING }, include: { activity: { include: { questions: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } } } });
  const now = clock.now();
  let n = 0;
  for (const row of rows) {
    if (!over(row.activity, liveOf(row.proctor), now.getTime())) continue;
    await handInAsSaved(row.activity, row, now).catch((err: unknown) => logger.error({ err, submission: row.id }, 'could not hand in a try that is over'));
    n += 1;
  }
  return n;
}

/** A try handed in here, as last saved: its time was up with its browser gone, or the exercise stopped taking answers. */
async function handInAsSaved(act: ActivityRow, row: Row & { userId: string; collegeId: string }, now: Date) {
  // An assignment being changed keeps what was handed in: the change itself never was.
  if (act.kind !== 'ASSESSMENT' && (await prisma.lmsSubmission.count({ where: { activityId: act.id, userId: row.userId, ...HANDED_IN } }))) {
    await prisma.lmsSubmission.deleteMany({ where: { id: row.id, status: ANSWERING } });
    return;
  }
  const live = liveOf(row.proctor);
  const end = endOf(act, live).at;
  const at = new Date(end !== null ? Math.min(now.getTime(), end) : now.getTime());
  const late = !!act.dueAt && act.dueAt < at;
  const answers = (row.answers as Answers | null) ?? {};
  const results = await judgeAnswers(act, answers);
  const r = scoreOf(act, answers, { text: row.text, file: false }, results);
  const { count } = await prisma.lmsSubmission.updateMany({
    where: { id: row.id, status: ANSWERING },
    data: {
      status: r.needsPerson ? 'SUBMITTED' : 'GRADED',
      autoScore: r.auto,
      score: r.needsPerson ? null : r.auto,
      marks: Prisma.DbNull,
      late,
      results: Object.keys(results).length ? (results as Prisma.InputJsonValue) : Prisma.DbNull,
      proctor: { ...seenOf(live, {}), forced: 'TIME' },
      submittedAt: at,
      gradedById: null,
      gradedAt: r.needsPerson ? null : now,
    },
  });
  if (!count) return;
  await audit({ collegeId: row.collegeId, actorId: null, actorName: 'LMS', source: 'system' }, { action: 'create', entityType: 'lms_submission', entityId: row.id, summary: `handed in “${act.title}” as last saved — ${act.status === 'CLOSED' ? 'it was closed' : 'time was up'}` });
  const tell = notifyOf(act.notify);
  if (late ? tell.gradersLate || tell.graders : tell.graders) {
    const course = await prisma.lmsCourse.findUnique({ where: { id: act.courseId }, select: { code: true, title: true } });
    if (course) await tellGraders({ collegeId: row.collegeId, userId: row.userId }, act, course, late).catch(() => null);
  }
}

// ───────────── Handing in ─────────────

/** Comes as multipart form text: answers as JSON. */
export const submitInput = z.object({
  answers: z.preprocess(json, answersInput),
  /** Program questions: tests passed in the browser. */
  results: z.preprocess(json, resultsInput.default({})),
  text: optText(50000),
  /** What the browser saw under the exercise's security rules — and whether it handed it in by itself. */
  proctor: z.preprocess(json, proctorInput.nullish()),
  /** The try it hands in (Start) — none: handed in without one. */
  attempt: z.string().min(1).max(40).optional(),
});

/** Only answers to its own questions, and choices that exist (a FILE question's come with its uploads). */
function cleanAnswers(act: ActivityRow, given: Answers) {
  const answers: Answers = {};
  for (const q of act.questions) {
    const g = given[q.id];
    if (g === undefined) continue;
    const ids = new Set(((q.options as Array<{ id: string }> | null) ?? []).map((o) => o.id));
    if (q.type === 'MULTIPLE') answers[q.id] = (Array.isArray(g) ? g : [g]).filter((x) => ids.has(x));
    else if (q.type === 'SINGLE' || q.type === 'TRUE_FALSE' || q.type === 'DROPDOWN') {
      if (typeof g === 'string' && ids.has(g)) answers[q.id] = g;
    } else if (q.type === 'ORDERING') {
      const order = (Array.isArray(g) ? g : []).filter((x, i, all) => ids.has(x) && all.indexOf(x) === i);
      if (order.length) answers[q.id] = order;
    } else if (q.type === 'MATCHING') {
      // One pick per left side, in order ('' = not matched).
      const pairs = new Set((configOf(q).pairs ?? []).map((pr) => pr.id));
      const picks = (Array.isArray(g) ? g : []).slice(0, pairs.size).map((x) => (pairs.has(x) ? x : ''));
      if (picks.some(Boolean)) answers[q.id] = picks;
    } else if (q.type === 'NUMERIC') {
      if (typeof g === 'string' && g.trim()) answers[q.id] = g.trim().slice(0, 50);
    } else if (q.type !== 'FILE') answers[q.id] = (Array.isArray(g) ? g.join(', ') : g).slice(0, q.type === 'CODE' ? 100_000 : 20000);
  }
  return answers;
}

/** Tests passed, only for program questions answered — never more than their test cases. */
function cleanResults(act: ActivityRow, given: Results, answers: Answers) {
  const results: Results = {};
  for (const q of act.questions) {
    const r = given[q.id];
    if (q.type !== 'CODE' || !judged(r) || answers[q.id] === undefined) continue;
    const total = Math.min(r.total, ((q.config as { tests?: unknown[] } | null)?.tests ?? []).length);
    results[q.id] = { passed: Math.min(r.passed, total), total };
  }
  return results;
}

export async function submit(ctx: Ctx, activityId: string, v: z.infer<typeof submitInput>, file: UploadedFile | undefined, questionFiles: Array<UploadedFile & { fieldname: string }> = []) {
  const act = await activityOr404(ctx, activityId);
  const a = await courseAccess(ctx, act.courseId);
  if (!a.can.submit) throw errors.forbidden('Only the course’s students hand in its work');
  // A try that's over has been handed in as last saved: that's its hand-in.
  await finishOver({ activityId, userId: ctx.userId });
  const mine = await prisma.lmsSubmission.findMany({ where: { activityId, userId: ctx.userId }, orderBy: { attempt: 'desc' }, select: { id: true, attempt: true, status: true, fileKey: true, fileName: true, fileSize: true, files: true, proctor: true } });
  const draft = mine.find((s) => s.status === ANSWERING) ?? null;
  // From a try's window: that try, as it stands now (handed in here when its time was up, say).
  if (v.attempt && draft?.id !== v.attempt) {
    const was = mine.find((s) => s.id === v.attempt);
    if (was) return { id: was.id, status: was.status, already: true };
    throw errors.conflict('This change closed before it was handed in — what you handed in before stands');
  }
  const handed = mine.filter((s) => s.status !== ANSWERING);
  const latest = handed[0];
  const now = clock.now();
  // A try is on time until its end and a moment after (the network); it's late as of its end.
  const end = draft ? endOf(act, liveOf(draft.proctor)).at : null;
  takesAnswers(act, draft ? new Date(now.getTime() - GRACE_MS) : now);
  const at = end !== null ? new Date(Math.min(now.getTime(), end)) : now;
  const late = !!act.dueAt && act.dueAt < at;
  if (file && !act.answerFile) throw errors.badRequest('This doesn’t take a file');
  if (file && file.size > MAX_FILE) throw errors.badRequest('Keep the file under 10 MB');
  const text = act.answerText ? v.text : null;
  const answers = cleanAnswers(act, v.answers);
  // FILE questions: each upload of a kind, size and number its question takes.
  const uploads = new Map<string, UploadedFile[]>();
  for (const f of questionFiles) {
    const q = act.questions.find((x) => x.id === f.fieldname.slice(2) && x.type === 'FILE');
    if (!q) throw errors.badRequest('A file came for a question that doesn’t take one');
    const rule = configOf(q).file;
    const n = act.questions.indexOf(q) + 1;
    if (!rule) continue;
    if (!fileAllowed(rule, f.originalname)) throw errors.badRequest(`Question ${n} takes ${rule.types.join(', ')} files — not “${f.originalname}”`);
    if (f.size > rule.maxMB * 1024 * 1024) throw errors.badRequest(`Question ${n}: keep each file under ${rule.maxMB} MB`);
    uploads.set(q.id, [...(uploads.get(q.id) ?? []), f]);
    const limit = rule.multiple ? rule.maxFiles : 1;
    if (uploads.get(q.id)!.length > limit) throw errors.badRequest(`Question ${n} takes ${limit === 1 ? 'one file' : `up to ${limit} files`}`);
  }
  for (const [qid, list] of uploads) answers[qid] = list.map((f) => f.originalname.slice(0, 200));
  // Handed in by the browser (time up, left the page too often): taken as it is, answered or not.
  const forced = !!v.proctor?.forced;
  if (!forced && !Object.keys(answers).length && !text && !file) throw errors.badRequest('Answer something before handing it in');
  // Programs: every test case, run here (what the browser says it passed doesn't count).
  const results = await judgeAnswers(act, answers);

  // Changing a hand-in keeps a FILE question's earlier uploads unless new ones come.
  const before = (act.kind !== 'ASSESSMENT' && latest ? (latest.files ?? {}) : {}) as Record<string, StoredFile[]>;
  for (const q of act.questions) if (q.type === 'FILE' && !uploads.has(q.id) && before[q.id]?.length) answers[q.id] = before[q.id]!.map((f) => f.name);
  const blank = (q: (typeof act.questions)[number]) => answers[q.id] === undefined || answers[q.id] === '' || (Array.isArray(answers[q.id]) && !answers[q.id]!.length);
  const allRequired = planOf(act.plan).allRequired;
  const missing = act.questions.findIndex((q) => (q.required || allRequired) && blank(q));
  if (missing >= 0 && !forced) throw errors.badRequest(allRequired ? 'Answer every question before handing it in' : `Answer question ${missing + 1} — it’s required`);
  // Assignment / program: one hand-in, changed until marked. Quiz: a new try each time, up to its limit.
  const replace = act.kind !== 'ASSESSMENT' && latest;
  if (act.kind !== 'ASSESSMENT' && latest?.status === 'GRADED') throw errors.badRequest('It’s marked already — ask your teacher to send it back if you need to change it');
  if (act.kind === 'ASSESSMENT' && act.attempts > 0 && handed.length >= act.attempts) throw errors.badRequest(act.attempts === 1 ? 'You’ve handed this in already' : `You’ve used all ${act.attempts} tries`);

  let fileData: { fileKey: string | null; fileName: string | null; fileSize: number | null } = replace ? { fileKey: latest.fileKey, fileName: latest.fileName, fileSize: latest.fileSize } : { fileKey: null, fileName: null, fileSize: null };
  if (file) {
    const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
    await storage.put(key, file.buffer, file.mimetype || 'application/octet-stream');
    if (replace && latest.fileKey) await storage.remove(latest.fileKey).catch(() => null);
    fileData = { fileKey: key, fileName: file.originalname.slice(0, 200), fileSize: file.size };
  }
  const stored: Record<string, StoredFile[]> = { ...before };
  for (const [qid, list] of uploads) {
    const keep: StoredFile[] = [];
    for (const f of list) {
      const key = tenantKey(ctx.collegeId, 'lms', f.originalname);
      await storage.put(key, f.buffer, f.mimetype || 'application/octet-stream');
      keep.push({ key, name: f.originalname.slice(0, 200), size: f.size });
    }
    for (const old of before[qid] ?? []) await storage.remove(old.key).catch(() => null);
    stored[qid] = keep;
  }
  const r = scoreOf(act, answers, { text, file: !!fileData.fileKey }, results);
  // What the browser saw: the try's counts so far and these, never fewer.
  const seen = v.proctor ? { ...seenOf(draft ? liveOf(draft.proctor) : null, v.proctor), forced: v.proctor.forced ?? null } : null;
  const data = {
    answers: answers as Prisma.InputJsonValue,
    files: Object.keys(stored).length ? (stored as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    proctor: seen ? (seen as Prisma.InputJsonValue) : Prisma.DbNull,
    results: Object.keys(results).length ? (results as Prisma.InputJsonValue) : Prisma.DbNull,
    text,
    ...fileData,
    late,
    autoScore: r.auto,
    status: r.needsPerson ? 'SUBMITTED' : 'GRADED',
    score: r.needsPerson ? null : r.auto,
    marks: Prisma.DbNull,
    gradedById: null,
    gradedAt: r.needsPerson ? null : now,
    submittedAt: at,
  };
  let saved: { id: string; status: string };
  if (replace) {
    // The assignment's hand-in changes; the try it was changed in goes.
    saved = await prisma.lmsSubmission.update({ where: { id: latest.id }, data });
    if (draft) await prisma.lmsSubmission.deleteMany({ where: { id: draft.id, status: ANSWERING } });
  } else if (draft) {
    // The try becomes the hand-in — unless it was handed in here a moment ago (time up): that one stands.
    const { count } = await prisma.lmsSubmission.updateMany({ where: { id: draft.id, status: ANSWERING }, data });
    if (!count) return { id: draft.id, status: (await prisma.lmsSubmission.findUnique({ where: { id: draft.id }, select: { status: true } }))?.status ?? 'SUBMITTED', already: true };
    saved = { id: draft.id, status: data.status };
  } else saved = await prisma.lmsSubmission.create({ data: { collegeId: ctx.collegeId, activityId, userId: ctx.userId, attempt: (mine[0]?.attempt ?? 0) + 1, ...data } });
  await audit(actor(ctx), { action: replace ? 'update' : 'create', entityType: 'lms_submission', entityId: saved.id, summary: `handed in “${act.title}”${late ? ' (late)' : ''}` });
  // Its graders are told when the exercise says so (a late hand-in has its own switch).
  const tell = notifyOf(act.notify);
  if (late ? tell.gradersLate || tell.graders : tell.graders) await tellGraders(ctx, act, a.course, late).catch(() => null);
  // Marked as it was handed in (everything marked automatically) and its results are out: its grade, there and then.
  const open = act.graded && saved.status === 'GRADED' && data.score !== null && resultsOpen(act, { status: saved.status });
  return { id: saved.id, status: saved.status, result: open ? gradeOfScore(act, data.score!) : null };
}

export const previewInput = z.object({
  answers: answersInput,
  /** Programs: what the browser says its tests did — only to say "needs a person", never to mark. */
  text: optText(10_000),
});

/**
 * Staff sitting their own exercise to check it: marked by the very same rules a hand-in is — `autoMark` per question,
 * the test cases run on the server — but nothing is written down. No submission, no attempt used, no graders told.
 */
export async function previewMark(ctx: Ctx, activityId: string, v: z.infer<typeof previewInput>) {
  const act = await activityOr404(ctx, activityId);
  const a = await courseAccess(ctx, act.courseId);
  if (!a.can.staff) throw errors.forbidden('Only the course’s staff preview its questions');
  const answers = cleanAnswers(act, v.answers);
  const results = await judgeAnswers(act, answers);
  const marks: Record<string, number | null> = {};
  let auto = 0;
  let needsPerson = !act.questions.length;
  for (const q of act.questions) {
    const m = autoMark(q, answers[q.id], act, results[q.id]);
    marks[q.id] = m;
    if (m === null) needsPerson = true;
    else auto += m;
  }
  if (v.text) needsPerson = true;
  const score = Math.round(auto * 100) / 100;
  return { score, needsPerson, total: totalOf(act), marks, results, grade: act.graded ? gradeOfScore(act, score) : null };
}

/** A marked hand-in's grade from its score: out of the total, as a percentage, its grade band and passed or not. */
export function gradeOfScore(act: Pick<ActivityRow, 'grading' | 'questions' | 'maxMarks'>, score: number) {
  const g = gradingOf(act.grading);
  const total = totalOf(act);
  const pct = total ? (score / total) * 100 : 0;
  const band = g.bands.find((b, i) => pct >= b.from && (pct < b.to || (i === g.bands.length - 1 && pct <= b.to)))?.label ?? null;
  return { score: Math.round(score * 100) / 100, total, pct: Math.round(pct * 10) / 10, band, passed: !g.separate && g.pass != null ? score >= g.pass : null };
}

async function tellGraders(ctx: { collegeId: string; userId: string }, act: ActivityRow, course: { code: string; title: string }, late: boolean) {
  const settings = await settingsOf(ctx.collegeId);
  const roles = (['TEACHER', 'EDITOR', 'ASSISTANT'] as const).filter((r) => capsOf(settings, r).includes('grade'));
  if (!roles.length) return;
  const staff = await prisma.lmsEnrolment.findMany({ where: { courseId: act.courseId, role: { in: [...roles] } }, select: { userId: true } });
  if (!staff.length) return;
  const who = gradingOf(act.grading).anonymous ? anonymousName(ctx.userId) : ((await prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } }))?.name ?? 'A student');
  await notify({
    collegeId: ctx.collegeId,
    moduleKey: 'lms',
    eventKey: late ? 'lms.handedInLate' : 'lms.handedIn',
    userIds: staff.map((x) => x.userId),
    title: `${late ? 'Handed in late' : 'Handed in'}: ${act.title}`,
    body: `${who} · ${course.code} · ${course.title}`,
    href: `/lms/courses/${act.courseId}/activities/${act.id}`,
  });
}

// ───────────── Marking ─────────────

/** A try's window saves at least every 30 seconds while it's open: saved this recently, the student is on it now. */
const ACTIVE_MS = 75_000;

/** A program's own code, from what's saved (a project is kept as JSON: its main file). */
function codeOfAnswer(v: string) {
  if (!v.startsWith('{')) return v;
  try {
    const p = JSON.parse(v) as { files?: Array<{ name?: string; content?: unknown }>; main?: string };
    const f = p.files?.find((x) => x.name === p.main) ?? p.files?.[0];
    return typeof f?.content === 'string' ? f.content : v;
  } catch {
    return v;
  }
}
const sameCode = (x: string, y: string) => x.replace(/\r\n?/g, '\n').trim() === y.replace(/\r\n?/g, '\n').trim();

/** Questions answered in what's saved — as the answering window counts them: a program left as its starter isn't. */
function answeredOf(questions: Array<{ id: string; type: string; config: unknown }>, saved: unknown) {
  const answers = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  return questions.filter((q) => {
    const v = answers[q.id];
    if (v === undefined || v === null) return false;
    if (Array.isArray(v)) return q.type === 'MATCHING' ? v.some(Boolean) : v.length > 0;
    if (typeof v !== 'string') return true;
    if (!v.trim()) return false;
    if (q.type !== 'CODE') return true;
    const starter = (q.config as { starter?: string } | null)?.starter ?? '';
    return !sameCode(codeOfAnswer(v), starter) && !sameCode(v, starter);
  }).length;
}

/**
 * Everyone the activity is for (the course's students), as it stands now — the live dashboard (as LMS 10-5-2026's):
 * each student's latest hand-in, the try they're answering now (started again, or not handed in yet) with how far
 * they've got, when its time is up and whether its window is open, and where that leaves them:
 * NOT_STARTED · STARTED (a try open) · COMPLETED (handed in, nothing open).
 */
export async function submissionsOf(ctx: Ctx, activityId: string) {
  const act = await activityOr404(ctx, activityId);
  const a = await needCourse(ctx, act.courseId, 'seeSubmissions', 'You can’t see this course’s submissions');
  await finishOver({ activityId });
  const [students, subs, open] = await Promise.all([
    prisma.lmsEnrolment.findMany({ where: { courseId: act.courseId, role: 'STUDENT', ...IN_COURSE }, select: { user: { select: { id: true, name: true, email: true, rollNumber: true, department: { select: { code: true } }, section: { select: { name: true } } } } }, orderBy: { user: { name: 'asc' } } }),
    prisma.lmsSubmission.findMany({ where: { activityId, ...HANDED_IN }, select: { id: true, userId: true, attempt: true, status: true, late: true, autoScore: true, score: true, submittedAt: true, createdAt: true, answers: true, proctor: true }, orderBy: { attempt: 'desc' } }),
    prisma.lmsSubmission.findMany({ where: { activityId, status: ANSWERING }, select: { id: true, userId: true, attempt: true, createdAt: true, updatedAt: true, answers: true, proctor: true } }),
  ]);
  const latest = new Map<string, (typeof subs)[number] & { tries: number }>();
  for (const s of subs) if (!latest.has(s.userId)) latest.set(s.userId, { ...s, tries: subs.filter((x) => x.userId === s.userId).length });
  const answering = new Map(open.map((o) => [o.userId, o]));
  const anonymous = gradingOf(act.grading).anonymous;
  const now = clock.now();
  return {
    now: now.toISOString(),
    activity: { id: act.id, title: act.title, code: act.code, phase: act.phase, kind: act.kind, status: act.status, dueAt: act.dueAt?.toISOString() ?? null, opensAt: act.opensAt?.toISOString() ?? null, timeLimit: act.timeLimit, questions: act.questions.length, total: totalOf(act), courseId: act.courseId, graded: act.graded, anonymous, grading: gradingOf(act.grading) },
    can: { grade: a.can.grade, exportMarks: a.can.exportMarks },
    items: students.map(({ user: u }) => {
      const s = latest.get(u.id);
      const o = answering.get(u.id);
      const live = o ? liveOf(o.proctor) : null;
      const end = o && live ? endOf(act, live).at : null;
      return {
        user: anonymous ? { id: u.id, name: anonymousName(u.id), email: null, rollNumber: null, department: null, section: null } : { id: u.id, name: u.name, email: u.email, rollNumber: u.rollNumber, department: u.department?.code ?? null, section: u.section?.name ?? null },
        status: o ? ('STARTED' as const) : s ? ('COMPLETED' as const) : ('NOT_STARTED' as const),
        submission: s
          ? { id: s.id, attempt: s.attempt, tries: s.tries, status: s.status, late: s.late, autoScore: s.autoScore, score: s.score, startedAt: s.createdAt.toISOString(), submittedAt: s.submittedAt.toISOString(), answered: answeredOf(act.questions, s.answers), proctor: s.proctor ?? null }
          : null,
        answering:
          o && live
            ? { id: o.id, attempt: o.attempt, startedAt: o.createdAt.toISOString(), savedAt: o.updatedAt.toISOString(), active: now.getTime() - o.updatedAt.getTime() < ACTIVE_MS, endsAt: end === null ? null : new Date(end).toISOString(), answered: answeredOf(act.questions, o.answers), tabSwitches: live.tabSwitches, copyBlocked: live.copyBlocked, fullscreenExits: live.fullscreenExits }
            : null,
      };
    }),
  };
}

export const messageInput = z.object({ text: z.string().trim().min(1, 'Write a message').max(1000, 'Up to 1000 characters') });
/** A teacher's message to one of an exercise's students (the live dashboard's Send message): to their inbox, at once. */
export async function messageStudent(ctx: Ctx, activityId: string, userId: string, v: z.infer<typeof messageInput>) {
  const act = await activityOr404(ctx, activityId);
  await needCourse(ctx, act.courseId, 'seeSubmissions', 'You can’t message this course’s students');
  const student = await prisma.lmsEnrolment.findFirst({ where: { courseId: act.courseId, userId, role: 'STUDENT', ...IN_COURSE }, select: { userId: true } });
  if (!student) throw errors.notFound('Student');
  const from = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
  await notify({
    collegeId: ctx.collegeId,
    moduleKey: 'lms',
    eventKey: 'lms.message',
    userIds: [userId],
    title: `${from?.name ?? 'Your teacher'} · ${act.title}`,
    body: v.text,
    href: `/lms/courses/${act.courseId}/activities/${act.id}`,
  });
  return { ok: true };
}

async function submissionOr404(ctx: Ctx, id: string) {
  const s = await prisma.lmsSubmission.findFirst({ where: { id, collegeId: ctx.collegeId, ...HANDED_IN }, include: { user: { select: { id: true, name: true, rollNumber: true } } } });
  if (!s) throw errors.notFound('Submission');
  return s;
}

/** One hand-in with the questions, for marking (or for its student, through the activity page). */
export async function getSubmission(ctx: Ctx, id: string) {
  const s = await submissionOr404(ctx, id);
  const act = await activityOr404(ctx, s.activityId);
  const a = await needCourse(ctx, act.courseId, 'seeSubmissions', 'You can’t see this course’s submissions');
  const answers = (s.answers as Answers | null) ?? {};
  const given = (s.marks as Record<string, number> | null) ?? {};
  const results = (s.results as Results | null) ?? {};
  const anonymous = gradingOf(act.grading).anonymous;
  const files = await filesView(s.files);
  return {
    activity: { id: act.id, title: act.title, kind: act.kind, phase: act.phase, total: totalOf(act), maxMarks: act.maxMarks, courseId: act.courseId, answerText: act.answerText, answerFile: act.answerFile, graded: act.graded, anonymous, grading: gradingOf(act.grading) },
    can: { grade: a.can.grade },
    submission: {
      id: s.id,
      user: anonymous ? { id: s.user.id, name: anonymousName(s.user.id), rollNumber: null } : s.user,
      attempt: s.attempt,
      status: s.status,
      late: s.late,
      text: s.text,
      fileName: s.fileName,
      fileUrl: s.fileKey ? await storage.signedUrl(s.fileKey, 2 * 3600, s.fileName ?? undefined).catch(() => null) : null,
      autoScore: s.autoScore,
      score: s.score,
      feedback: s.feedback,
      submittedAt: s.submittedAt.toISOString(),
      gradedAt: s.gradedAt?.toISOString() ?? null,
      proctor: s.proctor ?? null,
    },
    questions: act.questions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: (q.options as Array<{ id: string; text: string }> | null) ?? [],
      answer: q.answer as string | string[] | null,
      marks: q.marks,
      difficulty: q.difficulty,
      given: answers[q.id] ?? null,
      auto: autoMark(q, answers[q.id], act, results[q.id]),
      awarded: given[q.id] ?? null,
      manual: manual(q, act),
      config: q.type === 'CODE' ? ((q.config as { language: string; starter: string; tests: Array<{ input: string; output: string }> } | null) ?? null) : null,
      result: results[q.id] ?? null,
      required: q.required,
      pairs: q.type === 'MATCHING' ? (configOf(q).pairs ?? []) : null,
      tolerance: q.type === 'NUMERIC' ? (configOf(q).tolerance ?? 0) : null,
      modelAnswer: q.type === 'LONG' ? configOf(q).modelAnswer || null : null,
      files: files[q.id] ?? [],
    })),
  };
}

export const gradeInput = z.object({
  /** Marks per question (overrides the automatic ones). */
  marks: z.record(z.string().max(40), z.coerce.number().min(0).max(1000)).default({}),
  /** An assignment without questions: its marks. */
  overall: z.coerce.number().min(0).max(1000).nullish(),
  feedback: optText(5000),
  /** GRADED = marked; RETURNED = sent back to redo (they can hand it in again). */
  status: z.enum(['GRADED', 'RETURNED']).default('GRADED'),
});

export async function grade(ctx: Ctx, id: string, v: z.infer<typeof gradeInput>) {
  const s = await submissionOr404(ctx, id);
  const act = await activityOr404(ctx, s.activityId);
  const a = await needCourse(ctx, act.courseId, 'grade', 'You can’t mark this course’s work');
  const answers = (s.answers as Answers | null) ?? {};
  const results = (s.results as Results | null) ?? {};
  const marks: Record<string, number> = {};
  let score = 0;
  for (const q of act.questions) {
    const m = v.marks[q.id] ?? autoMark(q, answers[q.id], act, results[q.id]);
    if (m === null || m === undefined) {
      if (v.status === 'GRADED') throw errors.validation('Give marks for every question marked by hand', [{ path: `marks.${q.id}`, message: 'Give marks' }]);
      continue;
    }
    if (m > q.marks) throw errors.validation(`Up to ${q.marks} for this question`, [{ path: `marks.${q.id}`, message: `Up to ${q.marks}` }]);
    marks[q.id] = m;
    score += m;
  }
  if (!act.questions.length) {
    if (v.status === 'GRADED' && (v.overall === null || v.overall === undefined)) throw errors.validation('Give the marks', [{ path: 'overall', message: 'Give the marks' }]);
    if (act.maxMarks !== null && (v.overall ?? 0) > act.maxMarks) throw errors.validation(`Up to ${act.maxMarks}`, [{ path: 'overall', message: `Up to ${act.maxMarks}` }]);
    score = v.overall ?? 0;
  }
  await prisma.lmsSubmission.update({
    where: { id },
    data: { status: v.status, marks: marks as Prisma.InputJsonValue, score: v.status === 'GRADED' ? score : null, feedback: v.feedback, gradedById: ctx.userId, gradedAt: clock.now() },
  });
  const name = gradingOf(act.grading).anonymous ? anonymousName(s.user.id) : s.user.name;
  await audit(actor(ctx), { action: 'update', entityType: 'lms_submission', entityId: id, summary: `${v.status === 'GRADED' ? `marked ${name}’s` : `sent back ${name}’s`} “${act.title}”${v.status === 'GRADED' ? ` — ${score}/${totalOf(act)}` : ''}` });
  if ((await settingsOf(ctx.collegeId)).notifyStudents)
    await notify({
      collegeId: ctx.collegeId,
      moduleKey: 'lms',
      eventKey: v.status === 'GRADED' ? 'lms.marked' : 'lms.returned',
      userIds: [s.userId],
      title: v.status === 'GRADED' ? `Marked: ${act.title}` : `Sent back to redo: ${act.title}`,
      body: `${a.course.code} · ${a.course.title}${v.feedback ? ` — ${v.feedback.slice(0, 140)}` : ''}`,
      href: `/lms/courses/${act.courseId}/activities/${act.id}`,
    }).catch(() => null);
  return { ok: true, score };
}

export const markQuestionInput = z.object({ score: z.coerce.number().min(0).max(1000), feedback: optText(5000) });

/**
 * One question of a hand-in marked, as LMS 10-5-2026's review console saves it ("Save Mark & Feedback"): its mark (over
 * any automatic one — an override) and the teacher's feedback for it. Once every question has its marks (given here, or
 * worked out automatically) the hand-in is marked: its total stands, and its student is told. A written answer or a file
 * of an assignment's own is marked as a whole (grade above), so such a hand-in stays waiting for that.
 */
export async function markQuestion(ctx: Ctx, id: string, questionId: string, v: z.infer<typeof markQuestionInput>) {
  const s = await submissionOr404(ctx, id);
  const act = await activityOr404(ctx, s.activityId);
  const a = await needCourse(ctx, act.courseId, 'grade', 'You can’t mark this course’s work');
  const q = act.questions.find((x) => x.id === questionId);
  if (!q) throw errors.notFound('Question');
  if (v.score > q.marks) throw errors.validation(`Up to ${q.marks} for this question`, [{ path: 'score', message: `Up to ${q.marks}` }]);
  const answers = (s.answers as Answers | null) ?? {};
  const marks: Record<string, number> = { ...((s.marks as Record<string, number> | null) ?? {}), [q.id]: v.score };
  const results: Results = { ...((s.results as Results | null) ?? {}) };
  const { feedback: _was, ...kept } = results[q.id] ?? {};
  results[q.id] = v.feedback ? { ...kept, feedback: v.feedback } : kept;
  if (!Object.keys(results[q.id]!).length) delete results[q.id];
  let total = 0;
  let all = true;
  for (const x of act.questions) {
    const m = marks[x.id] ?? autoMark(x, answers[x.id], act, results[x.id]);
    if (m === null || m === undefined) all = false;
    else total += m;
  }
  const done = all && !s.text && !s.fileKey;
  const now = clock.now();
  const status = done ? 'GRADED' : s.status === 'GRADED' ? 'GRADED' : 'SUBMITTED';
  await prisma.lmsSubmission.update({
    where: { id },
    data: {
      marks: marks as Prisma.InputJsonValue,
      results: Object.keys(results).length ? (results as Prisma.InputJsonValue) : Prisma.DbNull,
      status,
      score: status === 'GRADED' ? Math.round(total * 100) / 100 : null,
      ...(status === 'GRADED' ? { gradedById: ctx.userId, gradedAt: now } : {}),
    },
  });
  const name = gradingOf(act.grading).anonymous ? anonymousName(s.user.id) : s.user.name;
  const n = act.questions.indexOf(q) + 1;
  await audit(actor(ctx), { action: 'update', entityType: 'lms_submission', entityId: id, summary: `marked question ${n} of ${name}’s “${act.title}” — ${v.score}/${q.marks}` });
  // Marked now (it wasn't before): its student is told, as when it's marked as a whole.
  if (status === 'GRADED' && s.status !== 'GRADED' && (await settingsOf(ctx.collegeId)).notifyStudents)
    await notify({
      collegeId: ctx.collegeId,
      moduleKey: 'lms',
      eventKey: 'lms.marked',
      userIds: [s.userId],
      title: `Marked: ${act.title}`,
      body: `${a.course.code} · ${a.course.title}`,
      href: `/lms/courses/${act.courseId}/activities/${act.id}`,
    }).catch(() => null);
  return { ok: true, status, score: status === 'GRADED' ? Math.round(total * 100) / 100 : null, marked: total, all: done };
}

// ───────────── Marks ─────────────

/** Submissions: work waiting to be marked in every course they mark. */
export async function gradingQueue(ctx: Ctx, view: 'waiting' | 'marked') {
  const settings = await settingsOf(ctx.collegeId);
  const reach = reachWhere(ctx, 'lms.grading.view');
  const staffRoles = (['TEACHER', 'EDITOR', 'ASSISTANT'] as const).filter((r) => capsOf(settings, r).includes('grade'));
  const courses = await prisma.lmsCourse.findMany({
    where: { collegeId: ctx.collegeId, AND: [anyCourse(reach, staffRoles.length > 0 && { enrolments: { some: { userId: ctx.userId, role: { in: [...staffRoles] } } } })] },
    select: { id: true, code: true, title: true },
  });
  if (!courses.length) return { items: [], courses: [] };
  const byId = new Map(courses.map((c) => [c.id, c]));
  const rows = await prisma.lmsSubmission.findMany({
    where: { collegeId: ctx.collegeId, activity: { courseId: { in: courses.map((c) => c.id) } }, ...(view === 'waiting' ? { status: 'SUBMITTED' } : { status: { in: ['GRADED', 'RETURNED'] }, gradedById: { not: null } }) },
    select: { id: true, status: true, late: true, score: true, autoScore: true, attempt: true, submittedAt: true, gradedAt: true, user: { select: { id: true, name: true, rollNumber: true } }, activity: { select: { id: true, title: true, phase: true, kind: true, courseId: true, maxMarks: true, grading: true, questions: { select: { marks: true } } } } },
    orderBy: view === 'waiting' ? { submittedAt: 'asc' } : { gradedAt: 'desc' },
    take: 300,
  });
  return {
    courses: courses.map((c) => ({ id: c.id, code: c.code, title: c.title })),
    items: rows.map((s) => ({
      id: s.id,
      status: s.status,
      late: s.late,
      score: s.score,
      autoScore: s.autoScore,
      attempt: s.attempt,
      submittedAt: s.submittedAt.toISOString(),
      gradedAt: s.gradedAt?.toISOString() ?? null,
      user: gradingOf(s.activity.grading).anonymous ? { id: s.user.id, name: anonymousName(s.user.id), rollNumber: null } : s.user,
      activity: { id: s.activity.id, title: s.activity.title, phase: s.activity.phase, kind: s.activity.kind, total: totalOf(s.activity) },
      course: byId.get(s.activity.courseId)!,
    })),
  };
}
