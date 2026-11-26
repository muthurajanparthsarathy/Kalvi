/**
 * Fills a structure-grid course's outline with a worked example: modules and topics named properly, skills and a level
 * on each, planned hours spread across the course's own teaching elements, and a few merged cells so the grid shows
 * what merging looks like.
 *
 * It replaces the course's outline, so run it on a course you're happy to rebuild — a demo or a scratch course. What it
 * writes matches what the grid would have written by hand: hours are keyed `{ iDo: { "<element>": h } }` (lms/setup.ts
 * hoursOf), kept only for elements the course actually picked, and a merged cell spans rows next to each other in one
 * column, with its hours shared out among them, so the totals and the Program calendar still add up.
 *
 * Run it again and it rebuilds the same outline from scratch — the ids change, nothing else does.
 *
 *   npm run demo:structure -w server -- cmwlmxjv9004eekhkz6ytty28   # a course id
 *   npm run demo:structure -w server -- S1101                       # or its code
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import { elementsOf, pedagogyOf } from '../src/modules/lms/setup.js';

const prisma = new PrismaClient();

/** Hours by element name, as this file writes them; an element the course doesn't have is left out when it's saved. */
type Hours = Record<string, number>;
type Topic = { title: string; summary: string; difficulty: string[]; hours: Hours };
type Module = { title: string; summary: string; topics: Topic[] };

const SKILLS = ['python'];

const PLAN: Module[] = [
  {
    title: 'Getting started with Python',
    summary: 'What Python is, how to run it, and how to keep your first programs readable.',
    topics: [
      { title: 'Installing Python and the editor', summary: 'The interpreter, the editor and a first check that both work.', difficulty: ['BASIC'], hours: { Learn: 2, Practical: 1 } },
      { title: 'Your first program', summary: 'Writing, saving and running a .py file, and reading what the error says.', difficulty: ['BASIC'], hours: { Learn: 2, Practical: 1, Practice: 1 } },
      { title: 'Comments and readable code', summary: 'Comments, spacing and names that say what the code is for.', difficulty: ['BASIC'], hours: { Learn: 1, Practice: 1 } },
    ],
  },
  {
    title: 'Variables and data types',
    summary: 'Holding values, the kinds Python has, and moving between them.',
    topics: [
      { title: 'Variables and assignment', summary: 'Naming a value, changing it, and what dynamic typing means.', difficulty: ['BASIC'], hours: { Learn: 2, Practice: 1 } },
      { title: 'Numbers, strings and booleans', summary: 'The everyday types and the operators that go with each.', difficulty: ['BASIC', 'EASY'], hours: { Learn: 2, Practice: 1 } },
      { title: 'Type conversion', summary: 'int(), float(), str() and the errors a bad conversion raises.', difficulty: ['EASY'], hours: { Learn: 1, Practical: 2 } },
      { title: 'Reading input, printing output', summary: 'input() and print(), and formatting what you show.', difficulty: ['EASY'], hours: { Learn: 1, Practical: 1, Assignment: 2 } },
    ],
  },
  {
    title: 'Control flow',
    summary: 'Choosing what runs, and running it again.',
    topics: [
      { title: 'Conditions', summary: 'if, elif and else, and the comparisons that drive them.', difficulty: ['EASY'], hours: { Learn: 2, Practical: 2 } },
      { title: 'Loops', summary: 'for over a sequence, while on a condition, and range().', difficulty: ['EASY', 'MEDIUM'], hours: { Learn: 2, Practical: 2, Practice: 2 } },
      { title: 'Breaking out and skipping', summary: 'break, continue, else on a loop, and when each is the clearer one.', difficulty: ['MEDIUM'], hours: { Learn: 1, Practice: 1, 'Test your skills': 1 } },
    ],
  },
  {
    title: 'Putting it together',
    summary: 'The pieces a small program is built from, then one built end to end.',
    topics: [
      { title: 'Functions', summary: 'def, arguments, return, and why a function beats repeating yourself.', difficulty: ['MEDIUM'], hours: { Learn: 2, Practical: 2 } },
      { title: 'Lists and dictionaries', summary: 'Holding many values, walking them, and looking one up by key.', difficulty: ['MEDIUM'], hours: { Learn: 2, Practical: 2, Practice: 1 } },
      { title: 'Mini project', summary: 'One program of your own, handed in and marked against the checklist.', difficulty: ['MEDIUM', 'HARD'], hours: { Assignment: 4, 'Test your skills': 2 } },
    ],
  },
];

/**
 * The merged cells, by the rows they span. A row is a leaf topic, counted from 1 in the order above — the order the grid
 * reads them. `column` is a teaching element (an hours cell), 'skills' or 'level'.
 */
