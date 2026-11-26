import type { Prisma } from '@prisma/client';
import Papa from 'papaparse';
import { z } from 'zod';
import { forTenant, prisma } from '../db/prisma.js';
import { currentAcademic, positionOf } from '../core/academic.js';
import { audit, diff, type AuditActor } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';
import { deriveBatch } from '../lib/batch.js';
import { errors } from '../lib/errors.js';
import { storage, tenantKey } from '../services/storage.js';
import { linkDepartment, rememberOption } from './fields.js';
import { syncLatestSection } from './section-history.js';
import { clock } from '../lib/clock.js';
import { seesNode, type Node, type StructureAccess } from './structure-access.js';

const letter = (i: number) => String.fromCharCode(65 + i);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');

export async function structureChanged(collegeId: string, actor: AuditActor) {
  for (const m of registry.all()) {
    if (m.hooks?.onStructureChanged) {
      try {
        await m.hooks.onStructureChanged({ collegeId, actorId: actor.actorId ?? null, source: 'structure' });
      } catch {
        /* module hooks never break the core */
      }
    }
  }
}

/**
 * The structure for the column browser + batch timeline (small: tens of rows) — only the part `sa` reaches (all of it
 * when `sa` is left out). Batch positions still count every department's dates. `access` tells the screen what the
 * person may change where.
 */
export async function getStructure(collegeId: string, sa?: StructureAccess, opts: { previewOf?: { id: string; name: string } | null } = {}) {
  const db = forTenant(collegeId);
  const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { timezone: true, academicYear: true } });
  const [degrees, departments, batches, sections, courseCounts, studentCounts, rosters, semesters, terms, links, deptTerms] = await Promise.all([
    db.degree.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    db.department.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], include: { hod: { select: { id: true, name: true } } } }),
    db.batch.findMany({ orderBy: { admissionYear: 'asc' } }),
    db.section.findMany({ orderBy: [{ semester: 'asc' }, { name: 'asc' }], include: { advisor: { select: { id: true, name: true } } } }),
    db.course.groupBy({ by: ['departmentId', 'semesterNumber'], _count: { _all: true } }),
    db.user.groupBy({ by: ['sectionId'], where: { kind: 'STUDENT', deletedAt: null, sectionId: { not: null } }, _count: { _all: true } }),
    db.sectionStudent.groupBy({ by: ['sectionId'], where: { user: { kind: 'STUDENT', deletedAt: null } }, _count: { _all: true } }),
    db.semester.findMany({ orderBy: { number: 'asc' } }),
    db.batchTerm.findMany({ select: { batchId: true, semester: true, startsOn: true, endsOn: true, updatedAt: true } }),
    db.departmentBatch.findMany({ select: { departmentId: true, batchId: true } }),
    db.departmentTerm.findMany({ select: { batchId: true, departmentId: true, semester: true, startsOn: true, endsOn: true, updatedAt: true } }),
  ]);
  const { ayStart, month } = currentAcademic(college.timezone);
  const studentsBySection = new Map(studentCounts.map((s) => [s.sectionId!, s._count._all]));
  const rosterBySection = new Map(rosters.map((s) => [s.sectionId, s._count._all]));
  const unsectioned = await db.user.groupBy({ by: ['departmentId', 'batchId'], where: { kind: 'STUDENT', deletedAt: null, sectionId: null }, _count: { _all: true } });

  // Only the part of the structure this person reaches (the levels above an area show as its path).
  const sees = (n: Node) => !sa || seesNode(sa, n);
  const degreeOfDept = new Map(departments.map((d) => [d.id, d.degreeId]));
  const seenDegrees = degrees.filter((d) => sees({ degreeId: d.id }));
  // Departments with no degree (non-teaching staff's — Office, Library …) aren't in the structure; listed apart.
  const seenDepts = departments.filter((d): d is typeof d & { degreeId: string } => !!d.degreeId && sees({ degreeId: d.degreeId, departmentId: d.id }));
  const staffDepts = departments.filter((d) => !d.degreeId);
  const seenLinks = links.filter((l) => !!degreeOfDept.get(l.departmentId) && sees({ degreeId: degreeOfDept.get(l.departmentId)!, departmentId: l.departmentId, batchId: l.batchId }));
  const seenBatches = batches.filter((b) => sees({ degreeId: b.degreeId, batchId: b.id }) || seenLinks.some((l) => l.batchId === b.id));
  const batchIds = new Set(seenBatches.map((b) => b.id));
  const deptIds = new Set(seenDepts.map((d) => d.id));
  const seenSections = sections.filter((x) => degreeOfDept.has(x.departmentId) && sees({ degreeId: degreeOfDept.get(x.departmentId)!, departmentId: x.departmentId, batchId: x.batchId, sectionId: x.id }));
  const seenUnsectioned = unsectioned.filter((u) => u.departmentId && u.batchId && degreeOfDept.has(u.departmentId) && sees({ degreeId: degreeOfDept.get(u.departmentId)!, departmentId: u.departmentId, batchId: u.batchId }));
  const seenCourses = courseCounts.filter((c) => deptIds.has(c.departmentId));
  const pairSeen = (batchId: string, departmentId: string) => seenLinks.some((l) => l.batchId === batchId && l.departmentId === departmentId);

  return {
    now: { ayStart, month, academicYear: college.academicYear, oddTerm: month >= 6 && month <= 11, today: new Intl.DateTimeFormat('en-CA', { timeZone: college.timezone }).format(clock.now()) },
    totals: {
      degrees: seenDegrees.length,
      departments: seenDepts.length,
      sections: seenSections.length,
      activeBatches: seenBatches.filter((b) => b.status === 'ACTIVE').length,
      courses: seenCourses.reduce((a, c) => a + c._count._all, 0),
    },
    degrees: seenDegrees.map((d) => ({ id: d.id, code: d.code, name: d.name, shortName: d.shortName, durationYears: d.durationYears, level: d.level, regulation: d.regulation, semesters: semesters.filter((s) => s.degreeId === d.id).length })),
    departments: seenDepts.map((d) => ({ id: d.id, degreeId: d.degreeId, code: d.code, name: d.name, hod: d.hod })),
    staffDepartments: staffDepts.map((d) => ({ id: d.id, code: d.code, name: d.name })),
    batches: seenBatches.map((b) => {
      const deg = degrees.find((d) => d.id === b.degreeId)!;
      // A semester started for some departments has started for the batch too.
      const pos = positionOf({ admissionYear: b.admissionYear, terms: [...terms, ...deptTerms].filter((t) => t.batchId === b.id) }, deg.durationYears, college.timezone);
      return { id: b.id, degreeId: b.degreeId, admissionYear: b.admissionYear, endYear: b.endYear, label: b.label, status: pos.status, semester: pos.semester, yearOfStudy: pos.yearOfStudy, isFinalYear: pos.isFinalYear };
    }),
    sections: seenSections.map((s) => ({ id: s.id, departmentId: s.departmentId, batchId: s.batchId, semester: s.semester, name: s.name, capacity: s.capacity, advisor: s.advisor, students: rosterBySection.get(s.id) ?? 0, current: studentsBySection.get(s.id) ?? 0 })),
    unsectioned: seenUnsectioned.map((u) => ({ departmentId: u.departmentId, batchId: u.batchId, count: u._count._all })),
    courses: seenCourses.map((c) => ({ departmentId: c.departmentId, semester: c.semesterNumber, count: c._count._all })),
    /** Which department runs which batch (independent of sections). */
    departmentBatches: seenLinks,
    /** Semesters enabled for the whole batch, with their dates (YYYY-MM-DD). Not enabled = no dates. */
    terms: terms.filter((x) => batchIds.has(x.batchId)).map((x) => ({ batchId: x.batchId, semester: x.semester, startsOn: x.startsOn.toISOString().slice(0, 10), endsOn: x.endsOn.toISOString().slice(0, 10), updatedAt: x.updatedAt.toISOString() })),
    /** Semesters enabled for some departments of a batch only (their own dates; over the batch's, if any). */
    departmentTerms: deptTerms
      .filter((x) => pairSeen(x.batchId, x.departmentId))
      .map((x) => ({ batchId: x.batchId, departmentId: x.departmentId, semester: x.semester, startsOn: x.startsOn.toISOString().slice(0, 10), endsOn: x.endsOn.toISOString().slice(0, 10), updatedAt: x.updatedAt.toISOString() })),
    /** What this person may do where (college-wide flags, else the areas they reach — see structure-access.ts). */
    access: sa ? { all: sa.all, areas: sa.areas } : { all: { view: true, create: true, edit: true, delete: true }, areas: { view: [], create: [], edit: [], delete: [] } },
    /** Set while an admin previews the structure as someone else ("View as"). */
    previewOf: opts.previewOf ?? null,
  };
}

