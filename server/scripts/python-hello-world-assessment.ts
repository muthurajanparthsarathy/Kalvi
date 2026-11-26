/**
 * Dev only: an assessment on the course outline (no tab — it's listed under its topic, as ⋯ → Add assessment makes one)
 * for the subtopic "First Python Program (Hello World)" of PF101 · Python Foundation: five Python programs, level based
 * (Easy 2 × 4, Medium 2 × 6, Hard 1 × 10 = 30 marks), marked automatically from their test cases (evaluation TESTS),
 * 30 minutes, one try, every security rule off. Made with the LMS's own services so every rule applies; published
 * quietly (no notice to students). Left alone when the topic already has an assessment of this title. Refuses to run in
 * production.
 *   npx tsx --env-file=.env scripts/python-hello-world-assessment.ts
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
const TOPIC = 'cmwda8s0g000ad7skm8os5k9p';
const ACTOR = 'latha.08@rvscollege.test';
const TITLE = 'Hello World — first programs';
const MINUTES = 30;
const LEVELS = { EASY: { count: 2, marks: 4 }, MEDIUM: { count: 2, marks: 6 }, HARD: { count: 1, marks: 10 } } as const;
const SECURITY_OFF = { tabSwitch: false, tabLimit: 0, copyPaste: false, leaveWarning: false, autoSubmit: false, warnAt: 0, fullscreen: false, devTools: false, rightClick: false, printing: false };

type Test = { input: string; output: string; sample?: boolean; hidden?: boolean; note?: string };
type Program = { difficulty: keyof typeof LEVELS; title: string; prompt: string; starter: string; constraints: string[]; hints: string[]; solution: string; tests: Test[]; sampleInput: string; sampleOutput: string };

const PROGRAMS: Program[] = [
  {
    difficulty: 'EASY',
    title: 'Say hello to the world',
    prompt: '<p>Write your first Python program: print exactly <code>Hello, World!</code> — with the comma, the space and the exclamation mark.</p><p>The program reads no input.</p>',
    starter: '# Print the greeting below\n',
    constraints: ['No input', 'Print exactly one line'],
    hints: ['print() writes a line of text to the screen.', 'Text goes inside quotes: print("…")'],
    solution: 'print("Hello, World!")\n',
    sampleInput: '',
    sampleOutput: 'Hello, World!',
    tests: [
      { input: '', output: 'Hello, World!', sample: true, note: 'The one line every first program prints' },
      { input: '', output: 'Hello, World!', hidden: true },
    ],
  },
  {
    difficulty: 'EASY',
    title: 'Greet by name',
    prompt: '<p>Read a name from the input and greet it: print <code>Hello, &lt;name&gt;!</code></p><p>For example, for <code>Asha</code> print <code>Hello, Asha!</code></p>',
    starter: 'name = input()\n# Greet the name below\n',
    constraints: ['The name is one line, 1 to 50 characters'],
    hints: ['input() gives you the line typed in, as text.', 'Join text with + or use an f-string: f"Hello, {name}!"'],
    solution: 'name = input()\nprint(f"Hello, {name}!")\n',
    sampleInput: 'Asha',
    sampleOutput: 'Hello, Asha!',
    tests: [
      { input: 'Asha', output: 'Hello, Asha!', sample: true, note: 'A one-word name' },
      { input: 'Ravi', output: 'Hello, Ravi!' },
      { input: 'Kalvi Student', output: 'Hello, Kalvi Student!', hidden: true },
      { input: 'Python', output: 'Hello, Python!', hidden: true },
    ],
  },
  {
    difficulty: 'MEDIUM',
    title: 'Hello from your city',
    prompt: '<p>Read two lines: a name, then a city. Print two lines:</p><pre>Hello, &lt;name&gt;!\nWelcome to &lt;city&gt;.</pre>',
    starter: 'name = input()\ncity = input()\n# Print the two lines below\n',
    constraints: ['Two lines of input: the name, then the city', 'Print exactly two lines'],
    hints: ['Each print() writes its own line.', 'Watch the full stop after the city.'],
    solution: 'name = input()\ncity = input()\nprint(f"Hello, {name}!")\nprint(f"Welcome to {city}.")\n',
    sampleInput: 'Asha\nChennai',
    sampleOutput: 'Hello, Asha!\nWelcome to Chennai.',
    tests: [
      { input: 'Asha\nChennai', output: 'Hello, Asha!\nWelcome to Chennai.', sample: true, note: 'Name first, then the city' },
      { input: 'Ravi\nCoimbatore', output: 'Hello, Ravi!\nWelcome to Coimbatore.' },
      { input: 'Meena\nNew Delhi', output: 'Hello, Meena!\nWelcome to New Delhi.', hidden: true },
      { input: 'Arun\nMadurai', output: 'Hello, Arun!\nWelcome to Madurai.', hidden: true },
    ],
  },
  {
    difficulty: 'MEDIUM',
    title: 'Add two numbers',
    prompt: '<p>Read one line with two whole numbers separated by a space, and print their sum as <code>Sum: &lt;total&gt;</code>.</p><p>For example, for <code>3 4</code> print <code>Sum: 7</code>.</p>',
    starter: 'a, b = input().split()\n# Turn them into numbers, add them and print the sum\n',
    constraints: ['-1000 ≤ each number ≤ 1000', 'The two numbers are on one line, separated by one space'],
    hints: ['input().split() gives you the two numbers as text.', 'int() turns text into a whole number.'],
    solution: 'a, b = input().split()\nprint(f"Sum: {int(a) + int(b)}")\n',
    sampleInput: '3 4',
    sampleOutput: 'Sum: 7',
    tests: [
      { input: '3 4', output: 'Sum: 7', sample: true, note: '3 + 4' },
      { input: '10 -2', output: 'Sum: 8' },
      { input: '0 0', output: 'Sum: 0', hidden: true },
      { input: '123 877', output: 'Sum: 1000', hidden: true },
      { input: '-1000 -1000', output: 'Sum: -2000', hidden: true },
    ],
  },
  {
    difficulty: 'HARD',
    title: 'Your introduction card',
    prompt: '<p>Read two lines: a name, then an age (a whole number). Print three lines:</p><pre>Hello, &lt;name&gt;!\nYou are &lt;age&gt; years old.\nNext year you will be &lt;age + 1&gt;.</pre>',
    starter: 'name = input()\nage = input()\n# Print the three lines below\n',
    constraints: ['1 ≤ age ≤ 120', 'Print exactly three lines'],
    hints: ['The age comes in as text — int() makes it a number you can add 1 to.', 'An f-string can hold a sum: f"{age + 1}"'],
    solution: 'name = input()\nage = int(input())\nprint(f"Hello, {name}!")\nprint(f"You are {age} years old.")\nprint(f"Next year you will be {age + 1}.")\n',
    sampleInput: 'Asha\n19',
    sampleOutput: 'Hello, Asha!\nYou are 19 years old.\nNext year you will be 20.',
    tests: [
      { input: 'Asha\n19', output: 'Hello, Asha!\nYou are 19 years old.\nNext year you will be 20.', sample: true, note: 'Next year is one more' },
      { input: 'Ravi\n21', output: 'Hello, Ravi!\nYou are 21 years old.\nNext year you will be 22.' },
      { input: 'Meena\n1', output: 'Hello, Meena!\nYou are 1 years old.\nNext year you will be 2.', hidden: true },
      { input: 'Arun\n99', output: 'Hello, Arun!\nYou are 99 years old.\nNext year you will be 100.', hidden: true },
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
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-hello-world-assessment' } as Ctx;
}

async function main() {
  await loadModules();
  const admin = await ctxFor(ACTOR);
  const topic = await prisma.lmsOutlineNode.findFirstOrThrow({ where: { id: TOPIC, courseId: COURSE }, select: { id: true, title: true } });
  if (await prisma.lmsActivity.count({ where: { courseId: COURSE, nodeId: TOPIC, title: TITLE } })) {
    step(`${TITLE}: already on “${topic.title}” — left alone`);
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
      // No tab: an assessment of the outline, listed under its topic.
      element: null,
      title: TITLE,
      description: `<p>Five short programs on your first Python lessons — printing, reading input and simple sums. They get harder as you go: two easy, two medium and one hard.</p><p>Each is marked automatically from its test cases. You have ${MINUTES} minutes and one try — run the tests to check your code before you submit.</p>`,
      nodeId: topic.id,
      level: 'BEGINNER',
      graded: true,
      totalMarks: total,
      opensAt: days(0),
      dueAt: days(30),
      allowLate: false,
      attempts: 1,
      timeLimit: MINUTES,
      plan: { program: { scoring: 'EQUAL', strategy: 'LEVEL', questions: PROGRAMS.length, levels: LEVELS, evaluation: 'TESTS' }, flow: 'FREE', allRequired: false },
      notify: quiet,
      grading: { pass: Math.ceil(total / 2), bands: [] },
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
  step(`“${topic.title}”: ${act.code} ${TITLE} — ${PROGRAMS.length} programs (Easy 2, Medium 2, Hard 1), ${total} marks, ${MINUTES} min, automatic marking, security off, published`);
  console.log(`  id ${act.id}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
