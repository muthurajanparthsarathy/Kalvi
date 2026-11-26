/**
 * LMS enrolment — who's in a course, and as what: Teacher, Editor, Assistant (staff) or Student.
 *
 * People are added from the course (Courses → Enrol, or its People tab): by group — the students, or staff, of a degree /
 * department / batch / section, everyone (kept on the course as a bulk enrolment; Sync adds whoever joins the group
 * later, and removing it can take its people off too) or only those ticked — or by name.
 *
 * Who: LMS → Enrolment → Create / Delete in their reach (any course role), or a course role allowed "enrol" in LMS →
 * Settings — they add students and assistants only, never other teachers or editors.
 *
 * A student's status in the course — Active, Suspended, Completed or Dropped (common.ts, ENROL_STATUSES) — is changed by
 * whoever enrols here, for one student or many at once, with an optional note. Enrolling a dropped student again makes
 * them active.
 *
 * People added to a published course are told in their inbox (and as a pop-up); a draft's people are told when it's
 * published (courses.ts, tellPublished).
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import { notify } from '../../core/notifications.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { actor, bad, COURSE_ROLES, ENROL_STATUSES, needCourse, optText, reaches, settingsOf, type CourseAccess, type CourseRole, type Ctx, type EnrolStatus } from './common.js';

const PERSON = { id: true, name: true, email: true, kind: true, rollNumber: true, employeeId: true, designation: true, department: { select: { code: true } }, batch: { select: { label: true } }, section: { select: { name: true } } } satisfies Prisma.UserSelect;
type Person = Prisma.UserGetPayload<{ select: typeof PERSON }>;
const personView = (u: Person) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  kind: u.kind,
  number: u.kind === 'STUDENT' ? u.rollNumber : u.employeeId,
  designation: u.designation,
  department: u.department?.code ?? null,
  batch: u.batch?.label ?? null,
  section: u.section?.name ?? null,
});

/** Which course roles this person may give here: all of them with Enrolment → Create in reach; else students and assistants. */
function rolesTheyGive(ctx: Ctx, a: CourseAccess): CourseRole[] {
  return reaches(ctx, 'lms.enrol.create', a.course) ? [...COURSE_ROLES] : ['STUDENT', 'ASSISTANT'];
}
function rolesTheyRemove(ctx: Ctx, a: CourseAccess): CourseRole[] {
  return reaches(ctx, 'lms.enrol.delete', a.course) ? [...COURSE_ROLES] : ['STUDENT', 'ASSISTANT'];
}

/** A course's people and its bulk enrolments. */
export async function peopleOf(ctx: Ctx, courseId: string) {
  const a = await needCourse(ctx, courseId, 'seePeople', 'You can’t see who’s in this course');
  const [rows, rules] = await Promise.all([
    prisma.lmsEnrolment.findMany({ where: { courseId }, select: { id: true, role: true, status: true, statusNote: true, statusAt: true, ruleId: true, createdAt: true, user: { select: PERSON } }, orderBy: [{ user: { name: 'asc' } }] }),
    prisma.lmsEnrolRule.findMany({ where: { courseId }, select: { id: true, people: true, role: true, label: true, syncedAt: true, _count: { select: { enrolments: true } } }, orderBy: { createdAt: 'asc' } }),
  ]);
  return {
    can: { enrol: a.can.enrol, unenrol: a.can.unenrol, give: a.can.enrol ? rolesTheyGive(ctx, a) : [], remove: a.can.unenrol ? rolesTheyRemove(ctx, a) : [] },
    items: rows.map((r) => ({ id: r.id, role: r.role, status: r.status, statusNote: r.statusNote, statusAt: r.statusAt?.toISOString() ?? null, ruleId: r.ruleId, addedAt: r.createdAt.toISOString(), user: personView(r.user) })),
    rules: rules.map((r) => ({ id: r.id, people: r.people, role: r.role, label: r.label, count: r._count.enrolments, syncedAt: r.syncedAt.toISOString() })),
  };
}

export const searchQuery = z.object({
  q: z.string().trim().max(60).default(''),
  kind: z.enum(['STUDENT', 'STAFF']).default('STUDENT'),
  departmentId: z.string().min(1).optional(),
  batchId: z.string().min(1).optional(),
  sectionId: z.string().min(1).optional(),
  courseId: z.string().min(1),
});

const SEARCH_MAX = 500;

