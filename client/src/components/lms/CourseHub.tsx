'use client';

/**
 * A course's actions — Course details, Curriculum (a course that follows the college's), Course structure, Program
 * calendar, Resources (the outline with each item's teaching elements), Enrollment, Grades, Reports, Feedback — each its
 * own page (/lms/courses/:id/<section>); on a structure-grid course the later ones stay shut until the earlier are done
 * (lockedFor). The course's
 * home page shows them as cards that open in one click; All actions (on a section page) and a course's Manage (LMS →
 * Courses) show them as a choice — the one picked is ticked, then Open (or double-click it, or Enter). Which show comes
 * from the course's `can` — one page per permission, so a role with Curriculum, Course structure, Enrolment, Submissions,
 * Reports or Feedback switched off is simply not shown it (students see their own Attendance and My grades).
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useState, type KeyboardEvent } from 'react';
import { api } from '@/lib/api';
import { Button, Dialog, Skeleton } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { CourseDetail, CourseLayout } from '@/lib/lms';

export const SECTIONS = ['details', 'curriculum', 'structure', 'calendar', 'resources', 'enrolment', 'grades', 'reports', 'attendance', 'feedback'] as const;
export type CourseSection = (typeof SECTIONS)[number];
type IconName = Parameters<typeof Icon>[0]['name'];

/** A Tree or Tabs course: its content page holds the outline too, and there are no planned hours to make a calendar from. */
const NOT_IN_A_TREE: CourseSection[] = ['structure', 'calendar'];

