'use client';

/**
 * LMS → Overview (the numbers of the courses someone reaches or is in, what's due this week) and My courses (the courses
 * they teach or learn, as cards: a student's progress and next due work; a teacher's work to mark).
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Bar, ButtonLink, EmptyState, ErrorState, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ROLE, useLmsMe, type MyCourse, type Phase } from '@/lib/lms';
import { dueLabel, LmsFrame, PhaseTag, SectionHead, Stat } from './Bits';
import { MyCourseGrid } from './MyCourseCard';

type Overview = {
  courses: number;
  published: number;
  drafts: number;
  students: number;
  resources: number;
  weDo: number;
  youDo: number;
  toMark: number;
  byDepartment: Array<{ label: string; value: number }>;
  due: Array<{ id: string; title: string; phase: Phase; dueAt: string; course: { id: string; code: string } }>;
};

export function LmsOverview() {
  const me = useLmsMe();
  const q = useQuery({ queryKey: ['lms', 'overview'], queryFn: () => api.get<Overview>('/lms/overview') });
  const mine = useQuery({ queryKey: ['lms', 'mine'], queryFn: () => api.get<{ items: MyCourse[] }>('/lms/courses/mine') });
  const m = me.data;
  const d = q.data;
  const max = Math.max(1, ...(d?.byDepartment.map((x) => x.value) ?? [1]));
  return (
    <LmsFrame
      crumbs={['Overview']}
      title="LMS"
      intro={
        m?.student
          ? 'Your courses — the teacher’s material, work done together in class and work you hand in.'
          : 'Courses with their outline, the teacher’s material, guided practice and independent work — and who’s enrolled in each.'
      }
      actions={
        m?.createCourses ? (
          <ButtonLink href="/lms/courses?new=1" size="sm" variant="primary" icon="plus">
            New course
          </ButtonLink>
        ) : undefined
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !d || !m ? (
        <SkeletonLines rows={6} />
      ) : (
        <>
          <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
            <Stat label={m.student ? 'My courses' : 'Courses'} value={fmt.int(d.courses)} note={m.student ? undefined : `${d.published} published · ${d.drafts} draft`} />
            {m.student ? <Stat label="Resources" value={fmt.int(d.resources)} note="Material" /> : <Stat label="Students enrolled" value={fmt.int(d.students)} />}
            <Stat label="Assignments / Assessments" value={`${d.weDo} / ${d.youDo}`} note="Open activities" />
            {m.student ? <Stat label="Due this week" value={fmt.int(d.due.length)} /> : <Stat label="To mark" value={fmt.int(d.toMark)} note={d.toMark ? <Link href="/lms/grading" className="text-link hover:underline">Open Submissions</Link> : 'All marked'} />}
          </div>
          <div className="grid grid-cols-[1.4fr_1fr] gap-5 max-[900px]:grid-cols-1">
            <section className="flex flex-col gap-3">
              <SectionHead title={m.student ? 'My courses' : 'Courses I’m in'} right={<Link href="/lms/my" className="text-13 text-link hover:underline">All</Link>} />
              {!mine.data ? (
                <SkeletonLines rows={3} />
              ) : !mine.data.items.length ? (
                <div className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">
                  {m.student ? 'You aren’t in any course yet — your college enrols you.' : 'You aren’t teaching any course yet.'}
                  {m.courses && !m.student && (
                    <>
                      {' '}
                      <Link href="/lms/courses" className="text-link hover:underline">
                        See all courses
                      </Link>
                    </>
                  )}
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {mine.data.items.slice(0, 5).map((c) => (
                    <li key={c.id}>
                      <MiniCourse c={c} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="flex flex-col gap-3">
              <SectionHead title="Due in the next 7 days" />
              {!d.due.length ? (
                <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">Nothing due this week.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-10 border border-card bg-white">
                  {d.due.map((x) => (
                    <li key={x.id}>
                      <Link href={`/lms/courses/${x.course.id}/activities/${x.id}`} className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-subtle">
                        <PhaseTag phase={x.phase} />
                        <span className="min-w-0 flex-1 truncate text-13 text-ink">{x.title}</span>
                        <span className="num shrink-0 text-12 text-ink-3">
                          {x.course.code} · {dueLabel(x.dueAt)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {!m.student && d.byDepartment.length > 0 && (
                <>
                  <SectionHead title="Courses by department" />
                  <ul className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3.5">
                    {d.byDepartment.slice(0, 8).map((x) => (
                      <li key={x.label} className="grid grid-cols-[110px_1fr_32px] items-center gap-3 text-13">
                        <span className="truncate text-ink-2">{x.label}</span>
                        <Bar value={x.value / max} color="#4A58B8" />
                        <span className="num text-right text-ink-3">{x.value}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </LmsFrame>
  );
}

function MiniCourse({ c }: { c: MyCourse }) {
  return (
    <Link href={`/lms/my/${c.id}`} className="flex items-center gap-3 rounded-10 border border-card bg-white px-3.5 py-2.5 hover:border-check">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-8 bg-[#4A58B8] text-white">
        <Icon d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z" size={15} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-13 font-medium text-ink">
          <span className="num text-ink-3">{c.code}</span> · {c.title}
        </span>
        <span className="truncate text-12 text-ink-3">{c.role === 'STUDENT' ? (c.next ? `Next: ${c.next.title} · ${dueLabel(c.next.dueAt)}` : 'Nothing due') : `${ROLE[c.role].label} · ${c.students} students${c.toMark ? ` · ${c.toMark} to mark` : ''}`}</span>
      </span>
      {c.progress && c.progress.total > 0 && <span className="num shrink-0 text-12 text-ink-3">{Math.round((c.progress.done / c.progress.total) * 100)}%</span>}
    </Link>
  );
}

/** LMS → My courses: a heading with how many, then the courses as cards (MyCourseCard) — teaching and learning apart. */
export function MyCourses() {
  const me = useLmsMe();
  const q = useQuery({ queryKey: ['lms', 'mine'], queryFn: () => api.get<{ items: MyCourse[] }>('/lms/courses/mine') });
  const teaching = (q.data?.items ?? []).filter((c) => c.role !== 'STUDENT');
  const learning = (q.data?.items ?? []).filter((c) => c.role === 'STUDENT');
  const count = q.data?.items.length;
  return (
    <LmsFrame crumbs={['My courses']} wide>
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.015em] text-ink">My courses</h1>
          {count != null && count > 0 && (
            <span className="num inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] bg-[#EFEFEB] px-1.5 text-[13px] font-semibold text-ink-2" aria-label={fmt.plural(count, 'course')}>
              {count}
            </span>
          )}
        </div>
        <p className="text-14 text-ink-3">Open a course to view lessons and assignments.</p>
      </header>
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonLines rows={6} />
      ) : !q.data.items.length ? (
        <EmptyState title="No courses yet" actions={me.data?.courses ? <ButtonLink href="/lms/courses">All courses</ButtonLink> : undefined}>
          {me.data?.student ? 'Your college enrols you in your courses — they’ll show here.' : 'When you’re enrolled in a course (as teacher, editor or assistant) it shows here.'}
        </EmptyState>
      ) : (
        <>
          {teaching.length > 0 && (
            <section className="flex flex-col gap-3">
              {learning.length > 0 && <SectionHead title="Teaching" />}
              <MyCourseGrid items={teaching} />
            </section>
          )}
          {learning.length > 0 && (
            <section className="flex flex-col gap-3">
              {teaching.length > 0 && <SectionHead title="Learning" />}
              <MyCourseGrid items={learning} />
            </section>
          )}
        </>
      )}
    </LmsFrame>
  );
}
