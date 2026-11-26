/**
 * LMS on the platform Overview (super admin) — across every college, or one college's Overview tab: courses, published
 * activities, submissions and attendance in the last 30 days; submissions per day; the courses with the most students;
 * and per college its courses, enrolled students and submissions in 30 days. Attendance counts a half day as half (as
 * the course attendance does).
 */
import { countByCollege, perDay, totalOf } from '../../core/modules/insights.js';
import type { PlatformInsights, PlatformInsightsQuery } from '../../core/modules/types.js';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';

export async function lmsInsights(q: PlatformInsightsQuery): Promise<PlatformInsights> {
  const since30 = clock.addDays(q.now, -30);
  const from = clock.addDays(q.now, -(q.days.length + 1));
  const scope = q.collegeId ? { collegeId: q.collegeId } : {};
  const [courses, enrolled, subs30, activities, attendance, subsDays, topCourses] = await Promise.all([
    prisma.lmsCourse.groupBy({ by: ['collegeId'], where: scope, _count: { _all: true } }),
    prisma.lmsEnrolment.groupBy({ by: ['collegeId'], where: { ...scope, role: 'STUDENT' }, _count: { _all: true } }),
    prisma.lmsSubmission.groupBy({ by: ['collegeId'], where: { ...scope, submittedAt: { gte: since30 } }, _count: { _all: true } }),
    prisma.lmsActivity.count({ where: { ...scope, status: 'PUBLISHED' } }),
    prisma.lmsAttendance.groupBy({ by: ['status'], where: { ...scope, date: { gte: since30 } }, _count: { _all: true } }),
    prisma.lmsSubmission.findMany({ where: { ...scope, submittedAt: { gte: from } }, select: { submittedAt: true } }),
    prisma.lmsCourse.findMany({
      where: scope,
      select: { id: true, code: true, title: true, collegeId: true, departmentName: true, _count: { select: { enrolments: { where: { role: 'STUDENT' } } } } },
      orderBy: { enrolments: { _count: 'desc' } },
      take: 20,
    }),
  ]);
  const marks = (s: string) => attendance.find((a) => a.status === s)?._count._all ?? 0;
  const marked = marks('P') + marks('A') + marks('H');
  const courseBy = countByCollege(courses);
  const subsBy = countByCollege(subs30);
  const top = topCourses
    .map((c) => ({
      id: c.id,
      name: c.title,
      sub: [c.code, q.collegeId ? c.departmentName : q.collegeName(c.collegeId)].filter(Boolean).join(' · '),
      value: c._count.enrolments,
      collegeId: c.collegeId,
    }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  return {
    stats: [
      { label: 'Courses', value: totalOf(courseBy) },
      { label: 'Activities', value: activities },
      { label: 'Submissions · 30 days', value: totalOf(subsBy) },
      { label: 'Attendance · 30 days', value: marked ? Math.round(((marks('P') + marks('H') / 2) / marked) * 100) : null, format: 'pct' },
    ],
    activity: { label: 'Submissions', unit: ['submission', 'submissions'], points: perDay(q, subsDays.map((s) => s.submittedAt)) },
    top: top.length ? { title: 'Courses with the most students', kind: 'course', unit: ['student', 'students'], rows: top } : null,
    columns: [
      { label: 'Courses', values: courseBy },
      { label: 'Enrolled', values: countByCollege(enrolled) },
      { label: 'Submissions · 30 days', values: subsBy },
    ],
  };
}
