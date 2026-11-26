/**
 * A new exercise from a template or from one line — LMS 10-5-2026's Create Exercise launcher (CreateExerciseLauncher:
 * templates.ts, commandParser.ts), its templates and its parser kept as they are there. Either one ends in a seed: the
 * exercise form's own fields filled in (ExerciseForm.tsx ActivityForm `seed`), so every rule and the save still run in
 * the form. Nothing is saved here.
 *
 * Kalvi's differences, all in `seedOf` and `splitMarks`: a level's marks are per question (LMS keeps the level's total);
 * there's no AI marking, so LMS's "AI based" is marked by hand; an assessment is always graded and has its own tries.
 */
import { CONTENT, DIFFICULTY, LEVEL, type Content, type Difficulty, type Level, type PartPlan, type Plan } from './lms';

export type SeedType = 'MCQ' | 'Programming' | 'Combined' | 'Other';
type SeedLevel = 'beginner' | 'intermediate' | 'expert';
type SeedStrategy = 'general' | 'levelBased' | 'selectionLevel';
type SeedEvaluation = 'manual' | 'testcase';
type SeedFlow = 'freeFlow' | 'controlled';
type Lvl = 'easy' | 'medium' | 'hard';
/** A level as a template writes it: its questions, and their marks in all (not per question). */
type LevelSpec = { q: number; marks: number };

/** LMS's template shape — kept, so its templates and the parser read here as they do there. */
export type TemplateSpec = {
  id: string;
  name: string;
  type: SeedType;
  graded: boolean;
  level: SeedLevel;
  /** Minutes. */
  duration: number;
  /** Not Combined: its marks. Combined: mcqMarks + programmingMarks. */
  totalMarks?: number;
  mcqMarks?: number;
  programmingMarks?: number;
  strategy: SeedStrategy;
  generalCount?: number;
  levels?: Record<Lvl, LevelSpec>;
  /** MCQ questions — an MCQ exercise's, and a Combined one's MCQ part. */
  mcqCount?: number;
  flow: SeedFlow;
  evaluation: SeedEvaluation;
  attemptLimit: boolean;
  attempts: number;
  allRequired: boolean;
  passMark?: number;
};

/** What the exercise form starts from (ActivityForm `seed`), in the form's own terms. */
export type ExerciseSeed = {
  title: string;
  content: Content;
  level: Level;
  /** Minutes; null: no limit. */
  timeLimit: number | null;
  graded: boolean;
  totalMarks: number | null;
  quizMarks: number | null;
  programMarks: number | null;
  plan: Plan;
  /** An assessment's tries — 0: no limit. */
  attempts: number;
  pass: number | null;
};

/** LMS's templates. Its "Custom Template" is the launcher's Blank card — the form with nothing filled in. */
export const TEMPLATES: TemplateSpec[] = [
  {
    id: 'prog', name: 'Programming Assessment', type: 'Programming', graded: true, level: 'intermediate', duration: 60, totalMarks: 50,
    strategy: 'levelBased', levels: { easy: { q: 2, marks: 20 }, medium: { q: 2, marks: 20 }, hard: { q: 1, marks: 10 } },
    flow: 'freeFlow', evaluation: 'manual', attemptLimit: true, attempts: 2, allRequired: false, passMark: 25,
  },
  {
    id: 'mcq', name: 'MCQ Assessment', type: 'MCQ', graded: true, level: 'beginner', duration: 30, totalMarks: 20,
    strategy: 'general', mcqCount: 20,
    flow: 'controlled', evaluation: 'manual', attemptLimit: true, attempts: 1, allRequired: true, passMark: 10,
  },
  {
    id: 'coding', name: 'Coding Test', type: 'Programming', graded: true, level: 'expert', duration: 120, totalMarks: 60,
    strategy: 'levelBased', levels: { easy: { q: 1, marks: 10 }, medium: { q: 1, marks: 20 }, hard: { q: 1, marks: 30 } },
    flow: 'controlled', evaluation: 'testcase', attemptLimit: true, attempts: 1, allRequired: true, passMark: 30,
  },
  {
    id: 'practice', name: 'Practice Exercise', type: 'Programming', graded: false, level: 'beginner', duration: 45,
    strategy: 'levelBased', levels: { easy: { q: 2, marks: 0 }, medium: { q: 1, marks: 0 }, hard: { q: 0, marks: 0 } },
    flow: 'freeFlow', evaluation: 'testcase', attemptLimit: false, attempts: 1, allRequired: false,
  },
  {
    id: 'placement', name: 'Placement Assessment', type: 'Combined', graded: true, level: 'intermediate', duration: 150,
    mcqMarks: 20, programmingMarks: 50, mcqCount: 10,
    strategy: 'levelBased', levels: { easy: { q: 2, marks: 20 }, medium: { q: 2, marks: 20 }, hard: { q: 1, marks: 10 } },
    flow: 'controlled', evaluation: 'testcase', attemptLimit: true, attempts: 1, allRequired: false, passMark: 35,
  },
  {
    // LMS marks this one with AI; Kalvi has no AI marking, so the teacher marks it.
    id: 'interview', name: 'Interview Coding Test', type: 'Programming', graded: true, level: 'expert', duration: 90, totalMarks: 100,
    strategy: 'selectionLevel', levels: { easy: { q: 0, marks: 0 }, medium: { q: 1, marks: 40 }, hard: { q: 1, marks: 60 } },
    flow: 'freeFlow', evaluation: 'manual', attemptLimit: true, attempts: 1, allRequired: false, passMark: 50,
  },
  {
    id: 'combined', name: 'Combined MCQ + Programming', type: 'Combined', graded: true, level: 'intermediate', duration: 90,
    mcqMarks: 20, programmingMarks: 30, mcqCount: 10,
    strategy: 'levelBased', levels: { easy: { q: 1, marks: 10 }, medium: { q: 1, marks: 10 }, hard: { q: 1, marks: 10 } },
    flow: 'freeFlow', evaluation: 'manual', attemptLimit: true, attempts: 2, allRequired: false, passMark: 25,
  },
];