/** People to add: students or staff, by name / number / email, narrowed by department, batch or section. */
export async function search(ctx: Ctx, q: z.infer<typeof searchQuery>) {
  await needCourse(ctx, q.courseId, 'enrol', 'You can’t enrol people in this course');
  const inCourse = new Set((await prisma.lmsEnrolment.findMany({ where: { courseId: q.courseId }, select: { userId: true } })).map((e) => e.userId));
  const where: Prisma.UserWhereInput = {
    collegeId: ctx.collegeId,
    deletedAt: null,
    status: { not: 'DISABLED' },
    kind: q.kind === 'STUDENT' ? 'STUDENT' : { in: ['FACULTY', 'STAFF'] },
    ...(q.departmentId ? { departmentId: q.departmentId } : {}),
    ...(q.batchId ? { batchId: q.batchId } : {}),
    ...(q.sectionId ? { sectionHistory: { some: { sectionId: q.sectionId } } } : {}),
    ...(q.q
      ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { rollNumber: { contains: q.q, mode: 'insensitive' } }, { employeeId: { contains: q.q, mode: 'insensitive' } }] }
      : {}),
  };
  // Listed and paged in the Enrol drawer like LMS's picker, so far more than a screenful comes back, with the full count.
  const [rows, total] = await Promise.all([prisma.user.findMany({ where, select: PERSON, orderBy: [{ name: 'asc' }], take: SEARCH_MAX }), prisma.user.count({ where })]);
  return { items: rows.map((u) => ({ ...personView(u), enrolled: inCourse.has(u.id) })), total };
}

const AS_ROLE: Record<CourseRole, string> = { TEACHER: 'a teacher', EDITOR: 'an editor', ASSISTANT: 'an assistant', STUDENT: 'a student' };

/**
 * People just added to a published course are told — in their inbox and as a pop-up. Nothing for a draft: its people are
 * told when it's published. Students only when LMS → Settings sends student notices; whoever added them isn't told.
 */
async function tellAdded(ctx: Ctx, course: CourseAccess['course'], userIds: string[], role: CourseRole) {
  const to = userIds.filter((id) => id !== ctx.userId);
  if (course.status !== 'PUBLISHED' || !to.length) return;
  if (role === 'STUDENT' && !(await settingsOf(ctx.collegeId)).notifyStudents) return;
  const name = `${course.code} · ${course.title}`;
  await notify({
    collegeId: ctx.collegeId,
    moduleKey: 'lms',
    eventKey: 'lms.enrolled',
    userIds: to,
    title: role === 'STUDENT' ? `New course: ${name}` : `Added to ${name}`,
    body: role === 'STUDENT' ? `${ctx.user.name} added you — find it in My courses: its outline, resources and work.` : `${ctx.user.name} added you as ${AS_ROLE[role]} — find it in My courses.`,
    href: `/lms/courses/${course.id}`,
  }).catch(() => null);
}

function checkRole(ctx: Ctx, a: CourseAccess, role: CourseRole) {
  if (!rolesTheyGive(ctx, a).includes(role)) throw bad('role', 'You can add students and assistants here — ask an LMS admin to add teachers or editors');
}

/** Most people picked (or listed from a group) at once. */
const MAX_PICK = 2000;
export const addInput = z.object({ userIds: z.array(z.string().min(1)).min(1, 'Pick someone').max(MAX_PICK), role: z.enum(COURSE_ROLES) });

/** Add people one by one; someone already in the course gets the role picked. */
export async function addPeople(ctx: Ctx, courseId: string, v: z.infer<typeof addInput>) {
  const a = await needCourse(ctx, courseId, 'enrol', 'You can’t enrol people in this course');
  checkRole(ctx, a, v.role);
  const users = await prisma.user.findMany({ where: { id: { in: v.userIds }, collegeId: ctx.collegeId, deletedAt: null }, select: { id: true, kind: true } });
  if (v.role !== 'STUDENT' && users.some((u) => u.kind === 'STUDENT')) throw bad('role', 'Students join a course as students');
  const existing = await prisma.lmsEnrolment.findMany({ where: { courseId, userId: { in: users.map((u) => u.id) } }, select: { userId: true, role: true, status: true } });
  // Changing someone's role is also bound by what they may give or take away.
  const give = rolesTheyGive(ctx, a);
  if (existing.some((e) => !give.includes(e.role as CourseRole))) throw bad('role', 'Someone picked is a teacher or editor here — only an LMS admin changes that');
  const had = new Set(existing.map((e) => e.userId));
  await prisma.$transaction([
    prisma.lmsEnrolment.createMany({ data: users.filter((u) => !had.has(u.id)).map((u) => ({ collegeId: ctx.collegeId, courseId, userId: u.id, role: v.role, addedById: ctx.userId })), skipDuplicates: true }),
    prisma.lmsEnrolment.updateMany({ where: { courseId, userId: { in: [...had] } }, data: { role: v.role } }),
    // Enrolled again after dropping out: back in.
    prisma.lmsEnrolment.updateMany({ where: { courseId, userId: { in: [...had] }, status: 'DROPPED' }, data: { status: 'ACTIVE', statusNote: null, statusAt: clock.now() } }),
  ]);
  const added = users.length - had.size;
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `enrolled ${added} ${v.role.toLowerCase()}${added === 1 ? '' : 's'} in ${a.course.code}${had.size ? ` (${had.size} changed role)` : ''}` });
  // New here, or back after dropping out — not someone whose role just changed.
  await tellAdded(ctx, a.course, [...users.filter((u) => !had.has(u.id)).map((u) => u.id), ...existing.filter((e) => e.status === 'DROPPED').map((e) => e.userId)], v.role);
  return { added, changed: had.size };
}

