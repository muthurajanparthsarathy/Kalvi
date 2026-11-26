/**
 * Regulations & curricula — managed by the college admin (permission core.regulations.*).
 *
 *   Regulation  "Anna University · R2025 · UG · joined 2025 onwards" (or an autonomous college's own).
 *   Curriculum  one programme under a regulation (B.E. CSE · R2025), linked to the college's department: its courses by
 *               semester plus elective lists. Read from Anna University's site, an uploaded PDF / Excel, copied, or typed.
 *   Updates     curricula read from the official site are checked every night (and on demand): a cheap ETag check, then
 *               the file is read again only when it changed; a different course list waits as `pending` for the admin
 *               ("What changed" → Apply / Keep mine). New regulations and revisions published by the university raise a
 *               notification once.
 * Syllabus    each course's objectives, units, practicals, weightage, outcomes and books, read from the same PDF's
 *             syllabus pages (stored as JSON on the course; shown on its details panel).
 * Nothing here touches Academic structure yet (batches don't follow a regulation in the app so far).
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma, forTenant } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { notify, usersWithRoles } from '../core/notifications.js';
import { COLLEGE_ADMIN } from '../core/permissions/engine.js';
import { errors } from '../lib/errors.js';
import { clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import { readTable, normHeader } from '../lib/table-file.js';
import { readCurriculumPdf, fingerprintOf, type ParsedCourse } from '../lib/curriculum-pdf.js';
import { readSyllabi, matchSyllabi, type Syllabus } from '../lib/syllabus-pdf.js';
import { AU_HOST, officialListing, officialPdf, officialRegulations, officialStamp } from './anna-university.js';

// ───────────────────────────── inputs ─────────────────────────────

const year = z.number().int().min(1990, 'Pick a year').max(2100, 'Pick a year');
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const regulationInput = z
  .object({
    body: z.enum(['UNIVERSITY', 'COLLEGE']),
    authority: z.string().trim().min(2, 'Say who made it').max(120),
    code: z
      .string()
      .trim()
      .min(2, 'Give it a short code like R2025')
      .max(24)
      .regex(/^[A-Za-z0-9][A-Za-z0-9 .\-/]*$/, 'Letters, numbers, spaces, dots and dashes only'),
    name: z.string().trim().min(2, 'Give it a name').max(80),
    level: z.enum(['UG', 'PG']),
    mode: z.enum(['FT', 'PT']).default('FT'),
    fromYear: year,
    toYear: year.nullish().transform((v) => v ?? null),
    sourceUrl: z
      .string()
      .trim()
      .max(500)
      .nullish()
      .transform((v) => v || null)
      .refine((v) => !v || /^https?:\/\//i.test(v), 'Paste a full web address'),
    notes: optText(500),
  })
  .refine((v) => v.toYear == null || v.toYear >= v.fromYear, { path: ['toYear'], message: 'Must be the same as or after the first year' });

const smallInt = z.number().int().min(0).max(99).nullish().transform((v) => v ?? null);
export const courseInput = z.object({
  semester: z.number().int().min(1).max(12).nullable(),
  groupName: optText(120),
  code: z
    .string()
    .trim()
    .max(20)
    .default('')
    .transform((v) => v.replace(/\s+/g, '').toUpperCase()),
  title: z.string().trim().min(1, 'Add the course title').max(200),
  type: optText(20),
  category: optText(30),
  lectures: smallInt,
  tutorials: smallInt,
  practicals: smallInt,
  periods: smallInt,
  credits: z.number().min(0).max(60).nullish().transform((v) => v ?? null),
  optional: z.boolean().default(false),
  edited: z.boolean().default(false),
  /** Read from the PDF; kept as it was read (the editor sends it back untouched). */
  syllabus: z
    .record(z.string(), z.unknown())
    .nullish()
    .refine((v) => !v || JSON.stringify(v).length <= 120_000, 'This course’s syllabus is too long')
    .transform((v) => (v ?? null) as Syllabus | null),
});
type CourseIn = z.output<typeof courseInput>;

const SOURCES = ['OFFICIAL', 'PDF', 'EXCEL', 'COPY', 'MANUAL'] as const;
export const curriculumInput = z.object({
  departmentId: z.string().min(1).nullable(),
  programme: z.string().trim().min(2, 'Name the programme').max(160),
  source: z.enum(SOURCES),
  sourceUrl: optText(500),
  fileName: optText(200),
  fingerprint: optText(80),
  etag: optText(200),
  statedCredits: z.number().min(0).max(1000).nullish().transform((v) => v ?? null),
  statedTotals: z.record(z.string(), z.number()).nullish().transform((v) => v ?? null),
  semesterCount: z.number().int().min(1).max(12),
  courses: z.array(courseInput).max(1500, 'Up to 1,500 courses'),
});
export const curriculumPatch = curriculumInput.partial().extend({ courses: z.array(courseInput).max(1500).optional() });

