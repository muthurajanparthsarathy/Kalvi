/**
 * LMS — an exercise's plan (its question configuration), who's told about it, and how it's graded. Set in the exercise
 * form: General (marks), Question configuration, Notifications, Grade.
 *
 * Marks: a graded exercise is planned for its total (Combined: an MCQ part and a programming part). MCQ questions share
 * their part's marks equally ("equal distribution") or each gets its own ("question specific"); programs and other
 * questions share them equally ("general") or by difficulty — so many easy / medium / hard ones, each level with its marks
 * per question ("level based"). The plan also caps how many questions each part takes. A practice exercise (not graded)
 * has no marks. Programs are marked by the teacher, or from the test cases they pass (Python / JavaScript, run in the
 * student's browser).
 */
import { z } from 'zod';

export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type Part = 'quiz' | 'program' | 'other';

const count = z.coerce.number().int().min(0).max(100);
const levelPlan = z.object({ count: count.default(0), marks: z.coerce.number().min(0).max(1000).default(0) });
const partPlan = z.object({
  /** EQUAL (the part's marks ÷ its questions) | QUESTION (each question its own marks) — MCQ, and general programs / other. */
  scoring: z.enum(['EQUAL', 'QUESTION']).default('EQUAL'),
  /** Programs / other: GENERAL (equal shares) | LEVEL (by difficulty). */
  strategy: z.enum(['GENERAL', 'LEVEL']).default('GENERAL'),
  /** Questions it's planned for (0 = not set). LEVEL: the levels' counts added up. */
  questions: count.default(0),
  levels: z.object({ EASY: levelPlan, MEDIUM: levelPlan, HARD: levelPlan }).nullish(),
  /** Programs: MANUAL (the teacher marks) | TESTS (marks from the test cases passed). */
  evaluation: z.enum(['MANUAL', 'TESTS']).default('MANUAL'),
  /** Programs: the live console (Run) is open to the student while they write the program. */
  liveCompiler: z.boolean().default(false),
});
export const planInput = z.object({
  quiz: partPlan.nullish(),
  program: partPlan.nullish(),
  other: partPlan.nullish(),
  /** FREE (any order) | CONTROLLED (one question at a time, in order). */
  flow: z.enum(['FREE', 'CONTROLLED']).default('FREE'),
  /** Every question answered before it's handed in. */
  allRequired: z.boolean().default(false),
  /** Where the questions come from: written by hand, generated, or brought in from a question bank. */
  sources: z.array(z.enum(['manual', 'ai', 'platform'])).max(3).default([]),
});
export type Plan = z.infer<typeof planInput>;

/** Where one notice goes: the dashboard (the bell and the inbox) and / or email. */
const notifyVia = z.object({ dashboard: z.boolean().default(true), email: z.boolean().default(false) });
const viaDefault = () => ({ dashboard: true, email: false });
export const notifyInput = z.object({
  /** Its students, when it's published. */
  students: z.boolean().default(true),
  /** Its graders, on each hand-in — and on a late one. */
  graders: z.boolean().default(false),
  gradersLate: z.boolean().default(false),
  /** The channels each switch uses. Exercises saved before this was asked for fall back to the dashboard. */
  via: z
    .object({ students: notifyVia.default(viaDefault), graders: notifyVia.default(viaDefault), gradersLate: notifyVia.default(viaDefault) })
    .default(() => ({ students: viaDefault(), graders: viaDefault(), gradersLate: viaDefault() })),
});
export type Notify = z.infer<typeof notifyInput>;

const passMark = z.coerce.number().min(0).max(10000).nullish();
const band = z.object({ label: z.string().trim().min(1, 'Name the grade').max(40), from: z.coerce.number().min(0).max(100), to: z.coerce.number().min(0).max(100) });
export const gradingInput = z.object({
  pass: passMark,
  /** Combined: a pass mark for each part. */
  separate: z.boolean().default(false),
  quizPass: passMark,
  programPass: passMark,
  /** Labelled ranges of the total, in % — Poor 0–40, Average 40–60 … */
  bands: z.array(band).max(10).default([]),
  /** Graders see "Student 7F3A" instead of names. */
  anonymous: z.boolean().default(false),
});
export type Grading = z.infer<typeof gradingInput>;

/**
 * What the student's browser does while they answer — best effort: a browser can be got round, so it's a deterrent and
 * a record (each hand-in keeps what was seen), not a guarantee.
 */
export const securityInput = z.object({
  /** Count leaving the page; after `tabLimit` times it's handed in automatically. */
  tabSwitch: z.boolean().default(false),
  tabLimit: z.coerce.number().int().min(0).max(20).default(3),
  /** Copy, cut and paste blocked. */
  copyPaste: z.boolean().default(false),
  /** Closing, reloading or going back asks first. */
  leaveWarning: z.boolean().default(false),
  /** Handed in when the time is up (needs a duration) — and a warning `warnAt` minutes before (0 = none). */
  autoSubmit: z.boolean().default(false),
  warnAt: z.coerce.number().int().min(0).max(60).default(0),
  /** Answered in full screen (leaving it is counted). */
  fullscreen: z.boolean().default(false),
  /** Developer-tool keys, right click and printing blocked. */
  devTools: z.boolean().default(false),
  rightClick: z.boolean().default(false),
  printing: z.boolean().default(false),
});
export type Security = z.infer<typeof securityInput>;
/** What a hand-in's browser saw under those rules (as it reported it). */
export const proctorInput = z.object({
  tabSwitches: z.coerce.number().int().min(0).max(1000).default(0),
  copyBlocked: z.coerce.number().int().min(0).max(1000).default(0),
  fullscreenExits: z.coerce.number().int().min(0).max(1000).default(0),
  /** Handed in automatically: TIME (time up) | TABS (left the page too often). */
  forced: z.enum(['TIME', 'TABS']).nullish(),
});