// ───────────── Bulk ─────────────

export const bulkInput = z
  .object({
    people: z.enum(['STUDENTS', 'STAFF']).default('STUDENTS'),
    role: z.enum(COURSE_ROLES).default('STUDENT'),
    degreeId: z.string().min(1).nullish(),
    departmentId: z.string().min(1).nullish(),
    batchId: z.string().min(1).nullish(),
    sectionId: z.string().min(1).nullish(),
  })
  .superRefine((v, c) => {
    if (!v.degreeId && !v.departmentId && !v.batchId && !v.sectionId) c.addIssue({ code: 'custom', path: ['departmentId'], message: 'Pick a degree, department, batch or section' });
    if (v.people === 'STUDENTS' && v.role !== 'STUDENT') c.addIssue({ code: 'custom', path: ['role'], message: 'Students join a course as students' });
    if (v.people === 'STAFF' && (v.batchId || v.sectionId)) c.addIssue({ code: 'custom', path: ['batchId'], message: 'Staff are picked by degree or department' });
  });
type Group = Pick<z.infer<typeof bulkInput>, 'people' | 'degreeId' | 'departmentId' | 'batchId' | 'sectionId'>;

function groupWhere(collegeId: string, g: Group): Prisma.UserWhereInput {
  return {
    collegeId,
    deletedAt: null,
    status: { not: 'DISABLED' },
    kind: g.people === 'STUDENTS' ? 'STUDENT' : { in: ['FACULTY', 'STAFF'] },
    ...(g.sectionId ? { sectionHistory: { some: { sectionId: g.sectionId } } } : {}),
    ...(g.batchId ? { batchId: g.batchId } : {}),
    ...(g.departmentId ? { departmentId: g.departmentId } : {}),
    ...(g.degreeId ? { OR: [{ degreeId: g.degreeId }, { department: { degreeId: g.degreeId } }] } : {}),
  };
}

async function groupLabel(collegeId: string, g: Group) {
  const [deg, dept, batch, sec] = await Promise.all([
    g.degreeId ? prisma.degree.findFirst({ where: { id: g.degreeId, collegeId }, select: { shortName: true } }) : null,
    g.departmentId ? prisma.department.findFirst({ where: { id: g.departmentId, collegeId }, select: { code: true, degree: { select: { shortName: true } } } }) : null,
    g.batchId ? prisma.batch.findFirst({ where: { id: g.batchId, collegeId }, select: { label: true } }) : null,
    g.sectionId ? prisma.section.findFirst({ where: { id: g.sectionId, collegeId }, select: { name: true, semester: true } }) : null,
  ]);
  if ((g.degreeId && !deg) || (g.departmentId && !dept) || (g.batchId && !batch) || (g.sectionId && !sec)) throw errors.badRequest('Pick from the lists');
  return [g.people === 'STUDENTS' ? 'Students' : 'Staff', deg?.shortName ?? dept?.degree?.shortName, dept?.code, batch?.label, sec ? `Section ${sec.name} (sem ${sec.semester})` : null].filter(Boolean).join(' · ');
}