// ───────────────────────────── helpers ─────────────────────────────

const keyOf = (c: { code: string; title: string }) => (c.code ? `c:${c.code.toUpperCase()}` : `t:${c.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`);
const placeOf = (c: { semester: number | null; groupName?: string | null }) => `${c.semester ?? 'list'}|${(c.groupName ?? '').toLowerCase()}`;

/** Credits a semester adds up to (its main list only; optional courses and Honours / Minor groups aside). */
export function semesterCredits(courses: Array<{ semester: number | null; groupName?: string | null; credits: number | null; optional?: boolean }>) {
  const out: Record<number, number> = {};
  for (const c of courses) {
    if (c.semester == null || c.groupName || c.optional) continue;
    out[c.semester] = (out[c.semester] ?? 0) + (c.credits ?? 0);
  }
  return out;
}

/** Problems that stop a save: rows without a title or a place, and a code repeated in the same semester / list. */
function checkCourses(courses: CourseIn[]) {
  const issues: Array<{ path: string; message: string }> = [];
  const seen = new Map<string, number>();
  courses.forEach((c, i) => {
    if (c.semester == null && !c.groupName) issues.push({ path: `courses.${i}.semester`, message: 'Pick a semester or an elective list' });
    if (c.code) {
      const k = `${placeOf(c)}|${c.code}`;
      if (seen.has(k)) issues.push({ path: `courses.${i}.code`, message: `${c.code} is already in this ${c.semester ? 'semester' : 'list'}` });
      else seen.set(k, i);
    }
  });
  if (issues.length) throw errors.validation('Some courses need a fix', issues);
}

const rows = (curriculumId: string, courses: CourseIn[]): Prisma.CurriculumCourseCreateManyInput[] =>
  courses.map((c, i) => ({
    curriculumId,
    semester: c.semester,
    groupName: c.groupName,
    sortOrder: i,
    code: c.code,
    title: c.title,
    type: c.type,
    category: c.category,
    lectures: c.lectures,
    tutorials: c.tutorials,
    practicals: c.practicals,
    periods: c.periods,
    credits: c.credits,
    optional: c.optional,
    edited: c.edited,
    syllabus: c.syllabus ? (c.syllabus as unknown as Prisma.InputJsonValue) : undefined,
  }));

const fromParsed = (c: ParsedCourse): CourseIn => ({
  semester: c.semester,
  groupName: c.group,
  code: c.code,
  title: c.title,
  type: c.type,
  category: c.category,
  lectures: c.lectures,
  tutorials: c.tutorials,
  practicals: c.practicals,
  periods: c.periods,
  credits: c.credits,
  optional: !!c.optional,
  edited: false,
  syllabus: null,
});

/** Read the syllabus pages and put each course's syllabus on it. Never fails the read: a curriculum without its syllabus is still useful. */
async function attachSyllabi(buf: Buffer, from: number | null, courses: CourseIn[]) {
  if (from == null) return 0;
  try {
    const found = matchSyllabi(courses, await readSyllabi(buf, from));
    for (const [c, s] of found) c.syllabus = s;
    return found.size;
  } catch (e) {
    logger.warn({ err: e }, 'syllabus pages unreadable');
    return 0;
  }
}

type Comparable = { semester: number | null; groupName: string | null; code: string; title: string; credits: number | null; lectures: number | null; tutorials: number | null; practicals: number | null; category: string | null; type: string | null; syllabus?: unknown };
export type CourseChange = { kind: 'added' | 'removed' | 'changed'; code: string; title: string; semester: number | null; groupName: string | null; fields?: Array<{ field: string; before: unknown; after: unknown }> };

/** What differs between the college's list and a newer official one (matched by code, else by title). */
export function compareCourses(mine: Comparable[], theirs: Comparable[]): CourseChange[] {
  const out: CourseChange[] = [];
  const left = new Map<string, Comparable[]>();
  for (const c of mine) left.set(keyOf(c), [...(left.get(keyOf(c)) ?? []), c]);
  for (const t of theirs) {
    const pool = left.get(keyOf(t));
    // Same course in the same place first (a title like "Programme Elective – II" repeats across semesters).
    const idx = pool?.findIndex((m) => placeOf(m) === placeOf(t)) ?? -1;
    const m = pool?.splice(idx >= 0 ? idx : 0, 1)[0];
    if (!m) {
      out.push({ kind: 'added', code: t.code, title: t.title, semester: t.semester, groupName: t.groupName });
      continue;
    }
    const fields: Array<{ field: string; before: unknown; after: unknown }> = [];
    for (const f of ['semester', 'groupName', 'title', 'credits', 'lectures', 'tutorials', 'practicals', 'category', 'type'] as const) {
      const a = m[f] ?? null;
      const b = t[f] ?? null;
      if (f === 'title' ? String(a).toLowerCase() !== String(b).toLowerCase() : a !== b) fields.push({ field: f, before: a, after: b });
    }
    // The syllabus: only when both sides have one (a list saved before syllabi were read isn't "changed").
    if (m.syllabus && t.syllabus && JSON.stringify(m.syllabus) !== JSON.stringify(t.syllabus)) fields.push({ field: 'syllabus', before: 'earlier', after: 'updated' });
    if (fields.length) out.push({ kind: 'changed', code: t.code, title: t.title, semester: t.semester, groupName: t.groupName, fields });
  }
  for (const pool of left.values()) for (const m of pool) out.push({ kind: 'removed', code: m.code, title: m.title, semester: m.semester, groupName: m.groupName });
  return out;
}

