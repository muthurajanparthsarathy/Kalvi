/**
 * Fills a course with a term's worth of work, so the LMS Reports page has something real to read: exercises under its
 * teaching elements (Practice, Practical, Assignment) — MCQ, programming and one of each — a class enrolled on it,
 * attendance day by day, and hand-ins marked.
 *
 * It is deliberately uneven, because a report of a tidy course says nothing. A few students never open some exercises,
 * a few attend badly, one or two hand in late, and some work waits to be marked. Run it again and it rebuilds the same
 * course from the same seed — the exercises, hand-ins and attendance it wrote before are replaced, nothing else is.
 *
 * Every question goes through the server's own `questionInput` and `questionData` (modules/lms/questions.ts), so what
 * lands is exactly what the exercise form would have written.
 *
 *   npm run demo:course-work -w server -- S1101        # by course code
 *   npm run demo:course-work -w server -- <course id>  # or its id
 *   npm run demo:course-work -w server -- S1101 40     # a class of 40 rather than 60
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { questionData, questionInput } from '../src/modules/lms/questions.js';

const prisma = new PrismaClient();

// ───────────── A seed, so a re-run writes the same course ─────────────

/** mulberry32: the same sequence every run, so two runs of this file agree on who missed what. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261118);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

// ───────────── The work ─────────────

type Q = Parameters<typeof questionInput.parse>[0];
const single = (prompt: string, choices: string[], right: number, marks = 1): Q => ({
  type: 'SINGLE',
  prompt: `<p>${prompt}</p>`,
  options: choices.map((text, i) => ({ id: `o${i + 1}`, text })),
  answer: `o${right + 1}`,
  marks,
});
const multi = (prompt: string, choices: string[], right: number[], marks = 2): Q => ({
  type: 'MULTIPLE',
  prompt: `<p>${prompt}</p>`,
  options: choices.map((text, i) => ({ id: `o${i + 1}`, text })),
  answer: right.map((i) => `o${i + 1}`),
  marks,
});
const trueFalse = (prompt: string, yes: boolean, marks = 1): Q => ({ type: 'TRUE_FALSE', prompt: `<p>${prompt}</p>`, answer: yes ? 'T' : 'F', marks });
const code = (title: string, prompt: string, starter: string, solution: string, tests: Array<[string, string]>, marks = 10): Q => ({
  type: 'CODE',
  prompt: `<p>${prompt}</p>`,
  marks,
  config: {
    language: 'python',
    starter,
    solution,
    title,
    tests: tests.map(([input, output], i) => ({ input, output, sample: i === 0, hidden: i > 1, note: '' })),
  },
});

type Exercise = {
  code: string;
  title: string;
  element: string;
  phase: 'WE_DO' | 'YOU_DO';
  kind: 'ASSIGNMENT' | 'ASSESSMENT';
  content: 'QUIZ' | 'PROGRAM' | 'COMBINED';
  questions: Q[];
};

const WORK: Exercise[] = [
  {
    code: 'PR01',
    title: 'Variables and types — quick check',
    element: 'Practice',
    phase: 'WE_DO',
    kind: 'ASSIGNMENT',
    content: 'QUIZ',
    questions: [
      single('Which of these is a valid Python variable name?', ['2nd_place', 'second_place', 'second place', 'second-place'], 1),
      single('What does type(3.0) return?', ['<class ‘int’>', '<class ‘float’>', '<class ‘str’>', '<class ‘bool’>'], 1),
      trueFalse('In Python a variable must be declared with its type before it is used.', false),
      multi('Which of these are built-in Python types?', ['list', 'array', 'dict', 'tuple'], [0, 2, 3]),
      single('What is the result of int("7") + 3?', ['"73"', '10', 'TypeError', '7'], 1),
    ],
  },
  {
    code: 'PR02',
    title: 'Loops and conditions — quick check',
    element: 'Practice',
    phase: 'WE_DO',
    kind: 'ASSIGNMENT',
    content: 'QUIZ',
    questions: [
      single('How many times does `for i in range(3)` run its body?', ['2', '3', '4', 'Until it is stopped'], 1),
      single('Which keyword leaves a loop at once?', ['continue', 'pass', 'break', 'return'], 2),
      trueFalse('`elif` may appear more than once in one `if` statement.', true),
      multi('Which of these loop over the items of a list?', ['for x in xs', 'while xs', 'for i in range(len(xs))', 'if xs'], [0, 2]),
    ],
  },
  {
    code: 'PR03',
    title: 'Practice: sum of a list',
    element: 'Practice',
    phase: 'WE_DO',
    kind: 'ASSIGNMENT',
    content: 'PROGRAM',
    questions: [
      code(
        'Sum of a list',
        'Read a line of whole numbers separated by spaces and print their total.',
        'nums = input().split()\n# your code here\n',
        'nums = [int(x) for x in input().split()]\nprint(sum(nums))\n',
        [
          ['1 2 3', '6'],
          ['10 20 30 40', '100'],
          ['-5 5', '0'],
          ['7', '7'],
        ],
      ),
    ],
  },
  {
    code: 'PL01',
    title: 'Practical: FizzBuzz',
    element: 'Practical',
    phase: 'WE_DO',
    kind: 'ASSIGNMENT',
    content: 'PROGRAM',
    questions: [
      code(
        'FizzBuzz',
        'Read a number N and print the numbers 1 to N, one a line — but "Fizz" for multiples of 3, "Buzz" for multiples of 5, and "FizzBuzz" for both.',
        'n = int(input())\n# your code here\n',
        'n = int(input())\nfor i in range(1, n + 1):\n    s = ("Fizz" if i % 3 == 0 else "") + ("Buzz" if i % 5 == 0 else "")\n    print(s or i)\n',
        [
          ['5', '1\n2\nFizz\n4\nBuzz'],
          ['3', '1\n2\nFizz'],
          ['15', '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz'],
        ],
        15,
      ),
    ],
  },
  {
    code: 'PL02',
    title: 'Practical: words and counts',
    element: 'Practical',
    phase: 'WE_DO',
    kind: 'ASSIGNMENT',
    content: 'COMBINED',
    questions: [
      single('Which type holds a value against a key?', ['list', 'set', 'dict', 'tuple'], 2),
      trueFalse('A dictionary keeps its keys in the order they were added.', true),
      code(
        'Count the words',
        'Read a line of words and print how many times each appears, in the order they first appear, as "word count" on a line each.',
        'line = input().split()\n# your code here\n',
        'line = input().split()\ncounts = {}\nfor w in line:\n    counts[w] = counts.get(w, 0) + 1\nfor w, n in counts.items():\n    print(w, n)\n',
        [
          ['a b a', 'a 2\nb 1'],
          ['one one one', 'one 3'],
          ['x y z', 'x 1\ny 1\nz 1'],
        ],
        12,
      ),
    ],
  },
  {
    code: 'AS01',
    title: 'Assignment 1 — Python fundamentals',
    element: 'Assignment',
    phase: 'YOU_DO',
    kind: 'ASSESSMENT',
    content: 'QUIZ',
    questions: [
      single('What does len("python") return?', ['5', '6', '7', 'An error'], 1),
      single('Which of these is a comment in Python?', ['// note', '/* note */', '# note', '<!-- note -->'], 2),
      multi('Which of these are true of a Python list?', ['It can hold mixed types', 'Its length is fixed', 'It can be changed in place', 'It keeps its order'], [0, 2, 3]),
      trueFalse('`input()` always gives back a string.', true),
      single('What is 7 // 2 in Python?', ['3.5', '3', '4', '1'], 1),
      single('Which of these raises an error?', ['int("12")', 'float("1.5")', 'int("1.5")', 'str(12)'], 2),
    ],
  },
  {
    code: 'AS02',
    title: 'Assignment 2 — functions and data',
    element: 'Assignment',
    phase: 'YOU_DO',
    kind: 'ASSESSMENT',
    content: 'QUIZ',
    questions: [
      single('What does a function with no `return` give back?', ['0', 'None', 'An empty string', 'An error'], 1),
      single('How are a function’s arguments written in the call?', ['In braces', 'In brackets', 'In parentheses', 'After a colon'], 2),
      multi('Which of these may a function take?', ['Positional arguments', 'Keyword arguments', 'Default values', 'Return types'], [0, 1, 2]),
      trueFalse('A function must be defined before the line that calls it runs.', true),
      single('Which gives the value for a missing key without an error?', ['d[k]', 'd.get(k)', 'd.pop(k)', 'd.index(k)'], 1),
    ],
  },
  {
    code: 'AS03',
    title: 'Assignment 3 — a program of your own',
    element: 'Assignment',
    phase: 'YOU_DO',
    kind: 'ASSESSMENT',
    content: 'PROGRAM',
    questions: [
      code(
        'Reverse the words',
        'Read a line and print its words in reverse order, separated by single spaces.',
        'line = input()\n# your code here\n',
        'print(" ".join(reversed(input().split())))\n',
        [
          ['one two three', 'three two one'],
          ['hello world', 'world hello'],
          ['a b c d', 'd c b a'],
          ['single', 'single'],
        ],
        20,
      ),
    ],
  },
];

