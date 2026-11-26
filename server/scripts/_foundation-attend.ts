/**
 * Python Foundation (PF101): enrol existing people, then have the students sit the Foundations module's assessments —
 * all through the running API (http://localhost:4000/api/lms), signed in as each person, so every record is made the
 * way the app makes it: enrolment rows, tries (Start → saved answers → Hand in), the judge running programs, marks.
 *
 *   npx tsx --env-file=.env scripts/_foundation-attend.ts [module|topics]
 *
 * Students: CSE 2025–2029 (50) + Danial (MCA, the course's own batch). Victor's own tries are left alone.
 * Teachers: Mr. Hari N. (Training Coordinator) and one CSE faculty member, next to Dr. Arun L.
 */
import { prisma } from '../src/db/prisma.js';
import { issueSession } from '../src/auth/auth.js';

const API = 'http://localhost:4000/api';
const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const COLLEGE = 'cmvjq8jgw003tekikac17dedk';
const ADMIN_EMAIL = 'latha.08@rvscollege.test'; // LMS Admin
type Test = { id: string; name: string; attend: number; retry?: number };
const SETS: Record<string, Test[]> = {
  // Foundations' own module-level tests.
  module: [
    { id: 'cmwnfhbmz0001d7d8qguwrftn', name: 'Foundations — programming assessment', attend: 0.92 },
    { id: 'cmwa7vgi30057ekfow6jjw6dz', name: 'MCQ mock test', attend: 0.88, retry: 0.3 },
    { id: 'cmwa7xuuc006xekfovnv069g6', name: 'Combined mock test', attend: 0.75 },
    { id: 'cmwa7wyp40067ekfo7q2zb29h', name: 'Programming mock test', attend: 0.7 },
  ],
  // `topics`: the first four Foundations topics' topic tests (Assessment 1–4).
  topics: [
    { id: 'cmwdaa4pv0048d7skxu3vzv1w', name: 'Python Basics — topic test', attend: 0.94 },
    { id: 'cmwdabyxs0056d7sks6ij55ot', name: 'Variables — topic test', attend: 0.9 },
    { id: 'cmwdadzxn0064d7skoo5hybc3', name: 'Data Types — topic test', attend: 0.86 },
    { id: 'cmwdag3e40072d7skg0ghza1a', name: 'Operators — topic test', attend: 0.82 },
  ],
};
const TESTS = SETS[process.argv[2] ?? 'module'] ?? SETS.module!;

// Same people, same answers on every run.
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