// ───────────────────────────── regulations ─────────────────────────────

export async function listRegulations(collegeId: string) {
  const db = forTenant(collegeId);
  const [regs, departments, college, syllabi] = await Promise.all([
    db.regulation.findMany({
      orderBy: [{ fromYear: 'desc' }, { createdAt: 'desc' }],
      include: {
        curricula: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            programme: true,
            departmentId: true,
            source: true,
            sourceUrl: true,
            statedCredits: true,
            statedTotals: true,
            semesterCount: true,
            checkedAt: true,
            checkState: true,
            checkNote: true,
            pending: true,
            updatedAt: true,
            courses: { select: { semester: true, groupName: true, credits: true, optional: true, code: true, edited: true } },
          },
        },
      },
    }),
    db.department.findMany({ orderBy: [{ degree: { sortOrder: 'asc' } }, { sortOrder: 'asc' }], select: { id: true, code: true, name: true, degree: { select: { id: true, shortName: true, level: true, durationYears: true } } } }),
    prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { name: true, affiliation: true } }),
    prisma.curriculumCourse.groupBy({ by: ['curriculumId'], where: { curriculum: { collegeId }, syllabus: { not: Prisma.DbNull } }, _count: { _all: true } }),
  ]);
  const syllabusCount = new Map(syllabi.map((s) => [s.curriculumId, s._count._all]));
  const items = regs.map((r) => {
    // A regulation runs until the next one of the same kind starts (unless it says otherwise).
    const next = regs.filter((x) => x.id !== r.id && x.level === r.level && x.mode === r.mode && x.body === r.body && x.fromYear > r.fromYear).sort((a, b) => a.fromYear - b.fromYear)[0];
    const until = r.toYear ?? (next ? next.fromYear - 1 : null);
    return {
      id: r.id,
      body: r.body,
      authority: r.authority,
      code: r.code,
      name: r.name,
      level: r.level,
      mode: r.mode,
      fromYear: r.fromYear,
      toYear: r.toYear,
      until,
      sourceUrl: r.sourceUrl,
      notes: r.notes,
      updatedAt: r.updatedAt,
      curricula: r.curricula.map((c) => {
        const semesters = semesterCredits(c.courses);
        const pending = c.pending as { changes?: CourseChange[]; foundAt?: string } | null;
        return {
          id: c.id,
          programme: c.programme,
          departmentId: c.departmentId,
          source: c.source,
          sourceUrl: c.sourceUrl,
          statedCredits: c.statedCredits,
          statedSum: c.statedTotals && Object.keys(c.statedTotals as object).length ? Object.values(c.statedTotals as Record<string, number>).reduce((a, b) => a + b, 0) : null,
          semesterCount: c.semesterCount,
          courses: c.courses.filter((x) => x.semester != null).length,
          electives: c.courses.filter((x) => x.semester == null).length,
          credits: Object.values(semesters).reduce((a, b) => a + b, 0),
          noCode: c.courses.filter((x) => x.semester != null && !x.code).length,
          edited: c.courses.filter((x) => x.edited).length,
          syllabi: syllabusCount.get(c.id) ?? 0,
          checkedAt: c.checkedAt,
          checkState: c.checkState,
          checkNote: c.checkNote,
          pending: pending ? { count: pending.changes?.length ?? 0, foundAt: pending.foundAt ?? null } : null,
          updatedAt: c.updatedAt,
        };
      }),
    };
  });
  return { items, departments, college };
}

export async function createRegulation(collegeId: string, input: z.output<typeof regulationInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  if (await db.regulation.findFirst({ where: { code: { equals: input.code, mode: 'insensitive' }, level: input.level, mode: input.mode } }))
    throw errors.conflict(`${input.code} (${input.level}${input.mode === 'PT' ? ', part time' : ''}) is already here`, { field: 'code' });
  const r = await db.regulation.create({ data: { collegeId, ...input, createdById: actor.actorId ?? null } });
  await audit({ ...actor, collegeId }, { action: 'create', entityType: 'regulation', entityId: r.id, summary: `added regulation ${r.code} (${r.authority})`, after: input });
  return r;
}