const LEVELS: Lvl[] = ['easy', 'medium', 'hard'];
const DIFF_OF: Record<Lvl, Difficulty> = { easy: 'EASY', medium: 'MEDIUM', hard: 'HARD' };
const CONTENT_OF: Record<SeedType, Content> = { MCQ: 'QUIZ', Programming: 'PROGRAM', Combined: 'COMBINED', Other: 'OTHER' };
const LEVEL_OF: Record<SeedLevel, Level> = { beginner: 'BEGINNER', intermediate: 'INTERMEDIATE', expert: 'EXPERT' };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Share `total` marks over the levels' questions so they add up exactly. Kalvi gives a level its marks per question, so
 * it looks for whole (else half) marks each — a harder level never worth less, as near an even share as can be — and
 * failing that takes the even share. Returns each level's marks in all, as a template writes them. (LMS shares whole marks
 * per level, and a level that won't divide evenly gets its marks set question by question.)
 */
function splitMarks(counts: Record<Lvl, number>, total: number): Record<Lvl, number> {
  const out: Record<Lvl, number> = { easy: 0, medium: 0, hard: 0 };
  const used = LEVELS.filter((l) => counts[l] > 0);
  const q = used.reduce((n, l) => n + counts[l], 0);
  if (!q || total <= 0) return out;
  const even = total / q;
  for (const step of [1, 0.5]) {
    const options = Array.from({ length: 25 }, (_, i) => (Math.floor(even / step) - 12 + i) * step).filter((m) => m >= 0);
    const search = (i: number, min: number, sum: number): { each: number[]; cost: number } | null => {
      if (i === used.length) return Math.abs(sum - total) < 1e-6 ? { each: [], cost: 0 } : null;
      const c = counts[used[i]!];
      let best: { each: number[]; cost: number } | null = null;
      for (const m of options) {
        if (m < min) continue;
        const rest = search(i + 1, m, sum + c * m);
        if (!rest) continue;
        const cost = rest.cost + c * Math.abs(m - even);
        if (!best || cost < best.cost - 1e-9) best = { each: [m, ...rest.each], cost };
      }
      return best;
    };
    const found = search(0, 0, 0);
    if (found) {
      used.forEach((l, j) => (out[l] = counts[l] * found.each[j]!));
      return out;
    }
  }
  for (const l of used) out[l] = counts[l] * even;
  return out;
}

