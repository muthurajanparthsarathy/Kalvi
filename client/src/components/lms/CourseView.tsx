'use client';

/**
 * One course's home: its header (picture, code, status, who teaches it) and its actions as cards — Course details,
 * Course structure, Program calendar, Resources, We Do / You Do, Enrollment, Grades, Reports, Feedback — each opening its
 * own page (CourseSections.tsx). A suspended or completed student is told why they can't hand work in. What shows and
 * which buttons work come from the course's `can` (the person's LMS permissions in reach, and their course role — LMS →
 * Settings). Old ?tab= links go to the matching page.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, ButtonLink, ErrorState, KV, Menu, MenuItem, Notice, SkeletonLines, Status, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { assessmentsOf, COURSE_LAYOUT, tabsOf, COURSE_LEVEL, COURSE_STATUS, CAP, RES_KIND, ROLE, runsLabel, elementNames, TECH_GROUPS, techLabel, useActivities, useCourse, useResources, type CourseDetail, type ResKind } from '@/lib/lms';
import { CourseStatusPill, CourseThumb, LmsFrame, SectionHead } from './Bits';
import { CourseForm, type CourseSection } from './Courses';
import { CourseHubCards } from './CourseHub';

/** Where the old tabs went. */
const TAB_TO: Record<string, string> = {
  outline: 'structure',
  details: 'details',
  ido: 'resources?tab=iDo',
  wedo: 'resources?tab=weDo',
  youdo: 'resources?tab=youDo',
  calendar: 'calendar',
  attendance: 'attendance',
  people: 'enrolment',
  marks: 'grades',
  grades: 'grades',
  feedback: 'feedback',
};

/** A course that's gone (removed, or an old link): straight back to the course list, which shows every course. */
export function useBackIfGone(error: unknown, to = '/lms/courses') {
  const router = useRouter();
  const gone = error instanceof ApiError && error.status === 404;
  useEffect(() => {
    if (gone) router.replace(to);
  }, [gone, router, to]);
  return gone;
}

/** A removed course: its cached pages go (so nothing asks for it again), and the lists refresh. */
export function forgetCourse(qc: ReturnType<typeof useQueryClient>, id: string) {
  for (const k of ['course', 'resources', 'activities']) qc.removeQueries({ queryKey: ['lms', k, id] });
  void qc.invalidateQueries({ queryKey: ['lms'] });
}