// ───────────────────────────── Degrees ─────────────────────────────

export const degreeInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9.]{2,12}$/, '2–12 letters, digits or dots'),
  name: z.string().trim().min(3).max(100),
  shortName: z.string().trim().min(2).max(40),
  durationYears: z.coerce.number().int().min(1).max(6),
  level: z.enum(['UG', 'PG', 'Integrated', 'Diploma', 'Doctoral']).default('UG'),
  regulation: z.string().trim().max(20).default('2021'),
});

/** `quiet`: modules aren't told yet — the caller tells them once, after making several (a bulk upload). */
export async function createDegree(collegeId: string, input: z.infer<typeof degreeInput>, actor: AuditActor, quiet = false) {
  const db = forTenant(collegeId);
  if (await db.degree.findFirst({ where: { code: input.code } })) throw errors.conflict('A degree with that code exists', { field: 'code' });
  const count = await db.degree.count();
  const degree = await db.$transaction(async (tx) => {
    const d = await tx.degree.create({ data: { collegeId, ...input, sortOrder: count } });
    await tx.semester.createMany({ data: Array.from({ length: input.durationYears * 2 }, (_, i) => ({ collegeId, degreeId: d.id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })) });
    // Batches are opened per department by the admin (labels are still derived, never typed).
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'degree', entityId: d.id, summary: `added degree ${d.shortName}`, after: input }, tx);
    return d;
  });
  // Every degree name lives in Settings → Dynamic fields → Degrees.
  await rememberOption(collegeId, 'degree_name', degree.name, { ...actor, collegeId });
  if (!quiet) await structureChanged(collegeId, actor);
  return degree;
}

export async function updateDegree(collegeId: string, id: string, input: Partial<z.infer<typeof degreeInput>>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const before = await db.degree.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Degree');
  if (input.code && input.code !== before.code && (await db.degree.findFirst({ where: { code: input.code, id: { not: id } } }))) throw errors.conflict('A degree with that code exists', { field: 'code' });
  const durationChanged = !!input.durationYears && input.durationYears !== before.durationYears;
  if (durationChanged) {
    const people = await db.user.count({ where: { degreeId: id } });
    if (people) throw errors.conflict('Duration can’t change once people are mapped to this degree — batches are derived from it', { field: 'durationYears' });
    // Batch labels (2026–2030) come from the duration, so it's fixed once a batch exists.
    if (await db.batch.count({ where: { degreeId: id } })) throw errors.conflict('Duration can’t change once a batch is added — batch years come from it', { field: 'durationYears' });
  }
  const d = await db.$transaction(async (tx) => {
    const row = await tx.degree.update({ where: { id }, data: input });
    if (durationChanged) {
      // Its semesters follow the new duration.
      const total = row.durationYears * 2;
      await tx.semester.deleteMany({ where: { degreeId: id, number: { gt: total } } });
      await tx.semester.createMany({ data: Array.from({ length: total }, (_, i) => ({ collegeId, degreeId: id, number: i + 1, term: i % 2 === 0 ? 'ODD' : 'EVEN' })), skipDuplicates: true });
    }
    return row;
  });
  if (input.name) await rememberOption(collegeId, 'degree_name', input.name, { ...actor, collegeId });
  const ch = diff(before as unknown as Record<string, unknown>, input as Record<string, unknown>);
  if (ch.changed) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'degree', entityId: id, summary: `updated degree ${d.shortName}`, before: ch.before, after: ch.after });
  return d;
}

/** People still on the roll anywhere under a degree (its own mapping, its departments or its batches). */
async function peopleUnderDegree(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  return db.user.groupBy({
    by: ['kind'],
    where: { deletedAt: null, OR: [{ degreeId: id }, { department: { degreeId: id } }, { batch: { degreeId: id } }] },
    _count: { _all: true },
  });
}

/** What removing a degree would take with it — shown before the admin confirms. */
export async function degreeUsage(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  const d = await db.degree.findUnique({ where: { id } });
  if (!d) throw errors.notFound('Degree');
  const [people, departments, batches, sections, courses, batchDates, deptDates, curricula] = await Promise.all([
    peopleUnderDegree(collegeId, id),
    db.department.findMany({ where: { degreeId: id }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { code: true } }),
    db.batch.count({ where: { degreeId: id } }),
    db.section.count({ where: { department: { degreeId: id } } }),
    db.course.count({ where: { department: { degreeId: id } } }),
    db.batchTerm.count({ where: { batch: { degreeId: id } } }),
    db.departmentTerm.count({ where: { department: { degreeId: id } } }),
    db.curriculum.count({ where: { department: { degreeId: id } } }),
  ]);
  return {
    students: people.find((p) => p.kind === 'STUDENT')?._count._all ?? 0,
    staff: people.filter((p) => p.kind !== 'STUDENT').reduce((a, p) => a + p._count._all, 0),
    departments: departments.map((x) => x.code),
    batches,
    sections,
    courses,
    semesterDates: batchDates + deptDates,
    curricula,
  };
}

export async function deleteDegree(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const d = await db.degree.findUnique({ where: { id }, include: { _count: { select: { departments: true, batches: true } } } });
  if (!d) throw errors.notFound('Degree');
  const people = (await peopleUnderDegree(collegeId, id)).reduce((a, p) => a + p._count._all, 0);
  if (people) throw errors.conflict(`${people} ${people === 1 ? 'person is' : 'people are'} in ${d.shortName}. Move them to another degree first.`);
  // Its departments, batches and semesters go with it (and with them their sections, courses and dates).
  await db.$transaction(async (tx) => {
    await tx.degree.delete({ where: { id } });
    await audit(
      { ...actor, collegeId },
      { action: 'delete', entityType: 'degree', entityId: id, summary: `removed degree ${d.shortName}`, before: { code: d.code, name: d.name, departments: d._count.departments, batches: d._count.batches } },
      tx,
    );
  });
  await structureChanged(collegeId, actor);
  return { ok: true };
}

// ───────────────────────────── Departments ─────────────────────────────

