/**
 * Dev only: work for the subtopic "First Python Program (Hello World)" of PF101 · Python Foundation — two assignments
 * (practice questions; write your first programs, marked by the teacher) and an assessment (a quick test), with their
 * questions, made with the LMS's own services so every rule applies. Published quietly (no notice to students).
 * Runs once: it stops if the subtopic already has work. Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-hello-world-work.ts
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
const SUBTOPIC = 'First Python Program (Hello World)';
const ACTOR = 'latha.08@rvscollege.test';

const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const choices = (texts: string[]) => texts.map((text, i) => ({ id: 'abcdef'[i]!, text }));
const quiet = { students: false, graders: false, gradersLate: false };

/** The questions, as the question form takes them. */
const PRACTICE = [
  { type: 'SINGLE', prompt: 'Which line prints Hello, World! in Python 3?', options: choices(["print('Hello, World!')", "echo 'Hello, World!'", "printf('Hello, World!')", "console.log('Hello, World!')"]), answer: 'a', explanation: 'print() is Python’s built-in function for showing output.' },
  { type: 'SINGLE', prompt: "What does print('Hello' + 'World') show?", options: choices(['Hello World', 'HelloWorld', 'Hello+World', 'Error']), answer: 'b', explanation: '+ joins two strings with nothing in between.' },
  { type: 'SINGLE', prompt: "What does print('Hello', 'World') show?", options: choices(['HelloWorld', 'Hello World', 'Hello,World', "('Hello', 'World')"]), answer: 'b', explanation: 'print puts a space between the items it is given.' },
  { type: 'TRUE_FALSE', prompt: 'print("Hi") and print(\'Hi\') show the same thing.', answer: 'T', explanation: 'Single and double quotes both make a string.' },
  { type: 'MULTIPLE', prompt: 'Which of these print Hello? (Pick all that do.)', options: choices(["print('Hello')", 'print("Hello")', "print('''Hello''')", "Print('Hello')"]), answer: ['a', 'b', 'c'], explanation: 'Any kind of quotes makes a string — but Python is case-sensitive, so Print is a NameError.' },
  { type: 'SHORT', prompt: 'Which built-in function shows output on the screen? (Write its name.)', answer: ['print', 'print()'], explanation: 'print() writes its arguments to the screen.' },
];

const PROGRAMS = [
  {
    type: 'CODE',
    prompt: 'Write a program that prints exactly:\n\nHello, World!',
    marks: 5,
    config: {
      language: 'python',
      title: 'Hello, World!',
      starter: '# Write your first Python program below\n',
      tests: [{ input: '', output: 'Hello, World!', sample: true }],
      constraints: ['Print exactly Hello, World! — the capital H and W, the comma and the !'],
      hints: [{ text: 'Use print() with the text inside quotes.', show: true }],
      solution: "print('Hello, World!')\n",
    },
  },
  {
    type: 'CODE',
    prompt: 'Read a name, then greet it: print Hello, followed by the name and an exclamation mark.\n\nExample: Asha → Hello, Asha!',
    marks: 5,
    config: {
      language: 'python',
      title: 'Greet by name',
      starter: 'name = input()\n',
      tests: [
        { input: 'Asha', output: 'Hello, Asha!', sample: true },
        { input: 'Ravi', output: 'Hello, Ravi!', sample: true },
        { input: 'Meena', output: 'Hello, Meena!', hidden: true },
      ],
      constraints: ['The name is one word', 'Print one line, nothing else'],
      hints: [{ text: "An f-string puts the name in for you: f'Hello, {name}!'", show: true }],
      solution: "name = input()\nprint(f'Hello, {name}!')\n",
    },
  },
];

const TEST = [
  { type: 'SINGLE', prompt: 'What does print(2 + 3) show?', options: choices(['2 + 3', '5', '23', 'Error']), answer: 'b', explanation: 'Without quotes, 2 + 3 is worked out first.' },
  { type: 'SINGLE', prompt: "What does print('2' + '3') show?", options: choices(['5', "'23'", '23', 'Error']), answer: 'c', explanation: 'Two strings are joined; print shows them without the quotes.' },
  { type: 'SINGLE', prompt: 'Which of these is a SyntaxError?', options: choices(["print('Hi')", "print('Hi')  # greet", "print('Hi)", 'print("Hi")']), answer: 'c', explanation: 'The string is never closed.' },
  { type: 'TRUE_FALSE', prompt: "Python is case-sensitive, so Print('Hi') fails with a NameError.", answer: 'T' },
  { type: 'SINGLE', prompt: "How many lines does print('a\\nb') show?", options: choices(['1', '2', '3', '0']), answer: 'b', explanation: '\\n starts a new line.' },
  { type: 'SINGLE', prompt: 'What does print() with nothing inside show?', options: choices(['None', 'An empty line', 'Error', '()']), answer: 'b' },
  { type: 'MULTIPLE', prompt: 'Which of these run the Python file hello.py? (Pick all that do.)', options: choices(['python hello.py', 'py hello.py (on Windows)', 'Run it from an editor such as IDLE or VS Code', 'Double-click hello.txt']), answer: ['a', 'b', 'c'] },
  { type: 'SHORT', prompt: "What does print('Py' * 2) show?", answer: ['PyPy'], explanation: '* repeats a string.' },
];

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-hello-world-work' } as Ctx;
}