export function CourseView({ id }: { id: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const q = useCourse(id);
  const res = useResources(id);
  const acts = useActivities(id);
  const tab = params.get('tab');
  useEffect(() => {
    if (tab && TAB_TO[tab]) router.replace(`/lms/courses/${id}/${TAB_TO[tab]}`);
  }, [tab, id, router]);
  const d = q.data;
  const gone = useBackIfGone(q.error);
  if (q.isError) {
    return (
      <LmsFrame crumbs={[{ label: 'Courses', href: '/lms/courses' }, 'Course']}>
        {gone ? <SkeletonLines rows={6} /> : <ErrorState title="Couldn’t open this course" message={(q.error as Error).message} onRetry={() => q.refetch()} />}
      </LmsFrame>
    );
  }
  if (!d || (tab && TAB_TO[tab])) {
    return (
      <LmsFrame crumbs={[{ label: 'Courses', href: '/lms/courses' }, '…']}>
        <SkeletonLines rows={10} />
      </LmsFrame>
    );
  }
  const { course, can } = d;
  const activities = acts.data?.items ?? [];
  const toMark = activities.reduce((n, a) => n + (a.toMark ?? 0), 0);
  return (
    <LmsFrame
      crumbs={[can.staff ? { label: 'Courses', href: '/lms/courses' } : { label: 'My courses', href: '/lms/my' }, course.title]}
      actions={
        <>
          <CourseActions d={d} />
          {/* ✕: back to the list the course was opened from. */}
          <ButtonLink href={can.staff ? '/lms/courses' : '/lms/my'} variant="ghost" size="icon" aria-label="Close" title={can.staff ? 'Close — back to Courses' : 'Close — back to My courses'} className="bg-danger-wash text-danger hover:bg-danger hover:text-white">
            <Icon name="x" size={16} />
          </ButtonLink>
        </>
      }
      wide
    >
      <div className="flex flex-col gap-6 pt-3 max-[640px]:gap-4 max-[640px]:pt-0">
        <CourseHeader d={d} />
        <CourseNotices d={d} />
        <CourseHubCards detail={d} counts={{ outline: d.outline.length, resources: res.data?.items.length ?? course.resources, activities: acts.data?.items.length ?? course.activities, students: course.students, toMark: can.seeSubmissions ? toMark : 0 }} />
      </div>
    </LmsFrame>
  );
}

type Fact = { label: string; value: ReactNode };
/**
 * The labelled facts under a course's title on its home — each only when the course has it: who it's for (degree,
 * department with its code, batch, semester, section — or college-wide), its subject when that's not its own name, who
 * teaches it and when it runs.
 */
function courseFacts(d: CourseDetail): Fact[] {
  const { course, can } = d;
  const degree = course.degree?.shortName ?? course.degreeName;
  const dep = course.department ? (course.department.code && course.department.code !== course.department.name ? `${course.department.name} (${course.department.code})` : course.department.name) : course.departmentName;
  const subject = course.subject ? `${course.subject.name} (${course.subject.code})` : course.subjectName && course.subjectName !== course.title ? course.subjectName : null;
  const dates = runsLabel(course.startsOn, course.endsOn);
  const facts: Array<Fact | null> = [
    !degree && !dep && !course.batch ? { label: 'Assigned to', value: 'College-wide' } : null,
    degree ? { label: 'Degree', value: degree } : null,
    dep ? { label: 'Department', value: dep } : null,
    course.batch ? { label: 'Batch', value: course.batch.label } : null,
    course.semester != null ? { label: 'Semester', value: String(course.semester) } : null,
    course.section ? { label: 'Section', value: course.section.name } : null,
    subject ? { label: 'Subject', value: subject } : null,
    course.teachers.length
      ? { label: course.teachers.length > 1 ? 'Teachers' : 'Teacher', value: course.teachers.join(', ') }
      : can.staff
        ? { label: 'Teacher', value: <span className="font-normal text-ink-3">Not assigned yet</span> }
        : null,
    dates ? { label: 'Course dates', value: dates } : null,
  ];
  return facts.filter((f): f is Fact => !!f);
}

/** The course's logo in a white rounded square — its picture whole, not cropped — or, with none, its initials tile. */
function CourseLogo({ course }: { course: CourseDetail['course'] }) {
  return (
    <span className="flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-14 border border-card bg-white max-[640px]:h-14 max-[640px]:w-14">
      {course.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={course.image} alt="" className="h-full w-full object-contain p-2 max-[640px]:p-1.5" />
      ) : (
        <CourseThumb course={course} className="h-full w-full" large />
      )}
    </span>
  );
}

/**
 * The course's summary on its home: the logo beside the title, the code, level and (staff) status under it, then — under
 * a thin line — its facts, each label above its value, wrapping together on a narrow screen.
 */