export const departmentInput = z.object({
  degreeId: z.string().min(1),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, '2–10 letters or digits'),
  name: z.string().trim().min(2).max(100),
  /** Optional: sections to open in the degree's existing batches. Default none — batches are added per department. */
  sections: z.coerce.number().int().min(0).max(12).default(0),
});

export async function createDepartment(collegeId: string, input: z.infer<typeof departmentInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const degree = await db.degree.findUnique({ where: { id: input.degreeId } });
  if (!degree) throw errors.notFound('Degree');
  if (await db.department.findFirst({ where: { degreeId: degree.id, code: input.code } })) throw errors.conflict(`${input.code} already exists in ${degree.shortName}`, { field: 'code' });
  const batches = await db.batch.findMany({ where: { degreeId: degree.id, status: { in: ['ACTIVE', 'UPCOMING'] } } });
  const count = await db.department.count({ where: { degreeId: degree.id } });
  const dept = await db.$transaction(async (tx) => {
    const d = await tx.department.create({ data: { collegeId, degreeId: degree.id, code: input.code, name: input.name, sortOrder: count } });
    if (input.sections > 0 && batches.length) {
      await tx.section.createMany({ data: batches.flatMap((b) => Array.from({ length: input.sections }, (_, i) => ({ collegeId, departmentId: d.id, batchId: b.id, semester: positionOf(b, degree.durationYears).semester || 1, name: letter(i) }))) });
      await tx.departmentBatch.createMany({ data: batches.map((b) => ({ collegeId, departmentId: d.id, batchId: b.id })), skipDuplicates: true });
    }
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'department', entityId: d.id, summary: `added department ${d.code} to ${degree.shortName}`, after: input }, tx);
    return d;
  });
  // Every department name lives in Settings → Dynamic fields — under its degree.
  await rememberOption(collegeId, 'department_name', dept.name, { ...actor, collegeId });
  await linkDepartment(collegeId, dept.name, degree.name);
  return dept;
}

export const departmentPatch = z.object({ code: departmentInput.shape.code.optional(), name: z.string().trim().min(2).max(100).optional(), hodId: z.string().nullable().optional() });

export async function updateDepartment(collegeId: string, id: string, input: z.infer<typeof departmentPatch>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const before = await db.department.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Department');
  if (input.hodId) {
    const hod = await db.user.findUnique({ where: { id: input.hodId } });
    if (!hod || hod.kind === 'STUDENT') throw errors.badRequest('Pick a faculty member as HOD');
  }
  const d = await db.department.update({ where: { id }, data: input });
  if (input.name) await rememberOption(collegeId, 'department_name', input.name, { ...actor, collegeId });
  const ch = diff(before as unknown as Record<string, unknown>, input as Record<string, unknown>);
  if (ch.changed) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'department', entityId: id, summary: `updated department ${d.code}`, before: ch.before, after: ch.after });
  return d;
}

/** What removing a department would take with it — shown before the admin confirms. */
export async function departmentUsage(collegeId: string, id: string) {
  const db = forTenant(collegeId);
  const d = await db.department.findUnique({ where: { id } });
  if (!d) throw errors.notFound('Department');
  const [people, links, sections, courses, semesterDates, curricula] = await Promise.all([
    db.user.groupBy({ by: ['kind'], where: { departmentId: id, deletedAt: null }, _count: { _all: true } }),
    db.departmentBatch.findMany({ where: { departmentId: id }, include: { batch: { select: { id: true, label: true, admissionYear: true, _count: { select: { departmentLinks: true } } } } } }),
    db.section.count({ where: { departmentId: id } }),
    db.course.count({ where: { departmentId: id } }),
    db.departmentTerm.count({ where: { departmentId: id } }),
    db.curriculum.findMany({ where: { departmentId: id }, select: { id: true, programme: true, regulation: { select: { code: true } } } }),
  ]);
  const count = (k: string) => people.find((p) => p.kind === k)?._count._all ?? 0;
  return {
    students: count('STUDENT'),
    staff: people.filter((p) => p.kind !== 'STUDENT').reduce((a, p) => a + p._count._all, 0),
    batches: links.sort((a, b) => a.batch.admissionYear - b.batch.admissionYear).map((l) => ({ id: l.batch.id, label: l.batch.label, onlyHere: l.batch._count.departmentLinks === 1 })),
    sections,
    courses,
    semesterDates,
    curricula: curricula.map((c) => ({ id: c.id, programme: c.programme, regulation: c.regulation.code })),
  };
}

export async function deleteDepartment(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const d = await db.department.findUnique({ where: { id }, include: { degree: { select: { shortName: true } }, batchLinks: { select: { batchId: true } } } });
  if (!d) throw errors.notFound('Department');
  // Only people still on the roll keep it in place (removed people just lose the link).
  const people = await db.user.count({ where: { departmentId: id, deletedAt: null } });
  if (people) throw errors.conflict(`${people} ${people === 1 ? 'person is' : 'people are'} in ${d.code}. Move them to another department first.`);
  await db.$transaction(async (tx) => {
    // Its sections, courses, batch links and semester dates go with it (cascade).
    await tx.department.delete({ where: { id } });
    // A batch only this department ran goes too, once nobody is mapped to it.
    for (const { batchId } of d.batchLinks) {
      const [left, users] = await Promise.all([tx.departmentBatch.count({ where: { collegeId, batchId } }), tx.user.count({ where: { collegeId, batchId } })]);
      if (!left && !users) await tx.batch.delete({ where: { id: batchId } });
    }
    await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'department', entityId: id, summary: `removed department ${d.code}${d.degree ? ` from ${d.degree.shortName}` : ''}`, before: { code: d.code, name: d.name } }, tx);
  });
  await structureChanged(collegeId, actor);
  return { ok: true };
}

// ───────────────────────────── Sections ─────────────────────────────

/** Make sure a department is marked as running a batch (idempotent). */
export async function linkDepartmentBatch(collegeId: string, departmentId: string, batchId: string) {
  await prisma.departmentBatch.upsert({ where: { departmentId_batchId: { departmentId, batchId } }, create: { collegeId, departmentId, batchId }, update: {} });
}

const sectionName = z.string().trim().min(1, 'Enter a name').max(20, 'Keep it under 20 characters').regex(/^[A-Za-z0-9][A-Za-z0-9 .\-]*$/, 'Letters, numbers, spaces, dots or dashes');
/**
 * A section belongs to one semester of its batch — each semester has its own (Semester 1 may run A and B, Semester 2 A
 * only). A semester with none of its own carries on the last one before it. No `semester`: the one the batch is in now.
 */
export const sectionInput = z.object({ departmentId: z.string().min(1), batchId: z.string().min(1), semester: z.coerce.number().int().min(1).max(12).optional(), name: sectionName.optional(), count: z.coerce.number().int().min(1).max(26).optional(), capacity: z.coerce.number().int().min(1).max(500).default(60) });
export const sectionCopyInput = z.object({ departmentId: z.string().min(1), batchId: z.string().min(1), fromSemester: z.coerce.number().int().min(1).max(12), toSemester: z.coerce.number().int().min(1).max(12) });
/** `semester`: the later semester it's being changed for, when that one is carrying it over (it gets its own copy). */
export const sectionPatch = z.object({ name: sectionName.optional(), capacity: z.coerce.number().int().min(1).max(500).optional(), advisorId: z.string().nullable().optional(), semester: z.coerce.number().int().min(1).max(12).optional() });

