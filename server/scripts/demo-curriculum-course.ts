/**
 * Makes one course that follows the college's curriculum, with its syllabus filled in — so the Curriculum page has a
 * worked example to read rather than an empty form.
 *
 * Its shape is not written here: the course takes its layout, hierarchy levels and teaching elements from the college's
 * curriculum (LMS → Settings → Curriculum), the same way the course form does, through `curriculumData`. Its syllabus
 * goes through the server's own `syllabusInput`, so what lands is exactly what the Curriculum page would have saved.
 * Only the steps the college keeps switched on are filled; a step it has turned off is left alone.
 *
 * Run it again and it rewrites the same course — the code is its handle.
 *
 *   npm run demo:curriculum -w server                 # into the college with the most LMS courses
 *   npm run demo:curriculum -w server -- CS3492       # under a code of your own
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import { settingsOf } from '../src/modules/lms/common.js';
import { curriculumData, syllabusInput } from '../src/modules/lms/setup.js';

const prisma = new PrismaClient();

const CODE = 'CS3492';
const TITLE = 'Database Management Systems';

/** The syllabus, as it reads on an Anna University course page. */
const SYLLABUS = {
  category: 'PCC',
  regulation: 'R2021',
  ltpc: { l: 3, t: 0, p: 0, c: 3 },
  objectives: [
    'To learn the fundamentals of data models and to represent a database system using ER diagrams.',
    'To study SQL and relational database design.',
    'To understand the internal storage structures using different file and indexing techniques.',
    'To understand the concept of transaction processing and concurrency control.',
    'To have an introductory knowledge about the distributed and NoSQL databases.',
  ],
  units: [
    {
      title: 'Relational databases',
      topics:
        'Purpose of a database system — views of data — data models — database system architecture — introduction to the relational model — relational algebra — SQL: data definition, queries, set operations, aggregate functions, nested sub-queries, views, joins, integrity constraints, triggers.',
      periods: 9,
    },
    {
      title: 'Database design',
      topics:
        'Entity-relationship model — ER diagrams — enhanced ER model — ER to relational mapping — functional dependencies — non-loss decomposition — first, second and third normal forms — dependency preservation — Boyce/Codd normal form — multi-valued dependencies and fourth normal form — join dependencies and fifth normal form.',
      periods: 9,
    },
    {
      title: 'Transactions',
      topics:
        'Transaction concepts — ACID properties — schedules — serialisability — transaction support in SQL — need for concurrency — concurrency control: two-phase locking, timestamp ordering, multi-version, validation and snapshot isolation — deadlock handling — recovery concepts — log-based recovery — checkpoints — shadow paging.',
      periods: 9,
    },
    {
      title: 'Implementation techniques',
      topics:
        'RAID — file organisation — organisation of records in files — indexing and hashing — ordered indices — B+ tree and B tree index files — static and dynamic hashing — query processing overview — algorithms for selection, sorting and join operations — query optimisation using heuristics.',
      periods: 9,
    },
    {
      title: 'Advanced topics',
      topics:
        'Distributed databases: architecture, data storage, transaction processing, query processing — NoSQL databases: introduction, CAP theorem, document-based, key-value pairs, column-oriented and graph databases — database security: security issues, access control based on privileges, role-based access control.',
      periods: 9,
    },
  ],
  outcomes: [
    'Construct SQL queries using relational algebra on a given database.',
    'Design a database using the ER model and normalise it to a given normal form.',
    'Explain transaction processing and apply concurrency control to a given schedule.',
    'Choose a suitable file organisation and indexing technique for a given workload.',
    'Describe the design of distributed and NoSQL databases and apply access control to them.',
  ],
  books: {
    text: [
      'Abraham Silberschatz, Henry F. Korth, S. Sudarshan, "Database System Concepts", Seventh Edition, McGraw Hill, 2020.',
      'Ramez Elmasri, Shamkant B. Navathe, "Fundamentals of Database Systems", Seventh Edition, Pearson Education, 2017.',
    ],
    refs: [
      'C. J. Date, A. Kannan, S. Swamynathan, "An Introduction to Database Systems", Eighth Edition, Pearson Education, 2006.',
      'Raghu Ramakrishnan, Johannes Gehrke, "Database Management Systems", Fourth Edition, McGraw Hill, 2015.',
      'Guy Harrison, "Next Generation Databases: NoSQL and Big Data", Apress, 2015.',
    ],
  },
  // CO1–CO5 against PO1–PO12: 3 substantial, 2 moderate, 1 slight.
  mapping: {
    '0': { '0': 3, '1': 3, '2': 2, '3': 2, '4': 2, '11': 1 },
    '1': { '0': 3, '1': 3, '2': 3, '3': 2, '4': 2, '11': 1 },
    '2': { '0': 3, '1': 2, '2': 2, '3': 2, '4': 1, '11': 1 },
    '3': { '0': 3, '1': 3, '2': 2, '3': 2, '4': 2, '11': 2 },
    '4': { '0': 2, '1': 2, '2': 2, '3': 1, '4': 2, '6': 1, '11': 2 },
  },
};

/** The outline the syllabus implies: a module per unit, with the topics under it as its own items. */
const topicsOf = (unit: { topics: string }) =>
  unit.topics
    .split(/\s+—\s+|\s+-\s+/)
    .map((t) => t.trim().replace(/[.,;:]+$/, ''))
    .filter((t) => t.length > 2)
    .slice(0, 8);

