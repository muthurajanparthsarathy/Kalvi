/**
 * LMS → Question bank: the college's own questions, kept outside any course or exercise and reused in them.
 *
 * A bank question has no course, subject or activity. Where it applies is a **degree** and a **department** — Academic
 * Structure's rows when it has them, Dynamic fields → Degrees & departments by name when it doesn't (as a course does:
 * degreeId / degreeName) — or nothing at all: a **General** question, for the whole college. Nothing here is
 * course-specific, and nothing comes from an outside platform: the bank is internal only.
 *
 * Two kinds are written (the only two offered): MCQ — the choice family (one right choice, several, a dropdown,
 * true / false, a short answer, an essay, a number, pairs to match, items to order) — and Programming: a program with
 * its language, starter code and test cases. Each question's own fields, rules and shape are the exercise question's
 * (questions.ts), so a bank question drops straight into an exercise.
 *
 * Who sees what follows the role's data scope for Question bank (lms.bank.*): College = every question; Degree = its
 * degrees'; Department = its departments'. General questions are everyone's, and so is whatever someone wrote.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import { storage, tenantKey } from '../../services/storage.js';
import { bad, optText, type Ctx } from './common.js';
import { removeUnused } from './files.js';
import { DIFFICULTIES } from './plan.js';
import { checkQuestion, questionData, questionFields, questionView, QUESTION_TYPES, withConfig, type QType } from './questions.js';

/** What a bank question is: MCQ (the choice family) or PROGRAM (code). Nothing else is written here. */
export const GROUPS = ['MCQ', 'PROGRAM'] as const;
export type Group = (typeof GROUPS)[number];
/** Where it applies: the whole college, a degree, or one department. */
export const SCOPES = ['GENERAL', 'DEGREE', 'DEPARTMENT'] as const;
export type Scope = (typeof SCOPES)[number];

/** The question types each kind may be — the bank takes no FILE questions (nothing hands files in here). */
export const GROUP_TYPES: Record<Group, QType[]> = {
  MCQ: QUESTION_TYPES.filter((t) => t !== 'CODE' && t !== 'FILE'),
  PROGRAM: ['CODE'],
};
export const groupOf = (type: QType): Group => (type === 'CODE' ? 'PROGRAM' : 'MCQ');

/** The problem families a programming question is sorted into (the question form's Problem type). */
export const PROBLEM_TYPES = [
  'Algorithm design',
  'Data structures',
  'Dynamic programming',
  'Recursion',
  'Searching & sorting',
  'Strings',
  'Mathematics',
  'Greedy',
  'Graphs',
  'Object-oriented design',
  'Database query',
  'Frontend / UI',
  'Debugging',
  'Other',
] as const;

const label = z.string().trim().min(1).max(120);
/** Where it applies — set together: DEGREE needs a degree, DEPARTMENT a department, GENERAL neither. */
const place = {
  scope: z.enum(SCOPES).default('GENERAL'),
  degreeId: z.string().min(1).nullish(),
  departmentId: z.string().min(1).nullish(),
  /** Dynamic fields' name, for a degree / department Academic Structure doesn't have yet. */
  degreeName: optText(200),
  departmentName: optText(200),
};
const meta = {
  /** What it's about ("Arrays", "DBMS") — typed, and remembered as the bank's own list. */
  category: optText(120),
  problemType: optText(120),
  topics: z.array(label).max(12).default([]),
  tags: z.array(label).max(12).default([]),
  timeComplexity: optText(60),
  spaceComplexity: optText(60),
  isActive: z.boolean().default(true),
};

/**
 * A bank question as the form sends it: the exercise question's own fields and per-type rules (questions.ts —
 * questionFields, checkQuestion, withConfig, so the bank and an exercise never disagree about what a valid question
 * is), plus where it applies and how it's classified.
 */
export const bankInput = questionFields
  .extend(place)
  .extend(meta)
  .superRefine((v, c) => {
    checkQuestion(v, c);
    if (v.type === 'FILE') c.addIssue({ code: 'custom', path: ['type'], message: 'The question bank keeps MCQ and programming questions' });
    if (v.scope === 'DEGREE' && !v.degreeId && !v.degreeName) c.addIssue({ code: 'custom', path: ['degreeId'], message: 'Pick the degree' });
    if (v.scope === 'DEPARTMENT' && !v.departmentId && !v.departmentName) c.addIssue({ code: 'custom', path: ['departmentId'], message: 'Pick the department' });
  })
  .transform(withConfig);
export type BankInput = z.infer<typeof bankInput>;