async function sessionFor(userId: string) {
  const cookies = await issueSession(userId);
  return cookies.map((c) => c.split(';')[0]).join('; ');
}
async function call(cookie: string, method: string, path: string, body?: unknown, form?: FormData) {
  const res = await fetch(API + path, {
    method,
    headers: { cookie, origin: 'http://localhost:3000', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 300)}`);
  return data;
}
async function signOut(cookie: string) {
  await fetch(API + '/auth/sign-out', { method: 'POST', headers: { cookie, origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Who ──
const cse = await prisma.department.findFirst({ where: { collegeId: COLLEGE, code: 'CSE' }, select: { id: true } });
const batch = await prisma.batch.findFirst({ where: { collegeId: COLLEGE, label: '2025–2029' }, select: { id: true } });
const students = await prisma.user.findMany({
  where: { collegeId: COLLEGE, deletedAt: null, status: { not: 'DISABLED' }, kind: 'STUDENT', OR: [{ departmentId: cse!.id, batchId: batch!.id }, { email: 'danial@gmail.com' }] },
  select: { id: true, name: true, rollNumber: true, email: true },
  orderBy: { rollNumber: 'asc' },
});
const cseFaculty = await prisma.user.findFirst({ where: { collegeId: COLLEGE, deletedAt: null, kind: 'FACULTY', departmentId: cse!.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
const trainer = await prisma.user.findFirst({ where: { collegeId: COLLEGE, email: 'hari.11@rvscollege.test' }, select: { id: true, name: true } });
const admin = await prisma.user.findFirst({ where: { collegeId: COLLEGE, email: ADMIN_EMAIL }, select: { id: true } });

// ── Enrol (as the LMS Admin) ──
const adminCookie = await sessionFor(admin!.id);
const st = await call(adminCookie, 'POST', `/lms/courses/${COURSE}/people`, { userIds: students.map((s) => s.id), role: 'STUDENT' });
console.log(`Students: ${st.added} added, ${st.changed} already in (${students.length} picked)`);
const tc = await call(adminCookie, 'POST', `/lms/courses/${COURSE}/people`, { userIds: [trainer!.id, cseFaculty!.id], role: 'TEACHER' });
console.log(`Teachers: ${trainer!.name}, ${cseFaculty!.name} — ${tc.added} added, ${tc.changed} already in`);
await signOut(adminCookie);

// Students whose own LMS access was switched off (Danial) can't open the course: on, as the college admin would.
const off = await prisma.moduleAccess.findMany({ where: { collegeId: COLLEGE, moduleKey: 'lms', enabled: false, userId: { in: students.map((s) => s.id) } }, select: { userId: true } });
if (off.length) {
  const collegeAdmin = await sessionFor('cmvjqa6g3008pekik4xtjedfa'); // Rooban, College Administrator
  const r = await call(collegeAdmin, 'POST', '/people/bulk/module-access', { ids: off.map((o) => o.userId), moduleKey: 'lms', enabled: true });
  console.log(`LMS access turned on for ${off.length}:`, JSON.stringify(r));
  await signOut(collegeAdmin);
}

// ── The tests' questions (what a student who knows the answer would pick / write) ──
const questions = new Map(
  await Promise.all(TESTS.map(async (t) => [t.id, await prisma.lmsQuestion.findMany({ where: { activityId: t.id }, orderBy: { sortOrder: 'asc' }, select: { id: true, type: true, options: true, answer: true, config: true } })] as const)),
);
const BUGGY: Record<string, (sol: string) => string> = {
  python: (s) => s.replace(/print\((.*)\)\s*$/m, 'print($1, end="!")'), // right idea, wrong output
  java: (s) => s.replace(/System\.out\.println\(/, 'System.out.print("> " + '),
};

function answersFor(testId: string, ability: number, r: () => number) {
  const answers: Record<string, string | string[]> = {};
  for (const q of questions.get(testId)!) {
    if (q.type === 'SINGLE' || q.type === 'TRUE_FALSE') {
      const opts = ((q.options as Array<{ id: string }>) ?? []).map((o) => o.id);
      const right = q.answer as string;
      if (r() < 0.04) continue; // left blank
      answers[q.id] = r() < ability ? right : (opts.filter((o) => o !== right)[Math.floor(r() * (opts.length - 1))] ?? right);
    } else if (q.type === 'CODE') {
      const cfg = q.config as { solution?: string; starter?: string; language?: string };
      const roll = r();
      if (roll < ability) answers[q.id] = cfg.solution ?? cfg.starter ?? '';
      else if (roll < ability + (1 - ability) * 0.5) answers[q.id] = (BUGGY[cfg.language ?? ''] ?? ((s: string) => s))(cfg.solution ?? '');
      else if (cfg.starter?.trim()) answers[q.id] = cfg.starter; // ran out of time: the starter as it was
    }
  }
  return answers;
}

async function sit(cookie: string, test: (typeof TESTS)[number], ability: number, r: () => number) {
  const answers = answersFor(test.id, ability, r);
  if (!Object.keys(answers).length) return 'blank';
  const t = await call(cookie, 'POST', `/lms/activities/${test.id}/start`);
  // Half the answers saved as they go, then the rest.
  const half = Object.fromEntries(Object.entries(answers).slice(0, Math.ceil(Object.keys(answers).length / 2)));
  const counts = { tabSwitches: r() < 0.2 ? 1 + Math.floor(r() * 3) : 0, copyBlocked: r() < 0.1 ? 1 : 0, fullscreenExits: 0 };
  await call(cookie, 'PUT', `/lms/activities/${test.id}/try`, { attempt: t.id, answers: half, results: {}, counts });
  await pause(150 + Math.floor(r() * 400));
  const form = new FormData();
  form.set('answers', JSON.stringify(answers));
  form.set('results', '{}');
  form.set('proctor', JSON.stringify(counts));
  form.set('attempt', t.id);
  const done = await call(cookie, 'POST', `/lms/activities/${test.id}/submit`, undefined, form);
  return done.status as string;
}

// ── Each student sits the tests ──
const tally: Record<string, Record<string, number>> = {};
const failures: string[] = [];
async function student(s: (typeof students)[number]) {
  const r = rng(s.id);
  const ability = 0.35 + r() * 0.6;
  // Run again: what they've handed in already counts (no extra tries on the unlimited tests).
  const handed = await prisma.lmsSubmission.groupBy({ by: ['activityId'], where: { userId: s.id, activityId: { in: TESTS.map((t) => t.id) }, status: { not: 'IN_PROGRESS' } }, _count: true });
  const had = new Map(handed.map((h) => [h.activityId, h._count]));
  const cookie = await sessionFor(s.id);
  try {
    for (const test of TESTS) {
      if (r() > test.attend) { (tally[test.name] ??= {}).absent = (tally[test.name].absent ?? 0) + 1; continue; }
      const tries = test.retry && r() < test.retry ? 2 : 1;
      for (let i = s.email === 'victor@gmail.com' ? tries : (had.get(test.id) ?? 0); i < tries; i++) {
        try {
          const status = await sit(cookie, test, Math.min(0.97, ability + i * 0.12), r);
          (tally[test.name] ??= {})[status] = (tally[test.name][status] ?? 0) + 1;
        } catch (e) {
          failures.push(`${s.rollNumber} ${s.name} · ${test.name}: ${(e as Error).message}`);
          break;
        }
      }
    }
  } finally {
    await signOut(cookie);
  }
  process.stdout.write('.');
}
const todo = [...students];
await Promise.all(Array.from({ length: 2 }, async () => { for (let s = todo.shift(); s; s = todo.shift()) await student(s); }));
console.log('\nResults by test:', JSON.stringify(tally, null, 1));
if (failures.length) console.log(`Failures (${failures.length}):\n  ` + failures.join('\n  '));
await prisma.$disconnect();