export function CourseHeader({ d, compact }: { d: CourseDetail; compact?: boolean }) {
  const { course, can } = d;
  if (compact)
    return (
      <header className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <CourseThumb course={course} className="h-8 w-12 rounded-6 max-[640px]:hidden" />
        <h1 className="text-[17px] font-semibold leading-snug tracking-[-.012em] text-ink">{course.title}</h1>
        <span className="num text-12 font-medium text-ink-3">{course.code}</span>
        {can.staff && <CourseStatusPill status={course.status} />}
        {course.level && <span className="rounded-full bg-shell px-2 text-115 font-medium text-ink-2">{COURSE_LEVEL[course.level]}</span>}
      </header>
    );
  const facts = courseFacts(d);
  return (
    <section aria-label="Course summary" className="flex flex-col gap-6 rounded-16 border border-card bg-white px-8 py-7 max-[640px]:gap-5 max-[640px]:px-5 max-[640px]:py-5">
      <header className="flex min-w-0 items-center gap-5 max-[640px]:gap-4">
        <CourseLogo course={course} />
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="break-words text-28 font-semibold leading-tight tracking-[-.02em] text-ink max-[640px]:text-22">{course.title}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="num text-14 font-medium text-ink-3">{course.code}</span>
            {course.level && <span className="rounded-full bg-shell px-2.5 py-0.5 text-13 font-medium text-ink-2">{COURSE_LEVEL[course.level]}</span>}
            {can.staff && (
              <Status tone={COURSE_STATUS[course.status].tone} className="text-14">
                {COURSE_STATUS[course.status].label}
              </Status>
            )}
          </div>
        </div>
      </header>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-8 gap-y-5 border-t border-line pt-6 max-[640px]:grid-cols-2 max-[640px]:gap-x-5 max-[640px]:pt-5">
          {facts.map((f) => (
            // A long value (a department's full name, several teachers) takes the card's whole width on a phone.
            <div key={f.label} className={cx('flex min-w-0 flex-col gap-1', typeof f.value === 'string' && f.value.length > 22 && 'max-[640px]:col-span-2')}>
              <dt className="text-13 text-ink-3">{f.label}</dt>
              <dd className="break-words text-16 font-medium text-ink">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Draft / archived / the student's own standing. */
export function CourseNotices({ d }: { d: CourseDetail }) {
  const { course, can } = d;
  return (
    <>
      {can.staff && course.status === 'DRAFT' && (
        <Notice tone="info" action={can.editDetails ? <PublishButton id={course.id} /> : undefined}>
          A draft — its students don’t see it yet. Build the outline and content, enrol people, then publish it.
        </Notice>
      )}
      {d.status === 'SUSPENDED' && <Notice tone="warn">You’re suspended from this course — you can read it, but not hand work in. Ask your teacher.</Notice>}
      {d.status === 'COMPLETED' && <Notice tone="info">You’ve completed this course — it stays here to read; nothing more to hand in.</Notice>}
      {course.status === 'ARCHIVED' && <Notice tone="info">Archived — read-only. {can.editDetails ? 'Edit its details to bring it back.' : ''}</Notice>}
    </>
  );
}

export function PublishButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/lms/courses/${id}/status`, { status: 'PUBLISHED' }),
    onSuccess: () => (toast({ message: 'Published — its students see it now' }), qc.invalidateQueries({ queryKey: ['lms'] })),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Button size="sm" variant="primary" loading={m.isPending} onClick={() => m.mutate()}>
      Publish
    </Button>
  );
}

export function CourseActions({ d }: { d: CourseDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const { course, can } = d;
  const status = useMutation({
    mutationFn: (s: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') => api.post(`/lms/courses/${course.id}/status`, { status: s }),
    onSuccess: (_r, s) => (toast({ message: s === 'PUBLISHED' ? 'Published' : s === 'ARCHIVED' ? 'Archived' : 'Back to draft' }), qc.invalidateQueries({ queryKey: ['lms'] })),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const del = useMutation({
    mutationFn: () => api.del(`/lms/courses/${course.id}`),
    onSuccess: () => {
      toast({ message: `${course.code} removed` });
      // Back to every course first, then forget this one (so its page doesn't ask for it again).
      router.replace('/lms/courses');
      forgetCourse(qc, course.id);
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  if (!can.editDetails && !can.deleteCourse) return null;
  return (
    <>
      {can.editDetails && (
        <Button size="sm" icon="edit" onClick={() => setEditing(true)}>
          Edit
        </Button>
      )}
      <Menu
        align="right"
        trigger={({ toggle }) => (
          <Button size="icon" aria-label="More" onClick={toggle}>
            <Icon name="dots" size={14} />
          </Button>
        )}
      >
        {(close) => (
          <>
            {can.editDetails && course.status !== 'PUBLISHED' && (
              <MenuItem icon="check" onClick={() => (close(), status.mutate('PUBLISHED'))}>
                Publish
              </MenuItem>
            )}
            {can.editDetails && course.status === 'PUBLISHED' && (
              <MenuItem icon="eye" onClick={() => (close(), status.mutate('DRAFT'))}>
                Unpublish (back to draft)
              </MenuItem>
            )}
            {can.editDetails && course.status !== 'ARCHIVED' && (
              <MenuItem icon="lock" onClick={() => (close(), status.mutate('ARCHIVED'))}>
                Archive
              </MenuItem>
            )}
            {can.deleteCourse && (
              <MenuItem
                icon="trash"
                danger
                onClick={async () => {
                  close();
                  if (await confirm({ title: `Remove ${course.code} · ${course.title}?`, body: 'Its outline, resources (files too), activities, students’ work and marks, and enrolments all go. Archive it instead to keep them.', action: 'Remove course' })) del.mutate();
                }}
              >
                Remove course
              </MenuItem>
            )}
          </>
        )}
      </Menu>
      {editing && <CourseForm course={course} minLevels={Math.max(0, ...d.outline.map((n) => n.level))} onClose={() => setEditing(false)} />}
    </>
  );
}

/** One part of Course details, as the course form has it (numbered), with Edit opening the form at that part. */
function ViewSection({ n, title, hint, onEdit, children }: { n: number; title: string; hint?: string; onEdit?: () => void; children: ReactNode }) {
  return (
    <section className="rounded-12 border border-card bg-white">
      <header className="flex items-center gap-3 border-b border-line-soft px-4 py-3">
        <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-shell text-12 font-semibold text-ink-2">{n}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-14 font-semibold text-ink">{title}</span>
          {hint && <span className="truncate text-12 text-ink-3">{hint}</span>}
        </span>
        {onEdit && (
          <Button size="sm" variant="ghost" icon="edit" onClick={onEdit} aria-label={`Edit ${title}`}>
            Edit
          </Button>
        )}
      </header>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-3.5">{children}</div>
    </section>
  );
}

/** A field as the form shows it — its label over its value, in a quiet box. */
function ViewField({ label, children, empty }: { label: string; children?: ReactNode; empty?: string }) {
  const none = children === null || children === undefined || children === '' || children === false;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">{label}</span>
      <div className={cx('flex min-h-9 items-center rounded-8 border border-line-soft bg-subtle px-3 py-1.5 text-13', none ? 'text-ink-4' : 'text-ink')}>{none ? (empty ?? '—') : children}</div>
    </div>
  );
}

/** Course details: the course form's six parts — General, Assign to, Course hierarchy, Pedagogy, Resource
 * types, Test configuration — read-only, each with Edit (the form, opened at that part), and what this person can do. */
export function Details({ d }: { d: CourseDetail }) {
  const { course } = d;
  const [editing, setEditing] = useState<CourseSection | null>(null);
  const edit = d.can.editDetails ? (part: CourseSection) => () => setEditing(part) : () => undefined;
  const canEdit = d.can.editDetails;
  const types = course.resourceTypes;
  // The same order and numbers as the form: General, Course hierarchy, Pedagogy or Assessments where the layout has
  // one, Assign to, Resource types (not a Learning tabs course) and Test configuration.
  const grid = course.layout === 'GRID';
  const nWho = course.layout === 'TREE' ? 3 : 4;
  const nResources = nWho + 1;
  const nTests = nResources + (course.layout === 'TABS' ? 0 : 1);
  return (
    <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-6 max-[1000px]:grid-cols-1">
      <div className="flex flex-col gap-3">
        <ViewSection n={1} title="General" onEdit={canEdit ? edit('general') : undefined}>
          <ViewField label="Subject" empty="None — a course of its own">
            {course.subjectName || (course.subject ? `${course.subject.code} — ${course.subject.name}` : null)}
          </ViewField>
          <div className="grid grid-cols-[1fr_210px] gap-3 max-[640px]:grid-cols-1">
            <ViewField label="Course name">{course.title}</ViewField>
            <ViewField label="Course code">
              <span className="num">{course.code}</span>
            </ViewField>
          </div>
          <div className="grid grid-cols-[220px_1fr] items-start gap-3 max-[640px]:grid-cols-1">
            <ViewField label="Course level">{course.level ? COURSE_LEVEL[course.level] : null}</ViewField>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium text-[#2B2D31]">Course image</span>
              <div className="flex items-center gap-3">
                <CourseThumb course={course} className="h-16 w-24 rounded-8" large />
                <span className="truncate text-12 text-ink-3">{course.imageName ?? 'None uploaded — made from the course name'}</span>
              </div>
            </div>
          </div>
          <ViewField label="About the course" empty="No description">
            {course.description ? <span className="whitespace-pre-wrap py-0.5 leading-relaxed">{course.description}</span> : null}
          </ViewField>
        </ViewSection>


        <ViewSection n={2} title="Course hierarchy" hint="How the course runs, how many hierarchy levels its outline has, and what each is called" onEdit={canEdit ? edit('hierarchy') : undefined}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-accent-row px-2.5 py-1 text-12 font-medium text-accent-ink">{COURSE_LAYOUT[course.layout].label}</span>
            <span className="rounded-full bg-shell px-2.5 py-1 text-12 font-medium text-ink-2">{fmt.plural(course.levelNames.length, 'hierarchy level')}</span>
            {course.levelNames.map((nm, i) => (
              <span key={i} className="flex items-center gap-2">
                {i > 0 && <Icon name="chevRight" size={13} className="text-ink-4" />}
                <span className="inline-flex items-center gap-1.5 rounded-8 border border-line-soft bg-subtle px-2.5 py-1.5 text-13 text-ink">
                  <span className="num text-11 text-ink-4">Hierarchy level {i + 1}</span>
                  {nm}
                </span>
              </span>
            ))}
          </div>
          {course.layout === 'TABS' && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-12 text-ink-3">
                Tabs · {tabsOf(course).length}
              </span>
              {tabsOf(course).map((t) => (
                <span key={t} className="rounded-full bg-shell px-2.5 py-1 text-12 font-medium text-ink-2">
                  {t}
                  {types.mcq?.tabs.includes(t) && <span className="font-normal text-accent-ink"> · MCQs</span>}
                </span>
              ))}
            </div>
          )}
        </ViewSection>

        {course.layout === 'TABS' && (
          <ViewSection n={3} title="Assessments" hint="Where Add assessment shows in the course outline" onEdit={canEdit ? edit('assessments') : undefined}>
            {(() => {
              const a = assessmentsOf(course.resourceTypes, course.levelNames.length);
              const where = [
                ...a.levels.filter((l) => l <= course.levelNames.length).map((l) => `Inside each ${course.levelNames[l - 1] || `level ${l}`}`),
                ...(a.common ? ['Common assessments', ...(a.list ? ['Assessment list'] : []), ...(a.certification ? [a.certificate ? 'Certification with certificate' : 'Certification'] : [])] : []),
              ];
              return where.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {where.map((w) => (
                    <span key={w} className="rounded-full bg-shell px-2.5 py-1 text-12 font-medium text-ink-2">
                      {w}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-13 text-ink-3">None</span>
              );
            })()}
          </ViewSection>
        )}

        {course.layout === 'GRID' && (
        <ViewSection n={3} title="Pedagogy" hint="The teaching elements its structure grid plans hours for" onEdit={canEdit ? edit('pedagogy') : undefined}>
          <div className="flex flex-col gap-2 rounded-10 border border-line-soft p-3">
            <span className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-shell px-2 text-115 font-medium text-ink-2">Elements</span>
              <span className="num text-12 text-ink-3">{elementNames(course.pedagogy).length} picked</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {elementNames(course.pedagogy).length ? (
                elementNames(course.pedagogy).map((el) => (
                  <span key={el} className="inline-flex h-7 items-center gap-1 rounded-full border border-ink bg-ink px-2.5 text-12 font-medium text-white">
                    <Icon name="check" size={11} strokeWidth={3} />
                    {el}
                  </span>
                ))
              ) : (
                <span className="text-12 text-ink-4">None</span>
              )}
            </div>
          </div>
        </ViewSection>

        )}

        <ViewSection n={nWho} title="Assign to" onEdit={canEdit ? edit('who') : undefined}>
          <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            <ViewField label="Degree" empty="Any degree">
              {course.degree?.shortName ?? course.degreeName}
            </ViewField>
            <ViewField label="Department" empty="College-wide">
              {course.department ? `${course.department.code} — ${course.department.name}` : course.departmentName}
            </ViewField>
            <ViewField label="Batch" empty="Any batch">
              {course.batch?.label}
            </ViewField>
            <ViewField label="Semester">{course.semester ? `Semester ${course.semester}` : null}</ViewField>
            <ViewField label="Section" empty="All sections">
              {course.section ? `Section ${course.section.name}` : null}
            </ViewField>
            <ViewField label="Start date">{course.startsOn ? fmt.date(course.startsOn) : null}</ViewField>
            {grid ? (
              <ViewField label="End date" empty="From the Program calendar" />
            ) : (
              <ViewField label="End date">{course.endsOn ? fmt.date(course.endsOn) : null}</ViewField>
            )}
          </div>
        </ViewSection>

        {course.layout !== 'TABS' && (
        <ViewSection n={nResources} title="Resource types" hint="The kinds of file its resources may be, and the largest each may be" onEdit={canEdit ? edit('resources') : undefined}>
          <div className="overflow-x-auto rounded-10 border border-line-soft">
            <table className="w-full min-w-[480px] text-13">
              <thead>
                <tr className="bg-subtle text-left text-12 text-ink-3">
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Files</th>
                  <th className="px-3 py-2 font-medium">Allowed</th>
                  <th className="px-3 py-2 font-medium">Largest file</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(RES_KIND) as ResKind[]).map((k) => (
                  <tr key={k} className="border-t border-line-soft">
                    <td className="px-3 py-2 font-medium text-ink">{RES_KIND[k].label}</td>
                    <td className="px-3 py-2 text-12 text-ink-3">{RES_KIND[k].exts}</td>
                    <td className="px-3 py-2">{types[k].on ? <span className="inline-flex items-center gap-1 text-ok"><Icon name="check" size={13} /> Yes</span> : <span className="text-ink-4">No</span>}</td>
                    <td className="num px-3 py-2 text-ink-2">{types[k].on ? `${types[k].maxMB} MB` : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t border-line-soft">
                  <td className="px-3 py-2 font-medium text-ink">Links</td>
                  <td className="px-3 py-2 text-12 text-ink-3">Video and web links</td>
                  <td className="px-3 py-2">{types.url.on ? <span className="inline-flex items-center gap-1 text-ok"><Icon name="check" size={13} /> Yes</span> : <span className="text-ink-4">No</span>}</td>
                  <td />
                </tr>
                <tr className="border-t border-line-soft">
                  <td className="px-3 py-2 font-medium text-ink">MCQs</td>
                  <td className="px-3 py-2 text-12 text-ink-3">Questions on its files</td>
                  <td className="px-3 py-2">{types.mcq?.all ? <span className="inline-flex items-center gap-1 text-ok"><Icon name="check" size={13} /> Yes</span> : <span className="text-ink-4">No</span>}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </ViewSection>
        )}

        <ViewSection n={nTests} title="Test configuration" hint={course.languages.length ? 'What this course is tested in' : 'Nothing ticked — any language'} onEdit={canEdit ? edit('tests') : undefined}>
          <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
            {TECH_GROUPS.map((g) => {
              const picked = g.items.filter((i) => course.languages.includes(i.value));
              return (
                <div key={g.key} className="flex flex-col gap-2.5 rounded-10 border border-line-soft p-3">
                  <span className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-8" style={{ background: g.tone.bg, color: g.tone.fg }}>
                      <Icon d={g.d} size={15} />
                    </span>
                    <span className="text-13 font-semibold text-ink">{g.label}</span>
                    <span className="num rounded-full bg-shell px-1.5 text-[11px] text-ink-3">
                      {picked.length}/{g.items.length}
                    </span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {picked.length ? (
                      picked.map((i) => (
                        <span key={i.value} className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-12 font-medium" style={{ background: g.tone.bg, borderColor: g.tone.ring, color: g.tone.fg }}>
                          <Icon name="check" size={11} strokeWidth={3} />
                          {techLabel(i.value)}
                          {i.hint && <span className="font-normal opacity-60">{i.hint}</span>}
                        </span>
                      ))
                    ) : (
                      <span className="text-12 text-ink-4">None ticked</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </ViewSection>
      </div>

      <div className="flex flex-col gap-3">
        <section className="flex flex-col gap-3 rounded-12 border border-card bg-white p-4">
          <SectionHead title="Status" />
          <dl className="flex flex-col gap-2">
            <KV k="Status">
              <CourseStatusPill status={course.status} />
            </KV>
            <KV k="Runs">{runsLabel(course.startsOn, course.endsOn) ?? '—'}</KV>
            <KV k="Made">{fmt.date(course.createdAt)}</KV>
          </dl>
        </section>
        <section className="flex flex-col gap-3">
          <SectionHead title="What you can do here" hint={d.role ? `As this course’s ${ROLE[d.role].label.toLowerCase()}${d.role !== 'STUDENT' ? ' (LMS → Settings), and your LMS role' : ''}` : 'From your LMS role'} />
          <ul className="flex flex-col gap-1.5 rounded-10 border border-card bg-white p-4 text-13">
            {(
              [
                ['Edit details & outline', d.can.outline],
                ['Add / change resources', d.can.addResources || d.can.editResources],
                ['Add / change assignments and assessments', d.can.addActivities || d.can.editActivities],
                ['Mark work', d.can.grade],
                ['Enrol people', d.can.enrol],
                ['Hand in work', d.can.submit],
              ] as const
            ).map(([label, on]) => (
              <li key={label} className={cx('flex items-center gap-2', on ? 'text-ink' : 'text-ink-4')}>
                <Icon name={on ? 'check' : 'x'} size={13} className={on ? 'text-ok' : ''} /> {label}
              </li>
            ))}
          </ul>
          {d.role && d.role !== 'STUDENT' && d.caps.length > 0 && <p className="text-12 text-ink-3">Your course role allows: {d.caps.map((c) => CAP[c].label).join(' · ')}.</p>}
        </section>
      </div>
      {editing && <CourseForm course={course} focus={editing} minLevels={Math.max(0, ...d.outline.map((n) => n.level))} onClose={() => setEditing(null)} />}
    </div>
  );
}