export async function updateRegulation(collegeId: string, id: string, input: Partial<z.output<typeof regulationInput>>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const before = await db.regulation.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Regulation');
  const code = input.code ?? before.code;
  if (await db.regulation.findFirst({ where: { id: { not: id }, code: { equals: code, mode: 'insensitive' }, level: input.level ?? before.level, mode: input.mode ?? before.mode } }))
    throw errors.conflict(`${code} is already here`, { field: 'code' });
  const from = input.fromYear ?? before.fromYear;
  const to = input.toYear === undefined ? before.toYear : input.toYear;
  if (to != null && to < from) throw errors.validation('Some fields need attention', [{ path: 'toYear', message: 'Must be the same as or after the first year' }]);
  const r = await db.regulation.update({ where: { id }, data: input });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'regulation', entityId: id, summary: `updated regulation ${r.code}`, before: { code: before.code, name: before.name, fromYear: before.fromYear, toYear: before.toYear }, after: input });
  return r;
}

export async function deleteRegulation(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const r = await db.regulation.findUnique({ where: { id }, include: { _count: { select: { curricula: true } } } });
  if (!r) throw errors.notFound('Regulation');
  await db.regulation.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'regulation', entityId: id, summary: `removed regulation ${r.code} with ${r._count.curricula} curricul${r._count.curricula === 1 ? 'um' : 'a'}`, before: { code: r.code, name: r.name } });
  return { ok: true };
}

// ───────────────────────────── curricula ─────────────────────────────

const ORDER: Prisma.CurriculumCourseOrderByWithRelationInput[] = [{ semester: { sort: 'asc', nulls: 'last' } }, { sortOrder: 'asc' }];

export async function getCurriculum(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  const c = await db.curriculum.findUnique({
    where: { id },
    include: {
      regulation: { select: { id: true, code: true, name: true, authority: true, body: true, level: true, mode: true, fromYear: true, toYear: true } },
      department: { select: { id: true, code: true, name: true, degree: { select: { shortName: true } } } },
      courses: { orderBy: ORDER },
    },
  });
  if (!c) throw errors.notFound('Curriculum');
  const { fingerprint: _f, etag: _e, dismissed: _d, ...rest } = c;
  return rest;
}

async function assertDepartment(collegeId: string, departmentId: string | null | undefined) {
  if (!departmentId) return;
  if (!(await forTenant(collegeId).department.findUnique({ where: { id: departmentId }, select: { id: true } }))) throw errors.validation('Some fields need attention', [{ path: 'departmentId', message: 'Pick a department of this college' }]);
}

export async function createCurriculum(collegeId: string, regulationId: string, input: z.output<typeof curriculumInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const reg = await db.regulation.findUnique({ where: { id: regulationId } });
  if (!reg) throw errors.notFound('Regulation');
  await assertDepartment(collegeId, input.departmentId);
  if (input.departmentId && (await db.curriculum.findFirst({ where: { regulationId, departmentId: input.departmentId }, select: { id: true } })))
    throw errors.conflict(`This department already has its ${reg.code} curriculum — open it to change it`, { field: 'departmentId' });
  if (input.source === 'OFFICIAL' && (!input.sourceUrl || new URL(input.sourceUrl).hostname !== AU_HOST)) throw errors.badRequest('An official curriculum needs its Anna University link');
  if (!input.courses.length) throw errors.validation('Add at least one course', [{ path: 'courses', message: 'Add at least one course' }]);
  checkCourses(input.courses);
  const { courses, ...data } = input;
  const c = await prisma.$transaction(async (tx) => {
    const cur = await tx.curriculum.create({
      data: {
        collegeId,
        regulationId,
        ...data,
        statedTotals: data.statedTotals ?? undefined,
        checkedAt: data.source === 'OFFICIAL' ? clock.now() : null,
        checkState: data.source === 'OFFICIAL' ? 'SAME' : null,
        createdById: actor.actorId ?? null,
      },
    });
    await tx.curriculumCourse.createMany({ data: rows(cur.id, courses) });
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'curriculum', entityId: cur.id, summary: `added the ${reg.code} curriculum for ${cur.programme} (${courses.length} courses)`, after: { programme: cur.programme, source: cur.source, courses: courses.length } }, tx);
    return cur;
  });
  return { id: c.id };
}

