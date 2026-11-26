'use client';

/**
 * One of a course's sections as its own page — /lms/courses/:id/<section>: Course details, Course structure (the
 * merged-cell grid, or the tree with the learning path), Program calendar, Resources (the outline in a sidebar and the
 * picked item's tabs — LearningTree), Enrollment
 * (people and their status, daily attendance — a student's own attendance), Grades (by exercise, all marks — a student's
 * own grades), Reports (each student's progress, the attendance report) and Feedback. The page names the course (back to
 * its home) and switches to another section through the actions modal. Sub-views keep to the address (?phase=, ?view=).
 */
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button, EmptyState, ErrorState, Segmented, SkeletonLines } from '@/components/ui';
import { useBackTo } from '@/lib/back';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useActivities, useCourse, useResources, type ActivityItem, type CourseDetail, type Resource } from '@/lib/lms';
import { AttendanceTab } from './Attendance';
import { CourseStatusPill, LayoutContext, LmsFrame } from './Bits';
import { CourseBar, LearnerLinks, LMS_GREEN } from './CourseNav';
import { CalendarTab } from './Calendar';
import { CourseHubDialog, SECTION, sectionHint, sectionLabel, sectionsFor, type CourseSection } from './CourseHub';
import { CourseActions, CourseNotices, Details, useBackIfGone } from './CourseView';
import { CoursePeople } from './Enrolment';
import { FeedbackTab } from './Feedback';
import { GradesTab } from './Grades';
import { LearningTree } from './LearningTree';
import { OutlineEditor } from './Outline';
import { CourseCurriculum } from './CourseCurriculum';
import { ResourceViewer } from './Resources';

/** A student's way round a course, in place of staff's All actions: its Resources and their own pages. */
const LEARNER_LINKS: CourseSection[] = ['resources', 'grades', 'attendance', 'feedback'];
/**
 * Whether a student sees those four links (Course content, My grades, Attendance, Feedback) in the bar across the top.
 * Hidden for now — not removed: the pages are still there at their addresses, and `true` brings the links back.
 */
const SHOW_LEARNER_LINKS = false;

