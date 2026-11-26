/**
 * LMS — what the pages ask first (/lms/me), LMS → Settings, the Overview numbers, and Home widgets.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { audit } from '../../core/audit.js';
import type { WidgetProvider } from '../../core/modules/types.js';
import { clock } from '../../lib/clock.js';
import { actor, anyCourse, CAPS, capsOf, HANDED_IN, IN_COURSE, LIVE_ACTIVITY, LMS_SETTINGS, reachWhere, settingsOf, STAFF_ROLES, type Ctx, type LmsSettings } from './common.js';
import { curriculumData } from './setup.js';
import { registry } from '../../core/modules/registry.js';

/** One flag per page and button that isn't about one course (those come with the course, as `can`). */
export async function me(ctx: Ctx) {
  const p = ctx.access.perms;
  const settings = await settingsOf(ctx.collegeId);
  const roles = await prisma.lmsEnrolment.groupBy({ by: ['role'], where: { collegeId: ctx.collegeId, userId: ctx.userId }, _count: { _all: true } });
  const staffRoles = roles.filter((r) => r.role !== 'STUDENT').map((r) => r.role);
  const viaRole = (cap: (typeof CAPS)[number]) => staffRoles.some((r) => capsOf(settings, r).includes(cap));
  // Students only learn here, whatever an old role gives them (the staff pages are staff-only, as in the sidebar).
  const staff = ctx.user.kind !== 'STUDENT';
  return {
    courses: staff && (p.has('lms.courses.view') || staffRoles.length > 0),
    createCourses: staff && p.has('lms.courses.create'),
    /** Reaches the whole college's courses. */
    allCourses: staff && p.get('lms.courses.view') === 'COLLEGE',
    grading: staff && (p.has('lms.grading.view') || viaRole('grade')),
    /** LMS → Question bank (bank.ts): seeing it, and the buttons on it. */
    bank: staff && p.has('lms.bank.view'),
    reports: staff && p.has('lms.reports.view'),
    createBank: staff && p.has('lms.bank.create'),
    editBank: staff && p.has('lms.bank.edit'),
    deleteBank: staff && p.has('lms.bank.delete'),
    settings: staff && p.has('lms.settings.view'),
    editSettings: staff && p.has('lms.settings.edit'),
    people: staff && p.has('lms.people.view'),
    teaching: staffRoles.length,
    learning: roles.find((r) => r.role === 'STUDENT')?._count._all ?? 0,
    student: ctx.user.kind === 'STUDENT',
  };
}

export async function getSettings(ctx: Ctx) {
  return settingsOf(ctx.collegeId);
}

/**
 * Who LMS is open for, from the roles' side (LMS → Settings → Who has LMS): every role holding an LMS permission —
 * what it opens, how far it reaches, how many people hold it — and everyone those roles cover, with all the LMS roles
 * each of them holds. Someone in two roles gets both, which is what this page is for: it shows where an access that
 * isn't in the role you're looking at comes from.
 */
export async function lmsAccess(ctx: Ctx) {
  const resources = registry.must('lms').resources;
  const label = new Map(resources.map((r) => [r.key, r.label]));
  const rows = await prisma.rolePermission.findMany({
    where: { collegeId: ctx.collegeId, permission: { moduleKey: 'lms' } },
    select: { roleId: true, permission: { select: { resource: true, action: true } } },
  });
  if (!rows.length) return { roles: [], people: [] };
  const held = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = held.get(r.roleId) ?? new Set<string>();
    set.add(`${r.permission.resource}.${r.permission.action}`);
    held.set(r.roleId, set);
  }
  const roleRows = await prisma.role.findMany({
    where: { collegeId: ctx.collegeId, id: { in: [...held.keys()] } },
    select: { id: true, name: true, scope: true, _count: { select: { userRoles: true } } },
    orderBy: { name: 'asc' },
  });
  const roles = roleRows.map((r) => {
    const keys = held.get(r.id) ?? new Set<string>();
    return {
      id: r.id,
      name: r.name,
      scope: r.scope,
      people: r._count.userRoles,
      permissions: keys.size,
      // The pages it opens, in the order the permission list has them.
      opens: resources.filter((res) => keys.has(`${res.key}.view`)).map((res) => label.get(res.key) ?? res.key),
    };
  });
  // Staff only: the student body holds an LMS role too, and listing every one of them says nothing about who runs LMS.
  const members = await prisma.userRole.findMany({
    where: { roleId: { in: roleRows.map((r) => r.id) }, user: { deletedAt: null, OR: [{ kind: null }, { kind: { not: 'STUDENT' } }] } },
    select: { roleId: true, user: { select: { id: true, name: true, designation: true, department: { select: { code: true } } } } },
  });
  const nameOf = new Map(roleRows.map((r) => [r.id, r.name]));
  const byUser = new Map<string, { id: string; name: string; designation: string | null; department: string | null; roles: string[] }>();
  for (const m of members) {
    const u = byUser.get(m.user.id) ?? { id: m.user.id, name: m.user.name, designation: m.user.designation, department: m.user.department?.code ?? null, roles: [] };
    u.roles.push(nameOf.get(m.roleId) ?? '');
    byUser.set(m.user.id, u);
  }
  const people = [...byUser.values()].map((u) => ({ ...u, roles: u.roles.sort() })).sort((a, b) => b.roles.length - a.roles.length || a.name.localeCompare(b.name));
  return { roles, people };
}