/**
 * Gives a semester its own sections when it's been carrying on an earlier one's: the same names, capacity and advisors,
 * with their students and that semester's courses (`except`: one left out). Returns which section became which.
 */
async function carryOver(collegeId: string, departmentId: string, batchId: string, semester: number, except?: string) {
  const where = { collegeId, departmentId, batchId };
  const made = new Map<string, string>();
  if (await prisma.section.count({ where: { ...where, semester } })) return made;
  const from = (await prisma.section.aggregate({ where: { ...where, semester: { lt: semester } }, _max: { semester: true } }))._max.semester;
  if (!from) return made;
  const rows = await prisma.section.findMany({ where: { ...where, semester: from }, select: { id: true, name: true, capacity: true, advisorId: true } });
  await prisma.$transaction(
    async (tx) => {
      const students: string[] = [];
      for (const x of rows) {
        if (x.id === except) {
          await tx.lmsCourse.updateMany({ where: { sectionId: x.id, semester }, data: { sectionId: null } });
          continue;
        }
        const copy = await tx.section.create({ data: { ...where, semester, name: x.name, capacity: x.capacity, advisorId: x.advisorId } });
        made.set(x.id, copy.id);
        const roster = await tx.sectionStudent.findMany({ where: { sectionId: x.id }, select: { userId: true } });
        await tx.sectionStudent.createMany({ data: roster.map((r) => ({ collegeId, userId: r.userId, sectionId: copy.id, semester })), skipDuplicates: true });
        await tx.lmsCourse.updateMany({ where: { sectionId: x.id, semester }, data: { sectionId: copy.id } });
        students.push(...roster.map((r) => r.userId));
      }
      await syncLatestSection(tx, collegeId, students);
    },
    { timeout: 60_000 },
  );
  return made;
}

export async function createSection(collegeId: string, input: z.infer<typeof sectionInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const [dept, batch] = await Promise.all([db.department.findUnique({ where: { id: input.departmentId }, include: { degree: true } }), db.batch.findUnique({ where: { id: input.batchId } })]);
  if (!dept || !batch || dept.degreeId !== batch.degreeId) throw errors.badRequest('Pick a department and a batch of the same degree');
  if (!dept.degree) throw errors.badRequest(`${dept.name} has no degree — sections are for a degree’s departments`);
  const semester = input.semester ?? (positionOf(batch, dept.degree.durationYears).semester || 1);
  if (semester > dept.degree.durationYears * 2) throw errors.badRequest(`${dept.degree.shortName} has ${dept.degree.durationYears * 2} semesters`);
  // Names are unique within the semester (the ones it's carrying on count: they become its own below).
  const upTo = await db.section.findMany({ where: { departmentId: dept.id, batchId: batch.id, semester: { lte: semester } }, select: { name: true, semester: true } });
  const existing = upTo.filter((x) => x.semester === Math.max(...upTo.map((y) => y.semester)));
  // One named section, or `count` sections with the next free letters (A, B, C …).
  const count = input.name ? 1 : (input.count ?? 1);
  if (existing.length + count > 26) throw errors.conflict(`Up to 26 sections in a semester — ${dept.code} ${batch.label} has ${existing.length}`, { field: 'count' });
  const names: string[] = [];
  if (input.name) {
    if (existing.some((s) => s.name.toLowerCase() === input.name!.toLowerCase())) throw errors.conflict(`Section ${input.name} already exists in ${dept.code} ${batch.label}, semester ${semester}`, { field: 'name' });
    names.push(input.name);
  } else {
    for (let i = 0; names.length < count && i < 52; i++) if (!existing.some((s) => s.name === letter(i))) names.push(letter(i));
  }
  await carryOver(collegeId, dept.id, batch.id, semester);
  const created = await db.$transaction(async (tx) => {
    const rows = [];
    for (const name of names) rows.push(await tx.section.create({ data: { collegeId, departmentId: dept.id, batchId: batch.id, semester, name, capacity: input.capacity } }));
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'section', entityId: rows[0]!.id, summary: `added ${dept.code} section${names.length > 1 ? 's' : ''} ${names.join(', ')} (${batch.label}, semester ${semester})`, after: { ...input, names } }, tx);
    return rows;
  });
  await linkDepartmentBatch(collegeId, dept.id, batch.id);
  return { ...created[0]!, names };
}

/** Start a semester with the same sections (names + capacity) as another semester of the batch. */
export async function copySections(collegeId: string, input: z.infer<typeof sectionCopyInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const [dept, batch] = await Promise.all([db.department.findUnique({ where: { id: input.departmentId } }), db.batch.findUnique({ where: { id: input.batchId } })]);
  if (!dept || !batch || dept.degreeId !== batch.degreeId) throw errors.badRequest('Pick a department and a batch of the same degree');
  const where = { departmentId: dept.id, batchId: batch.id };
  const [from, to] = await Promise.all([db.section.findMany({ where: { ...where, semester: input.fromSemester }, orderBy: { name: 'asc' } }), db.section.count({ where: { ...where, semester: input.toSemester } })]);
  if (!from.length) throw errors.badRequest(`Semester ${input.fromSemester} has no sections to copy`);
  if (to) throw errors.conflict(`Semester ${input.toSemester} already has sections`);
  await db.section.createMany({ data: from.map((x) => ({ collegeId, ...where, semester: input.toSemester, name: x.name, capacity: x.capacity })) });
  await audit({ ...actor, collegeId }, { action: 'create', entityType: 'section', summary: `copied ${from.length} ${dept.code} sections from semester ${input.fromSemester} to ${input.toSemester} (${batch.label})` });
  return { created: from.length };
}

export async function updateSection(collegeId: string, id: string, { semester, ...input }: z.infer<typeof sectionPatch>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const found = await db.section.findUnique({ where: { id } });
  if (!found) throw errors.notFound('Section');
  let before = found;
  if (input.name && input.name.toLowerCase() !== before.name.toLowerCase()) {
    const clash = await db.section.findFirst({ where: { departmentId: before.departmentId, batchId: before.batchId, semester: before.semester, name: { equals: input.name, mode: 'insensitive' }, id: { not: id } } });
    if (clash) throw errors.conflict(`Section ${input.name} already exists in this semester`, { field: 'name' });
  }
  // A later semester carrying it on: that semester gets its own, and only that one changes.
  if (semester && semester > before.semester) {
    const copy = (await carryOver(collegeId, before.departmentId, before.batchId, semester)).get(id);
    if (copy) before = await db.section.findUniqueOrThrow({ where: { id: copy } });
  }
  if (input.advisorId) {
    const adv = await db.user.findUnique({ where: { id: input.advisorId } });
    if (!adv || adv.kind !== 'FACULTY') throw errors.badRequest('Class advisor must be a faculty member');
  }
  const s = await db.section.update({ where: { id: before.id }, data: input });
  const ch = diff(before as unknown as Record<string, unknown>, input as Record<string, unknown>);
  if (ch.changed) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'section', entityId: before.id, summary: before.name !== s.name ? `renamed section ${before.name} to ${s.name}` : `updated section ${s.name}`, before: ch.before, after: ch.after });
  return s;
}

