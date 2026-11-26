/**
 * Dev only: a timed coding assessment for each Data Structures module of PF101 · Python Foundation — Strings, Lists,
 * Tuples, Sets, Dictionaries — from scripts/ds-assessments.json: two programs each, graded, marked automatically from
 * their test cases (evaluation TESTS), 30 minutes, one try, every security rule off. Made with the LMS's own services
 * so every rule applies; published quietly (no notice to students). An assessment whose title the course already has
 * is left alone. Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-ds-assessments.ts
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
const ACTOR = 'latha.08@rvscollege.test';
const MARKS = 10;
const MINUTES = 30;
const SECURITY_OFF = { tabSwitch: false, tabLimit: 0, copyPaste: false, leaveWarning: false, autoSubmit: false, warnAt: 0, fullscreen: false, devTools: false, rightClick: false, printing: false };

type Test = { input: string; output: string; sample?: boolean; hidden?: boolean };
type Program = { title: string; prompt: string; starter: string; constraints: string[]; hints: string[]; solution: string; tests: Test[] };
type Assessment = { module: string; title: string; questions: Program[] };

const work = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ds-assessments.json'), 'utf8')) as Assessment[];
const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const quiet = { students: false, graders: false, gradersLate: false };

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-ds-assessments' } as Ctx;
}

async function main() {
  await loadModules();
  const admin = await ctxFor(ACTOR);
  for (const w of work) {
    const node = await prisma.lmsOutlineNode.findFirst({ where: { courseId: COURSE, level: 2, title: w.module }, select: { id: true } });
    if (!node) throw new Error(`No module “${w.module}” in the course`);
    if (await prisma.lmsActivity.count({ where: { courseId: COURSE, title: w.title } })) {
      step(`${w.title}: there already — left alone`);
      continue;
    }
    const total = w.questions.length * MARKS;
    const act = await content.addActivity(
      admin,
      COURSE,
      content.activityInput.parse({
        phase: 'YOU_DO',
        kind: 'ASSESSMENT',
        content: 'PROGRAM',
        element: 'Assessment',
        testType: 'FINAL',
        title: w.title,
        instructions: `${w.questions.length} programs, ${MARKS} marks each, marked automatically from the test cases. You have ${MINUTES} minutes and one try. Run tests to check your code before you submit.`,
        nodeId: node.id,
        level: 'BEGINNER',
        graded: true,
        totalMarks: total,
        opensAt: days(0),
        dueAt: days(30),
        allowLate: false,
        attempts: 1,
        timeLimit: MINUTES,
        plan: { program: { scoring: 'EQUAL', strategy: 'GENERAL', questions: w.questions.length, evaluation: 'TESTS' }, flow: 'FREE', allRequired: false },
        notify: quiet,
        grading: { pass: Math.ceil(total / 2), bands: [] },
        security: SECURITY_OFF,
      }),
    );
    for (const q of w.questions)
      await content.addQuestion(
        admin,
        act.id,
        content.questionInput.parse({
          type: 'CODE',
          prompt: q.prompt,
          marks: MARKS,
          config: { language: 'python', title: q.title, starter: q.starter, tests: q.tests, constraints: q.constraints, hints: q.hints.map((text) => ({ text, show: true })), solution: q.solution },
        }),
      );
    await content.setActivityStatus(admin, act.id, 'PUBLISHED');
    step(`${w.module}: ${act.code} ${w.title} — ${w.questions.length} programs, ${total} marks, ${MINUTES} min, security off, published`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