// ───────────── Writing it ─────────────

const day = (back: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - back);
  return d;
};

async function main() {
  const key = process.argv[2];
  const want = Number(process.argv[3] ?? 60);
  if (!key) throw new Error('Name the course: its code or id (npm run demo:course-work -w server -- S1101)');
  const course = await prisma.lmsCourse.findFirst({
    where: { OR: [{ id: key }, { code: key.toUpperCase() }] },
    select: { id: true, code: true, title: true, collegeId: true, departmentId: true, batchId: true, createdById: true },
  });
  if (!course) throw new Error(`No course with id or code "${key}"`);

  // ── The class. Its own department first, then its batch, then anyone else — so the roll makes sense.
  const have = await prisma.lmsEnrolment.findMany({ where: { courseId: course.id, role: 'STUDENT' }, select: { userId: true } });
  const pools = [
    { where: { departmentId: course.departmentId ?? undefined } },
    { where: { batchId: course.batchId ?? undefined } },
    { where: {} },
  ];
  const chosen = new Map<string, string>();
  for (const { userId } of have) chosen.set(userId, userId);
  for (const pool of pools) {
    if (chosen.size >= want) break;
    const more = await prisma.user.findMany({
      where: { collegeId: course.collegeId, kind: 'STUDENT', id: { notIn: [...chosen.keys()] }, ...pool.where },
      select: { id: true },
      orderBy: { rollNumber: 'asc' },
      take: want - chosen.size,
    });
    for (const u of more) chosen.set(u.id, u.id);
  }
  const students = [...chosen.keys()];
  await prisma.lmsEnrolment.createMany({
    data: students.map((userId) => ({ collegeId: course.collegeId, courseId: course.id, userId, role: 'STUDENT', status: 'ACTIVE', addedById: course.createdById })),
    skipDuplicates: true,
  });

  // ── Out with what this script wrote before, in with the new.
  const old = await prisma.lmsActivity.findMany({ where: { courseId: course.id, code: { in: WORK.map((w) => w.code) } }, select: { id: true } });
  await prisma.lmsActivity.deleteMany({ where: { id: { in: old.map((a) => a.id) } } });
  await prisma.lmsAttendance.deleteMany({ where: { courseId: course.id } });

  // ── The exercises, their questions, and an outline item each to sit on.
  const topics = await prisma.lmsOutlineNode.findMany({ where: { courseId: course.id, level: 2 }, select: { id: true }, orderBy: { sortOrder: 'asc' } });
  const made: Array<{ id: string; code: string; title: string; element: string; total: number; questions: Array<{ id: string; marks: number }> }> = [];
  for (const [i, w] of WORK.entries()) {
    const parsed = w.questions.map((q) => questionInput.parse(q));
    const total = parsed.reduce((n, q) => n + q.marks, 0);
    const act = await prisma.lmsActivity.create({
      data: {
        collegeId: course.collegeId,
        courseId: course.id,
        nodeId: topics[i % Math.max(1, topics.length)]?.id ?? null,
        phase: w.phase,
        kind: w.kind,
        content: w.content,
        title: w.title,
        code: w.code,
        element: w.element,
        status: 'PUBLISHED',
        graded: true,
        opensAt: day(30 - i * 2),
        dueAt: day(10 - i),
        attempts: w.kind === 'ASSESSMENT' ? 2 : 1,
        timeLimit: w.kind === 'ASSESSMENT' ? 45 : null,
        skills: ['python'],
        totalMarks: total,
        sortOrder: i,
        createdById: course.createdById,
        questions: { create: parsed.map((q, j) => ({ collegeId: course.collegeId, ...questionData(q), sortOrder: j })) },
      },
      select: { id: true, code: true, title: true, element: true, questions: { select: { id: true, marks: true }, orderBy: { sortOrder: 'asc' } } },
    });
    made.push({ id: act.id, code: act.code!, title: act.title, element: act.element!, total, questions: act.questions });
  }

  // ── Attendance: 20 class days. Most of the class is there most days; a handful are not.
  const DAYS = 20;
  const shaky = new Set(students.filter((_, i) => i % 13 === 0));
  const attendance: Prisma.LmsAttendanceCreateManyInput[] = [];
  for (const userId of students) {
    const bad = shaky.has(userId);
    for (let d = 0; d < DAYS; d++) {
      const roll = rand();
      const status = bad ? (roll < 0.45 ? 'A' : roll < 0.6 ? 'H' : 'P') : roll < 0.06 ? 'A' : roll < 0.1 ? 'H' : 'P';
      attendance.push({ collegeId: course.collegeId, courseId: course.id, userId, date: day(DAYS * 2 - d * 2), status, markedById: course.createdById });
    }
  }
  await prisma.lmsAttendance.createMany({ data: attendance, skipDuplicates: true });

  // ── Hand-ins. Four students sit out some exercises entirely; the rest hand in, most of it marked.
  const absent = students.slice(0, 4);
  const subs: Prisma.LmsSubmissionCreateManyInput[] = [];
  const missed = new Map<string, string[]>();
  for (const a of made) {
    for (const [i, userId] of students.entries()) {
      // The four at the top skip this exercise unless it is their turn to do it.
      const sitsOut = absent.includes(userId) && (absent.indexOf(userId) + made.indexOf(a)) % 2 === 0;
      if (sitsOut) {
        missed.set(userId, [...(missed.get(userId) ?? []), a.code]);
        continue;
      }
      // One in twelve never gets round to it; one in fourteen is still being marked; the rest are marked.
      const roll = rand();
      if (roll < 0.08) continue;
      const waiting = roll < 0.15;
      // How well they did: a spread, with the shaky ones doing worse.
      const share = shaky.has(userId) ? 0.25 + rand() * 0.4 : 0.45 + rand() * 0.55;
      const marks: Record<string, number> = {};
      let score = 0;
      for (const q of a.questions) {
        const got = Math.round(q.marks * Math.min(1, share) * 100) / 100;
        marks[q.id] = got;
        score += got;
      }
      score = Math.round(score * 100) / 100;
      subs.push({
        collegeId: course.collegeId,
        activityId: a.id,
        userId,
        attempt: 1,
        status: waiting ? 'SUBMITTED' : 'GRADED',
        answers: {} as Prisma.InputJsonValue,
        marks: waiting ? Prisma.DbNull : (marks as Prisma.InputJsonValue),
        score: waiting ? null : score,
        autoScore: waiting ? null : score,
        late: rand() < 0.07,
        submittedAt: day(between(1, 9)),
        gradedById: waiting ? null : course.createdById,
        gradedAt: waiting ? null : day(between(0, 3)),
      });
      void i;
    }
  }
  await prisma.lmsSubmission.createMany({ data: subs, skipDuplicates: true });

  const graded = subs.filter((s) => s.status === 'GRADED').length;
  console.log(`${course.code} · ${course.title}`);
  console.log(`  ${students.length} students enrolled`);
  console.log(`  ${made.length} exercises: ${made.map((a) => `${a.code} (${a.element}, ${a.total} marks)`).join(', ')}`);
  console.log(`  ${attendance.length} attendance days written · ${shaky.size} students attending badly`);
  console.log(`  ${subs.length} hand-ins · ${graded} marked · ${subs.length - graded} waiting`);
  console.log(`  sitting some out: ${[...missed].map(([u, codes]) => `${u.slice(-6)} misses ${codes.join('/')}`).join(' · ')}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
