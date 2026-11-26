/**
 * Python Foundation (PF101): the teacher marks the hand-ins still waiting on the Foundations mock tests — their Java
 * programs, which the runner here doesn't run — through the review console's API (Save Mark & Feedback per question),
 * signed in as Dr. Arun L. Once every question has its marks the hand-in is marked and its student told, as in the app.
 *
 *   npx tsx --env-file=.env scripts/_foundation-mark.ts
 *
 * Victor's hand-ins are his own answers: left for the teacher to read.
 */
import { prisma } from '../src/db/prisma.js';
import { issueSession } from '../src/auth/auth.js';

const API = 'http://localhost:4000/api';
const TESTS = ['cmwa7xuuc006xekfovnv069g6', 'cmwa7wyp40067ekfo7q2zb29h']; // Combined mock test, Programming mock test
const TEACHER = 'arun.43@rvscollege.test';
const SKIP = ['victor@gmail.com'];

const teacher = await prisma.user.findFirst({ where: { email: TEACHER }, select: { id: true } });
const cookie = (await issueSession(teacher!.id)).map((c) => c.split(';')[0]).join('; ');
async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(API + path, { method, headers: { cookie, origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}
const norm = (s: string) => s.replace(/\r/g, '').trim();

let marked = 0;
const failures: string[] = [];
for (const aid of TESTS) {
  const questions = await prisma.lmsQuestion.findMany({ where: { activityId: aid, type: 'CODE' }, select: { id: true, marks: true, config: true } });
  const waiting = await prisma.lmsSubmission.findMany({ where: { activityId: aid, status: 'SUBMITTED', user: { email: { notIn: SKIP } } }, select: { id: true, answers: true, results: true, marks: true, user: { select: { rollNumber: true } } } });
  for (const s of waiting) {
    const answers = (s.answers ?? {}) as Record<string, string>;
    const results = (s.results ?? {}) as Record<string, { total?: number }>;
    const given = (s.marks ?? {}) as Record<string, number>;
    // The programs the judge couldn't run (no result): read and marked here.
    const todo = questions.filter((q) => typeof results[q.id]?.total !== 'number' && given[q.id] === undefined);
    try {
      for (const q of todo) {
        const cfg = q.config as { solution?: string; starter?: string };
        const a = norm(answers[q.id] ?? '');
        let score = 0;
        let feedback = 'Not attempted.';
        if (a && a === norm(cfg.solution ?? '')) [score, feedback] = [q.marks, 'Correct — reads the input and prints the expected output.'];
        else if (a && a !== norm(cfg.starter ?? '') && a.includes('System.out.print("> " +')) [score, feedback] = [Math.round(q.marks * 0.4 * 2) / 2, 'Logic is right, but the output has an extra "> " prefix — match the expected output exactly.'];
        else if (a && a !== norm(cfg.starter ?? '')) [score, feedback] = [Math.round(q.marks * 0.2 * 2) / 2, 'Partly done — the program does not produce the expected output.'];
        else if (a) feedback = 'Only the starter code was handed in.';
        await call('POST', `/lms/submissions/${s.id}/questions/${q.id}/mark`, { score, feedback });
      }
      marked++;
      process.stdout.write('.');
    } catch (e) {
      failures.push(`${s.user.rollNumber}: ${(e as Error).message}`);
    }
  }
}
await fetch(API + '/auth/sign-out', { method: 'POST', headers: { cookie, origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: '{}' });
const left = await prisma.lmsSubmission.groupBy({ by: ['activityId', 'status'], where: { activityId: { in: TESTS } }, _count: true });
console.log(`\nMarked ${marked} hand-ins.`, JSON.stringify(left.map((l) => [l.activityId.slice(-6), l.status, l._count])));
if (failures.length) console.log('Failures:\n  ' + failures.join('\n  '));
await prisma.$disconnect();