/** Activating or deactivating one (the list's Status switch). */
export const activeInput = z.object({ isActive: z.boolean() });
export const idsInput = z.object({ ids: z.array(z.string().min(1)).min(1).max(200) });

export const listQuery = z.object({
  group: z.enum(GROUPS).default('MCQ'),
  /** One exact type within the kind (the MCQ list's Type filter). */
  type: z.enum(QUESTION_TYPES).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  /** GENERAL / DEGREE / DEPARTMENT — which questions to show, by where they apply. */
  scope: z.enum(SCOPES).optional(),
  degreeId: z.string().min(1).optional(),
  departmentId: z.string().min(1).optional(),
  category: z.string().trim().max(120).optional(),
  problemType: z.string().trim().max(120).optional(),
  topic: z.string().trim().max(120).optional(),
  tag: z.string().trim().max(120).optional(),
  active: z.enum(['true', 'false', 'all']).default('all'),
  q: z.string().trim().max(120).optional(),
  mine: z.enum(['true', 'false']).default('false'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListQuery = z.infer<typeof listQuery>;

// ───────────── Who reaches which questions ─────────────

/**
 * The questions a permission reaches, as a Prisma filter — General questions and whatever they wrote are always in
 * reach, so a department's coordinator keeps the college-wide bank while adding their own department's.
 */
function reachWhere(ctx: Ctx, permKey: string): Prisma.LmsBankQuestionWhereInput | null {
  const scope = ctx.access.perms.get(permKey);
  if (!scope) return null;
  const a = ctx.access.anchors;
  const general: Prisma.LmsBankQuestionWhereInput = { scope: 'GENERAL' };
  const mine: Prisma.LmsBankQuestionWhereInput = { createdById: ctx.userId };
  switch (scope) {
    case 'COLLEGE':
      return {};
    case 'DEGREE':
      return { OR: [general, mine, { degreeId: { in: a.degreeIds } }, { department: { degreeId: { in: a.degreeIds } } }] };
    case 'DEPARTMENT':
      return { OR: [general, mine, { departmentId: { in: a.departmentIds } }, { degree: { departments: { some: { id: { in: a.departmentIds } } } } }] };
    default:
      return { OR: [general, mine] };
  }
}

/** The filter for a page, or an error when the permission isn't there at all. */
function reach(ctx: Ctx, permKey: string): Prisma.LmsBankQuestionWhereInput {
  const where = reachWhere(ctx, permKey);
  if (!where) throw errors.forbidden('You don’t have access to the question bank');
  return { collegeId: ctx.collegeId, ...where };
}

/** One question, with whoever is asking allowed to change or remove it. */
async function forEdit(ctx: Ctx, id: string, permKey: 'lms.bank.edit' | 'lms.bank.delete') {
  const row = await prisma.lmsBankQuestion.findFirst({ where: { id, ...reach(ctx, permKey) } });
  if (!row) throw errors.notFound('Question');
  return row;
}

type Place = { degreeId: string | null; departmentId: string | null; degreeName: string | null; departmentName: string | null };

/** A degree / department it's filed under must be the college's own (and a department carries its own degree). */
async function checkPlace(ctx: Ctx, v: BankInput): Promise<Place> {
  if (v.scope === 'GENERAL') return { degreeId: null, departmentId: null, degreeName: null, departmentName: null };
  const degreeId = v.degreeId ?? null;
  const departmentId = v.scope === 'DEPARTMENT' ? (v.departmentId ?? null) : null;
  if (degreeId && !(await prisma.degree.findFirst({ where: { id: degreeId, collegeId: ctx.collegeId }, select: { id: true } }))) throw bad('degreeId', 'Pick the degree');
  if (departmentId) {
    const dept = await prisma.department.findFirst({ where: { id: departmentId, collegeId: ctx.collegeId }, select: { degreeId: true } });
    if (!dept) throw bad('departmentId', 'Pick the department');
    // The department's own degree wins — a mismatched pick is filed under the right one rather than refused.
    return { degreeId: dept.degreeId ?? degreeId, departmentId, degreeName: null, departmentName: null };
  }
  return {
    degreeId,
    departmentId: null,
    degreeName: degreeId ? null : (v.degreeName ?? null),
    departmentName: v.scope === 'DEPARTMENT' ? (v.departmentName ?? null) : null,
  };
}

const ROW = {
  id: true,
  scope: true,
  group: true,
  type: true,
  category: true,
  prompt: true,
  options: true,
  answer: true,
  marks: true,
  difficulty: true,
  explanation: true,
  config: true,
  required: true,
  imageKey: true,
  imageName: true,
  problemType: true,
  topics: true,
  tags: true,
  timeComplexity: true,
  spaceComplexity: true,
  isActive: true,
  degreeId: true,
  departmentId: true,
  degreeName: true,
  departmentName: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { name: true } },
  degree: { select: { id: true, shortName: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
} satisfies Prisma.LmsBankQuestionSelect;

type Row = Prisma.LmsBankQuestionGetPayload<{ select: typeof ROW }>;

/** Where it applies, in words — "B.E. · CSE", "B.E." or "General". */
export const placeOf = (r: Pick<Row, 'scope' | 'degree' | 'department' | 'degreeName' | 'departmentName'>): string =>
  r.scope === 'GENERAL' ? 'General' : [r.degree?.shortName ?? r.degreeName, r.department?.code ?? r.departmentName].filter(Boolean).join(' · ') || 'General';

/** A question as the bank shows it: everything a staff member needs, with its picture's link. */
async function view(r: Row, userId: string) {
  const q = await questionView(r, { withAnswers: true, staff: true });
  return {
    ...q,
    scope: r.scope as Scope,
    group: r.group as Group,
    category: r.category,
    place: placeOf(r),
    degree: r.degree,
    department: r.department,
    degreeName: r.degreeName,
    departmentName: r.departmentName,
    problemType: r.problemType,
    topics: r.topics,
    tags: r.tags,
    timeComplexity: r.timeComplexity,
    spaceComplexity: r.spaceComplexity,
    isActive: r.isActive,
    createdBy: r.createdBy?.name ?? null,
    mine: !!r.createdById && r.createdById === userId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
export type BankQuestionView = Awaited<ReturnType<typeof view>>;

// ───────────── The list ─────────────

/** What a search looks in — the question's own words, and the way it's labelled. */
const searchWhere = (q: string): Prisma.LmsBankQuestionWhereInput => ({
  OR: [{ prompt: { contains: q, mode: 'insensitive' } }, { category: { contains: q, mode: 'insensitive' } }, { problemType: { contains: q, mode: 'insensitive' } }, { topics: { has: q } }, { tags: { has: q } }],
});

function filters(q: ListQuery): Prisma.LmsBankQuestionWhereInput[] {
  return [
    { group: q.group },
    q.type ? { type: q.type } : {},
    q.difficulty ? { difficulty: q.difficulty } : {},
    q.scope ? { scope: q.scope } : {},
    q.degreeId ? { degreeId: q.degreeId } : {},
    q.departmentId ? { departmentId: q.departmentId } : {},
    q.category ? { category: q.category } : {},
    q.problemType ? { problemType: q.problemType } : {},
    q.topic ? { topics: { has: q.topic } } : {},
    q.tag ? { tags: { has: q.tag } } : {},
    q.active === 'all' ? {} : { isActive: q.active === 'true' },
    q.q ? searchWhere(q.q) : {},
  ];
}

const tally = (rows: Array<{ _count: { _all: number } }>) => rows.reduce((n, r) => n + r._count._all, 0);
const facet = <K extends string | null>(rows: Array<{ _count: { _all: number } } & Record<string, unknown>>, key: string) =>
  Object.fromEntries(rows.filter((r) => !!r[key]).map((r) => [r[key] as Exclude<K, null>, r._count._all]));

/**
 * LMS → Question bank: one page of questions, newest first, with how many each filter would leave (the rail's counts)
 * and the totals for MCQ and Programming so the two tabs can show them.
 */
export async function listBank(ctx: Ctx, q: ListQuery) {
  const base = reach(ctx, 'lms.bank.view');
  const mine = q.mine === 'true' ? { createdById: ctx.userId } : {};
  const scoped = { ...base, ...mine };
  const where: Prisma.LmsBankQuestionWhereInput = { ...scoped, AND: filters(q) };
  const by = <K extends keyof ListQuery>(field: 'type' | 'difficulty' | 'scope' | 'category' | 'problemType', drop: K) =>
    prisma.lmsBankQuestion.groupBy({ by: [field], where: { ...scoped, AND: filters({ ...q, [drop]: undefined }) }, _count: { _all: true } });
  const [total, rows, groups, byType, byDifficulty, byScope, byCategory, byProblem] = await Promise.all([
    prisma.lmsBankQuestion.count({ where }),
    prisma.lmsBankQuestion.findMany({ where, select: ROW, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page - 1) * q.limit, take: q.limit }),
    // The tabs' counts — the whole bank in reach, whatever is filtered below.
    prisma.lmsBankQuestion.groupBy({ by: ['group'], where: scoped, _count: { _all: true } }),
    // The rail's counts, each within the kind being looked at and with its own filter left out, as a facet should be.
    by('type', 'type'),
    by('difficulty', 'difficulty'),
    by('scope', 'scope'),
    by('category', 'category'),
    by('problemType', 'problemType'),
  ]);
  return {
    questions: await Promise.all(rows.map((r) => view(r, ctx.userId))),
    total,
    page: q.page,
    limit: q.limit,
    counts: {
      MCQ: groups.find((g) => g.group === 'MCQ')?._count._all ?? 0,
      PROGRAM: groups.find((g) => g.group === 'PROGRAM')?._count._all ?? 0,
      all: tally(groups),
    },
    facets: {
      type: facet(byType, 'type'),
      difficulty: facet(byDifficulty, 'difficulty'),
      scope: facet(byScope, 'scope'),
      category: facet(byCategory, 'category'),
      problemType: facet(byProblem, 'problemType'),
    },
  };
}

export async function getBankQuestion(ctx: Ctx, id: string) {
  const row = await prisma.lmsBankQuestion.findFirst({ where: { id, ...reach(ctx, 'lms.bank.view') }, select: ROW });
  if (!row) throw errors.notFound('Question');
  return view(row, ctx.userId);
}

/**
 * What the Question bank's pickers offer: the degrees and departments a question can be filed under (Academic
 * Structure's, and Dynamic fields' names it doesn't have yet), and the categories, topics and tags already used — so
 * the next question is labelled like the last one rather than typed afresh.
 */
export async function bankOptions(ctx: Ctx) {
  const collegeId = ctx.collegeId;
  const base = reach(ctx, 'lms.bank.view');
  const [degrees, departments, named, rows] = await Promise.all([
    prisma.degree.findMany({ where: { collegeId }, select: { id: true, shortName: true, name: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.department.findMany({ where: { collegeId, degreeId: { not: null } }, select: { id: true, code: true, name: true, degreeId: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.fieldOption.findMany({ where: { collegeId, kind: { in: ['degree_name', 'department_name'] }, archivedAt: null }, select: { id: true, kind: true, label: true, categories: true }, orderBy: { label: 'asc' } }),
    prisma.lmsBankQuestion.findMany({ where: base, select: { category: true, topics: true, tags: true } }),
  ]);
  // Dynamic fields → Degrees & departments: each named degree with its departments' names (a department's `categories`
  // hold the degree_name ids it belongs to).
  const fieldDegrees = named
    .filter((d) => d.kind === 'degree_name')
    .map((d) => ({ id: d.id, name: d.label, departments: named.filter((x) => x.kind === 'department_name' && x.categories.includes(d.id)).map((x) => x.label) }));
  const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))].sort((a, b) => a.localeCompare(b));
  return {
    degrees,
    departments,
    fieldDegrees,
    categories: uniq(rows.map((r) => r.category)),
    topics: uniq(rows.flatMap((r) => r.topics)),
    tags: uniq(rows.flatMap((r) => r.tags)),
    problemTypes: [...PROBLEM_TYPES],
  };
}

// ───────────── Writing them ─────────────

function data(v: BankInput, place: Place) {
  return {
    ...questionData(v),
    ...place,
    scope: v.scope,
    group: groupOf(v.type),
    category: v.category,
    problemType: v.problemType,
    topics: v.topics,
    tags: v.tags,
    timeComplexity: v.timeComplexity,
    spaceComplexity: v.spaceComplexity,
    isActive: v.isActive,
  };
}

export async function createBankQuestion(ctx: Ctx, v: BankInput) {
  if (!ctx.access.perms.has('lms.bank.create')) throw errors.forbidden('You can’t add questions to the bank');
  const place = await checkPlace(ctx, v);
  const q = await prisma.lmsBankQuestion.create({ data: { collegeId: ctx.collegeId, ...data(v, place), createdById: ctx.userId }, select: { id: true } });
  return { id: q.id };
}

export async function updateBankQuestion(ctx: Ctx, id: string, v: BankInput) {
  await forEdit(ctx, id, 'lms.bank.edit');
  const place = await checkPlace(ctx, v);
  await prisma.lmsBankQuestion.update({ where: { id }, data: data(v, place) });
  return { ok: true };
}

/** The list's Status switch — a Deactive question stays in the bank but is never offered to an exercise. */
export async function setBankActive(ctx: Ctx, id: string, isActive: boolean) {
  await forEdit(ctx, id, 'lms.bank.edit');
  await prisma.lmsBankQuestion.update({ where: { id }, data: { isActive } });
  return { ok: true };
}

/** One question, or the ones ticked in the list, removed for good (their pictures too). */
export async function deleteBankQuestions(ctx: Ctx, ids: string[]) {
  const rows = await prisma.lmsBankQuestion.findMany({ where: { id: { in: ids }, ...reach(ctx, 'lms.bank.delete') }, select: { id: true, imageKey: true } });
  if (!rows.length) throw errors.notFound('Question');
  await prisma.lmsBankQuestion.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await removeUnused(rows.map((r) => r.imageKey));
  return { removed: rows.length };
}

// ───────────── Picked up by an exercise ─────────────

/** A question's words, whatever markup they're written in — how two questions are told apart. */
export const promptWords = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
/** The same question wherever it came from: its type and its words (an exercise's, or the bank's). */
export const promptKey = (q: { type: string; prompt: string }) => `${q.type}|${promptWords(q.prompt)}`;

type CoursePlace = { degreeId: string | null; departmentId: string | null; degreeName: string | null; departmentName: string | null; department?: { degreeId: string | null } | null };

/**
 * Which bank questions a course's exercise may take: the **General** ones (the whole college), its **degree's**, and its
 * own **department's** — never another department's. A course with a degree but no department of its own also takes that
 * degree's department questions, since nothing narrower applies to it.
 */
export function forCourseWhere(course: CoursePlace): Prisma.LmsBankQuestionWhereInput {
  const degreeId = course.degreeId ?? course.department?.degreeId ?? null;
  const or: Prisma.LmsBankQuestionWhereInput[] = [{ scope: 'GENERAL' }];
  if (degreeId) or.push({ scope: 'DEGREE', degreeId });
  if (course.degreeName) or.push({ scope: 'DEGREE', degreeName: course.degreeName });
  if (course.departmentId) or.push({ scope: 'DEPARTMENT', departmentId: course.departmentId });
  else if (degreeId) or.push({ scope: 'DEPARTMENT', degreeId });
  if (course.departmentName) or.push({ scope: 'DEPARTMENT', departmentName: course.departmentName });
  return { OR: or };
}

/**
 * Add Questions → Question bank, the college's side: every ACTIVE bank question that applies to this course and is
 * of a kind the exercise takes, each in full (answers, test cases …) so it fills the question form.
 *
 * What's asked for here is the right to change the exercise, not lms.bank.view: a course's own teacher, whose activities
 * access comes from their course role rather than a college role, must still be able to pick the questions written for
 * their degree and department. Only the Question bank page itself is behind lms.bank.view.
 *
 * `have`: the exercise's questions by promptKey — one it already has is listed and marked rather than hidden, as the
 * course's own side does.
 */
export async function bankForCourse(ctx: Ctx, course: CoursePlace, takes: (type: string) => boolean, have: Set<string>) {
  const rows = await prisma.lmsBankQuestion.findMany({
    where: { collegeId: ctx.collegeId, isActive: true, AND: [forCourseWhere(course)] },
    select: ROW,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 2000,
  });
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    const k = promptKey(r);
    if (!takes(r.type) || !promptWords(r.prompt) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return Promise.all(
    unique.map(async (r) => {
      // Its picture stays in the bank — an exercise's question gets its own, uploaded on the question itself.
      const q = await view({ ...r, imageKey: null, imageName: null }, ctx.userId);
      return { ...q, already: have.has(promptKey(r)) };
    }),
  );
}

const PICTURE = /^image\/(png|jpe?g|gif|webp)$/;
type UploadedFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };

/** A bank question's picture (PNG, JPG, GIF or WebP, up to 5 MB) — put in, or replaced. */
export async function setBankImage(ctx: Ctx, id: string, file: UploadedFile | undefined) {
  const row = await forEdit(ctx, id, 'lms.bank.edit');
  if (!file) throw bad('image', 'Choose a picture');
  if (!PICTURE.test(file.mimetype)) throw bad('image', 'A PNG, JPG, GIF or WebP picture');
  if (file.size > 5 * 1024 * 1024) throw bad('image', 'Keep the picture under 5 MB');
  const key = tenantKey(ctx.collegeId, 'lms', file.originalname);
  await storage.put(key, file.buffer, file.mimetype);
  await prisma.lmsBankQuestion.update({ where: { id }, data: { imageKey: key, imageName: file.originalname.slice(0, 200) } });
  await removeUnused([row.imageKey]);
  return { ok: true };
}

export async function removeBankImage(ctx: Ctx, id: string) {
  const row = await forEdit(ctx, id, 'lms.bank.edit');
  await prisma.lmsBankQuestion.update({ where: { id }, data: { imageKey: null, imageName: null } });
  await removeUnused([row.imageKey]);
  return { ok: true };
}