export async function updateCurriculum(collegeId: string, id: string, input: z.output<typeof curriculumPatch>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const before = await db.curriculum.findUnique({ where: { id }, include: { regulation: { select: { code: true } }, _count: { select: { courses: true } } } });
  if (!before) throw errors.notFound('Curriculum');
  if (input.departmentId !== undefined) {
    await assertDepartment(collegeId, input.departmentId);
    if (input.departmentId && input.departmentId !== before.departmentId && (await db.curriculum.findFirst({ where: { regulationId: before.regulationId, departmentId: input.departmentId, id: { not: id } }, select: { id: true } })))
      throw errors.conflict(`That department already has its ${before.regulation.code} curriculum`, { field: 'departmentId' });
  }
  if (input.courses) {
    if (!input.courses.length) throw errors.validation('Keep at least one course', [{ path: 'courses', message: 'Keep at least one course' }]);
    checkCourses(input.courses);
  }
  const { courses, source: _s, sourceUrl: _u, fingerprint: _f, etag: _e, ...meta } = input;
  await prisma.$transaction(async (tx) => {
    await tx.curriculum.update({ where: { id }, data: { ...meta, statedTotals: meta.statedTotals === null ? undefined : meta.statedTotals } });
    if (courses) {
      await tx.curriculumCourse.deleteMany({ where: { curriculumId: id } });
      await tx.curriculumCourse.createMany({ data: rows(id, courses) });
    }
    await audit(
      { ...actor, collegeId },
      { action: 'update', entityType: 'curriculum', entityId: id, summary: `updated the ${before.regulation.code} curriculum for ${meta.programme ?? before.programme}${courses ? ` (${courses.length} courses)` : ''}`, before: { courses: before._count.courses }, after: { ...meta, ...(courses ? { courses: courses.length } : {}) } },
      tx,
    );
  });
  return getCurriculum(collegeId, id);
}

export async function deleteCurriculum(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const c = await db.curriculum.findUnique({ where: { id }, include: { regulation: { select: { code: true } } } });
  if (!c) throw errors.notFound('Curriculum');
  await db.curriculum.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'curriculum', entityId: id, summary: `removed the ${c.regulation.code} curriculum for ${c.programme}` });
  return { ok: true };
}

// ───────────────────────────── reading a source ─────────────────────────────

export type ReadResult = {
  source: 'OFFICIAL' | 'PDF' | 'EXCEL';
  programme: string | null;
  regulationYear: number | null;
  sourceUrl: string | null;
  fileName: string | null;
  fingerprint: string;
  etag: string | null;
  statedCredits: number | null;
  statedTotals: Record<string, number>;
  semesterCount: number;
  pages: number | null;
  /** Courses whose syllabus was found in the PDF. */
  syllabi: number;
  courses: CourseIn[];
};

const semesterCountOf = (courses: Array<{ semester: number | null }>, totals: Record<string, number>) => Math.max(1, ...courses.map((c) => c.semester ?? 0), ...Object.keys(totals).map(Number));