export const SECTION: Record<CourseSection, { label: string; learner?: string; hint: string; learnerHint?: string; treeLabel?: string; treeHint?: string; icon: IconName; tone: string }> = {
  details: { label: 'Course details', hint: 'About the course, who it’s for, its settings and status', icon: 'info', tone: 'bg-[#EEF1FF] text-[#3D4FB0]' },
  curriculum: { label: 'Curriculum', hint: 'The college’s syllabus steps, filled in for this course — its units, objectives, outcomes and books', icon: 'book', tone: 'bg-[#F1ECFE] text-[#6D3FD1]' },
  structure: { label: 'Course structure', hint: 'Modules and topics with skills, level and hours for each teaching element', learnerHint: 'What the course covers, topic by topic, with its material and work', icon: 'tree', tone: 'bg-[#FFF1E2] text-[#B4610F]' },
  calendar: { label: 'Program calendar', hint: 'Daily sessions and the schedule worked out from the planned hours', icon: 'calendar', tone: 'bg-[#E6F3FF] text-[#1F6CB0]' },
  resources: { label: 'Resources', treeLabel: 'Course content', treeHint: 'Modules and topics, with their files, assignments and assessments', hint: 'Each outline item’s material and exercises, element by element', learnerHint: 'Each topic’s material and exercises', icon: 'file', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
  enrolment: { label: 'Enrollment', hint: 'Who’s in the course and their status', icon: 'person', tone: 'bg-[#FFEDEE] text-[#B23A3F]' },
  grades: { label: 'Grades', learner: 'My grades', hint: 'Marks by exercise, every student’s answers, all marks', learnerHint: 'Your marks, grades and feedback, exercise by exercise', icon: 'chart', tone: 'bg-[#FFF7D6] text-[#8C6A00]' },
  reports: { label: 'Reports', hint: 'Each student’s progress and the attendance report', icon: 'columns', tone: 'bg-[#E5F3F1] text-[#1D5D52]' },
  attendance: { label: 'Attendance', hint: 'Mark each day’s attendance, with remarks', learnerHint: 'Your days present, absent and half days', icon: 'calendar', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
  feedback: { label: 'Feedback', hint: 'Feedback forms to students and their results', learnerHint: 'Tell your teachers how the course is going', icon: 'sparkle', tone: 'bg-[#FDEBF6] text-[#A33A84]' },
};

/**
 * A course is set up in order, and the hub says so: until a step is done the ones after it are shut.
 *  - **Learning tabs** and **Tree**: nothing waits — a course of theirs is ready as soon as it is made.
 *  - **Structure grid**: its details and its structure first; everything else opens once its outline has something in it.
 *  - **On the curriculum**: its details and its curriculum first; the structure opens once the syllabus is filled, and
 *    the rest once the outline has something in it.
 *
 * Staff only. A student is never shown a shut course — they only see a course once it is published.
 */
export function lockedFor(course: { layout?: CourseLayout; followsCurriculum?: boolean; syllabusDone?: boolean; outline?: number }, s: CourseSection, learner = false): string | null {
  if (learner || course.layout !== 'GRID') return null;
  if (s === 'details' || s === 'curriculum') return null;
  if (course.followsCurriculum && course.syllabusDone === false) return 'Fill in its curriculum first';
  if (s === 'structure') return null;
  if (!course.outline) return course.followsCurriculum ? 'Build its outline in Course structure first' : 'Add to its Course structure first';
  return null;
}

/** A section's page — under LMS → Courses, or (`base` "/lms/my") under My courses. */
export const sectionHref = (courseId: string, s: CourseSection, base = '/lms/courses') => `${base}/${courseId}/${s}`;

/** The sections someone sees in a course. */
export function sectionsFor(d: CourseDetail): CourseSection[] {
  const { can, course } = d;
  const student = d.role === 'STUDENT';
  return SECTIONS.filter((s) => {
    if (course.layout !== 'GRID' && NOT_IN_A_TREE.includes(s)) return false;
    // Only a course that follows the college's curriculum has one, and only its staff set it up.
    if (s === 'curriculum') return course.followsCurriculum && can.seeCurriculum;
    if (s === 'structure') return can.seeStructure || student;
    if (s === 'calendar') return can.seeStructure || course.calendar === 'PUBLISHED';
    // The lessons: a student's own course, and for staff whoever may read its resources or its exercises.
    if (s === 'resources') return can.seeResources || student;
    // Enrolment opens the roster (staff). Attendance is its own page, for a course that takes it (ticked when added).
    if (s === 'enrolment') return can.seePeople;
    if (s === 'attendance') return course.takesAttendance && (can.seeAttendance || student);
    if (s === 'grades') return can.seeSubmissions || student;
    if (s === 'reports') return can.seeReports;
    if (s === 'feedback') return can.seeFeedback || student;
    return true;
  });
}

/** A section's label and line for this person (a student's Enrollment is their attendance). */
export const sectionLabel = (s: CourseSection, learner: boolean, tree = false) => (tree && SECTION[s].treeLabel) || (learner && SECTION[s].learner) || SECTION[s].label;
export const sectionHint = (s: CourseSection, learner: boolean, tree = false) => (tree && SECTION[s].treeHint) || (learner && SECTION[s].learnerHint) || SECTION[s].hint;

type Counts = { outline?: number; resources?: number; activities?: number; students?: number; toMark?: number; tree?: boolean };
function badgeOf(s: CourseSection, c: Counts, learner: boolean) {
  const n = (v: number | undefined, one: string, many = `${one}s`) => (v == null ? null : `${v} ${v === 1 ? one : many}`);
  if (s === 'structure') return n(c.outline, 'outline item');
  if (s === 'resources') return c.resources == null ? null : c.tree ? `${c.resources} resources · ${c.activities ?? 0} activities` : `${c.resources} resources · ${c.activities ?? 0} exercises`;
  if (s === 'enrolment') return n(c.students, 'learner');
  if (s === 'grades') return c.toMark ? `${c.toMark} to mark` : null;
  return null;
}

function Card({ s, learner, counts, active, onClick, onOpen, locked }: { s: CourseSection; learner: boolean; counts: Counts; active?: boolean; onClick: () => void; onOpen: () => void; locked?: string | null }) {
  const badge = badgeOf(s, counts, learner);
  const hint = locked ?? sectionHint(s, learner, counts.tree);
  const body = (
    <>
      <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-12', SECTION[s].tone)}>
        <Icon name={SECTION[s].icon} size={22} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-[15px] font-semibold text-ink">{sectionLabel(s, learner, counts.tree)}</span>
        {locked ? (
          <span className="flex items-center gap-1 text-12 text-ink-4">
            <Icon name="lock" size={11} />
            {locked}
          </span>
        ) : badge ? (
          <span className="self-start rounded-full bg-[#FFF1E2] px-2 py-0.5 text-12 font-semibold text-[#B4610F]">{badge}</span>
        ) : (
          <span className="line-clamp-2 text-12 text-ink-3">{hint}</span>
        )}
      </span>
    </>
  );
  const cls = cx(
    'relative flex min-h-[104px] items-center gap-4 rounded-12 border px-5 py-4 text-left transition-shadow',
    locked ? 'cursor-not-allowed border-dashed border-card bg-subtle opacity-60' : active ? 'border-accent bg-accent-row shadow-[0_0_0_1px_var(--color-accent)]' : 'border-card bg-white hover:border-check hover:shadow-sm',
  );
  if (locked)
    return (
      <span aria-disabled="true" className={cls} title={locked}>
        {body}
      </span>
    );
  return (
    <button type="button" role="radio" aria-checked={!!active} onClick={onClick} onDoubleClick={onOpen} onKeyDown={(e: KeyboardEvent) => e.key === 'Enter' && onOpen?.()} className={cls} title={hint}>
      {body}
      {active && (
        <span className="absolute right-4 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-white" aria-hidden="true">
          <Icon name="check" size={14} strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

/**
 * Pick an action, then open it. `sections` is what the opener already knows this person may see (a course page has the
 * course's `can` in hand); opened from a list, which carries no permissions, it fetches the course and goes by that —
 * never by the whole list of sections, which would offer pages the person's role doesn't give them.
 */
export function CourseHubDialog({ course, sections, learner = false, current, base = '/lms/courses', onClose }: { course: { id: string; code: string; title: string; layout?: CourseLayout; followsCurriculum?: boolean; syllabusDone?: boolean } & Counts; sections?: CourseSection[]; learner?: boolean; current?: CourseSection; base?: string; onClose: () => void }) {
  const router = useRouter();
  const [pick, setPick] = useState<CourseSection | null>(current ?? null);
  // The same query the course's own pages use, so it is usually already in hand.
  const q = useQuery({ queryKey: ['lms', 'course', course.id], queryFn: () => api.get<CourseDetail>(`/lms/courses/${course.id}`), enabled: !sections });
  const allowed = sections ?? (q.data ? sectionsFor(q.data) : null);
  // Tree and Learning tabs courses: no I Do / We Do / You Do.
  const tree = course.layout !== 'GRID';
  // Only what this course actually has: no grid pages on a Tree or Tabs course, and no Curriculum unless it follows one.
  const shown = (allowed ?? []).filter((s) => (course.layout === 'GRID' || !NOT_IN_A_TREE.includes(s)) && (s !== 'curriculum' || !!course.followsCurriculum));
  const open = (s: CourseSection | null) => {
    if (!s) return;
    onClose();
    router.push(sectionHref(course.id, s, base));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={1000}
      title={course.title}
      description={`${course.code} · Choose an action, then open it.`}
      footer={
        <>
          <Link href={`${base}/${course.id}`} onClick={onClose} className="mr-auto text-13 font-medium text-ink-2 hover:underline">
            Course home
          </Link>
          <Button variant="primary" disabled={!pick} onClick={() => open(pick)}>
            {pick ? `Open ${sectionLabel(pick, learner, tree)}` : 'Open action'} <Icon name="chevRight" size={14} />
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Course actions" className="grid grid-cols-3 gap-4 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1">
        {allowed === null
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} w="100%" h={104} className="rounded-12!" />)
          : shown.map((s) => {
              const locked = lockedFor(course, s, learner);
              return <Card key={s} s={s} learner={learner} counts={{ ...course, tree }} locked={locked} active={pick === s} onClick={() => !locked && setPick(s)} onOpen={() => !locked && open(s)} />;
            })}
      </div>
      {allowed !== null && !shown.length && <p className="px-1 py-6 text-center text-13 text-ink-3">No page of this course is open to you — ask for it in Settings → Roles & access.</p>}
    </Dialog>
  );
}

// The course home's cards: a soft tile per section (Kalvi's module and status colours), and — where the icon set has no
// match for the approved design (people, plain bars, a pie, a speech bubble) — the stroke path itself.
const PEOPLE = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75';
const BARS = 'M6 20v-6M12 20V4M18 20V10';
const PIE = 'M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z';
const BUBBLE = 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z';
const HOME_LOOK: Record<CourseSection, { icon?: IconName; d?: string; tone: string }> = {
  details: { icon: 'edit', tone: 'bg-m-lms/10 text-m-lms' },
  curriculum: { icon: 'clipboard', tone: 'bg-m-hall/10 text-m-hall' },
  structure: { icon: 'tree', tone: 'bg-m-hostel/10 text-m-hostel' },
  calendar: { icon: 'calendar', tone: 'bg-m-events/10 text-m-events' },
  resources: { icon: 'book', tone: 'bg-m-placement/10 text-m-placement' },
  enrolment: { d: PEOPLE, tone: 'bg-ok/10 text-ok' },
  attendance: { d: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4', tone: 'bg-accent-row text-accent-ink' },
  grades: { d: BARS, tone: 'bg-ask-wash text-ask' },
  reports: { d: PIE, tone: 'bg-m-leave/10 text-m-leave' },
  feedback: { d: BUBBLE, tone: 'bg-warn-wash text-warn' },
};

/** A card's line: a live count where there is one (content, learners, work to grade), else what the section is for. */
function homeLine(s: CourseSection, c: Counts, learner: boolean) {
  const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
  switch (s) {
    case 'details':
      return learner ? 'About the course' : 'Description and settings';
    case 'curriculum':
      return 'Syllabus units, outcomes and books';
    case 'structure':
      return learner ? 'What the course covers' : c.outline != null ? n(c.outline, 'outline item') : 'Modules, topics and planned hours';
    case 'calendar':
      return 'Sessions and schedule';
    case 'resources':
      if (c.resources == null) return 'Modules and topics with their material';
      return c.tree ? `${n(c.resources, 'resource')} · ${n(c.activities ?? 0, 'activity', 'activities')}` : `${n(c.resources, 'resource')} · ${n(c.activities ?? 0, 'exercise')}`;
    case 'enrolment':
      return learner ? 'Your days present and absent' : c.students != null ? n(c.students, 'learner') : 'People and attendance';
    case 'grades':
      return learner ? 'Your marks and feedback' : c.toMark ? `${n(c.toMark, 'submission')} to grade` : 'Marks and submissions';
    case 'reports':
      return 'Student progress and attendance';
    case 'attendance':
      return learner ? 'Your days present and absent' : 'Mark today’s attendance';
    case 'feedback':
      return learner ? 'Tell your teachers how it’s going' : 'Forms and responses';
  }
}

/**
 * The course's home page: its sections as cards in three columns, each opening its page in one click — a small tinted
 * icon, the name, a live count or a short line, and a chevron. Which show is the course's `can` (sectionsFor).
 */
export function CourseHubCards({ detail, counts }: { detail: CourseDetail; counts: Counts }) {
  const learner = detail.role === 'STUDENT';
  const tree = detail.course.layout !== 'GRID';
  return (
    <nav aria-label="Course sections" className="grid grid-cols-3 gap-4 max-[1000px]:grid-cols-2 max-[640px]:grid-cols-1">
      {sectionsFor(detail).map((s) => {
        const look = HOME_LOOK[s];
        const locked = lockedFor({ ...detail.course, outline: detail.outline.length }, s, learner);
        if (locked)
          return (
            <span key={s} aria-disabled="true" title={locked} className="flex min-h-[84px] min-w-0 cursor-not-allowed items-center gap-4 rounded-14 border border-dashed border-card bg-subtle px-5 py-4 opacity-60">
              <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-10', look.tone)}>
                <Icon name={look.icon} d={look.d} size={20} strokeWidth={1.8} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-16 font-semibold leading-snug text-ink">{sectionLabel(s, learner, tree)}</span>
                <span className="flex items-center gap-1 text-135 leading-snug text-ink-4">
                  <Icon name="lock" size={12} />
                  {locked}
                </span>
              </span>
            </span>
          );
        return (
          <Link
            key={s}
            href={sectionHref(detail.course.id, s)}
            className="group flex min-h-[84px] min-w-0 items-center gap-4 rounded-14 border border-card bg-white px-5 py-4 transition-colors hover:border-control-hover hover:bg-subtle focus-visible:shadow-focus"
          >
            <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-10', look.tone)}>
              <Icon name={look.icon} d={look.d} size={20} strokeWidth={1.8} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-16 font-semibold leading-snug text-ink">{sectionLabel(s, learner, tree)}</span>
              <span className="text-135 leading-snug text-ink-3">{homeLine(s, { ...counts, tree }, learner)}</span>
            </span>
            <Icon name="chevRight" size={16} strokeWidth={2} className="shrink-0 text-ink-4 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-2" />
          </Link>
        );
      })}
    </nav>
  );
}