export async function deleteSection(collegeId: string, id: string, actor: AuditActor, semester?: number) {
  const db = forTenant(collegeId);
  const s = await db.section.findUnique({ where: { id } });
  if (!s) throw errors.notFound('Section');
  // A later semester carrying it on: it stops there; the semester it came from keeps it, and its students.
  if (semester && semester > s.semester) {
    const others = await db.section.count({ where: { departmentId: s.departmentId, batchId: s.batchId, semester: s.semester, id: { not: id } } });
    if (!others) throw errors.conflict(`Section ${s.name} is the only one Semester ${semester} is carrying on — add another there first, or delete it in Semester ${s.semester}`);
    await carryOver(collegeId, s.departmentId, s.batchId, semester, id);
    await audit({ ...actor, collegeId }, { action: 'update', entityType: 'section', entityId: id, summary: `left section ${s.name} out of semester ${semester}` });
    return { ok: true };
  }
  const students = await db.sectionStudent.count({ where: { sectionId: id, user: { deletedAt: null } } });
  if (students) throw errors.conflict(`${students} students are in this section. Move them first.`);
  await db.section.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'section', entityId: id, summary: `removed section ${s.name}`, before: { name: s.name } });
  return { ok: true };
}

// ───────────────────────────── Batches ─────────────────────────────

export const batchInput = z.object({
  degreeId: z.string().min(1),
  departmentId: z.string().min(1),
  admissionYear: z.coerce.number().int().min(2000).max(2100),
  sections: z.coerce.number().int().min(0).max(12).default(0),
  capacity: z.coerce.number().int().min(1).max(500).default(60),
  /** Optional semester dates set while adding the batch (others keep the derived default). */
  terms: z
    .array(z.object({ semester: z.coerce.number().int().min(1).max(12), startsOn: isoDate, endsOn: isoDate }).refine((v) => v.endsOn > v.startsOn, { path: ['endsOn'], message: 'End date must be after the start date' }))
    .max(12)
    .optional(),
});

/**
 * Open a batch (intake) in one department. The degree-level batch row is
 * reused if another department already opened that year; the label is derived.
 */
export async function createBatch(collegeId: string, input: z.infer<typeof batchInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const [degree, dept] = await Promise.all([db.degree.findUnique({ where: { id: input.degreeId } }), db.department.findUnique({ where: { id: input.departmentId } })]);
  if (!degree) throw errors.notFound('Degree');
  if (!dept || dept.degreeId !== degree.id) throw errors.badRequest('Pick a department of this degree');
  const b = deriveBatch(input.admissionYear, degree.durationYears);
  const existing = await db.batch.findFirst({ where: { degreeId: degree.id, admissionYear: input.admissionYear }, include: { departmentLinks: { where: { departmentId: dept.id }, select: { id: true } } } });
  if (existing?.departmentLinks.length) throw errors.conflict(`${dept.code} already has batch ${existing.label}`, { field: 'admissionYear' });
  const batch = await db.$transaction(async (tx) => {
    const row = existing ?? (await tx.batch.create({ data: { collegeId, degreeId: degree.id, ...b, status: positionOf(b, degree.durationYears).status } }));
    const semester = positionOf(b, degree.durationYears).status === 'ACTIVE' ? positionOf(b, degree.durationYears).semester : 1;
    await tx.departmentBatch.create({ data: { collegeId, departmentId: dept.id, batchId: row.id } });
    if (input.sections > 0) await tx.section.createMany({ data: Array.from({ length: input.sections }, (_, i) => ({ collegeId, departmentId: dept.id, batchId: row.id, semester, name: letter(i), capacity: input.capacity })) });
    for (const term of input.terms ?? []) {
      if (term.semester > degree.durationYears * 2) continue;
      const data = { startsOn: new Date(`${term.startsOn}T00:00:00Z`), endsOn: new Date(`${term.endsOn}T00:00:00Z`) };
      await tx.batchTerm.upsert({ where: { batchId_semester: { batchId: row.id, semester: term.semester } }, create: { collegeId, batchId: row.id, semester: term.semester, ...data }, update: data });
    }
    await audit({ ...actor, collegeId }, { action: 'create', entityType: 'batch', entityId: row.id, summary: `opened batch ${b.label} in ${dept.code} with ${input.sections} section${input.sections === 1 ? '' : 's'}`, after: { ...b, department: dept.code, sections: input.sections } }, tx);
    return row;
  });
  await structureChanged(collegeId, actor);
  return batch;
}

/**
 * Remove a batch from one department (its empty sections). The batch row itself
 * goes once no department uses it and nobody is mapped to it.
 */
export async function deleteBatch(collegeId: string, id: string, departmentId: string | undefined, actor: AuditActor) {
  const db = forTenant(collegeId);
  const b = await db.batch.findUnique({ where: { id } });
  if (!b) throw errors.notFound('Batch');
  const people = await db.user.count({ where: { batchId: id, ...(departmentId ? { departmentId } : {}), deletedAt: null } });
  if (people) throw errors.conflict(`${people} people are mapped to ${b.label}. Move them first.`);
  const dept = departmentId ? await db.department.findUnique({ where: { id: departmentId } }) : null;
  await db.$transaction(async (tx) => {
    await tx.section.deleteMany({ where: { collegeId, batchId: id, ...(departmentId ? { departmentId } : {}) } });
    await tx.departmentBatch.deleteMany({ where: { collegeId, batchId: id, ...(departmentId ? { departmentId } : {}) } });
    const [left, users] = await Promise.all([tx.departmentBatch.count({ where: { collegeId, batchId: id } }), tx.user.count({ where: { collegeId, batchId: id } })]);
    if (!left && !users) await tx.batch.delete({ where: { id } });
    await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'batch', entityId: id, summary: dept ? `removed batch ${b.label} from ${dept.code}` : `removed batch ${b.label}`, before: { label: b.label } }, tx);
  });
  await structureChanged(collegeId, actor);
  return { ok: true };
}

// ───────────────────────────── Semester dates ─────────────────────────────

export const termInput = z.object({ startsOn: isoDate, endsOn: isoDate }).refine((v) => v.endsOn > v.startsOn, { path: ['endsOn'], message: 'End date must be after the start date' });

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const niceDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Semesters run in order: each starts after the previous one ends and ends before the next one starts. Only enabled
 * neighbours (with dates) are compared. `changes` override the saved dates; for a department, its own dates lie over
 * the batch's.
 */
async function checkTermOrder(db: ReturnType<typeof forTenant>, batch: { id: string; admissionYear: number }, total: number, changes: Map<number, { startsOn: string; endsOn: string }>, departmentId?: string) {
  const saved = await db.batchTerm.findMany({ where: { batchId: batch.id } });
  const own = departmentId ? await db.departmentTerm.findMany({ where: { batchId: batch.id, departmentId } }) : [];
  const eff = (n: number) => {
    const c = changes.get(n);
    if (c) return c;
    const r = own.find((x) => x.semester === n) ?? saved.find((x) => x.semester === n);
    return r ? { startsOn: isoDay(r.startsOn), endsOn: isoDay(r.endsOn) } : null;
  };
  for (const n of [...changes.keys()].sort((a, b) => a - b)) {
    const v = eff(n)!;
    const p = n > 1 ? eff(n - 1) : null;
    if (p && v.startsOn <= p.endsOn) throw errors.validation(`Semester ${n} must start after semester ${n - 1} ends (${niceDay(p.endsOn)})`, { field: 'startsOn', semester: n });
    const x = n < total ? eff(n + 1) : null;
    if (x && v.endsOn >= x.startsOn) throw errors.validation(`Semester ${n} must end before semester ${n + 1} starts (${niceDay(x.startsOn)})`, { field: 'endsOn', semester: n });
  }
}