/** Read Anna University's PDF for a programme. */
export async function readOfficial(url: string): Promise<ReadResult> {
  const { buffer, stamp } = await officialPdf(url);
  const p = await readCurriculumPdf(buffer);
  const courses = p.courses.map(fromParsed);
  const syllabi = await attachSyllabi(buffer, p.syllabusFrom, courses);
  const totals = Object.fromEntries(Object.entries(p.semesterTotals).map(([k, v]) => [k, v]));
  return { source: 'OFFICIAL', programme: p.programme, regulationYear: p.regulationYear, sourceUrl: url, fileName: decodeURIComponent(url.split('/').pop() ?? ''), fingerprint: p.fingerprint, etag: stamp, statedCredits: p.totalCredits, statedTotals: totals, semesterCount: semesterCountOf(courses, totals), pages: p.pages, syllabi, courses };
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
const COLS: Record<string, keyof CourseIn | 'sno'> = {
  semester: 'semester', sem: 'semester', 'semester no': 'semester',
  'course code': 'code', code: 'code', 'subject code': 'code',
  'course title': 'title', title: 'title', 'course name': 'title', name: 'title', subject: 'title', 'subject name': 'title', 'subject title': 'title',
  type: 'type', 'course type': 'type',
  category: 'category',
  l: 'lectures', lecture: 'lectures', lectures: 'lectures',
  t: 'tutorials', tutorial: 'tutorials', tutorials: 'tutorials',
  p: 'practicals', practical: 'practicals', practicals: 'practicals',
  periods: 'periods', tcp: 'periods', 'total contact periods': 'periods', 'contact periods': 'periods',
  credits: 'credits', credit: 'credits', c: 'credits',
  'elective list': 'groupName', list: 'groupName', group: 'groupName', 'elective group': 'groupName',
  optional: 'optional',
  's no': 'sno', 'sl no': 'sno', 'sr no': 'sno', 'serial no': 'sno',
};

/** An uploaded file: a curriculum PDF, or the Excel / CSV sample filled in. */
export async function readUpload(file: { buffer: Buffer; originalname: string }): Promise<ReadResult> {
  const name = file.originalname;
  if (/\.pdf$/i.test(name)) {
    const p = await readCurriculumPdf(file.buffer);
    const courses = p.courses.map(fromParsed);
    const syllabi = await attachSyllabi(file.buffer, p.syllabusFrom, courses);
    return { source: 'PDF', programme: p.programme, regulationYear: p.regulationYear, sourceUrl: null, fileName: name, fingerprint: p.fingerprint, etag: null, statedCredits: p.totalCredits, statedTotals: p.semesterTotals, semesterCount: semesterCountOf(courses, p.semesterTotals), pages: p.pages, syllabi, courses };
  }
  const table = await readTable(file, new Set(Object.keys(COLS))).catch((e: Error) => {
    // The reader's own wording is about people uploads — say what a curriculum file needs.
    if (/column names/i.test(e.message)) throw errors.badRequest('We couldn’t find the column names — keep the header row from the curriculum sample (Semester, Course code, Course title, Credits …)');
    throw e;
  });
  const map = new Map(table.headers.map((h) => [h, COLS[normHeader(h)]]));
  if (![...map.values()].includes('title')) throw errors.badRequest('We couldn’t find a “Course title” column — use the Excel sample');
  const courses: CourseIn[] = [];
  const issues: Array<{ path: string; message: string }> = [];
  table.rows.forEach((r, i) => {
    const v: Record<string, string> = {};
    for (const [h, f] of map) if (f && r[h] != null) v[f] = String(r[h]).trim();
    if (!Object.values(v).some(Boolean) || !v.title) return;
    const semText = (v.semester ?? '').toLowerCase().replace(/^(sem(ester)?)\s*/, '').trim();
    const semester = semText ? (Number(semText) || ROMAN[semText] || null) : null;
    if (semText && !semester) issues.push({ path: `row ${i + 2}`, message: `Semester “${v.semester}” isn’t a number` });
    const n = (s?: string) => (s && /^\d+(\.\d+)?$/.test(s) ? Number(s) : null);
    courses.push({
      semester: semester && semester <= 12 ? semester : null,
      groupName: v.groupName || null,
      code: (v.code ?? '').replace(/\s+/g, '').toUpperCase().slice(0, 20),
      title: v.title.slice(0, 200),
      type: v.type || null,
      category: v.category || null,
      lectures: n(v.lectures),
      tutorials: n(v.tutorials),
      practicals: n(v.practicals),
      periods: n(v.periods),
      credits: n(v.credits),
      optional: /^(y|yes|true|1|optional)$/i.test(v.optional ?? ''),
      edited: false,
      syllabus: null,
    });
  });
  if (!courses.length) throw errors.badRequest(issues[0] ? `${issues[0].path}: ${issues[0].message}` : 'No courses in this file — fill in the sample and upload it again');
  return { source: 'EXCEL', programme: null, regulationYear: null, sourceUrl: null, fileName: name, fingerprint: fingerprintOf(file.buffer), etag: null, statedCredits: null, statedTotals: {}, semesterCount: semesterCountOf(courses, {}), pages: null, syllabi: 0, courses };
}

/**
 * Fill in the syllabus of a saved curriculum: from Anna University's PDF again (official), or from an uploaded PDF —
 * the full curriculum PDF or just its syllabus pages. Courses are matched by code, else by title; the list itself
 * isn't touched.
 */
export async function readSyllabusInto(collegeId: string, id: string, file: { buffer: Buffer; originalname: string } | null, actor: AuditActor) {
  const c = await forTenant(collegeId).curriculum.findUnique({ where: { id }, include: { regulation: { select: { code: true } }, courses: { select: { id: true, code: true, title: true } } } });
  if (!c) throw errors.notFound('Curriculum');
  let buffer: Buffer;
  if (file) {
    if (!/\.pdf$/i.test(file.originalname)) throw errors.badRequest('Upload a PDF — the curriculum with each course’s syllabus');
    buffer = file.buffer;
  } else if (c.source === 'OFFICIAL' && c.sourceUrl) buffer = (await officialPdf(c.sourceUrl)).buffer;
  else throw errors.badRequest('Upload the PDF that has the syllabus');
  // Where the syllabus starts: after the semester tables; a PDF of syllabus pages only starts on page 1.
  const parsed = await readCurriculumPdf(buffer).catch(() => null);
  const from = parsed?.courses.length ? (parsed.syllabusFrom ?? parsed.pages + 1) : 1;
  const found = matchSyllabi(c.courses, from > (parsed?.pages ?? Infinity) ? [] : await readSyllabi(buffer, from));
  if (!found.size) throw errors.badRequest(file ? 'We couldn’t find these courses’ syllabus in this PDF — is it the right programme?' : 'Anna University’s PDF has no syllabus pages for these courses yet');
  await prisma.$transaction([...found].map(([course, s]) => prisma.curriculumCourse.update({ where: { id: course.id }, data: { syllabus: s as unknown as Prisma.InputJsonValue } })));
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'curriculum', entityId: id, summary: `read the syllabus of ${found.size} course${found.size === 1 ? '' : 's'} into the ${c.regulation.code} curriculum for ${c.programme}`, after: { syllabi: found.size, from: file ? file.originalname : 'Anna University' } });
  return { found: found.size, total: c.courses.length };
}