export async function setSettings(ctx: Ctx, input: LmsSettings) {
  const before = await settingsOf(ctx.collegeId);
  const json = input as unknown as Prisma.InputJsonValue;
  await prisma.moduleSetting.upsert({
    where: { collegeId_moduleKey: { collegeId: ctx.collegeId, moduleKey: 'lms' } },
    create: { collegeId: ctx.collegeId, moduleKey: 'lms', settings: json },
    update: { settings: json },
  });
  // The curriculum is the college's shape: the courses that follow it are written over again, so they stay in step.
  const sameCurriculum = JSON.stringify(before.curriculum) === JSON.stringify(input.curriculum);
  const followers = sameCurriculum ? 0 : await prisma.lmsCourse.count({ where: { collegeId: ctx.collegeId, followsCurriculum: true } });
  if (followers) await prisma.lmsCourse.updateMany({ where: { collegeId: ctx.collegeId, followsCurriculum: true }, data: curriculumData(input.curriculum) });
  const changed = STAFF_ROLES.filter((r) => before.courseRoles[r].join() !== input.courseRoles[r].join());
  await audit(actor(ctx), {
    action: 'update',
    entityType: 'lms_settings',
    summary: followers ? `changed the college’s curriculum — ${followers} course${followers === 1 ? '' : 's'} follow it` : changed.length ? `changed what ${changed.map((r) => r.toLowerCase()).join(', ')}s can do in their courses` : 'changed LMS settings',
    before,
    after: input,
  });
  return { ...input, followers };
}
export const settingsInput = LMS_SETTINGS;

/** LMS Overview: the numbers of the courses they reach (or teach), and what's coming up. */
export async function overview(ctx: Ctx) {
  const reach = reachWhere(ctx, 'lms.courses.view');
  const mine: Prisma.LmsCourseWhereInput = { enrolments: { some: { userId: ctx.userId } } };
  const where: Prisma.LmsCourseWhereInput = { collegeId: ctx.collegeId, status: { not: 'ARCHIVED' }, AND: [anyCourse(reach, mine)] };
  const courses = await prisma.lmsCourse.findMany({ where, select: { id: true, status: true, department: { select: { code: true } } } });
  const ids = courses.map((c) => c.id);
  const now = clock.now();
  const week = new Date(now.getTime() + 7 * 86_400_000);
  const [students, resources, activities, toMark, due] = await Promise.all([
    ids.length ? prisma.lmsEnrolment.count({ where: { courseId: { in: ids }, role: 'STUDENT', ...IN_COURSE } }) : 0,
    ids.length ? prisma.lmsResource.count({ where: { courseId: { in: ids } } }) : 0,
    ids.length ? prisma.lmsActivity.groupBy({ by: ['phase'], where: { courseId: { in: ids }, status: LIVE_ACTIVITY }, _count: { _all: true } }) : [],
    ids.length ? prisma.lmsSubmission.count({ where: { status: 'SUBMITTED', activity: { courseId: { in: ids } } } }) : 0,
    ids.length
      ? prisma.lmsActivity.findMany({
          where: { courseId: { in: ids }, status: 'PUBLISHED', dueAt: { gte: now, lte: week } },
          select: { id: true, title: true, phase: true, dueAt: true, course: { select: { id: true, code: true } } },
          orderBy: { dueAt: 'asc' },
          take: 8,
        })
      : [],
  ]);
  const byDept = new Map<string, number>();
  for (const c of courses) byDept.set(c.department?.code ?? 'College-wide', (byDept.get(c.department?.code ?? 'College-wide') ?? 0) + 1);
  return {
    courses: courses.length,
    published: courses.filter((c) => c.status === 'PUBLISHED').length,
    drafts: courses.filter((c) => c.status === 'DRAFT').length,
    students,
    resources,
    weDo: activities.find((x) => x.phase === 'WE_DO')?._count._all ?? 0,
    youDo: activities.find((x) => x.phase === 'YOU_DO')?._count._all ?? 0,
    toMark,
    byDepartment: [...byDept].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    due: due.map((d) => ({ id: d.id, title: d.title, phase: d.phase, dueAt: d.dueAt!.toISOString(), course: d.course })),
  };
}