/** `base` "/lms/my": opened from My courses — the address, the crumbs and All actions stay under My courses. */
export function CourseSectionPage({ id, section, base = '/lms/courses' }: { id: string; section: CourseSection; base?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fromMine = base === '/lms/my';
  const q = useCourse(id);
  const res = useResources(id);
  const acts = useActivities(id);
  const [viewing, setViewing] = useState<Resource | null>(null);
  // The file opened with + Add MCQ in its viewer (staff in Edit mode — LearningTree says so).
  const [viewMcq, setViewMcq] = useState(false);
  const open = (r: Resource, mcqEdit = false) => (setViewing(r), setViewMcq(mcqEdit));
  const [hub, setHub] = useState(false);
  const d = q.data;
  const gone = useBackIfGone(q.error, fromMine ? '/lms/my' : '/lms/courses');
  // Back to wherever the course was opened from; opened straight from a link, to the course (or My courses).
  // Above the early returns below — every hook has to run on every render.
  const back = useBackTo(fromMine ? '/lms/my' : `${base}/${id}`);
  if (q.isError) {
    return (
      <LmsFrame crumbs={[{ label: 'Courses', href: '/lms/courses' }, 'Course']}>
        {gone ? <SkeletonLines rows={6} /> : <ErrorState title="Couldn’t open this course" message={(q.error as Error).message} onRetry={() => q.refetch()} />}
      </LmsFrame>
    );
  }
  if (!d) {
    return (
      <LmsFrame crumbs={[{ label: 'Courses', href: '/lms/courses' }, '…']} wide>
        <SkeletonLines rows={10} />
      </LmsFrame>
    );
  }
  const { course, can } = d;
  const learner = d.role === 'STUDENT';
  // Tree and Learning tabs courses: no I Do / We Do / You Do in the pages' names.
  const tree = course.layout !== 'GRID';
  const label = sectionLabel(section, learner, tree);
  const sections = sectionsFor(d);
  const resources = res.data?.items ?? [];
  const activities = acts.data?.items ?? [];
  const toMark = activities.reduce((n, a) => n + (a.toMark ?? 0), 0);
  /** A sub-view in the address, so it survives a reload or a shared link. */
  const sub = (key: string, fallback: string) => params.get(key) ?? fallback;
  const setSub = (key: string, v: string) => router.replace(`${pathname}?${key}=${v}`, { scroll: false });
  // Resources is a workspace: the whole width, no section heading.
  const bare = section === 'resources';
  // Pages that are a workspace rather than a column of text run the width of the window: the Resources page, and the
  // Course structure grid, which has a column per teaching element and reads badly squeezed into the usual measure.
  const full = bare || section === 'structure';
  const hubDialog = hub && (
    <CourseHubDialog
      course={{ id, code: course.code, title: course.title, layout: course.layout, followsCurriculum: course.followsCurriculum, syllabusDone: course.syllabusDone, outline: d.outline.length, resources: resources.length, activities: activities.length, students: course.students, toMark: can.seeSubmissions ? toMark : 0 }}
      sections={sections}
      learner={learner}
      current={section}
      base={base}
      onClose={() => setHub(false)}
    />
  );
  // A student's four course pages, in the bar across the top (the lesson page's too) — while they're shown at all.
  const learnerLinks = SHOW_LEARNER_LINKS ? <LearnerLinks courseId={id} sections={LEARNER_LINKS.filter((s) => sections.includes(s))} current={section} base={base} tree={tree} /> : null;
  /**
   * The course content a tabbed Resources page reads. A structure-grid course reads like a Learning tabs one, its
   * teaching elements as the tabs — but its modules and topics are built in Course structure, so this page adds
   * content only: `outline` off takes the sidebar's add, edit, move and drag away.
   */
  const content = course.layout === 'GRID' ? { ...d, can: { ...d.can, outline: false } } : d;
  // Lessons: the course outline beside the lesson (Back to courses at its top), under one row of the lesson's crumbs,
  // All actions and Edit mode — no LMS bar or course header above it.
  if (bare && course.layout !== 'TREE') {
    return (
      <LayoutContext.Provider value={course.layout}>
        {/* Its work didn't load: said so, rather than its Assignment and Assessment tabs quietly missing. */}
        {acts.isError && (
          <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-10 bg-ink px-4 py-2.5 text-13 text-white shadow-pop">
            Assignments and assessments didn’t load.
            <Button size="sm" onClick={() => void acts.refetch()}>
              Try again
            </Button>
          </div>
        )}
        <LearningTree
          detail={content}
          resources={resources}
          activities={activities}
          onOpen={open}
          tabs
          frame={{
            // Straight to My courses (staff: the course list) — not "back", which may be another lesson.
            backHref: fromMine ? '/lms/my' : '/lms/courses',
            // The course's name in the crumbs: staff to its home (the cards); from My courses, its overview here.
            homeHref: fromMine ? undefined : `${base}/${id}`,
            actions: (
              <>
                {can.staff && course.status !== 'PUBLISHED' && <CourseStatusPill status={course.status} />}
                {learner ? (
                  learnerLinks
                ) : (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setHub(true)}
                    className="inline-flex h-[30px] shrink-0 items-center gap-2 rounded-[6px] border border-[#5B5F66] bg-white pl-3 pr-2 text-[13.5px] font-semibold text-ink transition-colors hover:bg-[#F5F6F2] focus-visible:shadow-focus max-[700px]:pl-2"
                  >
                    <span className="max-[700px]:sr-only">All actions</span>
                    <Icon name="chevDown" size={15} className="text-ink-2" />
                  </button>
                )}
              </>
            ),
          }}
        />
        {viewing && <ResourceViewer r={viewing} detail={d} onClose={() => setViewing(null)} mcqEdit={viewMcq} />}
        {hubDialog}
      </LayoutContext.Provider>
    );
  }
  // The course by name (no header under the crumbs). From My courses it opens the course content on its Whole course;
  // from Courses, the course's home.
  const crumbs = [can.staff && !fromMine ? { label: 'Courses', href: '/lms/courses' } : { label: 'My courses', href: '/lms/my' }, { label: course.title, href: fromMine ? `${base}/${id}?node=course` : `${base}/${id}` }, label];
  const body = (
    <>
      {!bare &&
        (learner && section === 'grades' ? (
          // A student's My grades: the page's icon on a pale sage tile, beside its name.
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-[#E6F0E2]" style={{ color: LMS_GREEN }}>
              <Icon name={SECTION[section].icon} size={22} strokeWidth={1.7} />
            </span>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">{label}</h1>
          </div>
        ) : (
          <div className="flex items-center gap-3 border-b border-line pb-3">
            <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-10', SECTION[section].tone)}>
              <Icon name={SECTION[section].icon} size={18} />
            </span>
            <div className="flex min-w-0 flex-col">
              <h2 className="text-16 font-semibold text-ink">{label}</h2>
              <p className="text-12 text-ink-3">{sectionHint(section, learner, tree)}</p>
            </div>
          </div>
        ))}
      {!sections.includes(section) ? (
        <EmptyState compact title={`${label} isn’t open to you here`}>
          {learner ? 'Pick another page at the top.' : 'Open another of the course’s actions.'}
        </EmptyState>
      ) : (
        <Section d={d} section={section} resources={resources} expected={res.data?.expected ?? 0} activities={activities} students={acts.data?.students ?? course.students} onOpen={open} sub={sub} setSub={setSub} />
      )}
      {viewing && <ResourceViewer r={viewing} detail={d} onClose={() => setViewing(null)} mcqEdit={viewMcq} />}
      {hubDialog}
    </>
  );
  // A student: one bar across the top — Back, the crumbs, their four course pages — over the page.
  if (learner)
    return (
      <LayoutContext.Provider value={course.layout}>
        <CourseBar onBack={back} crumbs={[{ label: 'LMS', href: '/lms' }, ...crumbs]} right={learnerLinks} />
        <div className={cx('mx-auto flex w-full flex-col', full ? 'max-w-none gap-3 px-5 pb-6 pt-3 max-[900px]:px-3' : 'max-w-[1280px] gap-5 px-6 pb-16 pt-6 max-[900px]:px-4')}>{body}</div>
      </LayoutContext.Provider>
    );
  return (
    <LayoutContext.Provider value={course.layout}>
      <LmsFrame
        crumbs={crumbs}
        actions={
          <>
            {/* Staff still see when students can't: a draft or archived course. */}
            {can.staff && course.status !== 'PUBLISHED' && <CourseStatusPill status={course.status} />}
            {section === 'details' && <CourseActions d={d} />}
            <Button size="sm" icon="nav" onClick={() => setHub(true)}>
              All actions
            </Button>
          </>
        }
        wide
        full={full}
      >
        {body}
      </LmsFrame>
    </LayoutContext.Provider>
  );
}

function Section({
  d,
  section,
  resources,
  expected,
  activities,
  students,
  onOpen,
  sub,
  setSub,
}: {
  d: CourseDetail;
  section: CourseSection;
  resources: Resource[];
  expected: number;
  activities: ActivityItem[];
  students: number;
  onOpen: (r: Resource, mcqEdit?: boolean) => void;
  sub: (key: string, fallback: string) => string;
  setSub: (key: string, v: string) => void;
}) {
  const { can } = d;
  switch (section) {
    case 'details':
      return (
        <>
          <CourseNotices d={d} />
          <Details d={d} />
        </>
      );
    case 'curriculum':
      return <CourseCurriculum detail={d} />;
    case 'structure':
      return <OutlineEditor detail={d} resources={resources} activities={activities} onOpenResource={onOpen} initialView={can.outline ? 'grid' : 'tree'} />;
    case 'calendar':
      return <CalendarTab detail={d} />;
    case 'resources':
      // Only a Tree course reaches this: the others take the page above, which has no LMS bar or course header.
      return <LearningTree detail={d} resources={resources} activities={activities} onOpen={onOpen} />;
    case 'enrolment':
      // The roster. Attendance has its own page now (a course that takes it), so it isn't a half of this one.
      if (!can.seePeople) return d.course.takesAttendance ? <AttendanceTab detail={d} /> : <EmptyState compact title="Not open to you">Ask for Enrolment · View in Settings → Roles & access.</EmptyState>;
      return <CoursePeople courseId={d.course.id} courseTitle={`${d.course.code} · ${d.course.title}`} />;
    case 'attendance':
      // LMS 10-5-2026's Mark attendance: the day sheet for staff, a student's own days for them.
      if (!d.course.takesAttendance) return <EmptyState compact title="This course doesn’t take attendance">Turn on Attendance in its details to mark it here.</EmptyState>;
      return <AttendanceTab detail={d} views={['day']} />;
    case 'grades':
      return <GradesTab detail={d} views={['exercise', 'grid']} />;
    case 'reports': {
      // LMS 10-5-2026's Course Report: by student and by exercise; the college's post-assessment analysis, department-wise;
      // and, for a course that takes attendance, the Attendance report.
      const asked = sub('view', 'students');
      const withAttendance = d.course.takesAttendance && can.seeAttendance;
      const view = !can.seeSubmissions || (withAttendance && asked === 'attendance') ? 'attendance' : asked === 'exercises' ? 'exercises' : asked === 'branches' ? 'branches' : 'students';
      return (
        <div className="flex flex-col gap-4">
          {can.seeSubmissions && (
            <Segmented<'students' | 'exercises' | 'branches' | 'attendance'>
              label="Report"
              value={view}
              onChange={(v) => setSub('view', v)}
              options={[
                { value: 'students', label: 'By student' },
                { value: 'exercises', label: 'By exercise' },
                { value: 'branches', label: 'By department' },
                ...(withAttendance ? [{ value: 'attendance' as const, label: 'Attendance report' }] : []),
              ]}
            />
          )}
          {view === 'attendance' ? <AttendanceTab detail={d} views={['report']} /> : <GradesTab key={view} detail={d} views={[view === 'students' ? 'student' : view === 'branches' ? 'branch' : 'exercise']} report />}
        </div>
      );
    }
    case 'feedback':
      return <FeedbackTab detail={d} />;
  }
}