async function main() {
  const code = (process.argv[2] ?? CODE).toUpperCase();
  const college = await prisma.college.findFirst({
    where: { lmsCourses: { some: {} } },
    select: { id: true, name: true },
    orderBy: { lmsCourses: { _count: 'desc' } },
  });
  if (!college) throw new Error('No college with LMS courses yet');

  const settings = await settingsOf(college.id);
  const curriculum = settings.curriculum;
  const on = curriculum.steps.filter((s) => s.on).map((s) => s.kind);
  // Only what the college asks for: a step it has switched off is left out of the syllabus.
  const syllabus = syllabusInput.parse({
    category: on.includes('details') ? SYLLABUS.category : '',
    regulation: on.includes('details') ? SYLLABUS.regulation : '',
    ltpc: on.includes('details') ? SYLLABUS.ltpc : { l: 0, t: 0, p: 0, c: 0 },
    objectives: on.includes('objectives') ? SYLLABUS.objectives : [],
    units: on.includes('units') ? SYLLABUS.units.slice(0, curriculum.steps.find((s) => s.kind === 'units')?.count ?? 5) : [],
    outcomes: on.includes('outcomes') ? SYLLABUS.outcomes : [],
    books: on.includes('books') ? SYLLABUS.books : { text: [], refs: [] },
    mapping: on.includes('mapping') ? SYLLABUS.mapping : {},
  });

  // Where it sits: the department the curriculum's courses already run in, with its degree and newest batch.
  const department = await prisma.department.findFirst({ where: { collegeId: college.id, code: 'MX' }, select: { id: true, degreeId: true } });
  const batch = await prisma.batch.findFirst({ where: { collegeId: college.id, ...(department?.degreeId ? { degreeId: department.degreeId } : {}) }, select: { id: true, label: true }, orderBy: { label: 'desc' } });
  const owner = await prisma.lmsCourse.findFirst({ where: { collegeId: college.id, createdById: { not: null } }, select: { createdById: true } });

  const shape = curriculumData(curriculum);
  const data = {
    collegeId: college.id,
    code,
    title: TITLE,
    description: 'The relational model, designing and normalising a database, transactions and concurrency, how a database stores and finds its data, and where distributed and NoSQL databases fit.',
    degreeId: department?.degreeId ?? null,
    departmentId: department?.id ?? null,
    batchId: batch?.id ?? null,
    semester: 4,
    level: 'INTERMEDIATE',
    status: 'PUBLISHED',
    followsCurriculum: true,
    syllabus: syllabus as unknown as Prisma.InputJsonValue,
    languages: ['sql'],
    createdById: owner?.createdById ?? null,
    ...shape,
  };

  const had = await prisma.lmsCourse.findFirst({ where: { collegeId: college.id, code }, select: { id: true } });
  const course = had
    ? await prisma.lmsCourse.update({ where: { id: had.id }, data, select: { id: true, code: true, title: true } })
    : await prisma.lmsCourse.create({ data, select: { id: true, code: true, title: true } });

  // The outline the syllabus implies: a module per unit, its topics under it.
  await prisma.lmsOutlineNode.deleteMany({ where: { courseId: course.id } });
  for (const [i, unit] of syllabus.units.entries()) {
    const module = await prisma.lmsOutlineNode.create({
      data: { collegeId: college.id, courseId: course.id, parentId: null, level: 1, sortOrder: i, title: `UNIT ${['I', 'II', 'III', 'IV', 'V'][i] ?? i + 1} — ${unit.title}`, summary: unit.topics.slice(0, 900), skills: [], difficulty: [] },
      select: { id: true },
    });
    const topics = topicsOf(unit);
    for (const [j, title] of topics.entries()) {
      // The unit's periods, shared evenly over its topics and put against the first teaching element.
      const share = Math.round((unit.periods / Math.max(1, topics.length)) * 100) / 100;
      const element = curriculum.elements[0];
      await prisma.lmsOutlineNode.create({
        data: {
          collegeId: college.id,
          courseId: course.id,
          parentId: module.id,
          level: 2,
          sortOrder: j,
          title: title.length > 90 ? `${title.slice(0, 88)}…` : title,
          skills: [],
          difficulty: [i < 2 ? 'EASY' : i < 4 ? 'MEDIUM' : 'HARD'],
          hours: (element ? { iDo: { [element]: share }, weDo: {}, youDo: {} } : { iDo: {}, weDo: {}, youDo: {} }) as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }

  const nodes = await prisma.lmsOutlineNode.count({ where: { courseId: course.id } });
  console.log(`${college.name}`);
  console.log(`${had ? 'Rewrote' : 'Made'} ${course.code} · ${course.title}`);
  console.log(`  follows the curriculum: ${shape.layout} · ${shape.levelNames.join(' → ')} · ${curriculum.elements.join(', ')}`);
  console.log(`  syllabus: ${syllabus.category} · ${syllabus.regulation} · L-T-P-C ${syllabus.ltpc.l}-${syllabus.ltpc.t}-${syllabus.ltpc.p}-${syllabus.ltpc.c}`);
  console.log(`            ${syllabus.objectives.length} objectives · ${syllabus.units.length} units (${syllabus.units.reduce((n, u) => n + u.periods, 0)} periods) · ${syllabus.outcomes.length} outcomes`);
  console.log(`            ${syllabus.books.text.length} text books · ${syllabus.books.refs.length} references · ${Object.values(syllabus.mapping).reduce((n, r) => n + Object.keys(r).length, 0)} mapping cells`);
  console.log(`  outline: ${nodes} items — a module per unit, its topics under it`);
  console.log(`  open it: /lms/courses/${course.id}/curriculum`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