// ───────────── Home widgets ─────────────

export const widgetProviders: Record<string, WidgetProvider> = {
  /** Students: work due this week, not handed in. Staff: work waiting to be marked in their courses. */
  'lms.tasks': async (ctx) => {
    const now = ctx.now;
    if (ctx.kind === 'STUDENT') {
      const open = await prisma.lmsActivity.count({
        where: {
          collegeId: ctx.collegeId,
          status: 'PUBLISHED',
          dueAt: { gte: now, lte: new Date(now.getTime() + 7 * 86_400_000) },
          course: { status: 'PUBLISHED', enrolments: { some: { userId: ctx.userId, role: 'STUDENT', status: 'ACTIVE' } } },
          submissions: { none: { userId: ctx.userId, ...HANDED_IN } },
        },
      });
      return open ? { tasks: [{ title: `${open} LMS activit${open === 1 ? 'y' : 'ies'} due this week`, meta: 'Assignments & assessments', action: 'Open', href: '/lms', priority: 2 }] } : {};
    }
    const settings = await settingsOf(ctx.collegeId);
    const roles = STAFF_ROLES.filter((r) => capsOf(settings, r).includes('grade'));
    const everywhere = ctx.perms.get('lms.grading.edit') === 'COLLEGE';
    if (!everywhere && !roles.length) return {};
    const waiting = await prisma.lmsSubmission.count({
      where: { collegeId: ctx.collegeId, status: 'SUBMITTED', ...(everywhere ? {} : { activity: { course: { enrolments: { some: { userId: ctx.userId, role: { in: [...roles] } } } } } }) },
    });
    return waiting ? { tasks: [{ title: `${waiting} LMS submission${waiting === 1 ? '' : 's'} to mark`, meta: 'Submissions & marks', action: 'Mark', href: '/lms/grading', priority: 2 }] } : {};
  },
  /** What's due in their courses. */
  'lms.agenda': async (ctx) => {
    const rows = await prisma.lmsActivity.findMany({
      where: { collegeId: ctx.collegeId, status: 'PUBLISHED', dueAt: { gte: ctx.now }, course: { status: { not: 'ARCHIVED' }, enrolments: { some: { userId: ctx.userId } } } },
      select: { title: true, phase: true, dueAt: true, course: { select: { code: true, layout: true } } },
      orderBy: { dueAt: 'asc' },
      take: 5,
    });
    // In the course's own words: We Do / You Do only on a structure-grid course.
    const word = (r: (typeof rows)[number]) => (r.phase === 'WE_DO' ? 'Assignment' : 'Assessment');
    return { agenda: rows.map((r) => ({ at: r.dueAt!, title: r.title, meta: `${r.course.code} · ${word(r)} due` })) };
  },
  /** Courses by department (published / draft) for whoever sees LMS → Courses. */
  'lms.section': async (ctx) => {
    if (ctx.kind === 'STUDENT') return {};
    const scope = ctx.perms.get('lms.courses.view');
    const where: Prisma.LmsCourseWhereInput = {
      collegeId: ctx.collegeId,
      status: { not: 'ARCHIVED' },
      ...(scope === 'DEPARTMENT' ? { departmentId: { in: ctx.anchors.departmentIds } } : scope === 'DEGREE' ? { degreeId: { in: ctx.anchors.degreeIds } } : scope === 'COLLEGE' ? {} : { enrolments: { some: { userId: ctx.userId } } }),
    };
    const rows = await prisma.lmsCourse.findMany({ where, select: { status: true, department: { select: { code: true } } } });
    const by = new Map<string, number>();
    for (const r of rows) by.set(r.department?.code ?? 'College-wide', (by.get(r.department?.code ?? 'College-wide') ?? 0) + 1);
    const bars = [...by].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const max = Math.max(1, ...bars.map((b) => b[1]));
    return {
      section: {
        sub: scope === 'COLLEGE' ? 'All departments' : 'Your courses',
        href: '/lms/courses',
        barsLabel: 'Courses by department',
        bars: bars.map(([label, value]) => ({ label, value, display: String(value), max })),
        stats: [
          { label: 'Published', value: String(rows.filter((r) => r.status === 'PUBLISHED').length) },
          { label: 'Drafts', value: String(rows.filter((r) => r.status === 'DRAFT').length) },
        ],
        empty: rows.length ? undefined : 'No LMS courses yet — make one in LMS → Courses.',
      },
    };
  },
};