// ───────────────────────────── official updates ─────────────────────────────

type Pending = { fingerprint: string; etag: string | null; sourceUrl: string; foundAt: string; statedCredits: number | null; statedTotals: Record<string, number>; courses: CourseIn[]; changes: CourseChange[] };

/**
 * Has Anna University changed this curriculum's PDF? ETag first (no download), then the file's fingerprint, then the
 * course list itself. A different list waits as `pending`; admins are told once per new version.
 */
export async function checkCurriculum(collegeId: string, id: string, opts: { force?: boolean; stamps?: Map<string, string | null>; quietly?: boolean } = {}) {
  const c = await prisma.curriculum.findFirst({ where: { id, collegeId }, include: { regulation: { select: { code: true } }, department: { select: { code: true } }, courses: { orderBy: ORDER } } });
  if (!c) throw errors.notFound('Curriculum');
  if (c.source !== 'OFFICIAL' || !c.sourceUrl) throw errors.badRequest('Only curricula read from Anna University’s site are checked');
  const now = clock.now();
  const done = async (state: 'SAME' | 'CHANGED' | 'FAILED', note: string | null, extra: Prisma.CurriculumUpdateInput = {}) => {
    await prisma.curriculum.update({ where: { id }, data: { checkedAt: now, checkState: state, checkNote: note, ...extra } });
    return { state, note };
  };
  try {
    let stamp: string | null;
    if (opts.stamps?.has(c.sourceUrl)) stamp = opts.stamps.get(c.sourceUrl) ?? null;
    else {
      stamp = await officialStamp(c.sourceUrl);
      opts.stamps?.set(c.sourceUrl, stamp);
    }
    const pending = c.pending as Pending | null;
    if (!opts.force && stamp && (stamp === c.etag || stamp === pending?.etag)) return done(pending ? 'CHANGED' : 'SAME', pending ? c.checkNote : null);
    const read = await readOfficial(c.sourceUrl);
    if (read.fingerprint === c.fingerprint) return done('SAME', null, { etag: read.etag });
    if (read.fingerprint === c.dismissed) return done('SAME', 'You kept your own list for this version', { etag: read.etag });
    const changes = compareCourses(
      c.courses.map((x) => ({ ...x, groupName: x.groupName })),
      read.courses.map((x) => ({ ...x, groupName: x.groupName ?? null })),
    );
    if (!changes.length) return done('SAME', null, { etag: read.etag, fingerprint: read.fingerprint });
    const isNew = pending?.fingerprint !== read.fingerprint;
    const next: Pending = { fingerprint: read.fingerprint, etag: read.etag, sourceUrl: c.sourceUrl, foundAt: now.toISOString(), statedCredits: read.statedCredits, statedTotals: read.statedTotals, courses: read.courses, changes };
    const note = `${changes.length} change${changes.length === 1 ? '' : 's'} in the official list`;
    const r = await done('CHANGED', note, { pending: next as unknown as Prisma.InputJsonValue });
    if (isNew && !opts.quietly) {
      const admins = await usersWithRoles(collegeId, [COLLEGE_ADMIN]);
      await notify({
        collegeId,
        userIds: admins,
        eventKey: 'core.regulations.update',
        title: `Anna University updated ${c.department?.code ?? c.programme} (${c.regulation.code})`,
        body: `${note}. Review what changed and apply it, or keep your list.`,
        href: `/regulations/curricula/${c.id}?changes=1`,
      });
    }
    return r;
  } catch (e) {
    logger.warn({ err: e, curriculumId: id }, 'curriculum check failed');
    return done('FAILED', e instanceof Error ? e.message.slice(0, 300) : 'Couldn’t check Anna University today');
  }
}

export async function pendingChanges(collegeId: string, id: string) {
  const c = await forTenant(collegeId).curriculum.findUnique({ where: { id }, select: { pending: true, courses: { where: { edited: true }, select: { id: true } } } });
  if (!c) throw errors.notFound('Curriculum');
  const p = c.pending as Pending | null;
  if (!p) return { pending: null };
  return { pending: { foundAt: p.foundAt, statedCredits: p.statedCredits, changes: p.changes, courses: p.courses.length, editedByYou: c.courses.length } };
}