/** Everyone in a group, to tick who joins (students by roll number) — the whole group joins as a bulk enrolment, some as picked. */
export async function groupMembers(ctx: Ctx, courseId: string, v: z.infer<typeof bulkInput>) {
  await needCourse(ctx, courseId, 'enrol', 'You can’t enrol people in this course');
  const where = groupWhere(ctx.collegeId, v);
  const [rows, total, inCourse] = await Promise.all([
    prisma.user.findMany({ where, select: PERSON, orderBy: v.people === 'STUDENTS' ? [{ rollNumber: 'asc' }, { name: 'asc' }] : [{ name: 'asc' }], take: MAX_PICK }),
    prisma.user.count({ where }),
    prisma.lmsEnrolment.findMany({ where: { courseId }, select: { userId: true } }),
  ]);
  const enrolled = new Set(inCourse.map((e) => e.userId));
  return { label: await groupLabel(ctx.collegeId, v), total, items: rows.map((u) => ({ ...personView(u), enrolled: enrolled.has(u.id) })) };
}

async function applyGroup(ctx: Ctx, course: CourseAccess['course'], rule: { id: string; role: string } & Group) {
  const courseId = course.id;
  const users = await prisma.user.findMany({ where: { ...groupWhere(ctx.collegeId, rule), lmsEnrolments: { none: { courseId } } }, select: { id: true } });
  if (users.length) await prisma.lmsEnrolment.createMany({ data: users.map((u) => ({ collegeId: ctx.collegeId, courseId, userId: u.id, role: rule.role, ruleId: rule.id, addedById: ctx.userId })), skipDuplicates: true });
  await tellAdded(ctx, course, users.map((u) => u.id), rule.role as CourseRole);
  return users.length;
}

export async function addBulk(ctx: Ctx, courseId: string, v: z.infer<typeof bulkInput>) {
  const a = await needCourse(ctx, courseId, 'enrol', 'You can’t enrol people in this course');
  checkRole(ctx, a, v.role);
  const label = await groupLabel(ctx.collegeId, v);
  const rule = await prisma.lmsEnrolRule.create({
    data: { collegeId: ctx.collegeId, courseId, people: v.people, role: v.role, degreeId: v.degreeId ?? null, departmentId: v.departmentId ?? null, batchId: v.batchId ?? null, sectionId: v.sectionId ?? null, label, addedById: ctx.userId },
  });
  const added = await applyGroup(ctx, a.course, { ...rule, people: v.people });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `enrolled ${label} in ${a.course.code} (${added} added)` });
  return { id: rule.id, label, added };
}

async function ruleOr404(courseId: string, id: string) {
  const r = await prisma.lmsEnrolRule.findFirst({ where: { id, courseId } });
  if (!r) throw errors.notFound('Bulk enrolment');
  return r;
}

/** Add whoever has joined the group since. */
export async function syncRule(ctx: Ctx, courseId: string, id: string) {
  const a = await needCourse(ctx, courseId, 'enrol', 'You can’t enrol people in this course');
  const r = await ruleOr404(courseId, id);
  checkRole(ctx, a, r.role as CourseRole);
  const added = await applyGroup(ctx, a.course, { ...r, people: r.people as 'STUDENTS' | 'STAFF' });
  await prisma.lmsEnrolRule.update({ where: { id }, data: { syncedAt: clock.now() } });
  if (added) await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `synced ${r.label} in ${a.course.code} (${added} added)` });
  return { added };
}

/** Remove a bulk enrolment; with `people`, also take off everyone it added. */
export async function removeRule(ctx: Ctx, courseId: string, id: string, people: boolean) {
  const a = await needCourse(ctx, courseId, people ? 'unenrol' : 'enrol', 'You can’t change this course’s enrolment');
  const r = await ruleOr404(courseId, id);
  if (people && !rolesTheyRemove(ctx, a).includes(r.role as CourseRole)) throw errors.forbidden('Only an LMS admin takes teachers or editors off');
  const removed = people ? (await prisma.lmsEnrolment.deleteMany({ where: { courseId, ruleId: id } })).count : 0;
  await prisma.lmsEnrolRule.delete({ where: { id } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `removed the bulk enrolment ${r.label} from ${a.course.code}${people ? ` and its ${removed} people` : ''}` });
  return { removed };
}

