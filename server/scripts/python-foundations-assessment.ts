/**
 * Dev only: an assessment on the course outline (no tab — it's listed under its module, as ⋯ → Add assessment makes one)
 * for the module "Foundations" of PF101 · Python Foundation: five Python programs on its topics — input and output,
 * operators, conditions and loops — level based (Easy 2 × 4, Medium 2 × 6, Hard 1 × 10 = 30 marks), marked
 * automatically from their test cases (evaluation TESTS), graded with the usual bands (Poor, Average, Good, Excellent),
 * pass mark 15, 45 minutes, one try, every security rule off. Made with the LMS's own services so every rule applies;
 * published quietly (no notice to students). Left alone when the module already has an assessment of this title.
 * Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-foundations-assessment.ts
 */
import { prisma } from '../src/db/prisma.js';
import { loadModules } from '../src/core/modules/registry.js';
import { loadAccess } from '../src/core/permissions/access.js';
import { clock } from '../src/lib/clock.js';
import type { Ctx } from '../src/modules/lms/common.js';
import * as content from '../src/modules/lms/content.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to change demo LMS data in production.');
  process.exit(1);
}

const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const MODULE = 'cmwda8rmb0001d7skkfeiskvm';
const ACTOR = 'latha.08@rvscollege.test';
const TITLE = 'Foundations — programming assessment';
const MINUTES = 45;
const LEVELS = { EASY: { count: 2, marks: 4 }, MEDIUM: { count: 2, marks: 6 }, HARD: { count: 1, marks: 10 } } as const;
const BANDS = [
  { label: 'Poor', from: 0, to: 40 },
  { label: 'Average', from: 40, to: 60 },
  { label: 'Good', from: 60, to: 80 },
  { label: 'Excellent', from: 80, to: 100 },
];
const SECURITY_OFF = { tabSwitch: false, tabLimit: 0, copyPaste: false, leaveWarning: false, autoSubmit: false, warnAt: 0, fullscreen: false, devTools: false, rightClick: false, printing: false };

type Test = { input: string; output: string; sample?: boolean; hidden?: boolean; note?: string };
type Program = { difficulty: keyof typeof LEVELS; title: string; prompt: string; starter: string; constraints: string[]; hints: string[]; solution: string; tests: Test[]; sampleInput: string; sampleOutput: string };

