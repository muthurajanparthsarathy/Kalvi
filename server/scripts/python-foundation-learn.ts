/**
 * Python Foundation: the Learn tab's Notion page for each topic, from scripts/learn-content/*.json — each file an object
 * of topic title → page (the Learn format, client lib/tabFormats.ts: intro, useWhen, syntax, examples, sample, notes,
 * summary). A topic that already has a Learn page is left as it is (a teacher may have written or changed it), unless
 * --replace is passed.
 *
 *   tsx --env-file=.env scripts/python-foundation-learn.ts            add the pages that are missing
 *   tsx --env-file=.env scripts/python-foundation-learn.ts --replace  write every page from the files
 *   tsx --env-file=.env scripts/python-foundation-learn.ts --dry      only say what it would do
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../src/db/prisma.js';

const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const replace = process.argv.includes('--replace');
const dry = process.argv.includes('--dry');

type Code = { lang: string; code: string; note: string; output?: string };
type Page = { intro: string; useWhen: string[]; syntax: Code; examples: Array<{ text: string; code: string }>; sample: Code; notes: string[]; summary: string[] };

const dir = join(dirname(fileURLToPath(import.meta.url)), 'learn-content');
const pages: Record<string, Page> = {};
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) Object.assign(pages, JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, Page>);

// A page must have every section, in the right shape — a mistake here would show students a broken page.
const bad = (t: string, p: Page) => {
  const code = (c: Code) => c && typeof c.code === 'string' && c.code.trim() && typeof c.lang === 'string' && typeof c.note === 'string';
  const list = (l: string[]) => Array.isArray(l) && l.length > 0 && l.every((x) => typeof x === 'string' && x.trim());
  if (typeof p.intro !== 'string' || !p.intro.trim()) return `${t}: intro`;
  if (!list(p.useWhen) || !list(p.notes) || !list(p.summary)) return `${t}: a list`;
  if (!code(p.syntax) || !code(p.sample)) return `${t}: syntax / sample`;
  if (!Array.isArray(p.examples) || !p.examples.length || p.examples.some((e) => typeof e.text !== 'string' || typeof e.code !== 'string' || !e.code.trim())) return `${t}: examples`;
  return null;
};
const problems = Object.entries(pages).map(([t, p]) => bad(t, p)).filter(Boolean);
if (problems.length) throw new Error(`Fix these pages first:\n${problems.join('\n')}`);

const course = await prisma.lmsCourse.findUniqueOrThrow({ where: { id: COURSE }, select: { collegeId: true } });
const topics = await prisma.lmsOutlineNode.findMany({ where: { courseId: COURSE }, select: { id: true, title: true, level: true } });
const had = new Set((await prisma.lmsTabPage.findMany({ where: { courseId: COURSE, tab: 'Learn', nodeId: { not: null } }, select: { nodeId: true } })).map((r) => r.nodeId));

let added = 0;
let replaced = 0;
let kept = 0;
const missing: string[] = [];
for (const [title, content] of Object.entries(pages)) {
  const node = topics.find((n) => n.title === title);
  if (!node) {
    missing.push(title);
    continue;
  }
  if (had.has(node.id) && !replace) {
    kept++;
    continue;
  }
  if (!dry) {
    const row = await prisma.lmsTabPage.findFirst({ where: { courseId: COURSE, nodeId: node.id, tab: 'Learn' }, select: { id: true } });
    if (row) await prisma.lmsTabPage.update({ where: { id: row.id }, data: { content } });
    else await prisma.lmsTabPage.create({ data: { collegeId: course.collegeId, courseId: COURSE, nodeId: node.id, tab: 'Learn', content } });
  }
  if (had.has(node.id)) replaced++;
  else added++;
}
console.log(`${dry ? '[dry] ' : ''}added ${added} · replaced ${replaced} · kept ${kept} (already had a Learn page)`);
if (missing.length) console.log(`No topic called: ${missing.join(' | ')}`);
const without = topics.filter((n) => n.level === 3 && !had.has(n.id) && !pages[n.title]).map((n) => n.title);
console.log(`Topics still without a Learn page (${without.length}): ${without.join(' | ')}`);
await prisma.$disconnect();
