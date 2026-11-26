/**
 * Python Foundation: the Learn tab's "Try it yourself" part (W3Schools-style snippets students open in an editor and
 * run) for each topic — from the "tryIt" lists in scripts/learn-content/*.json, and scripts/tryit-extra.json (topics
 * whose page isn't in those files). Only that part of a page is written; everything else on it is kept. A page that
 * already has Try it yourself snippets is left as it is (a teacher may have written or changed them), unless --replace.
 * Where a page has its own order of parts, Try it yourself goes in after Sample program.
 *
 *   tsx --env-file=.env scripts/python-foundation-tryit.ts            add where missing
 *   tsx --env-file=.env scripts/python-foundation-tryit.ts --replace  write them all from the files
 *   tsx --env-file=.env scripts/python-foundation-tryit.ts --dry      only say what it would do
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../src/db/prisma.js';

const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const replace = process.argv.includes('--replace');
const dry = process.argv.includes('--dry');
const ORDER = '_order';

type TryItem = { task: string; lang: string; code: string };
const here = dirname(fileURLToPath(import.meta.url));
const snippets: Record<string, TryItem[]> = {};
const dir = join(here, 'learn-content');
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort())
  for (const [title, page] of Object.entries(JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, { tryIt?: TryItem[] }>)) if (page.tryIt) snippets[title] = page.tryIt;
Object.assign(snippets, JSON.parse(readFileSync(join(here, 'tryit-extra.json'), 'utf8')) as Record<string, TryItem[]>);

const bad = Object.entries(snippets).filter(([, l]) => !Array.isArray(l) || !l.length || l.some((x) => typeof x.task !== 'string' || typeof x.lang !== 'string' || typeof x.code !== 'string' || !x.code.trim()));
if (bad.length) throw new Error(`Fix these first: ${bad.map(([t]) => t).join(' | ')}`);

const topics = await prisma.lmsOutlineNode.findMany({ where: { courseId: COURSE }, select: { id: true, title: true, level: true } });
const pages = await prisma.lmsTabPage.findMany({ where: { courseId: COURSE, tab: 'Learn', nodeId: { not: null } }, select: { id: true, nodeId: true, content: true } });

let added = 0;
let replaced = 0;
let kept = 0;
const noPage: string[] = [];
for (const [title, tryIt] of Object.entries(snippets)) {
  const node = topics.find((n) => n.title === title);
  const page = node && pages.find((p) => p.nodeId === node.id);
  if (!page) {
    noPage.push(title);
    continue;
  }
  const content = { ...(page.content as Record<string, unknown>) };
  const had = Array.isArray(content.tryIt) && (content.tryIt as unknown[]).length > 0;
  if (had && !replace) {
    kept++;
    continue;
  }
  content.tryIt = tryIt;
  // A page with its own order of parts: in after Sample program (else at the end).
  if (Array.isArray(content[ORDER]) && !(content[ORDER] as string[]).includes('tryIt')) {
    const order = [...(content[ORDER] as string[])];
    const at = order.indexOf('sample');
    order.splice(at >= 0 ? at + 1 : order.length, 0, 'tryIt');
    content[ORDER] = order;
  }
  if (!dry) await prisma.lmsTabPage.update({ where: { id: page.id }, data: { content: content as object } });
  if (had) replaced++;
  else added++;
}
console.log(`${dry ? '[dry] ' : ''}added ${added} · replaced ${replaced} · kept ${kept} (already had Try it yourself)`);
if (noPage.length) console.log(`No Learn page for: ${noPage.join(' | ')}`);
const without = topics.filter((n) => n.level === 3 && !snippets[n.title]).map((n) => n.title);
console.log(`Topics with no snippets in the files (${without.length}): ${without.join(' | ')}`);
await prisma.$disconnect();