/** Take the newer official list (rows the college changed are replaced too). */
export async function applyPending(collegeId: string, id: string, actor: AuditActor) {
  const c = await forTenant(collegeId).curriculum.findUnique({ where: { id }, include: { regulation: { select: { code: true } } } });
  if (!c) throw errors.notFound('Curriculum');
  const p = c.pending as Pending | null;
  if (!p) throw errors.conflict('Nothing is waiting — it may have been applied already');
  await prisma.$transaction(async (tx) => {
    await tx.curriculumCourse.deleteMany({ where: { curriculumId: id } });
    await tx.curriculumCourse.createMany({ data: rows(id, p.courses) });
    await tx.curriculum.update({
      where: { id },
      data: { pending: Prisma.DbNull, fingerprint: p.fingerprint, etag: p.etag, statedCredits: p.statedCredits, statedTotals: p.statedTotals as Prisma.InputJsonValue, semesterCount: semesterCountOf(p.courses, p.statedTotals), checkState: 'SAME', checkNote: 'Updated to the latest official list', dismissed: null },
    });
    await audit({ ...actor, collegeId }, { action: 'update', entityType: 'curriculum', entityId: id, summary: `applied Anna University’s update to the ${c.regulation.code} curriculum for ${c.programme} (${p.changes.length} changes)`, after: { changes: p.changes.length } }, tx);
  });
  return getCurriculum(collegeId, id);
}

/** Keep the college's list; this official version won't be offered again. */
export async function keepMine(collegeId: string, id: string, actor: AuditActor) {
  const c = await forTenant(collegeId).curriculum.findUnique({ where: { id }, include: { regulation: { select: { code: true } } } });
  if (!c) throw errors.notFound('Curriculum');
  const p = c.pending as Pending | null;
  if (!p) return { ok: true };
  await prisma.curriculum.update({ where: { id }, data: { pending: Prisma.DbNull, dismissed: p.fingerprint, etag: p.etag, checkState: 'SAME', checkNote: 'You kept your own list for this version' } });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'curriculum', entityId: id, summary: `kept the college’s ${c.regulation.code} list for ${c.programme} (not the official update)` });
  return { ok: true };
}

/**
 * Nightly: every official curriculum in every college (one ETag request per file), then — for colleges following
 * Anna University — any regulation or revision the site lists that the college hasn't set up yet (told once).
 */
export async function nightlyCheck() {
  const list = await prisma.curriculum.findMany({ where: { source: 'OFFICIAL', sourceUrl: { not: null } }, select: { id: true, collegeId: true } });
  const stamps = new Map<string, string | null>();
  let changed = 0;
  for (const c of list) {
    const r = await checkCurriculum(c.collegeId, c.id, { stamps });
    if (r.state === 'CHANGED') changed++;
    await new Promise((res) => setTimeout(res, 1000)); // one request a second — easy on the university's site
  }
  let published = 0;
  try {
    published = await announceNewRegulations();
  } catch (e) {
    logger.warn({ err: e }, 'official regulation list unavailable');
  }
  logger.info({ checked: list.length, changed, published }, 'curriculum check done');
}

async function announceNewRegulations() {
  const official = await officialRegulations();
  const colleges = await prisma.regulation.groupBy({ by: ['collegeId'], where: { body: 'UNIVERSITY', authority: { contains: 'anna', mode: 'insensitive' } } });
  let sent = 0;
  for (const { collegeId } of colleges) {
    const mine = await prisma.regulation.findMany({ where: { collegeId }, select: { level: true, mode: true, fromYear: true, code: true, sourceUrl: true } });
    for (const level of ['UG', 'PG'] as const) {
      const ours = mine.filter((m) => m.level === level && m.mode === 'FT');
      if (!ours.length) continue;
      const newest = Math.max(...ours.map((m) => m.fromYear));
      for (const o of official.filter((x) => x.level === level && x.mode === 'FT')) {
        if (ours.some((m) => m.sourceUrl === o.url)) continue;
        let fromYear = o.year;
        let what = `Regulations ${o.year}`;
        if (o.revision) {
          const l = await officialListing(o.url).catch(() => null);
          if (!l?.revision) continue;
          fromYear = l.batchFrom ?? l.revision.year;
          what = `Revision ${l.revision.number} of Regulations ${o.year}`;
        }
        if (fromYear <= newest) continue;
        const href = `/regulations?official=${encodeURIComponent(o.key)}`;
        if (await prisma.notification.findFirst({ where: { collegeId, eventKey: 'core.regulations.published', href }, select: { id: true } })) continue;
        await notify({ collegeId, userIds: await usersWithRoles(collegeId, [COLLEGE_ADMIN]), eventKey: 'core.regulations.published', title: `Anna University published ${what}`, body: `For ${level} students joining from ${fromYear}. Set it up when you’re ready.`, href });
        sent++;
      }
    }
  }
  return sent;
}

export { officialRegulations, officialListing };