/** A template (or a parsed sentence) as the form's fields. `youDo`: an assessment — always graded. */
export function seedOf(t: TemplateSpec, title: string, youDo: boolean): ExerciseSeed {
  const combined = t.type === 'Combined';
  const graded = youDo || t.graded;
  const lv = t.levels;
  const evaluation = t.evaluation === 'testcase' ? 'TESTS' : 'MANUAL';
  // Programs and other questions: an even share (general) or by level, each level's marks per question.
  const typed: PartPlan =
    t.strategy === 'general' || !lv
      ? { scoring: 'EQUAL', strategy: 'GENERAL', questions: clamp(t.generalCount ?? 0, 0, 100), levels: null, evaluation, liveCompiler: false }
      : {
          scoring: 'EQUAL',
          strategy: 'LEVEL',
          questions: LEVELS.reduce((n, l) => n + clamp(lv[l].q, 0, 100), 0),
          levels: Object.fromEntries(
            LEVELS.map((l) => [DIFF_OF[l], { count: clamp(lv[l].q, 0, 100), marks: graded && lv[l].q > 0 ? round4(lv[l].marks / lv[l].q) : 0 }]),
          ) as Record<Difficulty, { count: number; marks: number }>,
          evaluation,
          liveCompiler: false,
        };
  const quiz: PartPlan = { scoring: 'EQUAL', strategy: 'GENERAL', questions: clamp(t.mcqCount ?? 0, 0, 100), levels: null, evaluation: 'MANUAL', liveCompiler: false };
  return {
    title,
    content: CONTENT_OF[t.type],
    level: LEVEL_OF[t.level],
    timeLimit: t.duration > 0 ? clamp(t.duration, 1, 600) : null,
    graded,
    totalMarks: graded && !combined ? (t.totalMarks ?? null) : null,
    quizMarks: graded && combined ? (t.mcqMarks ?? null) : null,
    programMarks: graded && combined ? (t.programmingMarks ?? null) : null,
    plan: {
      quiz: t.type === 'MCQ' || combined ? quiz : null,
      program: t.type === 'Programming' || combined ? typed : null,
      other: t.type === 'Other' ? typed : null,
      flow: t.flow === 'controlled' ? 'CONTROLLED' : 'FREE',
      allRequired: t.allRequired,
      // LMS's seed: one source, written by hand ("scratch").
      sources: ['manual'],
    },
    attempts: t.attemptLimit ? clamp(t.attempts, 1, 10) : 0,
    pass: graded && t.passMark != null ? t.passMark : null,
  };
}

/** The questions a seed plans for. */
export function questionsOf(s: ExerciseSeed): number {
  const part = (p: PartPlan | null) => (!p ? 0 : p.strategy === 'LEVEL' && p.levels ? p.levels.EASY.count + p.levels.MEDIUM.count + p.levels.HARD.count : p.questions);
  return part(s.plan.quiz) + part(s.plan.program) + part(s.plan.other);
}

const totalOf = (s: ExerciseSeed) => (s.content === 'COMBINED' ? (s.quizMarks ?? 0) + (s.programMarks ?? 0) : (s.totalMarks ?? 0));

/** A template card's two lines: its type and questions; its marks, time and marking. */
export function cardLines(s: ExerciseSeed): [string, string] {
  return [
    `${CONTENT[s.content].label} · ${questionsOf(s)} questions`,
    [s.graded ? `${totalOf(s)} marks` : 'Not graded', s.timeLimit ? `${s.timeLimit} min` : null, s.plan.program ? (s.plan.program.evaluation === 'TESTS' ? 'Automation' : 'Manual') : null]
      .filter(Boolean)
      .join(' · '),
  ];
}