const MERGES: Array<{ column: string; rows: [number, number] }> = [
  { column: 'Learn', rows: [1, 2] },
  { column: 'Practice', rows: [4, 5] },
  { column: 'Practical', rows: [8, 9] },
  { column: 'Learn', rows: [11, 12] },
  { column: 'skills', rows: [11, 12] },
];

async function main() {
  const key = process.argv[2];
  if (!key) throw new Error('Name the course: its id, or its code (npm run demo:structure -w server -- S1101)');
  const course = await prisma.lmsCourse.findFirst({
    where: { OR: [{ id: key }, { code: key.toUpperCase() }] },
    select: { id: true, code: true, title: true, collegeId: true, layout: true, levelNames: true, pedagogy: true },
  });
  if (!course) throw new Error(`No course with id or code "${key}"`);
  if (course.layout !== 'GRID') throw new Error(`${course.code} runs as ${course.layout}, not the structure grid — there's no grid to fill.`);

  // Only the elements this course picked take hours; the grid has no column for any other, and the server drops them.
  const elements = elementsOf(pedagogyOf(course.pedagogy));
  const stageOf = new Map(elements.map((e) => [e.name, e.stage]));
  const planned = [...new Set(PLAN.flatMap((m) => m.topics.flatMap((t) => Object.keys(t.hours))))];
  const missing = planned.filter((n) => !stageOf.has(n));
  if (missing.length) console.log(`! This course has no ${missing.map((m) => `"${m}"`).join(', ')} element — those hours are left out. Pick them in its details → Pedagogy.`);

  /** Hours as the outline keeps them: by stage, then element, and only what the course has. */
  const hoursJson = (h: Hours): Prisma.InputJsonValue => {
    const out: Record<string, Record<string, number>> = { iDo: {}, weDo: {}, youDo: {} };
    for (const [name, n] of Object.entries(h)) {
      const stage = stageOf.get(name);
      if (stage && n > 0) out[stage]![name] = n;
    }
    return out;
  };

  const had = await prisma.lmsOutlineNode.count({ where: { courseId: course.id } });
  const loose = await prisma.lmsResource.count({ where: { courseId: course.id, nodeId: { not: null } } });

  // Out with the old outline (its children go with it), in with the new.
  await prisma.lmsOutlineNode.deleteMany({ where: { courseId: course.id } });

  /** The leaf topics in the order the grid reads them, so a merge can name its rows by number. */
  const rowIds: string[] = [];
  for (const [m, mod] of PLAN.entries()) {
    const parent = await prisma.lmsOutlineNode.create({
      data: { collegeId: course.collegeId, courseId: course.id, parentId: null, level: 1, sortOrder: m, title: mod.title, summary: mod.summary, skills: SKILLS, difficulty: [] },
      select: { id: true },
    });
    for (const [t, topic] of mod.topics.entries()) {
      const row = await prisma.lmsOutlineNode.create({
        data: {
          collegeId: course.collegeId,
          courseId: course.id,
          parentId: parent.id,
          level: 2,
          sortOrder: t,
          title: topic.title,
          summary: topic.summary,
          skills: SKILLS,
          difficulty: topic.difficulty,
          hours: hoursJson(topic.hours),
        },
        select: { id: true },
      });
      rowIds.push(row.id);
    }
  }

  // The merged cells. A column is "<stage>:<element>" for hours, or 'skills' / 'level' as they are.
  const merges = MERGES.flatMap((m, i) => {
    const stage = stageOf.get(m.column);
    if (m.column !== 'skills' && m.column !== 'level' && !stage) return [];
    const column = stage ? `${stage}:${m.column}` : m.column;
    const nodeIds = rowIds.slice(m.rows[0] - 1, m.rows[1]);
    return nodeIds.length === m.rows[1] - m.rows[0] + 1 ? [{ id: `demo${i}${Date.now().toString(36)}`, column, nodeIds }] : [];
  });
  await prisma.lmsCourse.update({ where: { id: course.id }, data: { structureMerges: merges as unknown as Prisma.InputJsonValue } });

  const total = PLAN.flatMap((m) => m.topics).reduce((n, t) => n + Object.entries(t.hours).reduce((a, [name, v]) => a + (stageOf.has(name) ? v : 0), 0), 0);
  console.log(`${course.code} · ${course.title}`);
  console.log(`  replaced ${had} outline items with ${PLAN.length} ${course.levelNames[0]?.toLowerCase() ?? 'module'}s and ${rowIds.length} ${course.levelNames[1]?.toLowerCase() ?? 'topic'}s`);
  console.log(`  ${total} hours planned across ${elements.map((e) => e.name).join(', ')}`);
  console.log(`  ${merges.length} merged cells: ${merges.map((m) => m.column).join(', ')}`);
  if (loose) console.log(`  ! ${loose} resource(s) were on the old items — they're still in the course, now on no item. Put them back from Resources.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
