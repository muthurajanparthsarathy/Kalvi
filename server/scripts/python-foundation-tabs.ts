/**
 * Dev only: PF101 · Python Foundation's tabs become Learn · Practical · Practice · Test your skill (Assignment and
 * Assessment go). Learn takes its Notion page and every kind of file, link and page; Practical and Practice take
 * assignments; Test your skill takes assessments. The work moves with them: programming (and any non-MCQ) assignments to
 * Practical, MCQ assignments to Practice, every assessment to Test your skill. Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-foundation-tabs.ts [--dry]
 */
import { prisma } from '../src/db/prisma.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to change demo LMS data in production.');
  process.exit(1);
}

const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const dry = process.argv.includes('--dry');
const TABS = ['Learn', 'Practical', 'Practice', 'Test your skill'];
const LEARN = ['parts', 'video', 'ppt', 'pdf', 'image', 'zip', 'document', 'audio', 'reference', 'videoLink', 'webLink', 'page'];
const TAKES: Record<string, string[]> = { Learn: LEARN, Practical: ['assignment'], Practice: ['assignment'], 'Test your skill': ['assessment'] };

const course = await prisma.lmsCourse.findUniqueOrThrow({ where: { id: COURSE }, select: { tabs: true, layout: true, resourceTypes: true } });
console.log(`tabs now: ${course.tabs.join(' · ')} (${course.layout})`);
const types = { ...((course.resourceTypes as Record<string, unknown>) ?? {}), tabs: TAKES };

const acts = await prisma.lmsActivity.findMany({ where: { courseId: COURSE }, select: { id: true, code: true, title: true, kind: true, content: true, element: true } });
const target = (a: (typeof acts)[number]) => (a.kind === 'ASSESSMENT' ? 'Test your skill' : a.content === 'QUIZ' ? 'Practice' : 'Practical');
const moves = acts.filter((a) => a.element !== target(a));
const strays = await prisma.lmsResource.count({ where: { courseId: COURSE, element: { in: ['Assignment', 'Assessment', 'Mock'] } } });

if (!dry) {
  await prisma.lmsCourse.update({ where: { id: COURSE }, data: { tabs: TABS, resourceTypes: types } });
  for (const t of ['Practical', 'Practice', 'Test your skill']) {
    const ids = moves.filter((a) => target(a) === t).map((a) => a.id);
    if (ids.length) await prisma.lmsActivity.updateMany({ where: { id: { in: ids } }, data: { element: t } });
  }
  // Files left on a tab that's gone show under Learn (the first tab); say where they belong.
  if (strays) await prisma.lmsResource.updateMany({ where: { courseId: COURSE, element: { in: ['Assignment', 'Assessment', 'Mock'] } }, data: { element: 'Learn' } });
}
console.log(`${dry ? '[dry] ' : ''}tabs → ${TABS.join(' · ')}`);
for (const t of ['Practical', 'Practice', 'Test your skill']) {
  const list = acts.filter((a) => target(a) === t);
  console.log(`${t}: ${list.length} — ${list.map((a) => a.code).join(' ')}`);
}
console.log(`moved ${moves.length} activities · ${strays} files on old tabs → Learn`);
await prisma.$disconnect();