async function main() {
  await loadModules();
  const node = await prisma.lmsOutlineNode.findFirst({ where: { courseId: COURSE, level: 3, title: SUBTOPIC }, select: { id: true } });
  if (!node) throw new Error(`No subtopic “${SUBTOPIC}” — run python-foundation-outline.ts first`);
  if (await prisma.lmsActivity.count({ where: { courseId: COURSE, nodeId: node.id } })) return step(`${SUBTOPIC} has work already — nothing changed`);
  const admin = await ctxFor(ACTOR);
  const plan = (part: 'quiz' | 'program', questions: number) => ({ [part]: { scoring: 'EQUAL', strategy: 'GENERAL', questions, evaluation: 'MANUAL' }, flow: 'FREE', allRequired: false });

  const practice = await content.addActivity(
    admin,
    COURSE,
    content.activityInput.parse({
      phase: 'WE_DO',
      kind: 'ASSIGNMENT',
      content: 'QUIZ',
      element: 'Assignment',
      title: 'Hello World — practice questions',
      instructions: 'Six questions on print() and your first program. You can change your answers until it’s marked.',
      nodeId: node.id,
      level: 'BEGINNER',
      graded: true,
      totalMarks: PRACTICE.length,
      opensAt: days(0),
      dueAt: days(30),
      allowLate: true,
      answerText: false,
      answerFile: false,
      plan: plan('quiz', PRACTICE.length),
      notify: quiet,
      grading: { pass: 3, bands: [] },
    }),
  );
  for (const q of PRACTICE) await content.addQuestion(admin, practice.id, content.questionInput.parse({ marks: 1, ...q }));

  const programs = await content.addActivity(
    admin,
    COURSE,
    content.activityInput.parse({
      phase: 'WE_DO',
      kind: 'ASSIGNMENT',
      content: 'PROGRAM',
      element: 'Assignment',
      title: 'Hello World — write your first programs',
      instructions: 'Write each program in Python. Run it to check the output matches the examples, then hand it in — your teacher marks it.',
      nodeId: node.id,
      level: 'BEGINNER',
      graded: true,
      totalMarks: 10,
      opensAt: days(0),
      dueAt: days(30),
      allowLate: true,
      answerText: false,
      answerFile: false,
      plan: plan('program', PROGRAMS.length),
      notify: quiet,
      grading: { pass: 5, bands: [] },
    }),
  );
  for (const q of PROGRAMS) await content.addQuestion(admin, programs.id, content.questionInput.parse(q));

  const test = await content.addActivity(
    admin,
    COURSE,
    content.activityInput.parse({
      phase: 'YOU_DO',
      kind: 'ASSESSMENT',
      content: 'QUIZ',
      element: 'Assessment',
      testType: 'FINAL',
      title: 'Hello World — quick test',
      instructions: `${TEST.length} questions, 1 mark each. You have 10 minutes and one try; it’s handed in when the time is up.`,
      nodeId: node.id,
      level: 'BEGINNER',
      graded: true,
      totalMarks: TEST.length,
      opensAt: days(0),
      dueAt: days(45),
      allowLate: false,
      attempts: 1,
      timeLimit: 10,
      plan: plan('quiz', TEST.length),
      notify: quiet,
      grading: { pass: 4, bands: [] },
      security: { tabSwitch: true, tabLimit: 3, copyPaste: true, leaveWarning: true, autoSubmit: true, warnAt: 2 },
    }),
  );
  for (const q of TEST) await content.addQuestion(admin, test.id, content.questionInput.parse({ marks: 1, ...q }));

  for (const id of [practice.id, programs.id, test.id]) await content.setActivityStatus(admin, id, 'PUBLISHED');
  step(`${SUBTOPIC}: ${practice.code} (assignment, ${PRACTICE.length} questions) · ${programs.code} (assignment, ${PROGRAMS.length} programs) · ${test.code} (assessment, ${TEST.length} questions) — published`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