/** Set the start and end date of one semester for one batch. */
export async function setBatchTerm(collegeId: string, batchId: string, semester: number, input: z.infer<typeof termInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { degree: true } });
  if (!batch) throw errors.notFound('Batch');
  if (!Number.isInteger(semester) || semester < 1 || semester > batch.degree.durationYears * 2) throw errors.badRequest(`${batch.degree.shortName} has ${batch.degree.durationYears * 2} semesters`);
  await checkTermOrder(db, batch, batch.degree.durationYears * 2, new Map([[semester, input]]));
  const data = { startsOn: new Date(`${input.startsOn}T00:00:00Z`), endsOn: new Date(`${input.endsOn}T00:00:00Z`) };
  const row = await db.batchTerm.upsert({ where: { batchId_semester: { batchId, semester } }, create: { collegeId, batchId, semester, ...data }, update: data });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: batchId, summary: `set ${batch.label} semester ${semester} dates to ${input.startsOn} – ${input.endsOn}`, after: input });
  return { batchId, semester, startsOn: input.startsOn, endsOn: input.endsOn, id: row.id };
}

export const termsInput = z.object({ terms: z.array(z.object({ semester: z.coerce.number().int().min(1).max(12), startsOn: isoDate, endsOn: isoDate }).refine((v) => v.endsOn > v.startsOn, { path: ['endsOn'], message: 'End date must be after the start date' })).min(1).max(12) });

/** Several semesters' dates at once (All dates) — checked together, saved together. */
export async function setBatchTerms(collegeId: string, batchId: string, input: z.infer<typeof termsInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { degree: true } });
  if (!batch) throw errors.notFound('Batch');
  const total = batch.degree.durationYears * 2;
  if (input.terms.some((x) => x.semester > total)) throw errors.badRequest(`${batch.degree.shortName} has ${total} semesters`);
  await checkTermOrder(db, batch, total, new Map(input.terms.map((x) => [x.semester, { startsOn: x.startsOn, endsOn: x.endsOn }])));
  await db.$transaction(async (tx) => {
    for (const x of input.terms) {
      const data = { startsOn: new Date(`${x.startsOn}T00:00:00Z`), endsOn: new Date(`${x.endsOn}T00:00:00Z`) };
      await tx.batchTerm.upsert({ where: { batchId_semester: { batchId, semester: x.semester } }, create: { collegeId, batchId, semester: x.semester, ...data }, update: data });
    }
    await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: batchId, summary: `set ${batch.label} dates for ${input.terms.length} semester${input.terms.length > 1 ? 's' : ''}`, after: input }, tx);
  });
  return { batchId, saved: input.terms.length };
}

/** Turn a semester off for the whole batch — it has no dates until it's enabled again (department dates stay). */
export async function clearBatchTerm(collegeId: string, batchId: string, semester: number, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batch = await db.batch.findUnique({ where: { id: batchId } });
  if (!batch) throw errors.notFound('Batch');
  const { count } = await db.batchTerm.deleteMany({ where: { batchId, semester } });
  if (count) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: batchId, summary: `turned off ${batch.label} semester ${semester} for the whole batch` });
  return { batchId, semester, cleared: count > 0 };
}

export const departmentTermInput = z
  .object({ departmentIds: z.array(z.string().min(1)).min(1, 'Pick at least one department').max(40), startsOn: isoDate, endsOn: isoDate })
  .refine((v) => v.endsOn > v.startsOn, { path: ['endsOn'], message: 'End date must be after the start date' });

/** Enable a semester for some departments of a batch with their own dates (each checked against its neighbours). */
export async function setDepartmentTerms(collegeId: string, batchId: string, semester: number, input: z.infer<typeof departmentTermInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { degree: true, departmentLinks: { include: { department: { select: { id: true, code: true } } } } } });
  if (!batch) throw errors.notFound('Batch');
  const total = batch.degree.durationYears * 2;
  if (!Number.isInteger(semester) || semester < 1 || semester > total) throw errors.badRequest(`${batch.degree.shortName} has ${total} semesters`);
  const depts = input.departmentIds.map((id) => batch.departmentLinks.find((l) => l.departmentId === id)?.department);
  if (depts.some((d) => !d)) throw errors.validation('Pick departments that run this batch', [{ path: 'departmentIds', message: 'Pick departments that run this batch' }]);
  for (const d of depts) {
    await checkTermOrder(db, batch, total, new Map([[semester, { startsOn: input.startsOn, endsOn: input.endsOn }]]), d!.id).catch((e: Error) => {
      throw errors.validation(`${d!.code}: ${e.message}`, { departmentId: d!.id, semester });
    });
  }
  const data = { startsOn: new Date(`${input.startsOn}T00:00:00Z`), endsOn: new Date(`${input.endsOn}T00:00:00Z`) };
  await db.$transaction(async (tx) => {
    for (const d of depts) await tx.departmentTerm.upsert({ where: { batchId_departmentId_semester: { batchId, departmentId: d!.id, semester } }, create: { collegeId, batchId, departmentId: d!.id, semester, ...data }, update: data });
    await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: batchId, summary: `enabled ${batch.label} semester ${semester} for ${depts.map((d) => d!.code).join(', ')}: ${input.startsOn} – ${input.endsOn}`, after: input }, tx);
  });
  return { batchId, semester, saved: depts.length };
}

/** Turn a semester off for one department of a batch. */
export async function clearDepartmentTerm(collegeId: string, batchId: string, semester: number, departmentId: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batch = await db.batch.findUnique({ where: { id: batchId } });
  if (!batch) throw errors.notFound('Batch');
  const dept = await db.department.findUnique({ where: { id: departmentId }, select: { code: true } });
  const { count } = await db.departmentTerm.deleteMany({ where: { batchId, departmentId, semester } });
  if (count) await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: batchId, summary: `turned off ${batch.label} semester ${semester} for ${dept?.code ?? 'a department'}` });
  return { batchId, semester, departmentId, cleared: count > 0 };
}

export const enableInput = z.object({
  items: z
    .array(z.object({ batchId: z.string().min(1), semester: z.coerce.number().int().min(1).max(12), startsOn: isoDate, endsOn: isoDate }).refine((v) => v.endsOn > v.startsOn, { path: ['endsOn'], message: 'End date must be after the start date' }))
    .min(1)
    .max(60),
});

/** Enable a semester for several batches at once (Semesters → Enable next semester) — checked together, saved together. */
export async function enableSemesters(collegeId: string, input: z.infer<typeof enableInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  const batches = await db.batch.findMany({ where: { id: { in: [...new Set(input.items.map((x) => x.batchId))] } }, include: { degree: true } });
  for (const b of batches) {
    const mine = input.items.filter((x) => x.batchId === b.id);
    const total = b.degree.durationYears * 2;
    const over = mine.find((x) => x.semester > total);
    if (over) throw errors.validation(`${b.degree.shortName} ${b.label}: it has ${total} semesters`, { batchId: b.id });
    await checkTermOrder(db, b, total, new Map(mine.map((x) => [x.semester, { startsOn: x.startsOn, endsOn: x.endsOn }]))).catch((e: Error) => {
      throw errors.validation(`${b.degree.shortName} ${b.label}: ${e.message}`, { batchId: b.id });
    });
  }
  if (batches.length !== new Set(input.items.map((x) => x.batchId)).size) throw errors.notFound('Batch');
  await db.$transaction(async (tx) => {
    for (const x of input.items) {
      const data = { startsOn: new Date(`${x.startsOn}T00:00:00Z`), endsOn: new Date(`${x.endsOn}T00:00:00Z`) };
      await tx.batchTerm.upsert({ where: { batchId_semester: { batchId: x.batchId, semester: x.semester } }, create: { collegeId, batchId: x.batchId, semester: x.semester, ...data }, update: data });
      const b = batches.find((y) => y.id === x.batchId)!;
      await audit({ ...actor, collegeId }, { action: 'update', entityType: 'batch', entityId: b.id, summary: `enabled ${b.label} semester ${x.semester}: ${x.startsOn} – ${x.endsOn}`, after: x }, tx);
    }
  });
  return { saved: input.items.length };
}