const read = <T>(schema: z.ZodType<T>, v: unknown): T => {
  const r = schema.safeParse(v ?? {});
  return r.success ? r.data : schema.parse({});
};
export const planOf = (v: unknown) => read(planInput, v);
export const notifyOf = (v: unknown) => read(notifyInput, v);
export const gradingOf = (v: unknown) => read(gradingInput, v);
export const securityOf = (v: unknown) => read(securityInput, v);

/** The parts an exercise's contents have. */
export const partsOf = (content: string): Part[] => (content === 'COMBINED' ? ['quiz', 'program'] : content === 'PROGRAM' ? ['program'] : content === 'OTHER' ? ['other'] : ['quiz']);
/** Which part a question counts in. */
export const partOf = (content: string, type: string): Part => (type === 'CODE' ? 'program' : content === 'OTHER' ? 'other' : 'quiz');
const WORD: Record<Part, string> = { quiz: 'MCQ questions', program: 'programs', other: 'questions' };
const ONE: Record<Part, string> = { quiz: 'MCQ question', program: 'program', other: 'question' };
/** "All 5 MCQ questions are added" — or, with room for one, "The MCQ question is added". */
const allAdded = (n: number, part: Part, level = '') => (n === 1 ? `The ${level}${ONE[part]} is added already` : `All ${n} ${level}${WORD[part]} are added`);

type Planned = { content: string; graded: boolean; totalMarks: number | null; quizMarks: number | null; programMarks: number | null; plan: unknown };
const round = (n: number) => Math.round(n * 100) / 100;
export const partMarks = (act: Omit<Planned, 'plan' | 'graded'>, part: Part) => (act.content === 'COMBINED' ? (part === 'program' ? act.programMarks : act.quizMarks) : act.totalMarks);

/** A question's marks as the plan sets them — null when the teacher gives them (or there's no plan). */
export function plannedMarks(act: Planned, q: { type: string; difficulty: string | null }): number | null {
  if (!act.graded) return 0;
  const part = partOf(act.content, q.type);
  const p = planOf(act.plan)[part];
  if (!p) return null;
  const marks = partMarks(act, part);
  if (part === 'quiz') return p.scoring === 'EQUAL' && p.questions > 0 && marks ? round(marks / p.questions) : null;
  if (p.strategy === 'LEVEL') {
    const l = q.difficulty ? p.levels?.[q.difficulty as Difficulty] : null;
    return l ? l.marks : null;
  }
  return p.scoring === 'EQUAL' && p.questions > 0 && marks ? round(marks / p.questions) : null;
}

/** Why there's no room for this question in the plan — null when there is. `except`: the question being changed. */
export function noRoom(act: Planned & { questions: Array<{ id: string; type: string; difficulty: string | null }> }, q: { type: string; difficulty?: string | null }, except?: string): string | null {
  const part = partOf(act.content, q.type);
  const p = planOf(act.plan)[part];
  if (!p) return null;
  const others = act.questions.filter((x) => x.id !== except && partOf(act.content, x.type) === part);
  if (part !== 'quiz' && p.strategy === 'LEVEL') {
    if (!q.difficulty) return 'Pick its difficulty — the plan counts questions by level';
    const level = q.difficulty.toLowerCase();
    const l = p.levels?.[q.difficulty as Difficulty];
    if (!l?.count) return `The plan has no ${level} ${WORD[part]} — change it in Settings`;
    if (others.filter((x) => x.difficulty === q.difficulty).length >= l.count) return `${allAdded(l.count, part, `${level} `)} — raise the count in Settings`;
    return null;
  }
  if (p.questions > 0 && others.length >= p.questions) return `${allAdded(p.questions, part)} — raise Total questions in Settings`;
  return null;
}

/** What's still to add before it can be published (planned counts not met), or null. */
export function shortOfPlan(act: Planned & { questions: Array<{ type: string; difficulty: string | null }> }): string | null {
  const plan = planOf(act.plan);
  for (const part of partsOf(act.content)) {
    const p = plan[part];
    if (!p) continue;
    const mine = act.questions.filter((x) => partOf(act.content, x.type) === part);
    if (part !== 'quiz' && p.strategy === 'LEVEL') {
      for (const d of DIFFICULTIES) {
        const want = p.levels?.[d]?.count ?? 0;
        const have = mine.filter((x) => x.difficulty === d).length;
        if (have < want) return `${have} of ${want} ${d.toLowerCase()} ${WORD[part]} added — add the rest, or lower the count in Settings`;
      }
    } else if (p.questions > 0 && mine.length < p.questions) return `${mine.length} of ${p.questions} ${WORD[part]} added — add the rest, or lower Total questions in Settings`;
  }
  return null;
}

/** The plan as stored: a level-based part's question count is its levels' counts. */
export function storedPlan(plan: Plan): Plan {
  const fix = (p: Plan['quiz']) => (p && p.strategy === 'LEVEL' && p.levels ? { ...p, questions: p.levels.EASY.count + p.levels.MEDIUM.count + p.levels.HARD.count } : p);
  return { ...plan, program: fix(plan.program), other: fix(plan.other) };
}

/** A program marked from the test cases it passes (run on the server at hand-in, code.ts) — not by hand. */
export const testsMarked = (act: { plan: unknown }, q: { type: string; config: unknown }) => q.type === 'CODE' && planOf(act.plan).program?.evaluation === 'TESTS';

/** "Student 7F3A" — the same student shows the same way everywhere while marking is anonymous. */
export const anonymousName = (userId: string) => `Student ${userId.slice(-4).toUpperCase()}`;