export const PROGRAMS: Program[] = [
  {
    difficulty: 'EASY',
    title: 'Rectangle area and perimeter',
    prompt: '<p>Read one line with two whole numbers — the <b>length</b> and the <b>breadth</b> of a rectangle, separated by a space. Print two lines:</p><pre>Area: &lt;length × breadth&gt;\nPerimeter: &lt;2 × (length + breadth)&gt;</pre><p>For example, for <code>5 3</code> print <code>Area: 15</code> and <code>Perimeter: 16</code>.</p>',
    starter: 'length, breadth = map(int, input().split())\n# Print the area and the perimeter below\n',
    constraints: ['1 ≤ length, breadth ≤ 1000', 'The two numbers are on one line, separated by one space', 'Print exactly two lines'],
    hints: ['map(int, input().split()) turns the two numbers into whole numbers.', 'Area is length * breadth; perimeter is 2 * (length + breadth).'],
    solution: 'length, breadth = map(int, input().split())\nprint(f"Area: {length * breadth}")\nprint(f"Perimeter: {2 * (length + breadth)}")\n',
    sampleInput: '5 3',
    sampleOutput: 'Area: 15\nPerimeter: 16',
    tests: [
      { input: '5 3', output: 'Area: 15\nPerimeter: 16', sample: true, note: 'A 5 by 3 rectangle' },
      { input: '10 10', output: 'Area: 100\nPerimeter: 40', note: 'A square is a rectangle too' },
      { input: '1 1', output: 'Area: 1\nPerimeter: 4', hidden: true },
      { input: '250 4', output: 'Area: 1000\nPerimeter: 508', hidden: true },
    ],
  },
  {
    difficulty: 'EASY',
    title: 'Even or odd',
    prompt: '<p>Read a whole number <code>n</code>. Print <code>Even</code> if it is even, and <code>Odd</code> if it is not.</p><p>For example, for <code>7</code> print <code>Odd</code>.</p>',
    starter: 'n = int(input())\n# Print Even or Odd below\n',
    constraints: ['-1,000,000 ≤ n ≤ 1,000,000', 'Print exactly one word: Even or Odd'],
    hints: ['n % 2 is the remainder when n is divided by 2.', 'An even number leaves no remainder: n % 2 == 0.'],
    solution: 'n = int(input())\nprint("Even" if n % 2 == 0 else "Odd")\n',
    sampleInput: '7',
    sampleOutput: 'Odd',
    tests: [
      { input: '7', output: 'Odd', sample: true, note: '7 leaves a remainder of 1' },
      { input: '10', output: 'Even' },
      { input: '0', output: 'Even', hidden: true },
      { input: '-3', output: 'Odd', hidden: true },
      { input: '1000000', output: 'Even', hidden: true },
    ],
  },
  {
    difficulty: 'MEDIUM',
    title: 'Grade from marks',
    prompt:
      '<p>Read a student’s marks (a whole number) and print their grade:</p><ul><li><code>A</code> — 90 to 100</li><li><code>B</code> — 75 to 89</li><li><code>C</code> — 60 to 74</li><li><code>D</code> — 40 to 59</li><li><code>F</code> — 0 to 39</li></ul><p>Marks outside 0 to 100 are a mistake: print <code>Invalid</code>.</p>',
    starter: 'marks = int(input())\n# Print the grade below\n',
    constraints: ['-1000 ≤ marks ≤ 1000', 'Print exactly one line'],
    hints: ['Check for Invalid first, then go from the highest grade down with if / elif / else.', 'A chained comparison reads well: 75 <= marks <= 89.'],
    solution:
      'marks = int(input())\nif marks < 0 or marks > 100:\n    print("Invalid")\nelif marks >= 90:\n    print("A")\nelif marks >= 75:\n    print("B")\nelif marks >= 60:\n    print("C")\nelif marks >= 40:\n    print("D")\nelse:\n    print("F")\n',
    sampleInput: '82',
    sampleOutput: 'B',
    tests: [
      { input: '82', output: 'B', sample: true, note: '82 is between 75 and 89' },
      { input: '95', output: 'A' },
      { input: '40', output: 'D', note: 'The lowest D' },
      { input: '39', output: 'F', hidden: true },
      { input: '100', output: 'A', hidden: true },
      { input: '60', output: 'C', hidden: true },
      { input: '101', output: 'Invalid', hidden: true },
      { input: '-5', output: 'Invalid', hidden: true },
    ],
  },
  {
    difficulty: 'MEDIUM',
    title: 'Sum of digits',
    prompt: '<p>Read a whole number <code>n</code> (0 or more) and print the sum of its digits, using a <code>while</code> loop.</p><p>For example, for <code>1234</code> print <code>10</code> (1 + 2 + 3 + 4).</p>',
    starter: 'n = int(input())\ntotal = 0\n# Add up the digits with a while loop, then print the total\n',
    constraints: ['0 ≤ n ≤ 10^12', 'Print exactly one number'],
    hints: ['n % 10 is the last digit of n.', 'n // 10 drops the last digit — keep going while n > 0.'],
    solution: 'n = int(input())\ntotal = 0\nwhile n > 0:\n    total += n % 10\n    n //= 10\nprint(total)\n',
    sampleInput: '1234',
    sampleOutput: '10',
    tests: [
      { input: '1234', output: '10', sample: true, note: '1 + 2 + 3 + 4' },
      { input: '9', output: '9', note: 'One digit' },
      { input: '0', output: '0', hidden: true },
      { input: '99999', output: '45', hidden: true },
      { input: '1000001', output: '2', hidden: true },
    ],
  },
  {
    difficulty: 'HARD',
    title: 'Prime numbers up to n',
    prompt:
      '<p>Read a whole number <code>n</code> and print every prime number from 2 to <code>n</code>, in order, on one line separated by spaces. If there are none, print <code>None</code>.</p><p>A prime has exactly two divisors: 1 and itself. For example, for <code>10</code> print <code>2 3 5 7</code>.</p>',
    starter: 'n = int(input())\nprimes = []\n# Find every prime from 2 to n, then print them\n',
    constraints: ['1 ≤ n ≤ 1000', 'Print exactly one line'],
    hints: ['For each number, try dividing it by 2, 3, … up to its square root — no divisor means it is prime.', 'Collect the primes in a list, then print " ".join(map(str, primes)).'],
    solution:
      'n = int(input())\nprimes = []\nfor x in range(2, n + 1):\n    d = 2\n    prime = True\n    while d * d <= x:\n        if x % d == 0:\n            prime = False\n            break\n        d += 1\n    if prime:\n        primes.append(x)\nprint(" ".join(map(str, primes)) if primes else "None")\n',
    sampleInput: '10',
    sampleOutput: '2 3 5 7',
    tests: [
      { input: '10', output: '2 3 5 7', sample: true, note: 'The primes below 10' },
      { input: '2', output: '2', note: 'The smallest prime' },
      { input: '1', output: 'None', hidden: true },
      { input: '30', output: '2 3 5 7 11 13 17 19 23 29', hidden: true },
      { input: '50', output: '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47', hidden: true },
    ],
  },
];