// ───────────────────────────── Courses ─────────────────────────────

export const courseInput = z.object({
  departmentId: z.string().min(1),
  semesterNumber: z.coerce.number().int().min(1).max(12),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,16}$/, '3–16 letters, digits or dashes'),
  name: z.string().trim().min(2).max(120),
  credits: z.coerce.number().int().min(0).max(10).default(3),
  kind: z.enum(['THEORY', 'LAB', 'PRACTICAL', 'INTEGRATED', 'ELECTIVE', 'PROJECT']).default('THEORY'),
});

export async function listCourses(collegeId: string, departmentId: string, semester?: number) {
  return forTenant(collegeId).course.findMany({ where: { departmentId, ...(semester ? { semesterNumber: semester } : {}) }, orderBy: [{ semesterNumber: 'asc' }, { code: 'asc' }] });
}

export async function createCourse(collegeId: string, input: z.infer<typeof courseInput>, actor: AuditActor) {
  const db = forTenant(collegeId);
  if (await db.course.findFirst({ where: { code: input.code } })) throw errors.conflict('That course code exists', { field: 'code' });
  const c = await db.course.create({ data: { collegeId, ...input } });
  await audit({ ...actor, collegeId }, { action: 'create', entityType: 'course', entityId: c.id, summary: `added course ${c.code}`, after: input });
  return c;
}

export async function deleteCourse(collegeId: string, id: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const c = await db.course.findUnique({ where: { id } });
  if (!c) throw errors.notFound('Course');
  await db.course.delete({ where: { id } });
  await audit({ ...actor, collegeId }, { action: 'delete', entityType: 'course', entityId: id, summary: `removed course ${c.code}`, before: { code: c.code, name: c.name } });
  return { ok: true };
}

// ───────────────────────────── CSV import ─────────────────────────────
// Columns: degree_code, degree_name, duration_years, department_code, department_name, sections

const importRow = z.object({
  degree_code: z.string().trim().toUpperCase().min(2),
  degree_name: z.string().trim().optional().default(''),
  duration_years: z.coerce.number().int().min(1).max(6).optional(),
  department_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/),
  department_name: z.string().trim().min(2),
  sections: z.coerce.number().int().min(0).max(12).default(1),
});

type Plan = { degrees: Array<{ code: string; name: string; durationYears: number }>; departments: Array<{ degreeCode: string; code: string; name: string; sections: number }>; skipped: Array<{ row: number; reason: string }> };