export const roleInput = z.object({ role: z.enum(COURSE_ROLES) });
export async function changeRole(ctx: Ctx, courseId: string, userId: string, role: CourseRole) {
  const a = await needCourse(ctx, courseId, 'enrol', 'You can’t change this course’s enrolment');
  const e = await prisma.lmsEnrolment.findUnique({ where: { courseId_userId: { courseId, userId } }, select: { role: true, user: { select: { kind: true, name: true } } } });
  if (!e) throw errors.notFound('Person in this course');
  const give = rolesTheyGive(ctx, a);
  if (!give.includes(role) || !give.includes(e.role as CourseRole)) throw bad('role', 'Only an LMS admin makes or changes teachers and editors');
  if (e.user.kind === 'STUDENT' && role !== 'STUDENT') throw bad('role', 'Students join a course as students');
  await prisma.lmsEnrolment.update({ where: { courseId_userId: { courseId, userId } }, data: { role } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `made ${e.user.name} ${role.toLowerCase()} in ${a.course.code}` });
  return { ok: true };
}

export async function removePerson(ctx: Ctx, courseId: string, userId: string) {
  const a = await needCourse(ctx, courseId, 'unenrol', 'You can’t take people off this course');
  const e = await prisma.lmsEnrolment.findUnique({ where: { courseId_userId: { courseId, userId } }, select: { role: true, user: { select: { name: true } } } });
  if (!e) throw errors.notFound('Person in this course');
  if (!rolesTheyRemove(ctx, a).includes(e.role as CourseRole)) throw errors.forbidden('Only an LMS admin takes teachers or editors off');
  // Their hand-ins stay (marks are kept) — they just leave the course.
  await prisma.lmsEnrolment.delete({ where: { courseId_userId: { courseId, userId } } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `took ${e.user.name} off ${a.course.code}` });
  return { ok: true };
}

// ───────────── Status, and taking several off ─────────────

export const STATUS_LABEL: Record<EnrolStatus, string> = { ACTIVE: 'active', SUSPENDED: 'suspended', COMPLETED: 'completed', DROPPED: 'dropped' };
export const statusInput = z.object({ userIds: z.array(z.string().min(1)).min(1, 'Pick someone').max(MAX_PICK), status: z.enum(ENROL_STATUSES), note: optText(200) });

/** Set students' status in the course (with a note: why they're suspended, where they went …). */
export async function setStatus(ctx: Ctx, courseId: string, v: z.infer<typeof statusInput>) {
  const a = await needCourse(ctx, courseId, 'enrol', 'You can’t change this course’s enrolment');
  const rows = await prisma.lmsEnrolment.findMany({ where: { courseId, userId: { in: v.userIds } }, select: { userId: true, role: true, user: { select: { name: true } } } });
  if (rows.length !== new Set(v.userIds).size) throw errors.notFound('Person in this course');
  // Staff are only Active or Inactive (stored as SUSPENDED: they keep reading the course, without their course rights),
  // and only by someone who may give that role.
  const staff = rows.filter((r) => r.role !== 'STUDENT');
  if (staff.length) {
    if (v.status !== 'ACTIVE' && v.status !== 'SUSPENDED') throw bad('status', 'Staff are only active or inactive');
    const may = rolesTheyGive(ctx, a);
    if (staff.some((r) => !may.includes(r.role as CourseRole))) throw errors.forbidden('Only an LMS admin changes a teacher’s or editor’s status');
  }
  await prisma.lmsEnrolment.updateMany({ where: { courseId, userId: { in: v.userIds } }, data: { status: v.status, statusNote: v.note, statusAt: clock.now() } });
  const who = rows.length === 1 ? rows[0]!.user.name : `${rows.length} people`;
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `marked ${who} ${staff.length && v.status === 'SUSPENDED' ? 'inactive' : STATUS_LABEL[v.status]} in ${a.course.code}${v.note ? ` — ${v.note}` : ''}` });
  return { changed: rows.length };
}

export const removeManyInput = z.object({ userIds: z.array(z.string().min(1)).min(1, 'Pick someone').max(MAX_PICK) });

/** Take several people off at once (their work and marks are kept). */
export async function removeMany(ctx: Ctx, courseId: string, userIds: string[]) {
  const a = await needCourse(ctx, courseId, 'unenrol', 'You can’t take people off this course');
  const rows = await prisma.lmsEnrolment.findMany({ where: { courseId, userId: { in: userIds } }, select: { role: true } });
  const may = rolesTheyRemove(ctx, a);
  if (rows.some((r) => !may.includes(r.role as CourseRole))) throw errors.forbidden('Only an LMS admin takes teachers or editors off');
  const { count } = await prisma.lmsEnrolment.deleteMany({ where: { courseId, userId: { in: userIds } } });
  await audit(actor(ctx), { action: 'update', entityType: 'lms_course', entityId: courseId, summary: `took ${count} ${count === 1 ? 'person' : 'people'} off ${a.course.code}` });
  return { removed: count };
}