const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const quiet = { students: false, graders: false, gradersLate: false };

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-foundations-assessment' } as Ctx;
}

async function main() {
  await loadModules();
  const admin = await ctxFor(ACTOR);
  const mod = await prisma.lmsOutlineNode.findFirstOrThrow({ where: { id: MODULE, courseId: COURSE }, select: { id: true, title: true } });
  if (await prisma.lmsActivity.count({ where: { courseId: COURSE, nodeId: MODULE, title: TITLE } })) {
    step(`${TITLE}: already on “${mod.title}” — left alone`);
    return;
  }
  const total = Object.values(LEVELS).reduce((t, l) => t + l.count * l.marks, 0);
  const act = await content.addActivity(
    admin,
    COURSE,
    content.activityInput.parse({
      phase: 'YOU_DO',
      kind: 'ASSESSMENT',
      content: 'PROGRAM',
      // No tab: an assessment of the outline, listed under its module.
      element: null,
      title: TITLE,
      description: `<p>Five programs on the Foundations module — reading input, working with numbers, making decisions and looping. They get harder as you go: two easy, two medium and one hard.</p><p>Each is marked automatically from its test cases. You have ${MINUTES} minutes and one try — run your code against the sample tests before you submit.</p>`,
      nodeId: mod.id,
      level: 'BEGINNER',
      skills: ['python'],
      graded: true,
      totalMarks: total,
      opensAt: days(0),
      dueAt: days(30),
      allowLate: false,
      attempts: 1,
      timeLimit: MINUTES,
      plan: { program: { scoring: 'EQUAL', strategy: 'LEVEL', questions: PROGRAMS.length, levels: LEVELS, evaluation: 'TESTS' }, flow: 'FREE', allRequired: false },
      notify: quiet,
      grading: { pass: Math.ceil(total / 2), bands: BANDS },
      security: SECURITY_OFF,
    }),
  );
  for (const q of PROGRAMS)
    await content.addQuestion(
      admin,
      act.id,
      content.questionInput.parse({
        type: 'CODE',
        prompt: q.prompt,
        marks: LEVELS[q.difficulty].marks,
        difficulty: q.difficulty,
        config: {
          language: 'python',
          title: q.title,
          starter: q.starter,
          tests: q.tests,
          constraints: q.constraints,
          hints: q.hints.map((text) => ({ text, show: true })),
          solution: q.solution,
          sampleInput: q.sampleInput,
          sampleOutput: q.sampleOutput,
          mode: 'starter',
        },
      }),
    );
  await content.setActivityStatus(admin, act.id, 'PUBLISHED');
  step(`“${mod.title}”: ${act.code} ${TITLE} — ${PROGRAMS.length} programs (Easy 2, Medium 2, Hard 1), ${total} marks, pass ${Math.ceil(total / 2)}, ${MINUTES} min, automatic marking, graded, security off, published`);
  console.log(`  id ${act.id}`);
}

// Run only when started as a script (the solutions check imports PROGRAMS).
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/python-foundations-assessment.ts')) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