async function planImport(collegeId: string, csv: string): Promise<Plan & { rows: number }> {
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_') });
  const db = forTenant(collegeId);
  const [degrees, depts] = await Promise.all([db.degree.findMany(), db.department.findMany({ include: { degree: { select: { code: true } } } })]);
  const plan: Plan = { degrees: [], departments: [], skipped: [] };
  parsed.data.forEach((raw, i) => {
    const r = importRow.safeParse(raw);
    if (!r.success) {
      plan.skipped.push({ row: i + 2, reason: r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') });
      return;
    }
    const v = r.data;
    const existingDeg = degrees.find((d) => d.code === v.degree_code) ?? plan.degrees.find((d) => d.code === v.degree_code);
    if (!existingDeg) {
      if (!v.duration_years || !v.degree_name) {
        plan.skipped.push({ row: i + 2, reason: `New degree ${v.degree_code} needs degree_name and duration_years` });
        return;
      }
      plan.degrees.push({ code: v.degree_code, name: v.degree_name, durationYears: v.duration_years });
    }
    const dup = depts.some((d) => d.degree?.code === v.degree_code && d.code === v.department_code) || plan.departments.some((d) => d.degreeCode === v.degree_code && d.code === v.department_code);
    if (dup) {
      plan.skipped.push({ row: i + 2, reason: `${v.department_code} already exists in ${v.degree_code}` });
      return;
    }
    plan.departments.push({ degreeCode: v.degree_code, code: v.department_code, name: v.department_name, sections: v.sections });
  });
  return { ...plan, rows: parsed.data.length };
}

export async function previewStructureImport(collegeId: string, file: { buffer: Buffer; originalname: string }, actorId: string) {
  const csv = file.buffer.toString('utf8');
  const plan = await planImport(collegeId, csv);
  const key = tenantKey(collegeId, 'imports', file.originalname);
  await storage.put(key, file.buffer, 'text/csv');
  const job = await prisma.importJob.create({
    data: { collegeId, kind: 'structure', fileKey: key, fileName: file.originalname, status: 'VALIDATED', rowCount: plan.rows, summary: plan as unknown as Prisma.InputJsonValue, createdById: actorId, createdAt: clock.now() },
  });
  return { importId: job.id, ...plan };
}

export async function applyStructureImport(collegeId: string, importId: string, actor: AuditActor) {
  const job = await prisma.importJob.findFirst({ where: { id: importId, collegeId, kind: 'structure' } });
  if (!job) throw errors.notFound('Import');
  if (job.status === 'DONE') throw errors.conflict('This import was already applied');
  const plan = await planImport(collegeId, (await storage.get(job.fileKey)).toString('utf8'));
  for (const d of plan.degrees) {
    await createDegree(collegeId, { code: d.code, name: d.name, shortName: d.code, durationYears: d.durationYears, level: 'UG', regulation: '2021' }, { ...actor, source: 'import' });
  }
  const degrees = await forTenant(collegeId).degree.findMany();
  for (const dep of plan.departments) {
    const degree = degrees.find((d) => d.code === dep.degreeCode);
    if (degree) await createDepartment(collegeId, { degreeId: degree.id, code: dep.code, name: dep.name, sections: dep.sections }, { ...actor, source: 'import' });
  }
  await prisma.importJob.update({ where: { id: job.id }, data: { status: 'DONE', summary: { ...plan, applied: true } as unknown as Prisma.InputJsonValue } });
  await audit({ ...actor, collegeId, source: 'import' }, { action: 'import', entityType: 'structure', entityId: job.id, summary: `imported structure from ${job.fileName} — ${plan.degrees.length} degrees, ${plan.departments.length} departments` });
  return { degrees: plan.degrees.length, departments: plan.departments.length, skipped: plan.skipped.length };
}

export async function structureHistory(collegeId: string) {
  return prisma.auditLog.findMany({
    where: { collegeId, entityType: { in: ['degree', 'department', 'section', 'batch', 'course', 'structure'] } },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: { id: true, actorName: true, action: true, summary: true, createdAt: true, source: true },
  });
}

// ───────────── Names from Dynamic fields, added to the structure when first used ─────────────

/** Degrees by name: code, short name, years and level. Others are worked out from the name (see degreeFromName). */
const KNOWN_DEGREES: Record<string, { code: string; shortName: string; durationYears: number; level: 'UG' | 'PG' | 'Integrated' | 'Diploma' | 'Doctoral' }> = {
  'bachelor of engineering': { code: 'BE', shortName: 'B.E.', durationYears: 4, level: 'UG' },
  'bachelor of technology': { code: 'BTECH', shortName: 'B.Tech', durationYears: 4, level: 'UG' },
  'master of engineering': { code: 'ME', shortName: 'M.E.', durationYears: 2, level: 'PG' },
  'master of technology': { code: 'MTECH', shortName: 'M.Tech', durationYears: 2, level: 'PG' },
  'integrated m.tech': { code: 'IMTECH', shortName: 'Int. M.Tech', durationYears: 5, level: 'Integrated' },
  'bachelor of science': { code: 'BSC', shortName: 'B.Sc.', durationYears: 3, level: 'UG' },
  'master of science': { code: 'MSC', shortName: 'M.Sc.', durationYears: 2, level: 'PG' },
  'bachelor of computer applications': { code: 'BCA', shortName: 'BCA', durationYears: 3, level: 'UG' },
  'master of computer applications': { code: 'MCA', shortName: 'MCA', durationYears: 2, level: 'PG' },
  'bachelor of business administration': { code: 'BBA', shortName: 'BBA', durationYears: 3, level: 'UG' },
  'master of business administration': { code: 'MBA', shortName: 'MBA', durationYears: 2, level: 'PG' },
  'bachelor of commerce': { code: 'BCOM', shortName: 'B.Com', durationYears: 3, level: 'UG' },
  'master of commerce': { code: 'MCOM', shortName: 'M.Com', durationYears: 2, level: 'PG' },
  'bachelor of arts': { code: 'BA', shortName: 'B.A.', durationYears: 3, level: 'UG' },
  'master of arts': { code: 'MA', shortName: 'M.A.', durationYears: 2, level: 'PG' },
  'diploma in engineering': { code: 'DIPLOMA', shortName: 'Diploma', durationYears: 3, level: 'Diploma' },
  'doctor of philosophy': { code: 'PHD', shortName: 'Ph.D.', durationYears: 3, level: 'Doctoral' },
};
/** Department codes by name; others are their words' initials (Civil Engineering → CE). */
const KNOWN_DEPARTMENTS: Record<string, string> = {
  'computer science & engineering': 'CSE',
  'information technology': 'IT',
  'artificial intelligence & data science': 'AIDS',
  'artificial intelligence & machine learning': 'AIML',
  'computer science & business systems': 'CSBS',
  'electronics & communication engineering': 'ECE',
  'electronics & communication': 'ECE',
  'electrical & electronics engineering': 'EEE',
  'electrical & electronics': 'EEE',
  'electronics & instrumentation engineering': 'EIE',
  'mechanical engineering': 'MECH',
  'civil engineering': 'CIVIL',
  'chemical engineering': 'CHEM',
  'aeronautical engineering': 'AERO',
  'automobile engineering': 'AUTO',
  'mechatronics engineering': 'MCT',
  'robotics & automation': 'RA',
  'biomedical engineering': 'BME',
  biotechnology: 'BT',
  'management studies': 'MBA',
  'computer applications': 'CA',
  'science & humanities': 'SH',
  mathematics: 'MATHS',
  physics: 'PHY',
  chemistry: 'CHY',
  english: 'ENG',
  commerce: 'COM',
};
const initials = (name: string) =>
  name
    .split(/[\s&,.-]+/)
    .filter((w) => w && !['of', 'and', 'in', 'the', 'for'].includes(w.toLowerCase()))
    .map((w) => w[0]!.toUpperCase())
    .join('');
/** A degree's code, short name, years and level from its name (Bachelor … = UG 3 years, Master … = PG 2 years …). */
export function degreeFromName(name: string) {
  // By its full name, or its short name / code (B.E, M.E, MCA, MBA …).
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const known = KNOWN_DEGREES[name.trim().toLowerCase()] ?? Object.values(KNOWN_DEGREES).find((d) => key(d.shortName) === key(name) || key(d.code) === key(name));
  if (known) return known;
  const n = name.trim().toLowerCase();
  const level = n.startsWith('master') ? 'PG' : n.startsWith('diploma') ? 'Diploma' : n.startsWith('doctor') ? 'Doctoral' : n.startsWith('integrated') ? 'Integrated' : 'UG';
  const code = (initials(name).replace(/[^A-Z0-9]/g, '') || 'DEG').slice(0, 12).padEnd(2, 'X');
  return { code, shortName: code, durationYears: level === 'PG' ? 2 : level === 'Integrated' ? 5 : 3, level } as const;
}

/**
 * A degree by its name — the college's own, or (picked from Dynamic fields when adding someone) added to the structure
 * now with what its name says (code, short name, years, level), editable later in Academic structure.
 */
export async function ensureDegree(collegeId: string, name: string, actor: AuditActor, quiet = false) {
  const db = forTenant(collegeId);
  const have = await db.degree.findFirst({ where: { name: { equals: name.trim(), mode: 'insensitive' } } });
  if (have) return have;
  const named = await prisma.fieldOption.findFirst({ where: { collegeId, kind: 'degree_name', label: { equals: name.trim(), mode: 'insensitive' } }, select: { code: true, shortName: true, level: true, years: true } });
  const guess = degreeFromName(name);
  const base = { code: named?.code ?? guess.code, shortName: named?.shortName ?? guess.shortName, durationYears: named?.years ?? guess.durationYears, level: (named?.level ?? guess.level) as z.infer<typeof degreeInput>['level'] };
  let code = base.code;
  for (let i = 2; await db.degree.findFirst({ where: { code } }); i++) code = `${base.code.slice(0, 10)}${i}`;
  return createDegree(collegeId, degreeInput.parse({ code, name: name.trim(), shortName: base.shortName, durationYears: base.durationYears, level: base.level }), actor, quiet);
}

/** A department of a degree by its name — the degree's own, or added to it now (code from its name). */
export async function ensureDepartment(collegeId: string, degreeId: string | null, name: string, actor: AuditActor) {
  const db = forTenant(collegeId);
  const have = await db.department.findFirst({ where: { degreeId, name: { equals: name.trim(), mode: 'insensitive' } } });
  if (have) return have;
  const base = (KNOWN_DEPARTMENTS[name.trim().toLowerCase()] ?? initials(name).replace(/[^A-Z0-9]/g, '') ?? 'DEPT').slice(0, 9).padEnd(2, 'X');
  let code = base;
  for (let i = 2; await db.department.findFirst({ where: { degreeId, code } }); i++) code = `${base.slice(0, 8)}${i}`;
  if (degreeId) return createDepartment(collegeId, departmentInput.parse({ degreeId, code, name: name.trim() }), actor);
  // No degree: a department of its own, for non-teaching staff (Office, Library …).
  const d = await db.department.create({ data: { collegeId, degreeId: null, code, name: name.trim(), sortOrder: await db.department.count({ where: { degreeId: null } }) } });
  await audit({ ...actor, collegeId }, { action: 'create', entityType: 'department', entityId: d.id, summary: `added department ${d.name} (no degree)`, after: { code, name: d.name } });
  await rememberOption(collegeId, 'department_name', d.name, { ...actor, collegeId });
  return d;
}
