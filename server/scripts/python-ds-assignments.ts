/**
 * Dev only: a coding assignment for each Data Structures module of PF101 · Python Foundation — Strings, Lists, Tuples,
 * Sets, Dictionaries — from scripts/ds-assignments.json: three programs each, on the module's own topics, marked
 * automatically from their test cases (evaluation TESTS). Made with the LMS's own services so every rule applies;
 * published quietly (no notice to students). An assignment whose title the course already has is left alone.
 * Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-ds-assignments.ts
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
const MARKS = 5;

type Test = { input: string; output: string; sample?: boolean; hidden?: boolean };
type Program = { title: string; prompt: string; starter: string; constraints: string[]; hints: string[]; solution: string; tests: Test[] };
type Assignment = { module: string; title: string; graded: boolean; instructions: string; questions: Program[] };

const work = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ds-assignments.json'), 'utf8')) as Assignment[];
const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const quiet = { students: false, graders: false, gradersLate: false };

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-ds-assignments' } as Ctx;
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
        phase: 'WE_DO',
        kind: 'ASSIGNMENT',
        content: 'PROGRAM',
        element: 'Assignment',
        title: w.title,
        instructions: w.instructions,
        nodeId: node.id,
        level: 'BEGINNER',
        graded: w.graded,
        totalMarks: total,
        opensAt: days(0),
        dueAt: days(30),
        allowLate: true,
        answerText: false,
        answerFile: false,
        plan: { program: { scoring: 'EQUAL', strategy: 'GENERAL', questions: w.questions.length, evaluation: 'TESTS' }, flow: 'FREE', allRequired: false },
        notify: quiet,
        ...(w.graded ? { grading: { pass: Math.ceil(total / 2), bands: [] } } : {}),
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
    step(`${w.module}: ${act.code} ${w.title} — ${w.questions.length} programs, ${w.graded ? `graded, ${total} marks` : 'practice (not graded)'}, published`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