/** Review & create's settings, named as the form names them. `youDo`: an assessment — tries, and no Grading choice. */
export function summaryOf(s: ExerciseSeed, youDo: boolean): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const typed = s.plan.program ?? s.plan.other;
  rows.push(['Type', CONTENT[s.content].label]);
  if (!youDo) rows.push(['Grading', s.graded ? 'Graded' : 'Practice (not graded)']);
  rows.push(['Questions', String(questionsOf(s))]);
  if (s.graded) rows.push(['Total marks', s.content === 'COMBINED' ? `${totalOf(s)} — MCQ ${s.quizMarks ?? 0} · programming ${s.programMarks ?? 0}` : String(totalOf(s))]);
  const lv = typed?.strategy === 'LEVEL' ? typed.levels : null;
  if (lv) rows.push(['Difficulty split', (['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((d) => `${DIFFICULTY[d]} ${lv[d].count}`).join(' · ')]);
  rows.push(['Difficulty', LEVEL[s.level]]);
  rows.push(['Duration', s.timeLimit ? `${s.timeLimit} minutes` : 'No limit']);
  if (s.plan.program) rows.push(['Execution type', s.plan.program.evaluation === 'TESTS' ? 'Automation' : 'Manual']);
  rows.push(['Question flow', s.plan.flow === 'CONTROLLED' ? 'Controlled flow' : 'Free flow']);
  if (s.plan.allRequired) rows.push(['All questions required', 'Yes']);
  if (youDo) rows.push(['Tries', s.attempts ? String(s.attempts) : 'No limit']);
  if (s.graded && s.pass != null) rows.push(['Mark to pass', String(s.pass)]);
  return rows;
}

// ─── Describe it in one line (LMS commandParser.ts) ──────────────────────────

export type ParseResult = {
  spec: TemplateSpec;
  /** What was read from the sentence. */
  detected: string[];
  /** What was taken as a default instead. */
  assumed: string[];
};

/**
 * One sentence → a template. `youDo`: an assessment, always graded. `exclude`: the single type a mock test can't be
 * (an MCQ mock isn't just programs, a programming mock isn't just MCQs) — asked for, it's taken as the other.
 */
export function parseCommand(raw: string, opts: { youDo?: boolean; exclude?: SeedType } = {}): ParseResult {
  const t = raw.toLowerCase();
  const detected: string[] = [];
  const assumed: string[] = [];
  const num = (m: RegExpMatchArray | null) => (m ? Number(m[1]) : null);

  // ── Exercise type
  let type: SeedType = 'Programming';
  if (/\bcombined\b|mcq\s*\+\s*prog|both mcq/.test(t)) {
    type = 'Combined';
    detected.push('Combined type');
  } else if (/\bmcqs?\b|multiple choice|\bquiz\b/.test(t)) {
    type = 'MCQ';
    detected.push('MCQ type');
  } else if (/\bprogramming\b|\bcoding\b|\bcode\b|\bjava\b|\bpython\b|\bdsa\b|\bsql\b/.test(t)) {
    type = 'Programming';
    detected.push('Programming type');
  } else assumed.push('Programming type');
  if (opts.exclude && type === opts.exclude) {
    const was = `${type} type`;
    for (const list of [detected, assumed]) if (list.includes(was)) list.splice(list.indexOf(was), 1);
    type = type === 'MCQ' ? 'Programming' : 'MCQ';
    assumed.push(`${type} type`);
  }

  // ── Difficulty split (drives strategy)
  const e = num(t.match(/(\d+)\s*easy/));
  const m = num(t.match(/(\d+)\s*medium/));
  const h = num(t.match(/(\d+)\s*hard/));
  const hasSplit = e != null || m != null || h != null;
  const counts = { easy: e ?? 0, medium: m ?? 0, hard: h ?? 0 };

  // ── Counts (a word or two may come between: "20 beginner Python MCQs" — LMS's own example, which it read as 10)
  const mcqAsked = num(t.match(/(\d+)\s*(?:[a-z+#]+\s+){0,2}mcqs?\b/));
  const questionsAsked = num(t.match(/(\d+)\s*(?:coding\s*|programming\s*)?questions?/));

  // ── Marks / duration / attempts
  let totalMarks = num(t.match(/(\d+)\s*(?:total\s*)?marks?/));
  if (totalMarks != null) detected.push(`${totalMarks} marks`);
  else assumed.push('total marks');

  let duration = num(t.match(/(\d+)\s*(?:min|minute|minutes)\b/));
  if (duration == null) {
    const hrs = t.match(/(\d+|one|two|an)\s*(?:-|\s)?hours?/);
    if (hrs) {
      const w = hrs[1];
      duration = w === 'two' ? 120 : w === 'one' || w === 'an' ? 60 : Number(w) * 60;
    }
  }
  if (duration != null) detected.push(`${duration} min`);
  else assumed.push('duration');

  // Tries are an assessment's: an assignment is handed in once, so nothing is said about them there.
  let attemptLimit = true;
  let attempts = 1;
  const att = num(t.match(/(\d+)\s*attempts?/));
  if (/unlimited attempts|any number of attempts/.test(t)) {
    attemptLimit = false;
    if (opts.youDo) detected.push('Unlimited attempts');
  } else if (att != null) {
    attempts = att;
    if (opts.youDo) detected.push(`${att} attempt${att > 1 ? 's' : ''}`);
  } else if (opts.youDo) assumed.push('attempts');

  // ── Evaluation (no AI marking in Kalvi: "AI based" is marked by hand, as assumed)
  let evaluation: SeedEvaluation = 'manual';
  if (/test\s?case|auto.?grad|automatic|automation/.test(t) && type !== 'MCQ') {
    evaluation = 'testcase';
    detected.push('Automation');
  } else if (/manual(ly)?\s*(evaluat|grad|mark)/.test(t)) detected.push('Manual evaluation');
  else if (type !== 'MCQ') assumed.push('evaluation method');

  // ── Flow / graded / level
  let flow: SeedFlow = 'freeFlow';
  if (/controlled|one at a time|locked|in order/.test(t)) {
    flow = 'controlled';
    detected.push('Controlled flow');
  } else if (/free flow|any order/.test(t)) detected.push('Free flow');

  let graded = true;
  if (!opts.youDo && /non.?graded|ungraded|\bpractice\b/.test(t)) {
    graded = false;
    detected.push('Non-graded');
  }

  let level: SeedLevel = 'intermediate';
  if (/\bbeginner\b|\bbasic\b|easy level/.test(t)) {
    level = 'beginner';
    detected.push('Beginner');
  } else if (/\bexpert\b|\badvanced\b/.test(t)) {
    level = 'expert';
    detected.push('Expert');
  } else if (/\bintermediate\b|\bmoderate\b/.test(t)) detected.push('Intermediate');
  else assumed.push('difficulty level');

  // ── Counts and strategy
  const isCombined = type === 'Combined';
  const mcqCount = isCombined ? (mcqAsked ?? 10) : type === 'MCQ' ? (mcqAsked ?? questionsAsked ?? 10) : 0;
  if (type === 'MCQ' || isCombined) {
    if (mcqAsked != null || questionsAsked != null) detected.push(`${mcqCount} MCQ`);
    else assumed.push('MCQ count');
  }

  let strategy: SeedStrategy = 'general';
  let generalCount = 0;
  if (type !== 'MCQ') {
    if (hasSplit) {
      strategy = 'levelBased';
      detected.push(`Easy ${counts.easy} · Medium ${counts.medium} · Hard ${counts.hard}`);
      if (counts.easy <= 0 || counts.medium <= 0 || counts.hard <= 0) strategy = 'selectionLevel';
    } else {
      generalCount = questionsAsked ?? 5;
      if (questionsAsked != null) detected.push(`${generalCount} questions`);
      else assumed.push('question count');
    }
  }

  // ── Marks
  if (totalMarks == null) totalMarks = graded ? 50 : 0;
  const progMarks = isCombined ? Math.max(0, totalMarks - Math.round(totalMarks * 0.3)) : totalMarks;
  const mcqMarks = isCombined ? Math.round(totalMarks * 0.3) : type === 'MCQ' ? totalMarks : 0;
  if (isCombined) assumed.push('MCQ / programming marks split');
  const levelMarks = graded && strategy !== 'general' ? splitMarks(counts, progMarks) : { easy: 0, medium: 0, hard: 0 };

  assumed.push('question source', 'schedule', 'notifications');

  const spec: TemplateSpec = {
    id: 'command',
    name: 'From your sentence',
    type,
    graded,
    level,
    duration: duration ?? 60,
    totalMarks: isCombined ? undefined : graded ? totalMarks : 0,
    mcqMarks: isCombined ? mcqMarks : undefined,
    programmingMarks: isCombined ? progMarks : undefined,
    strategy,
    generalCount,
    levels: {
      easy: { q: counts.easy, marks: levelMarks.easy },
      medium: { q: counts.medium, marks: levelMarks.medium },
      hard: { q: counts.hard, marks: levelMarks.hard },
    },
    mcqCount,
    flow,
    evaluation,
    attemptLimit,
    attempts,
    allRequired: false,
    passMark: graded ? Math.round(totalMarks * 0.5) : undefined,
  };
  return { spec, detected, assumed: [...new Set(assumed)] };
}

export const COMMAND_EXAMPLES = [
  'Programming exercise with 10 questions, 4 easy, 4 medium, 2 hard, 100 marks, 2 attempts, Automation',
  'Create 20 beginner Python MCQs for 30 minutes with 50 marks',
  'Combined assessment with 10 MCQs and 3 programming questions, 90 minutes',
  'Java practice test, 5 coding questions, 50 marks, manual evaluation, non-graded',
];
