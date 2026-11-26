'use client';

/**
 * LMS → Courses: every course the person's Courses → View reaches (and the ones they're staff on) in one table — S.No,
 * the course (name and code), its degree, department and batch (with semester and section when set), and Action: ⋮
 * (Edit — its form, Manage, Publish / Deactivate / Activate, Delete). Filters: a search, batch, degree and department (each
 * narrows the choices of the ones after it), and status — Published / Draft / Archived, with a count each; archived
 * courses are listed like the rest (their row says Archived) so Activate is there to bring one back. Add course (for
 * whoever has Courses → Create; ?new=1 opens it too). The course form (new / edit): Assign to — the degree, department
 * and batch it's for (a new course needs them; semester and section optional); the subject is typed (a Structure subject
 * picked links it and fills its department and semester); the code is made from the course name — unique in the
 * college — unless typed. Test configuration: Core programming, Frontend, Backend, Database.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Checkbox, CountUp, Dialog, EmptyState, ErrorState, Field, FormStamp, Input, Popover, MultiSelect, SearchInput, Segmented, Select, SkeletonLines, Textarea, Toggle, useConfirm, useToast } from '@/components/ui';
import { useClickOutside } from '@/components/ui/overlay';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import {
  COURSE_LEVEL,
  COURSE_STATUS,
  COURSE_LAYOUT, LEARNING_TABS,
  TAB_ALLOW,
  tabsOf,
  tabTakes,
  WORK_TABS,
  type TabAllow,
  DEFAULT_RESOURCE_TYPES,
  type CourseLayout,
  MAX_RESOURCE_MB, MAX_VIDEO_MB, REFERENCE, RES_KIND,
  TECH_GROUPS,
  useCourse,
  useLmsMe,
  useLmsOptions,
  type CourseCard,
  type CourseDetail,
  type CourseLevel,
  type CourseStatus,
  elementNames,
  type Pedagogy,
  type ResKind,
  type ResourceTypes,
  assessmentsOf,
  type AssessmentPlaces,
} from '@/lib/lms';
import { useMe } from '@/lib/session';
import { formatOf, isOwnTab } from '@/lib/tabFormats';
import { CourseStatusPill, CourseThumb, InfoTip, LmsFrame, TickRow } from './Bits';
import { CertificateDialog, sampleCertificate } from './Certification';
import { sectionsInSemester } from '@/lib/structure';
import { CourseRowMenu, type CourseAct, type CoursePreset } from './CourseTree';
import { forgetCourse } from './CourseView';
import { FormSection } from './ExerciseForm';

/** A course's degree / department as a filter key: its Academic Structure id, else its dynamic-field name; '' = none. */
const batchKey = (c: CourseCard) => c.batch?.id ?? '';
const degreeKey = (c: CourseCard) => (c.degree ? c.degree.id : c.degreeName ? `name:${c.degreeName}` : '');
const deptKey = (c: CourseCard) => (c.department ? c.department.id : c.departmentName ? `name:${c.departmentName}` : '');
const NONE = '__none';

export function Courses() {
  const me = useLmsMe();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState('');
  // Ticked in each filter (none = all); applied on the filter's Done.
  const [batch, setBatch] = useState<string[]>([]);
  const [degree, setDegree] = useState<string[]>([]);
  const [dept, setDept] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<CourseStatus[]>([]);
  // A tile clicked: the list shows only its courses (No teacher, Needs attention); click it again for all of them.
  const [only, setOnly] = useState<'noTeacher' | 'attention' | null>(null);
  /** The course form, open for a new course (?new=1 opens it too). */
  const [creating, setCreating] = useState<CoursePreset | null>(params.get('new') === '1' ? {} : null);
  // A row's Edit (its form), and its ⋮ — Manage, Publish / Deactivate / Activate, Delete (asks first).
  const [editingId, setEditingId] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: (c: CourseCard) => api.del(`/lms/courses/${c.id}`),
    // Removed: every course shows again (the search is cleared), and its cached pages go.
    onSuccess: (_r, c) => (toast({ message: `Removed ${c.code} · ${c.title}` }), setQ(''), forgetCourse(qc, c.id)),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  // Publish / Deactivate (archive) / Activate (publish again) — publishing tells its people (server).
  const setStatus = useMutation({
    mutationFn: (v: { c: CourseCard; status: CourseStatus }) => api.post(`/lms/courses/${v.c.id}/status`, { status: v.status }),
    onSuccess: (_r, v) => {
      toast({ message: v.status === 'ARCHIVED' ? `${v.c.code} deactivated — it’s under Archived now` : v.c.status === 'ARCHIVED' ? `${v.c.code} active again — published` : `${v.c.code} published — its students see it now` });
      void qc.invalidateQueries({ queryKey: ['lms'] });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  // Duplicate: its window (what's copied, and that the copy isn't assigned yet).
  const [duplicating, setDuplicating] = useState<CourseCard | null>(null);
  const onMenu = async (c: CourseCard, act: CourseAct) => {
    // Manage: straight to the course's own page (its sections), not a window over the list.
    if (act === 'manage') return router.push(`/lms/courses/${c.id}`);
    if (act === 'duplicate') return setDuplicating(c);
    if (act === 'publish' || act === 'activate') return setStatus.mutate({ c, status: 'PUBLISHED' });
    if (act === 'deactivate') return setStatus.mutate({ c, status: 'ARCHIVED' });
    if (act === 'edit') return setEditingId(c.id);
    if (await confirm({ title: `Remove ${c.code} · ${c.title}?`, body: 'Its outline, resources (files too), activities, students’ work and marks, and enrolments all go. Archive it instead to keep them.', action: 'Remove course' })) remove.mutate(c);
  };
  const list = useQuery({
    queryKey: ['lms', 'courses', 'ALL'],
    queryFn: () => api.get<{ items: CourseCard[] }>('/lms/courses', { status: 'ALL' }),
  });
  const all = useMemo(() => list.data?.items ?? [], [list.data]);
  // The filters' choices come from the courses themselves — only degrees / departments that have a course.
  const batchOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of all) if (c.batch && !seen.has(c.batch.id)) seen.set(c.batch.id, c.batch.label);
    return [...seen].sort((a, b) => b[1].localeCompare(a[1], undefined, { numeric: true })).map(([value, label]) => ({ value, label }));
  }, [all]);
  const inBatch = useMemo(() => (batch.length ? all.filter((c) => batch.includes(batchKey(c))) : all), [all, batch]);
  const degreeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of inBatch) {
      const k = degreeKey(c);
      if (k && !seen.has(k)) seen.set(k, c.degree?.shortName ?? c.degreeName ?? '');
    }
    return [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));
  }, [inBatch]);
  const inDegree = useMemo(() => (degree.length ? inBatch.filter((c) => degree.includes(degreeKey(c))) : inBatch), [inBatch, degree]);
  const deptOptions = useMemo(() => {
    const seen = new Map<string, { label: string; hint?: string }>();
    let none = false;
    for (const c of inDegree) {
      const k = deptKey(c);
      if (!k) none = true;
      else if (!seen.has(k)) seen.set(k, c.department ? { label: c.department.name, hint: c.department.code !== c.department.name ? c.department.code : undefined } : { label: c.departmentName ?? '' });
    }
    return [...[...seen].sort((a, b) => a[1].label.localeCompare(b[1].label)).map(([value, o]) => ({ value, ...o })), ...(none ? [{ value: NONE, label: 'College-wide' }] : [])];
  }, [inDegree]);
  // Ticks the new batch / degree doesn't have drop off.
  useEffect(() => {
    const keep = degree.filter((v) => degreeOptions.some((o) => o.value === v));
    if (keep.length !== degree.length) setDegree(keep);
  }, [degree, degreeOptions]);
  useEffect(() => {
    const keep = dept.filter((v) => deptOptions.some((o) => o.value === v));
    if (keep.length !== dept.length) setDept(keep);
  }, [dept, deptOptions]);
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    const words = (c: CourseCard) => [c.title, c.code, c.degree?.shortName, c.degreeName, c.department?.code, c.department?.name, c.departmentName, c.batch?.label, unassigned(c) ? 'not assigned' : null, ...c.teachers].filter(Boolean).join(' ').toLowerCase();
    return inDegree.filter((c) => (!dept.length || dept.includes(deptKey(c) || NONE)) && (!t || words(c).includes(t)));
  }, [inDegree, q, dept]);
  // Published / Draft / Archived, each with how many of the courses the other filters leave are in it; a ticked one stays listed even at 0.
  const statusOptions = useMemo(() => {
    const n = new Map<CourseStatus, number>();
    for (const c of found) n.set(c.status, (n.get(c.status) ?? 0) + 1);
    return (Object.keys(COURSE_STATUS) as CourseStatus[]).filter((v) => n.get(v) || statuses.includes(v)).map((value) => ({ value, label: COURSE_STATUS[value].label, count: n.get(value) ?? 0 }));
  }, [found, statuses]);
  const items = useMemo(() => (statuses.length ? found.filter((c) => statuses.includes(c.status)) : found), [found, statuses]);
  const filtered = !!(q.trim() || batch.length || degree.length || dept.length || statuses.length);
  // The tiles above the list, for the courses the search and filters show: their students (each person once), the
  // ones with no teacher, and the ones that need attention — no students, or nothing in them (no resource, no exercise).
  const stats = useMemo(
    () => ({
      students: new Set(items.flatMap((c) => c.studentIds ?? [])).size,
      noTeacher: items.filter((c) => !c.teachers.length).length,
      attention: items.filter(needsAttention).length,
    }),
    [items],
  );
  const shown = useMemo(() => (only === 'noTeacher' ? items.filter((c) => !c.teachers.length) : only === 'attention' ? items.filter(needsAttention) : items), [items, only]);
  const pick = (k: 'noTeacher' | 'attention') => setOnly((cur) => (cur === k ? null : k));
  const clearFilters = () => (setQ(''), setBatch([]), setDegree([]), setDept([]), setStatuses([]), setOnly(null));
  const canCreate = !!me.data?.createCourses;
  const addCourse = (
    <Button variant="primary" icon="plus" onClick={() => setCreating({})}>
      Add course
    </Button>
  );
  return (
    <LmsFrame crumbs={['Courses']} title="Courses" intro="Every course, one list — each assigned to a degree, department and batch. Add a course; change it later from Action." wide>
      {list.data && (
        <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
          <StatTile label="Courses" value={<CountUp value={items.length} />} tip={only ? 'Click to show every course again.' : 'Every course in the list.'} on={!only} onClick={() => setOnly(null)} />
          <StatTile label="Students" value={<CountUp value={stats.students} delay={80} />} tip="Each student counted once, even when they’re in several of these courses." />
          <StatTile
            label="No teacher"
            value={<CountUp value={stats.noTeacher} delay={160} />}
            tip={only === 'noTeacher' ? 'Click again to show every course.' : 'Courses with no teacher enrolled yet. Click to list them.'}
            on={only === 'noTeacher'}
            onClick={stats.noTeacher || only === 'noTeacher' ? () => pick('noTeacher') : undefined}
          />
          <StatTile
            label="Needs attention"
            value={<CountUp value={stats.attention} delay={240} />}
            tip={only === 'attention' ? 'Click again to show every course.' : 'Courses with no students yet, or nothing in them yet (no resources or exercises). Click to list them.'}
            on={only === 'attention'}
            onClick={stats.attention || only === 'attention' ? () => pick('attention') : undefined}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2.5 rounded-10 border border-card bg-white p-3 min-[1100px]:flex-nowrap">
        {/* One line on a wide screen: the search and the four filters share the width, Add course keeps its own. */}
        <SearchInput value={q} onChange={setQ} label="Search courses" placeholder="Search by course, code, batch or teacher" className="h-9 w-full min-[1100px]:w-auto min-[1100px]:min-w-[180px] min-[1100px]:flex-[1.6_1_0%]" />
        <div className="max-[1100px]:flex-1 max-[520px]:w-full max-[520px]:flex-none min-[1100px]:min-w-0 min-[1100px]:flex-[1_1_0%]">
          <MultiSelect label="Batch" allLabel="All batches" size="lg" panelWidth={240} commitOnDone options={batchOptions} value={batch} onChange={setBatch} empty="No batches yet" />
        </div>
        <div className="max-[1100px]:flex-1 max-[520px]:w-full max-[520px]:flex-none min-[1100px]:min-w-0 min-[1100px]:flex-[1_1_0%]">
          <MultiSelect label="Degree" allLabel="All degrees" size="lg" panelWidth={240} commitOnDone options={degreeOptions} value={degree} onChange={setDegree} empty="No degrees yet" />
        </div>
        <div className="max-[1100px]:flex-1 max-[520px]:w-full max-[520px]:flex-none min-[1100px]:min-w-0 min-[1100px]:flex-[1.25_1_0%]">
          <MultiSelect label="Department" allLabel="All departments" size="lg" panelWidth={280} commitOnDone options={deptOptions} value={dept} onChange={setDept} empty="No departments yet" />
        </div>
        <div className="max-[1100px]:flex-1 max-[520px]:w-full max-[520px]:flex-none min-[1100px]:min-w-0 min-[1100px]:flex-[1_1_0%]">
          <MultiSelect label="Status" allLabel="All statuses" size="lg" panelWidth={220} commitOnDone searchable={false} options={statusOptions} value={statuses} onChange={(v) => setStatuses(v as CourseStatus[])} empty="No courses yet" />
        </div>
        {canCreate && <span className="ml-auto shrink-0 max-[1100px]:ml-0">{addCourse}</span>}
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <SkeletonLines rows={8} />
      ) : !items.length ? (
        <EmptyState
          title={list.data.items.length ? 'No course matches' : 'No courses yet'}
          actions={list.data.items.length ? <Button icon="x" onClick={clearFilters}>Clear filters</Button> : canCreate ? addCourse : undefined}
        >
          {list.data.items.length ? 'Try another search, batch, degree, department or status.' : 'Add a course and assign it to a degree, department and batch — then build its outline and enrol its students.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-10 border border-card bg-white">
          <table className="w-full min-w-[1080px] text-13">
            <thead>
              <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                <th scope="col" className="w-[64px] px-4 py-2.5 font-medium">
                  S.No
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Course
                </th>
                <th scope="col" className="w-[90px] px-3 py-2.5 font-medium">
                  Degree
                </th>
                <th scope="col" className="w-[18%] px-3 py-2.5 font-medium">
                  Department
                </th>
                <th scope="col" className="w-[130px] px-3 py-2.5 font-medium">
                  Batch
                </th>
                <th scope="col" className="w-[160px] px-3 py-2.5 font-medium">
                  Teacher
                </th>
                <th scope="col" className="w-[90px] px-3 py-2.5 text-right font-medium">
                  Students
                </th>
                <th scope="col" className="w-[110px] px-3 py-2.5 font-medium">
                  Status
                </th>
                <th scope="col" className="w-[90px] px-4 py-2.5 text-right font-medium">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c, i) => {
                const dept = c.department ? { name: c.department.name, code: c.department.code } : c.departmentName ? { name: c.departmentName, code: '' } : null;
                const when = [c.semester ? `Sem ${c.semester}` : null, c.section ? `Section ${c.section.name}` : null].filter(Boolean).join(' · ');
                // Not assigned yet (a duplicate, say): no degree, department or batch — whoever manages it assigns them.
                const open = unassigned(c);
                return (
                  <tr key={c.id} className={cx('border-b border-line-soft align-top last:border-0 hover:bg-subtle', open && 'bg-warn-wash/45')}>
                    <td className="num px-4 py-3 text-ink-3">{i + 1}</td>
                    {/* The course: its name (opens it) and code. */}
                    <td className="px-3 py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <Link href={`/lms/courses/${c.id}`} className="font-medium text-ink hover:underline hover:underline-offset-2">
                          {c.title}
                        </Link>
                        {open && <span className="rounded-full bg-warn-wash px-2 py-px text-11 font-medium text-warn-text ring-1 ring-inset ring-[#f0d9ad]">Not assigned</span>}
                        <SetupFlag issues={setupIssues(c)} />
                        {/* Listed by Needs attention: why. */}
                        {only === 'attention' && c.students === 0 && <span className="rounded-full bg-warn-wash px-2 py-px text-11 font-medium text-warn-text ring-1 ring-inset ring-[#f0d9ad]">No students</span>}
                        {only === 'attention' && c.resources + c.activities === 0 && <span className="rounded-full bg-warn-wash px-2 py-px text-11 font-medium text-warn-text ring-1 ring-inset ring-[#f0d9ad]">No content</span>}
                      </span>
                      <span className="num block text-12 text-ink-3">{c.code}</span>
                    </td>
                    <td className="px-3 py-3 text-ink-2">{c.degree?.shortName ?? c.degreeName ?? <span className="text-ink-4">—</span>}</td>
                    <td className="px-3 py-3 text-ink-2">
                      {dept ? (
                        sameAsDegree(c, dept.name) && dept.code ? (
                          // Named like its degree (MCA / MCA): the degree column already says it — just the code.
                          <span className="num block" title={dept.name}>
                            {dept.code}
                          </span>
                        ) : (
                          <>
                            <span className="block">{dept.name}</span>
                            {dept.code && dept.code !== dept.name && <span className="num block text-12 text-ink-3">{dept.code}</span>}
                          </>
                        )
                      ) : (
                        <span className="text-ink-4">{open ? '—' : 'College-wide'}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-ink-2">
                      {c.batch ? <span className="num block">{c.batch.label}</span> : <span className="text-ink-4">—</span>}
                      {when && <span className="block text-12 text-ink-3">{when}</span>}
                    </td>
                    <td className="px-3 py-3 text-ink-2">
                      {c.teachers.length ? (
                        <span className="line-clamp-2" title={c.teachers.join(', ')}>
                          {c.teachers.join(', ')}
                        </span>
                      ) : (
                        <span className="text-12 font-medium text-warn-text">No teacher</span>
                      )}
                    </td>
                    <td className={cx('num px-3 py-3 text-right', c.students ? 'font-medium text-ink' : 'text-ink-4')}>{c.students.toLocaleString('en-IN')}</td>
                    <td className="px-3 py-3">
                      <CourseStatusPill status={c.status} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <CourseRowMenu c={c} canDuplicate={canCreate} onAct={(act) => void onMenu(c, act)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editingId && <EditCourse id={editingId} onClose={() => setEditingId(null)} />}
      {duplicating && <DuplicateCourse c={duplicating} onClose={() => setDuplicating(null)} onDone={clearFilters} />}
      {creating && (
        // Made: it shows in the list (Edit is in its row) — the page stays here.
        <CourseForm
          preset={creating}
          onClose={() => {
            setCreating(null);
            if (params.get('new')) router.replace('/lms/courses', { scroll: false });
          }}
        />
      )}
    </LmsFrame>
  );
}

/** A course placed nowhere yet: no degree, department or batch (a duplicate starts so). */
/**
 * A tile over the course list: its label and number, a tooltip saying what it counts (on hover or keyboard focus), and —
 * given `onClick` — a pointer and a click that lists just those courses (`on` while it does).
 */
function StatTile({ label, value, tip, on, onClick }: { label: string; value: ReactNode; tip: string; on?: boolean; onClick?: () => void }) {
  // Selected: Kalvi's dark tile (ink, white text), as its primary buttons.
  const body = (
    <>
      <span className={cx('lbl', on && 'text-white/70!')}>{label}</span>
      <span className={cx('num text-22 font-semibold leading-7', on ? 'text-white' : 'text-ink')}>{value}</span>
    </>
  );
  return (
    <div className="group relative">
      {onClick ? (
        <button type="button" aria-pressed={!!on} onClick={onClick} className={cx('flex w-full cursor-pointer flex-col gap-1 rounded-10 border px-4 py-3 text-left transition-colors', on ? 'border-ink bg-ink shadow-[0_6px_18px_rgba(23,24,27,.18)]' : 'border-card bg-white hover:border-check hover:bg-subtle')}>
          {body}
        </button>
      ) : (
        <div tabIndex={0} className="flex flex-col gap-1 rounded-10 border border-card bg-white px-4 py-3 outline-none">
          {body}
        </div>
      )}
      <span role="tooltip" className="pointer-events-none absolute left-3 right-3 top-full z-20 mt-1.5 rounded-8 bg-ink px-2.5 py-1.5 text-12 leading-snug text-white opacity-0 shadow-[0_8px_24px_rgba(23,24,27,.22)] transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
        {tip}
      </span>
    </div>
  );
}

/**
 * What looks wrong in a course's setup: a semester past the first in a batch that hasn't started yet. Students from
 * other batches are fine — a course can be open to any batch (2026-11-23). Nothing: it looks right.
 */
function setupIssues(c: CourseCard): string[] {
  const out: string[] = [];
  if (c.batch?.status === 'UPCOMING' && (c.semester ?? 0) > 1) out.push(`Semester ${c.semester}, but batch ${c.batch.label} hasn’t started yet.`);
  return out;
}

/** An amber flag beside a course's name when its setup looks wrong; hovering it (or tabbing to it) says what. */
function SetupFlag({ issues }: { issues: string[] }) {
  if (!issues.length) return null;
  return (
    <span className="group/flag relative inline-flex">
      <span tabIndex={0} aria-label={`Check setup: ${issues.join(' ')}`} className="inline-flex cursor-help items-center gap-1 rounded-full bg-warn-wash px-2 py-px text-11 font-medium text-warn-text outline-none ring-1 ring-inset ring-[#f0d9ad]">
        <Icon name="warn" size={11} />
        Check setup
      </span>
      <span role="tooltip" className="pointer-events-none absolute left-0 top-full z-20 mt-1.5 w-[280px] rounded-8 bg-ink px-2.5 py-1.5 text-12 font-normal leading-snug text-white opacity-0 shadow-[0_8px_24px_rgba(23,24,27,.22)] transition-opacity duration-150 group-hover/flag:opacity-100 group-focus-within/flag:opacity-100">
        {issues.map((x) => (
          <span key={x} className="block">
            {x}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Its department is named like its degree (an MCA department of the MCA degree). */
const sameAsDegree = (c: CourseCard, deptName: string) => {
  const degree = (c.degree?.shortName ?? c.degreeName ?? '').replace(/[.\s]/g, '').toLowerCase();
  return !!degree && deptName.replace(/[.\s]/g, '').toLowerCase() === degree;
};

/** A course to look at: nobody learning in it yet, or nothing in it yet (no resource and no exercise). */
const needsAttention = (c: CourseCard) => c.students === 0 || c.resources + c.activities === 0;

const unassigned = (c: CourseCard) => !c.degree && !c.degreeName && !c.department && !c.departmentName && !c.batch;

/**
 * Duplicate: the same course for another degree, department or batch — its outline, pages, files, exercises and
 * questions, the files shared rather than uploaded again (server lms/duplicate.ts). It starts with no students and not
 * assigned; made, it's at the top of the list (filters cleared), marked Not assigned.
 */
function DuplicateCourse({ c, onClose, onDone }: { c: CourseCard; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const run = useMutation({
    mutationFn: () => api.post<{ id: string; code: string; title: string }>(`/lms/courses/${c.id}/duplicate`),
    onSuccess: (r) => {
      toast({ message: `Made ${r.code} · ${r.title} — not assigned yet` });
      void qc.invalidateQueries({ queryKey: ['lms'] });
      onDone();
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={480}
      title={`Duplicate ${c.title}`}
      footer={
        <>
          <Button onClick={onClose} disabled={run.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon="copy" loading={run.isPending} onClick={() => run.mutate()}>
            Duplicate
          </Button>
        </>
      }
    >
      <p className="text-13 leading-relaxed text-ink-2">A copy with its outline, pages, files, exercises and questions — the files are shared, not uploaded again. It starts with no students, and no degree, department or batch: assign them from Edit.</p>
    </Dialog>
  );
}

/** Edit from a course's row: loads the course, then its form. */
function EditCourse({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useCourse(id);
  if (!q.data)
    return (
      <Dialog open onClose={onClose} width={520} title="Edit course">
        {q.isError ? <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <SkeletonLines rows={6} />}
      </Dialog>
    );
  return <CourseForm course={q.data.course} minLevels={Math.max(0, ...q.data.outline.map((n) => n.level))} onClose={onClose} />;
}

/** What each hierarchy level might be called, for each count — shown as a hint only: the names are the person's to type. */
const LEVEL_EXAMPLES: Record<number, string[]> = {
  1: ['Ex: Module or Unit'],
  2: ['Ex: Module or Unit', 'Ex: Topic or Submodule'],
  3: ['Ex: Module or Unit', 'Ex: Topic or Submodule', 'Ex: Subtopic'],
  4: ['Ex: Module or Unit', 'Ex: Submodule', 'Ex: Topic', 'Ex: Subtopic'],
};
const COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

/** The course form's sections (they fold), and which one a server error belongs in. */
export type CourseSection = 'general' | 'who' | 'hierarchy' | 'assessments' | 'pedagogy' | 'resources' | 'tests';
/** In the order they show: what the course is, then how it runs, then who it's for, then its files and tests. */
const COURSE_SECTIONS: CourseSection[] = ['general', 'hierarchy', 'assessments', 'pedagogy', 'who', 'resources', 'tests'];
function courseSectionOf(key: string): CourseSection {
  if (['degreeId', 'departmentId', 'batchId', 'sectionId', 'semester', 'startsOn', 'endsOn'].includes(key)) return 'who';
  if (key.startsWith('levelNames') || key.startsWith('tabs')) return 'hierarchy';
  if (key.startsWith('pedagogy')) return 'pedagogy';
  if (key.startsWith('resourceTypes.assessments')) return 'assessments';
  if (key.startsWith('resourceTypes')) return 'resources';
  if (key.startsWith('languages')) return 'tests';
  return 'general';
}

/** One stage's elements for a course: the catalogue's to tick, and its own to add. */
/**
 * The elements picked, written back as a pedagogy. New ones go under `iDo` (where everything new lives); one the course
 * already planned under We Do or You Do stays there, so its hours and merged grid cells still line up.
 */
const keepStages = (prev: Pedagogy, names: string[]): Pedagogy => ({
  iDo: names.filter((n) => !prev.weDo.includes(n) && !prev.youDo.includes(n)),
  weDo: names.filter((n) => prev.weDo.includes(n)),
  youDo: names.filter((n) => !prev.weDo.includes(n) && prev.youDo.includes(n)),
});

function ElementPicker({ catalogue, value, onChange }: { catalogue: string[]; value: string[]; onChange: (update: (cur: string[]) => string[]) => void }) {
  const [draft, setDraft] = useState('');
  const all = [...catalogue, ...value.filter((x) => !catalogue.includes(x))];
  const add = () => {
    const name = draft.trim();
    if (!name || value.some((x) => x.toLowerCase() === name.toLowerCase()) || value.length >= 20) return;
    onChange((cur) => [...cur, name]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-2 rounded-10 border border-line-soft p-3">
      <span className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-shell px-2 text-115 font-medium text-ink-2">Elements</span>
        <span className="num text-12 text-ink-3">{value.length} picked</span>
      </span>
      <div className="flex flex-wrap gap-1.5">
        {all.map((name) => {
          const on = value.includes(name);
          return (
            <button key={name} type="button" aria-pressed={on} onClick={() => onChange((cur) => (cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]))} className={cx('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-12 font-medium', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}>
              {on && <Icon name="check" size={11} strokeWidth={3} />}
              {name}
            </button>
          );
        })}
        {!all.length && <span className="text-12 text-ink-4">None in the catalogue — add one below.</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <Input aria-label="Add an element" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder="Add your own…" className="h-8" />
        <Button size="sm" icon="plus" onClick={add} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}

/** The course's picture: PNG, JPG or WebP up to 3 MB. */
function CoursePicture({ url, name, title, code, error, onPick, onRemove }: { url: string | null; name: string | null; title: string; code: string; error?: string; onPick: (f: File) => void; onRemove: () => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">
        Course image <span className="font-normal text-ink-3">· optional</span>
      </span>
      <div className="flex items-center gap-3">
        <CourseThumb course={{ image: url, title: title.trim() || 'New course', code: code.trim() || null }} className="h-16 w-24 rounded-8" large />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-7 border border-control px-2.5 text-13 hover:border-control-hover">
              <Icon name="upload" size={13} /> {url ? 'Change' : 'Upload a picture'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && onPick(e.target.files[0])} />
            </label>
            {url && (
              <Button size="sm" variant="ghost" onClick={onRemove}>
                Remove
              </Button>
            )}
          </div>
          <span className="truncate text-12 text-ink-3">{name ?? 'PNG, JPG or WebP · up to 3 MB · without one, the course name makes it'}</span>
          {error && <span className="text-12 text-danger">{error}</span>}
        </div>
      </div>
    </div>
  );
}

type Form = {
  code: string;
  title: string;
  description: string;
  subjectId: string;
  subjectName: string;
  degreeId: string;
  departmentId: string;
  /** Dynamic fields' degree / department (Academic Structure doesn't have it) — by name. */
  degreeName: string;
  departmentName: string;
  batchId: string;
  semester: string;
  /** One section of the batch; empty: all of them. */
  sectionId: string;
  /** "2026-07-01" or empty. */
  startsOn: string;
  endsOn: string;
  levelNames: string[];
  followsCurriculum: boolean;
  status: CourseStatus;
  level: CourseLevel | '';
  layout: CourseLayout;
  tabs: string[];
  pedagogy: Pedagogy;
  resourceTypes: ResourceTypes;
  languages: string[];
  teachIt: boolean;
  takesAttendance: boolean;
};

/** The kinds of file, as the tabs editor names them. */
const FILE_WORD: Partial<Record<ResKind, string>> = { document: 'Word & text', ppt: 'PPT', zip: 'ZIP' };

/** What each kind of thing a tab can take is called in the tabs editor, grouped as it lists them. */
const TAKES_WORK: Array<{ key: TabAllow; label: string; hint: string }> = [
  { key: 'assignment', label: 'Assignments', hint: 'Work students hand in' },
  { key: 'assessment', label: 'Assessments', hint: 'Tests with marks and a time limit' },
];

/**
 * A Learning tabs course's tabs: the list on the left — the usual ones it keeps and any of its own, in order (drag, or
 * ↑ ↓), × to take one off, Add tab to put a usual one back or name a new one — and on the right, for the tab picked,
 * what it takes: its lesson sections, assignments, assessments, files (the kinds on in Resource types), links and pages.
 * Course content offers only those under that tab's Add activity.
 */
/**
 * A Learning tabs course's assessments on its outline: inside the items of each hierarchy level ticked (their ⋯ → Add
 * assessment, listed inside them), and common ones — the course's own, at the foot of its outline: Assessment list (its
 * Assessments, as many as it likes) and Certification (its one certification test), with Generate certificate — a
 * certificate for the students who pass it (Preview sample certificate shows one).
 */
function AssessmentPlacesEditor({ levelNames, value, onChange, course }: { levelNames: string[]; value: Required<AssessmentPlaces>; onChange: (v: Required<AssessmentPlaces>) => void; course: { title: string; code: string } }) {
  const { data: me } = useMe();
  const [sample, setSample] = useState(false);
  const card = (key: string, on: boolean, label: string, flip: () => void) => (
    <button key={key} type="button" role="checkbox" aria-checked={on} onClick={flip} className={cx('flex min-w-0 items-center gap-2 rounded-8 border px-2.5 py-2 text-left text-13 transition-colors', on ? 'border-[#A9CDA3] bg-[#F1F7EE] text-ink' : 'border-card bg-white text-ink-3 hover:bg-subtle')}>
      <span aria-hidden="true" className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-[#1F6B2E] bg-[#1F6B2E] text-white' : 'border-control bg-white')}>
        {on && <Icon name="check" size={11} strokeWidth={3} />}
      </span>
      <span className={cx('truncate', on && 'font-medium')}>{label}</span>
    </button>
  );
  const flipLevel = (l: number) => onChange({ ...value, levels: value.levels.includes(l) ? value.levels.filter((x) => x !== l) : [...value.levels, l].sort((a, b) => a - b) });
  const group = (title: string, items: ReactNode[]) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">{title}</span>
      <div className="grid grid-cols-3 gap-2 max-[760px]:grid-cols-2 max-[460px]:grid-cols-1">{items}</div>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-12 text-ink-3">Where Add assessment shows in the course outline.</p>
      {group(
        'Inside each',
        levelNames.map((n, i) => card(`level-${i + 1}`, value.levels.includes(i + 1), n.trim() || `Hierarchy level ${i + 1}`, () => flipLevel(i + 1))),
      )}
      {group('Course-wide', [card('common', value.common, 'Common assessments', () => onChange({ ...value, common: !value.common }))])}
      {/* With common ones on: which of them the outline has at its foot, and the certificate. */}
      {value.common && (
        <div className="flex flex-col gap-3 border-l-2 border-[#D7E6D2] pl-3">
          {group('Includes', [
            card('list', value.list, 'Assessment list', () => onChange({ ...value, list: !value.list })),
            card('certification', value.certification, 'Certification', () => onChange({ ...value, certification: !value.certification })),
          ])}
          {value.certification && (
            <div className="flex flex-col gap-1.5">
              {group('Certificate', [card('certificate', value.certificate, 'Generate certificate', () => onChange({ ...value, certificate: !value.certificate }))])}
              {value.certificate && (
                <button type="button" onClick={() => setSample(true)} className="inline-flex items-center gap-1.5 self-start rounded-6 text-12 font-medium text-accent hover:underline focus-visible:shadow-focus">
                  <Icon name="eye" size={13} /> Preview sample certificate
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {sample && <CertificateDialog data={sampleCertificate(course, me?.college?.name ?? null)} onClose={() => setSample(false)} />}
    </div>
  );
}

function TabsEditor({ tabs, types, onTabs, onTypes }: { tabs: string[]; types: ResourceTypes; onTabs: (v: string[]) => void; onTypes: (v: ResourceTypes) => void }) {
  const [picked, setPicked] = useState(tabs[0] ?? '');
  const cur = tabs.includes(picked) ? picked : (tabs[0] ?? '');
  const [own, setOwn] = useState('');
  const [ownError, setOwnError] = useState('');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const missing = LEARNING_TABS.filter((t) => !tabs.includes(t));
  const takes = cur ? tabTakes(types, cur, tabs) : [];
  const setTakes = (tab: string, list: TabAllow[]) => onTypes({ ...types, tabs: { ...(types.tabs ?? {}), [tab]: TAB_ALLOW.filter((k) => list.includes(k)) } });
  const flip = (k: TabAllow) => setTakes(cur, takes.includes(k) ? takes.filter((x) => x !== k) : [...takes, k]);
  const add = (t: string) => {
    onTabs([...tabs, t]);
    setPicked(t);
  };
  const addOwn = () => {
    const name = own.trim().replace(/\s+/g, ' ');
    const taken = (x: string) => x.toLowerCase() === name.toLowerCase();
    const why = !name ? 'Name the tab' : name.length > 30 ? 'Up to 30 letters' : name.toLowerCase() === 'overview' ? 'Overview is the whole course’s — pick another name' : [...tabs, ...LEARNING_TABS].some(taken) ? (tabs.some(taken) ? 'It’s in the list already' : 'That’s one of the usual tabs — add it from the list above') : tabs.length >= 20 ? 'Up to 20 tabs' : '';
    if (why) return setOwnError(why);
    setOwn('');
    setOwnError('');
    add(name);
  };
  const remove = (t: string) => {
    const i = tabs.indexOf(t);
    const next = tabs.filter((x) => x !== t);
    onTabs(next);
    const rest = { ...(types.tabs ?? {}) };
    delete rest[t];
    onTypes({ ...types, tabs: rest, ...(types.mcq ? { mcq: { ...types.mcq, tabs: types.mcq.tabs.filter((x) => x !== t) } } : {}) });
    if (cur === t) setPicked(next[Math.max(0, i - 1)] ?? '');
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= tabs.length || from === to) return;
    const next = [...tabs];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x!);
    onTabs(next);
  };
  const fmt0 = cur ? formatOf(cur) : null;
  // Every kind of file there is (as LMS 10-5-2026 lists them) — the tick here is all it takes, no course-wide switch.
  const files = Object.keys(RES_KIND) as ResKind[];
  // What there is to tick for this tab, and how many are.
  // Work with a tab of its own (Assignment, Assessment) isn't offered under any other tab.
  const work = TAKES_WORK.filter((w) => !(w.key === 'assignment' && tabs.includes('Assignment')) && !(w.key === 'assessment' && tabs.includes('Assessment')));
  const fixed = cur ? WORK_TABS[cur] : undefined;
  const offered: TabAllow[] = [...(fmt0?.sections.length ? (['parts'] as const) : []), ...work.map((w) => w.key), ...files, 'reference', 'videoLink', 'webLink', 'page'];
  const ticked = offered.filter((k) => takes.includes(k)).length;
  // A tick card: a kind the tab takes, or its MCQs. `wide`: more of its classes.
  const card = (key: string, on: boolean, onClick: () => void, label: string, hint?: string, wide?: string) => (
    <button key={key} type="button" role="checkbox" aria-checked={on} onClick={onClick} title={hint} className={cx('flex min-w-0 items-center gap-2 rounded-8 border px-2.5 py-2 text-left text-13 transition-colors', wide, on ? 'border-[#A9CDA3] bg-[#F1F7EE] text-ink' : 'border-card bg-white text-ink-3 hover:bg-subtle')}>
      <span aria-hidden="true" className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-[#1F6B2E] bg-[#1F6B2E] text-white' : 'border-control bg-white')}>
        {on && <Icon name="check" size={11} strokeWidth={3} />}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={cx('truncate', on && 'font-medium')}>{label}</span>
        {hint && <span className="truncate text-11 text-ink-4">{hint}</span>}
      </span>
    </button>
  );
  const tick = (k: TabAllow, label: string, hint?: string) => card(k, takes.includes(k), () => flip(k), label, hint);
  // MCQs on this tab's files: + Add MCQ for staff, the quiz for students (server: setup.ts mcqRule). Offered while the tab
  // takes something they can sit on — a file, a link or a page — and while ticked, so it can be unticked.
  const mcqTabs = types.mcq?.tabs ?? [];
  const mcqOn = mcqTabs.includes(cur);
  const flipMcq = () => onTypes({ ...types, mcq: { all: types.mcq?.all ?? false, tabs: mcqOn ? mcqTabs.filter((t) => t !== cur) : [...mcqTabs, cur] } });
  const learning = takes.some((k) => k !== 'parts' && k !== 'assignment' && k !== 'assessment');
  const mcqTick = (
    <div key="mcq" className="relative min-w-0">
      {card('mcq', mcqOn, flipMcq, 'MCQs', 'On its files', 'w-full pr-9')}
      <InfoTip label="About MCQs" className="absolute right-1.5 top-1/2 -translate-y-1/2" text={`Ticked: + Add MCQ on ${cur}’s files, and students answer the questions. Not ticked: no Add MCQ, and students see none — questions already written are kept.`} />
    </div>
  );
  const group = (title: string, items: ReactNode[]) =>
    items.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">{title}</span>
        <div className="grid grid-cols-2 gap-2 max-[560px]:grid-cols-1">{items}</div>
      </div>
    );
  return (
    <div className="grid grid-cols-[minmax(0,250px)_minmax(0,1fr)] overflow-hidden rounded-10 border border-line-soft max-[760px]:grid-cols-1">
      <div className="flex min-w-0 flex-col border-r border-line-soft bg-[#FAFAF8] max-[760px]:border-b max-[760px]:border-r-0">
        <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2.5">
          <span className="text-12 font-semibold text-ink-2">
            Tabs <span className="num font-normal text-ink-4">· {tabs.length}</span>
          </span>
          <Popover
            label="Add a tab"
            width={290}
            align="right"
            trigger={({ toggle, ref, open }) => (
              <Button ref={ref} size="sm" variant="ghost" icon="plus" onClick={toggle} aria-expanded={open} disabled={tabs.length >= 20}>
                Add tab
              </Button>
            )}
          >
            {(close) => (
              <div className="flex flex-col gap-1 p-1.5">
                {missing.length > 0 && (
                  <>
                    <span className="px-1.5 pt-0.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Usual tabs</span>
                    <div className="flex max-h-[220px] flex-col overflow-y-auto">
                      {missing.map((t) => (
                        <button key={t} type="button" onClick={() => (add(t), close())} className="flex items-center gap-2.5 rounded-7 px-2 py-1.5 text-left hover:bg-shell">
                          <Icon name={formatOf(t).icon} size={15} className="shrink-0 text-ink-2" />
                          <span className="flex min-w-0 flex-col">
                            <span className="text-13 font-medium text-ink">{t}</span>
                            <span className="truncate text-11 text-ink-4">{formatOf(t).blurb}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                    <span aria-hidden="true" className="my-1 h-px bg-line" />
                  </>
                )}
                <span className="px-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">A tab of your own</span>
                <div className="flex items-start gap-1.5 px-1 pb-1">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Input
                      aria-label="Your tab’s name"
                      value={own}
                      maxLength={30}
                      onChange={(e) => (setOwn(e.target.value), setOwnError(''))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addOwn();
                          if (own.trim()) close();
                        }
                      }}
                      placeholder="e.g. Lab, Notes, Interview"
                      invalid={!!ownError}
                      className="h-8"
                    />
                    {ownError && <span className="text-11 text-danger">{ownError}</span>}
                  </div>
                  <Button size="sm" variant="primary" className="h-8" onClick={addOwn}>
                    Add
                  </Button>
                </div>
              </div>
            )}
          </Popover>
        </div>
        <ul aria-label="Tabs" className="flex flex-col gap-0.5 p-1.5" onDragEnd={() => (setDrag(null), setOver(null))}>
          {tabs.map((t, i) => {
            const here = t === cur;
            return (
              <li
                key={t}
                data-tab-row
                onDragOver={(e) => {
                  if (!drag || drag === t) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (over !== t) setOver(t);
                }}
                onDrop={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  move(tabs.indexOf(drag), i);
                  setDrag(null);
                  setOver(null);
                }}
                className={cx('group/tab flex items-center gap-1 rounded-7 py-1 pl-1 pr-1 transition-colors', here ? 'bg-white shadow-[0_1px_2px_rgba(23,24,27,.06)] ring-1 ring-card' : 'hover:bg-white/70', drag === t && 'opacity-50', over === t && drag !== t && 'shadow-[inset_0_0_0_2px_#2a78d6]')}
              >
                <span
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', t);
                    const row = e.currentTarget.closest<HTMLElement>('[data-tab-row]');
                    if (row) {
                      const r = row.getBoundingClientRect();
                      e.dataTransfer.setDragImage(row, e.clientX - r.left, e.clientY - r.top);
                    }
                    setDrag(t);
                  }}
                  title="Drag to move"
                  aria-hidden="true"
                  className="inline-flex h-6 w-4 shrink-0 cursor-grab items-center justify-center text-ink-4 hover:text-ink active:cursor-grabbing"
                >
                  <Icon name="grip" size={12} strokeWidth={3} />
                </span>
                <button type="button" aria-pressed={here} onClick={() => setPicked(t)} className="flex min-w-0 flex-1 items-center gap-2 rounded-[5px] py-0.5 text-left text-13">
                  <Icon name={formatOf(t).icon} size={15} className={cx('shrink-0', here ? 'text-ink' : 'text-ink-3')} />
                  <span className={cx('truncate', here ? 'font-semibold text-ink' : 'text-ink-2')}>{t}</span>
                  {isOwnTab(t) && <span className="shrink-0 rounded-full bg-shell px-1.5 text-10 font-medium text-ink-3">Own</span>}
                </button>
                <span className="flex shrink-0 items-center [@media(hover:hover)]:opacity-0 group-hover/tab:opacity-100 focus-within:opacity-100">
                  <button type="button" aria-label={`Move ${t} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="inline-flex h-6 w-5 items-center justify-center rounded-[4px] text-ink-4 hover:bg-shell hover:text-ink disabled:opacity-30">
                    <Icon name="chevUp" size={12} />
                  </button>
                  <button type="button" aria-label={`Move ${t} down`} disabled={i === tabs.length - 1} onClick={() => move(i, i + 1)} className="inline-flex h-6 w-5 items-center justify-center rounded-[4px] text-ink-4 hover:bg-shell hover:text-ink disabled:opacity-30">
                    <Icon name="chevDown" size={12} />
                  </button>
                </span>
                <button type="button" aria-label={`Take ${t} off`} title="Take it off" disabled={tabs.length <= 1} onClick={() => remove(t)} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-ink-4 hover:bg-shell hover:text-danger disabled:opacity-30">
                  <Icon name="x" size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col gap-3.5 p-3.5">
        {cur && fixed ? (
          // A tab of work holds its one kind — nothing to tick.
          <div className="flex flex-col gap-3">
            <span className="text-13 font-semibold text-ink">What {cur} takes</span>
            <div className="flex items-start gap-3 rounded-10 border border-[#D6E6CF] bg-[#F4F8F1] p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-8 bg-white text-[#1F6B2E]">
                <Icon name={formatOf(cur).icon} size={18} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-13 font-semibold text-ink">{cur === 'Assignment' ? 'Its assignments — only those' : cur === 'Assessment' ? 'Its assessments — only those' : 'Its mock tests — MCQ and programming'}</span>
                <span className="text-12 text-ink-3">
                  {cur === 'Assignment'
                    ? 'Nothing to choose: in Course content this tab’s button is “+ Assignment”, and it opens the assignment form.'
                    : cur === 'Assessment'
                      ? 'Nothing to choose: in Course content this tab’s button is “+ Assessment”, and it opens the assessment form.'
                      : 'Nothing to choose: in Course content this tab’s button is “+ Mock test” — MCQ or programming.'}
                </span>
              </span>
            </div>
          </div>
        ) : cur && fmt0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span className="text-13 font-semibold text-ink">What {cur} takes</span>
                <span className="text-12 text-ink-3">Its Add activity in Course content offers only these.</span>
              </span>
              <span className="flex items-center gap-3 text-12 text-ink-3">
                <span className="num">
                  {ticked} of {offered.length} ticked
                </span>
                <button type="button" onClick={() => setTakes(cur, [...TAB_ALLOW])} className="font-medium text-link hover:underline">
                  Tick all
                </button>
                <button type="button" onClick={() => setTakes(cur, [])} className="font-medium text-link hover:underline">
                  Untick all
                </button>
              </span>
            </div>
            {group('Its page', fmt0.sections.length ? [tick('parts', 'Notion',fmt0.sections.map((x) => x.title).join(', '))] : [])}
            {group('Work', work.map((w) => tick(w.key, w.label, w.hint)))}
            {group('Files', [...files.map((k) => tick(k, FILE_WORD[k] ?? RES_KIND[k].label, `${RES_KIND[k].exts.replace(', written pages', '')} · up to ${RES_KIND[k].maxMB} MB`)), tick('reference', 'References', REFERENCE.hint)])}
            {group('Links and pages', [tick('videoLink', 'Video links', 'YouTube, Vimeo or Drive'), tick('webLink', 'Web links', 'Any web page'), tick('page', 'Written pages', 'Written right here'), ...(learning || mcqOn ? [mcqTick] : [])])}
            <span className="text-12 text-ink-3">What’s already in a tab stays when you untick its kind.</span>
          </>
        ) : (
          <p className="py-6 text-center text-13 text-ink-3">Add a tab to choose what it takes.</p>
        )}
      </div>
    </div>
  );
}

/** Test configuration: a card per group — Core programming, Frontend, Backend, Database — each with Select all. */
function TestConfiguration({ value, onChange }: { value: string[]; onChange: (update: (cur: string[]) => string[]) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
      {TECH_GROUPS.map((g) => {
        const vals = g.items.map((i) => i.value);
        const on = vals.filter((v) => value.includes(v)).length;
        const all = on === vals.length;
        return (
          <div key={g.key} className="flex flex-col gap-2.5 rounded-10 border border-line-soft p-3">
            <span className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-8" style={{ background: g.tone.bg, color: g.tone.fg }}>
                <Icon d={g.d} size={15} />
              </span>
              <span className="text-13 font-semibold text-ink">{g.label}</span>
              <span className="num rounded-full bg-shell px-1.5 text-[11px] text-ink-3">
                {on}/{vals.length}
              </span>
              <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-12 font-medium text-ink-3">
                <Checkbox label={`Select all ${g.label}`} checked={all} onChange={() => onChange((cur) => (all ? cur.filter((v) => !vals.includes(v)) : [...new Set([...cur, ...vals])]))} />
                {all ? 'Deselect all' : 'Select all'}
              </label>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {g.items.map((i) => {
                const picked = value.includes(i.value);
                return (
                  <button
                    key={i.value}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => onChange((cur) => (cur.includes(i.value) ? cur.filter((v) => v !== i.value) : [...cur, i.value]))}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-13 font-medium transition-colors"
                    style={picked ? { background: g.tone.bg, borderColor: g.tone.ring, color: g.tone.fg } : undefined}
                  >
                    <span className={cx('flex h-3.5 w-3.5 items-center justify-center rounded-4 border', picked ? 'border-transparent text-white' : 'border-check bg-white')} style={picked ? { background: g.tone.fg } : undefined}>
                      {picked && <Icon name="check" size={9} strokeWidth={3.5} />}
                    </span>
                    <span className={picked ? '' : 'text-ink-2'}>{i.label}</span>
                    {i.hint && <span className="text-11 font-normal opacity-60">{i.hint}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const subjectLabel = (s: { code: string; name: string }) => `${s.code} — ${s.name}`;
const sameName = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
type SubjectOption = { id: string; code: string; name: string; semesterNumber: number };

/** Subject: typed, with Structure's subjects that match listed under it — ↑ ↓ and Enter, or a click, picks one. */
function SubjectInput({ id, value, onChange, subjects, invalid }: { id: string; value: string; onChange: (v: string) => void; subjects: SubjectOption[]; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(box, open, close);
  const t = value.trim().toLowerCase();
  const list = useMemo(() => (t ? subjects.filter((s) => subjectLabel(s).toLowerCase().includes(t) && subjectLabel(s) !== value) : subjects).slice(0, 50), [subjects, t, value]);
  const shown = open && list.length > 0;
  const pick = (s: SubjectOption) => {
    onChange(subjectLabel(s));
    setOpen(false);
  };
  return (
    <div ref={box} className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={shown}
        aria-autocomplete="list"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setHi((i) => (i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(list[Math.min(hi, list.length - 1)]!);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        placeholder="e.g. Design of Machine Elements"
        autoComplete="off"
        invalid={invalid}
      />
      {shown && (
        <div className="absolute left-0 right-0 top-full z-[60] mt-1.5 flex animate-pop flex-col overflow-hidden rounded-10 border border-card bg-white shadow-[0_12px_32px_rgba(0,0,0,.16)]">
          <span className="border-b border-line-soft px-3 py-1.5 text-12 text-ink-3">The college’s subjects — or keep typing your own</span>
          <ul role="listbox" className="max-h-60 overflow-y-auto p-1">
            {list.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === hi}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(s)}
                  className={cx('flex h-8 w-full items-center gap-2.5 rounded-7 px-2.5 text-left text-13', i === hi && 'bg-shell')}
                >
                  <span className="num w-16 shrink-0 text-12 text-ink-3">{s.code}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{s.name}</span>
                  <span className="shrink-0 text-12 text-ink-4">Sem {s.semesterNumber}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * New course, or edit one (`course`; `minLevels` = how deep its outline already goes; `focus` = the part to open at, from
 * Course details). Assign to: the degree, department and batch it's for — a new course needs them (the batch when the
 * department has batches); semester and section are optional. A new one opened with them already known (`preset`)
 * doesn't ask again (Change asks).
 */
export function CourseForm({ course, preset, focus, minLevels = 0, onClose, onSaved }: { course?: CourseDetail['course']; preset?: CoursePreset; focus?: CourseSection; minLevels?: number; onClose: () => void; onSaved?: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: session } = useMe();
  const lms = useLmsMe();
  const opts = useLmsOptions();
  const [f, setF] = useState<Form>(() => ({
    code: course?.code ?? '',
    title: course?.title ?? preset?.title ?? '',
    description: course?.description ?? '',
    subjectId: course?.subjectId ?? preset?.subjectId ?? '',
    subjectName: course?.subjectName ?? (course?.subject ? `${course.subject.code} — ${course.subject.name}` : (preset?.subjectName ?? '')),
    degreeId: course?.degreeId ?? preset?.degreeId ?? '',
    departmentId: course?.departmentId ?? preset?.departmentId ?? '',
    degreeName: course?.degreeName ?? preset?.degreeName ?? '',
    departmentName: course?.departmentName ?? preset?.departmentName ?? '',
    batchId: course?.batchId ?? preset?.batchId ?? '',
    semester: course?.semester ? String(course.semester) : preset?.semester ? String(preset.semester) : '',
    sectionId: course?.sectionId ?? preset?.sectionId ?? '',
    startsOn: course?.startsOn ?? '',
    endsOn: course?.endsOn ?? '',
    levelNames: course?.levelNames ?? ['', ''],
    followsCurriculum: course?.followsCurriculum ?? false,
    status: course?.status ?? 'DRAFT',
    level: course?.level ?? '',
    layout: course?.layout ?? ('GRID' as CourseLayout),
    // A Learning tabs course's tabs: all ticked to start with.
    tabs: course ? tabsOf(course) : LEARNING_TABS,
    pedagogy: course?.pedagogy ?? { iDo: [], weDo: [], youDo: [] },
    resourceTypes: course?.resourceTypes ?? DEFAULT_RESOURCE_TYPES,
    languages: course?.languages ?? [],
    teachIt: !course && session?.user.kind === 'FACULTY',
    takesAttendance: course?.takesAttendance ?? false,
  }));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  // Known from where it was opened (not asked again unless Change is pressed).
  // A degree / department given by name (Dynamic fields) counts as given too.
  const [fixed, setFixed] = useState(() => {
    const has = (k: keyof CoursePreset) => !course && preset?.[k] != null && preset[k] !== '';
    return new Set((['degreeId', 'departmentId', 'batchId', 'semester'] as const).filter((k) => has(k) || (k === 'degreeId' && has('degreeName')) || (k === 'departmentId' && has('departmentName')) || (k === 'batchId' && has('departmentName'))));
  });
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    focus ? { general: false, who: false, hierarchy: false, assessments: false, pedagogy: false, resources: false, tests: false, [focus]: true } : { general: true, who: !course && !fixed.size, hierarchy: !course, assessments: false, pedagogy: false, resources: false, tests: false },
  );
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => document.getElementById(`course-form-${focus}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [focus]);
  // The picture: uploaded once the course is saved.
  const [picture, setPicture] = useState<File | null>(null);
  const [dropPicture, setDropPicture] = useState(false);
  const pictureUrl = useMemo(() => (picture ? URL.createObjectURL(picture) : null), [picture]);
  // A new course starts with no pedagogy elements picked (tick the catalogue's it uses) and PPT / PDF resources only.
  // The code is made from the course name (a free one, e.g. DME101) until it's typed; emptied, it's made again.
  const [codeAuto, setCodeAuto] = useState(!course);
  const [nameForCode, setNameForCode] = useState(f.title.trim());
  useEffect(() => {
    const t = setTimeout(() => setNameForCode(f.title.trim()), 350);
    return () => clearTimeout(t);
  }, [f.title]);
  const madeCode = useQuery({
    queryKey: ['lms', 'code', nameForCode, course?.id ?? null],
    queryFn: () => api.get<{ code: string }>('/lms/courses/code', { title: nameForCode, except: course?.id }),
    enabled: codeAuto && nameForCode.length > 0,
    staleTime: 15_000,
  });
  useEffect(() => {
    if (codeAuto && madeCode.data) setF((x) => ({ ...x, code: madeCode.data.code }));
  }, [codeAuto, madeCode.data]);
  // A different count: names typed are kept (cut, or new empty ones added).
  const setLevels = (n: number) => setF((x) => ({ ...x, levelNames: Array.from({ length: n }, (_, i) => x.levelNames[i] ?? '') }));
  // How a course runs: the structure grid or learning tabs. Tree isn't offered any more — a course already on it keeps
  // it, and goes on showing it, until someone moves it to one of the two.
  const layouts = (Object.keys(COURSE_LAYOUT) as CourseLayout[]).filter((l) => l !== 'TREE' || f.layout === 'TREE');
  const levelError = Object.entries(errs).find(([k]) => k.startsWith('levelNames'))?.[1];
  const o = opts.data;
  const degree = o?.degrees.find((d) => d.id === f.degreeId);
  const depts = (o?.departments ?? []).filter((d) => !f.degreeId || d.degreeId === f.degreeId);
  // Dynamic fields → Degrees & departments: the degrees and departments Academic Structure doesn't have (picked by name).
  const fieldDegrees = o?.fieldDegrees ?? [];
  const academicOf = (fd: { name: string }) => o?.degrees.find((d) => sameName(d.name, fd.name) || sameName(d.shortName, fd.name));
  const namedDegrees = fieldDegrees.filter((fd) => !academicOf(fd));
  const fieldOfPicked = f.degreeId ? fieldDegrees.find((fd) => academicOf(fd)?.id === f.degreeId) : f.degreeName ? fieldDegrees.find((fd) => sameName(fd.name, f.degreeName)) : undefined;
  const namedDepts = (fieldOfPicked ? [fieldOfPicked] : f.degreeId || f.degreeName ? [] : fieldDegrees).flatMap((fd) => {
    const ac = academicOf(fd);
    return fd.departments.filter((n) => !(o?.departments ?? []).some((d) => sameName(d.name, n) && (!ac || d.degreeId === ac.id))).map((n) => ({ name: n, degree: fd }));
  });
  const named = !!(f.departmentName || f.degreeName);
  // The department's batches (or the degree's), running or to come — as Academic Structure has them.
  const runs = (departmentId: string) => (o?.departmentBatches ?? []).filter((l) => l.departmentId === departmentId).map((l) => l.batchId);
  const batches = named ? [] : (o?.batches ?? []).filter((b) => b.id === f.batchId || (b.status !== 'GRADUATED' && (!f.degreeId || b.degreeId === f.degreeId) && (!f.departmentId || runs(f.departmentId).includes(b.id))));
  // That semester's sections of the department and batch, as Academic Structure has them; one left over from another doesn't count.
  const sections = sectionsInSemester((o?.sections ?? []).filter((x) => x.departmentId === f.departmentId && x.batchId === f.batchId), Number(f.semester)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const section = sections.find((x) => x.id === f.sectionId);
  const subjects = (o?.subjects ?? []).filter((s) => !f.departmentId || s.departmentId === f.departmentId);
  // How many semesters: Dynamic fields' count for the degree, else Academic Structure's duration, else 8.
  const semesters = Array.from({ length: fieldOfPicked?.semesters ?? (degree ? degree.durationYears * 2 : 8) }, (_, i) => i + 1);
  // A new course is assigned to a degree, department and batch (no batch to pick: a department Academic Structure
  // doesn't have yet); the semester and section are optional.
  const needBatch = !course && !named && (batches.length > 0 || !o);

  // Typed subject: one of Structure's (as suggested) links it and fills its department and semester. The course name
  // follows the subject while it's empty or still what the subject filled.
  const setSubject = (text: string) =>
    setF((x) => {
      const match = (t: string) => o?.subjects.find((s) => subjectLabel(s) === t.trim());
      const s = match(text);
      const was = match(x.subjectName)?.name ?? x.subjectName.trim();
      const follow = !x.title.trim() || x.title.trim() === was;
      const d = s ? o?.departments.find((dd) => dd.id === s.departmentId) : undefined;
      return {
        ...x,
        subjectName: text,
        subjectId: s?.id ?? '',
        ...(s ? { departmentId: s.departmentId, degreeId: d?.degreeId ?? x.degreeId, semester: String(s.semesterNumber) } : {}),
        ...(follow ? { title: s ? s.name : text } : {}),
      };
    });

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        code: f.code,
        title: f.title,
        description: f.description || null,
        subjectId: f.subjectId || null,
        subjectName: f.subjectName.trim() || null,
        degreeId: f.degreeId || null,
        departmentId: f.departmentId || null,
        degreeName: f.degreeId ? null : f.degreeName || null,
        departmentName: f.departmentId ? null : f.departmentName || null,
        batchId: f.batchId || null,
        semester: f.semester ? Number(f.semester) : null,
        sectionId: o ? (section?.id ?? null) : f.sectionId || null,
        startsOn: f.startsOn || null,
        // A structure-grid course's end date is the Program calendar's to work out, so nothing is kept here.
        endsOn: grid ? null : f.endsOn || null,
        levelNames: f.levelNames,
        status: f.status,
        level: f.level || null,
        layout: f.layout,
        followsCurriculum: f.followsCurriculum,
        tabs: f.layout === 'TABS' ? f.tabs : undefined,
        pedagogy: f.pedagogy,
        resourceTypes: f.layout === 'TABS' ? { ...f.resourceTypes, assessments: f.resourceTypes.assessments && { ...f.resourceTypes.assessments, levels: f.resourceTypes.assessments.levels.filter((l) => l <= f.levelNames.length) }, tabs: Object.fromEntries(Object.entries(f.resourceTypes.tabs ?? {}).filter(([t]) => f.tabs.includes(t) && !WORK_TABS[t])), mcq: f.resourceTypes.mcq && { ...f.resourceTypes.mcq, tabs: f.resourceTypes.mcq.tabs.filter((t) => f.tabs.includes(t) && !WORK_TABS[t]) } } : f.resourceTypes,
        languages: f.languages,
        takesAttendance: f.takesAttendance,
        ...(course ? {} : { teachIt: f.teachIt }),
      };
      // Assign to: a new course's degree, department and batch.
      if (!course) {
        const missing = [
          !f.degreeId && !f.degreeName ? { path: 'degreeId', message: 'Pick the degree' } : null,
          !f.departmentId && !f.departmentName ? { path: 'departmentId', message: 'Pick the department' } : null,
          needBatch && !f.batchId ? { path: 'batchId', message: 'Pick the batch' } : null,
        ].filter((x): x is { path: string; message: string } => !!x);
        if (missing.length) throw new ApiError(422, 'VALIDATION_FAILED', 'Assign it to a degree, department and batch', missing);
      }
      if (!f.level) throw new ApiError(422, 'VALIDATION_FAILED', 'Pick the course level', [{ path: 'level', message: 'Pick the course level' }]);
      if (f.layout === 'TABS' && !f.tabs.length) throw new ApiError(422, 'VALIDATION_FAILED', 'Keep at least one tab', [{ path: 'tabs', message: 'Keep at least one tab' }]);
      const r = course ? await api.put<{ ok: boolean }>(`/lms/courses/${course.id}`, body).then(() => ({ id: course.id })) : await api.post<{ id: string }>('/lms/courses', body);
      if (picture) {
        const form = new FormData();
        form.append('image', picture);
        await api.upload(`/lms/courses/${r.id}/image`, form);
      } else if (dropPicture && course?.image) await api.del(`/lms/courses/${r.id}/image`);
      return r;
    },
    onSuccess: (r) => {
      toast({ message: course ? 'Course saved' : `${f.code.toUpperCase()} created — add its outline and people next` });
      void qc.invalidateQueries({ queryKey: ['lms'] });
      onClose();
      onSaved?.(r.id);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrs(e.fieldErrors);
        setOpen((x) => ({ ...x, ...Object.fromEntries(Object.keys(e.fieldErrors).map((k) => [courseSectionOf(k), true])) }));
      }
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });

  const has = (k: CourseSection) => Object.keys(errs).some((x) => courseSectionOf(x) === k);
  const toggle = (k: string) => setOpen((x) => ({ ...x, [k]: !x[k] }));
  const allOpen = Object.values(open).every(Boolean);
  const catalogue = o?.pedagogy ?? { iDo: [], weDo: [], youDo: [] };
  // The sections, numbered as they show: General, Course hierarchy, then Pedagogy (grid) or Assessments (tabs) when the
  // layout has one, Assign to, Resource types (not a Learning tabs course, which ticks files per tab) and Test configuration.
  const grid = f.layout === 'GRID' && !f.followsCurriculum;
  const nWho = f.layout === 'TREE' ? 3 : 4;
  const nResources = nWho + 1;
  const nTests = nResources + (f.layout === 'TABS' ? 0 : 1);
  // The tabs with MCQs on their files (a Learning tabs course).
  const mcqOnTabs = (f.resourceTypes.mcq?.tabs ?? []).filter((t) => f.tabs.includes(t));
  const summaries: Record<CourseSection, string> = {
    general: [f.title || 'No name yet', f.code, f.level ? COURSE_LEVEL[f.level] : null, f.subjectName || null].filter(Boolean).join(' · '),
    who: [degree?.shortName ?? (f.degreeName || (course ? 'Any degree' : 'No degree yet')), depts.find((d) => d.id === f.departmentId)?.code ?? (f.departmentName || (course ? 'College-wide' : 'No department yet')), batches.find((b) => b.id === f.batchId)?.label, f.semester ? `Sem ${f.semester}` : null, section ? `Section ${section.name}` : null, grid ? (f.startsOn ? `From ${f.startsOn}` : null) : f.startsOn || f.endsOn ? `${f.startsOn || '…'} → ${f.endsOn || '…'}` : null].filter(Boolean).join(' · '),
    hierarchy: `${COURSE_LAYOUT[f.layout].label} · ${f.levelNames.some((n) => n.trim()) ? f.levelNames.map((n) => n.trim() || '…').join(' → ') : 'Not named yet'}${f.layout === 'TABS' ? ` · ${f.tabs.length} tab${f.tabs.length === 1 ? '' : 's'}${mcqOnTabs.length ? ` · MCQs on ${mcqOnTabs.join(', ')}` : ''}` : ''}`,
    assessments: (() => {
      const a = assessmentsOf(f.resourceTypes, f.levelNames.length);
      const common = [a.list ? 'list' : null, a.certification ? (a.certificate ? 'certification with certificate' : 'certification') : null].filter(Boolean).join(', ');
      const where = [...a.levels.filter((l) => l <= f.levelNames.length).map((l) => f.levelNames[l - 1]?.trim() || `Level ${l}`), ...(a.common ? [common ? `Common (${common})` : 'Common'] : [])];
      return where.length ? where.join(' · ') : 'None';
    })(),
    pedagogy: elementNames(f.pedagogy).join(' · ') || 'No elements picked',
    resources: [(Object.keys(RES_KIND) as ResKind[]).filter((k) => f.resourceTypes[k].on).map((k) => RES_KIND[k].label).join(', ') || 'No files', f.resourceTypes.url.on ? 'links' : 'no links', ...(f.resourceTypes.mcq?.all ? ['MCQs'] : [])].join(' · '),
    tests: TECH_GROUPS.map((g) => [g.label, g.items.filter((i) => f.languages.includes(i.value)).length] as const)
      .filter(([, n]) => n)
      .map(([label, n]) => `${label} ${n}`)
      .join(' · ') || 'Any language',
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width={1000}
      title={course ? `Edit ${course.code}` : 'New course'}
      stamp={<FormStamp entity={course ? { type: 'lms_course', id: course.id } : null} />}
      description={course ? undefined : 'Name it and assign it to a degree, department and batch — the semester is optional.'}
      footer={
        <>
          {Object.keys(errs).length > 0 && <span className="mr-auto text-12 text-danger">Fix the fields marked in red</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {course ? 'Save' : 'Create course'}
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between">
        <span className="text-12 text-ink-3">Fields marked * are needed.</span>
        <button type="button" onClick={() => setOpen(Object.fromEntries(COURSE_SECTIONS.map((k) => [k, !allOpen])) as Record<CourseSection, boolean>)} className="inline-flex items-center gap-1 text-12 font-medium text-link hover:underline">
          <Icon name="chevUpDown" size={12} />
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      <FormSection n={1} title="General" summary={summaries.general} id="course-form-general" open={!!open.general} invalid={has('general')} onToggle={() => toggle('general')}>
        <Field
          label="Subject"
          optional
          help={subjects.length ? 'Type it — or pick one of Structure’s subjects to link it (fills its department and semester)' : 'The subject this course teaches'}
          error={errs.subjectId || errs.subjectName}
        >
          {(id) => <SubjectInput id={id} value={f.subjectName} onChange={setSubject} subjects={subjects} invalid={!!(errs.subjectId || errs.subjectName)} />}
        </Field>
        <div className="grid grid-cols-[1fr_210px] gap-3 max-[640px]:grid-cols-1">
          <Field label="Course name" required error={errs.title}>
            {(id) => <Input id={id} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Design of Machine Elements" invalid={!!errs.title} />}
          </Field>
          <Field
            label="Course code"
            required
            help={
              codeAuto ? (
                'Made from the name · unique'
              ) : (
                <button type="button" className="text-link hover:underline" onClick={() => setCodeAuto(true)}>
                  Make it from the name
                </button>
              )
            }
            error={errs.code}
          >
            {(id) => (
              <Input
                id={id}
                value={f.code}
                onChange={(e) => {
                  setCodeAuto(!e.target.value.trim());
                  set('code', e.target.value.toUpperCase());
                }}
                placeholder={madeCode.isFetching ? '…' : 'DME101'}
                mono
                invalid={!!errs.code}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-[220px_1fr] items-start gap-3 max-[640px]:grid-cols-1">
          <Field label="Course level" required error={errs.level}>
            {(id) => (
              <Select id={id} value={f.level} onChange={(e) => set('level', e.target.value as CourseLevel | '')} invalid={!!errs.level}>
                <option value="">Pick one</option>
                {(Object.keys(COURSE_LEVEL) as CourseLevel[]).map((l) => (
                  <option key={l} value={l}>
                    {COURSE_LEVEL[l]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <CoursePicture
            url={pictureUrl ?? (!dropPicture ? (course?.image ?? null) : null)}
            title={f.title}
            code={f.code}
            name={picture?.name ?? (!dropPicture ? (course?.imageName ?? null) : null)}
            error={errs.image}
            onPick={(file) => {
              if (file.size > 3 * 1024 * 1024) return toast({ message: 'Keep the picture under 3 MB', tone: 'error' });
              setPicture(file);
              setDropPicture(false);
            }}
            onRemove={() => (setPicture(null), setDropPicture(true))}
          />
        </div>
        <Field label="About the course" optional error={errs.description}>
          {(id) => <Textarea id={id} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="What students will learn, how it’s assessed …" />}
        </Field>
      </FormSection>


      <FormSection n={2} title="Course hierarchy" summary={summaries.hierarchy} id="course-form-hierarchy" open={!!open.hierarchy} invalid={has('hierarchy')} onToggle={() => toggle('hierarchy')}>
        <div role="radiogroup" aria-label="How the course runs" className={cx('grid gap-2 max-[760px]:grid-cols-1', layouts.length + 1 > 2 ? 'grid-cols-3' : 'grid-cols-2')}>
          {layouts.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={!f.followsCurriculum && f.layout === l}
              onClick={() => setF((x) => ({ ...x, layout: l, followsCurriculum: false }))}
              className={cx('flex items-start gap-2.5 rounded-10 border p-3 text-left', !f.followsCurriculum && f.layout === l ? 'border-ink bg-subtle shadow-[0_0_0_1px_var(--color-ink)]' : 'border-card bg-white hover:bg-subtle')}
            >
              <Icon name={l === 'TREE' ? 'tree' : l === 'TABS' ? 'sidebar' : 'columns'} size={16} className="mt-0.5 shrink-0 text-ink-2" />
              <span className="flex min-w-0 flex-col">
                <span className="text-13 font-semibold text-ink">{COURSE_LAYOUT[l].label}</span>
                <span className="text-12 text-ink-3">{COURSE_LAYOUT[l].hint}</span>
              </span>
            </button>
          ))}
          {/* The college's own shape. Picking it hands the course's hierarchy and elements to LMS → Settings. */}
          <button
            type="button"
            role="radio"
            aria-checked={f.followsCurriculum}
            onClick={() => setF((x) => ({ ...x, followsCurriculum: true, ...(o?.curriculum ? { layout: o.curriculum.layout, levelNames: o.curriculum.levelNames } : {}) }))}
            className={cx('flex items-start gap-2.5 rounded-10 border p-3 text-left', f.followsCurriculum ? 'border-ink bg-subtle shadow-[0_0_0_1px_var(--color-ink)]' : 'border-card bg-white hover:bg-subtle')}
          >
            <Icon name="tree" size={16} className="mt-0.5 shrink-0 text-ink-2" />
            <span className="flex min-w-0 flex-col">
              <span className="text-13 font-semibold text-ink">Curriculum</span>
              <span className="text-12 text-ink-3">The college’s own shape, the same in every course that follows it</span>
            </span>
          </button>
        </div>
        {f.followsCurriculum ? (
          <div className="flex flex-col gap-2 rounded-10 border border-line-soft bg-subtle p-3">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-13 font-semibold text-ink">The college’s curriculum</span>
              {lms.data?.editSettings && (
                <Link href="/lms/settings#lms-curriculum" className="text-12 font-medium text-link hover:underline">
                  Manage →
                </Link>
              )}
            </span>
            {o?.curriculum ? (
              <>
                <span className="text-13 text-ink-2">{COURSE_LAYOUT[o.curriculum.layout].label} · {o.curriculum.levelNames.join(' → ')}</span>
                <span className="flex flex-wrap gap-1.5">
                  {o.curriculum.elements.map((el) => (
                    <span key={el} className="inline-flex h-6 items-center rounded-full bg-white px-2 text-12 text-ink-2 shadow-[0_0_0_1px_var(--color-line)]">
                      {el}
                    </span>
                  ))}
                  {!o.curriculum.elements.length && <span className="text-12 text-ink-4">No elements yet</span>}
                </span>
              </>
            ) : (
              <span className="text-12 text-ink-3">Loading…</span>
            )}
            <span className="text-12 text-ink-3">This course takes its hierarchy and its teaching elements from here. Change them in LMS → Settings and every course that follows the curriculum changes with them.</span>
          </div>
        ) : (
        <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-12 text-ink-3">How many hierarchy levels its outline has, and what each is called.</span>
          <Segmented<string>
            label="How many hierarchy levels"
            size="sm"
            value={String(f.levelNames.length)}
            onChange={(v) => setLevels(Number(v))}
            options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} hierarchy level${n === 1 ? '' : 's'}`, disabled: n < minLevels }))}
          />
        </div>
        <div className={cx('grid gap-2 max-[560px]:grid-cols-2', COLS[f.levelNames.length])}>
          {f.levelNames.map((n, i) => (
            <Field key={i} label={`Hierarchy level ${i + 1}`}>
              {(id) => (
                <Input id={id} value={n} placeholder={LEVEL_EXAMPLES[f.levelNames.length]![i]} invalid={!n.trim() && !!levelError} onChange={(e) => set('levelNames', f.levelNames.map((x, j) => (j === i ? e.target.value : x)))} />
              )}
            </Field>
          ))}
        </div>
        {minLevels > 1 && <span className="text-12 text-ink-3">The outline already goes {minLevels} hierarchy levels deep — to use fewer, move or remove its deepest items first.</span>}
        {levelError && <span className="text-12 text-danger">{levelError}</span>}
        </>
        )}
        {f.layout === 'TABS' && (
          <div className="flex flex-col gap-2">
            <span className="flex flex-col">
              <span className="text-13 font-medium text-ink">Tabs every module and topic opens on</span>
              <span className="text-12 text-ink-3">Keep the usual ones it needs, take others off, add your own — then pick a tab to choose what it takes.</span>
            </span>
            <TabsEditor tabs={f.tabs} types={f.resourceTypes} onTabs={(v) => set('tabs', v)} onTypes={(v) => set('resourceTypes', v)} />
            {errs.tabs && <span className="text-12 text-danger">{errs.tabs}</span>}
          </div>
        )}
      </FormSection>

      {f.layout === 'TABS' && (
        <FormSection n={3} title="Assessments" summary={summaries.assessments} id="course-form-assessments" open={!!open.assessments} invalid={has('assessments')} onToggle={() => toggle('assessments')}>
          <AssessmentPlacesEditor levelNames={f.levelNames} value={assessmentsOf(f.resourceTypes, f.levelNames.length)} onChange={(v) => set('resourceTypes', { ...f.resourceTypes, assessments: v })} course={{ title: f.title, code: f.code }} />
        </FormSection>
      )}

      {f.layout === 'GRID' && (
      <FormSection n={3} title="Pedagogy" summary={summaries.pedagogy} id="course-form-pedagogy" open={!!open.pedagogy} invalid={has('pedagogy')} onToggle={() => toggle('pedagogy')}>
        <p className="text-12 text-ink-3">The teaching elements this course uses — its structure grid plans hours for each, and its resources and exercises sit under them. Pick from the college’s catalogue (LMS → Settings), or add your own.</p>
        <ElementPicker
          catalogue={elementNames(catalogue)}
          value={elementNames(f.pedagogy)}
          onChange={(up) => setF((x) => ({ ...x, pedagogy: keepStages(x.pedagogy, up(elementNames(x.pedagogy))) }))}
        />
      </FormSection>

      )}

      <FormSection n={nWho} title="Assign to" summary={summaries.who} id="course-form-who" open={!!open.who} invalid={has('who')} onToggle={() => toggle('who')}>
        {fixed.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-10 border border-[#F7C9A1] bg-[#FFF8F2] px-3 py-2.5 text-13 text-ink-2">
            <Icon name="tree" size={14} className="text-[#C2540F]" />
            <span>
              For{' '}
              <b className="font-semibold text-ink">
                {[degree?.shortName ?? (f.degreeName || null), o?.departments.find((d) => d.id === f.departmentId)?.code ?? (f.departmentName || null), o?.batches.find((b) => b.id === f.batchId)?.label, f.semester ? `Semester ${f.semester}` : null, section ? `Section ${section.name}` : null].filter(Boolean).join(' · ')}
              </b>{' '}
              — from where you added it
            </span>
            <button type="button" onClick={() => setFixed(new Set())} className="ml-auto text-12 font-medium text-link hover:underline">
              Change
            </button>
          </div>
        )}
        <div className={cx('grid grid-cols-2 gap-3 max-[640px]:grid-cols-1', fixed.has('degreeId') && fixed.has('departmentId') && 'hidden')}>
          <Field label="Degree" required={!course} optional={!!course} error={errs.degreeId}>
            {(id) => (
              <Select
                id={id}
                value={f.degreeId || (f.degreeName ? `name:${f.degreeName}` : '')}
                invalid={!!errs.degreeId}
                onChange={(e) => {
                  const v = e.target.value;
                  const byName = v.startsWith('name:') ? v.slice(5) : '';
                  setF((x) => ({ ...x, degreeId: byName ? '' : v, degreeName: byName, departmentId: '', departmentName: '', batchId: '', subjectId: '' }));
                }}
              >
                <option value="">{course ? 'Any degree' : 'Pick the degree'}</option>
                {(o?.degrees ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.shortName} — {d.name}
                  </option>
                ))}
                {namedDegrees.map((fd) => (
                  <option key={fd.id} value={`name:${fd.name}`}>
                    {fd.name} (Dynamic fields)
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Department" required={!course} optional={!!course} error={errs.departmentId}>
            {(id) => (
              <Select
                id={id}
                value={f.departmentId || (f.departmentName ? `name:${f.departmentName}` : '')}
                invalid={!!errs.departmentId}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.startsWith('name:')) {
                    // A Dynamic-fields department: its degree comes with it when none is picked yet.
                    const n = v.slice(5);
                    const fd = namedDepts.find((x) => x.name === n)?.degree;
                    const ac = fd && academicOf(fd);
                    setF((x) => ({ ...x, departmentId: '', departmentName: n, batchId: '', subjectId: '', ...(x.degreeId || x.degreeName || !fd ? {} : ac ? { degreeId: ac.id } : { degreeName: fd.name }) }));
                    return;
                  }
                  const d = o?.departments.find((x) => x.id === v);
                  setF((x) => ({ ...x, departmentId: v, departmentName: '', degreeId: d?.degreeId ?? x.degreeId, degreeName: d?.degreeId ? '' : x.degreeName, batchId: v && !runs(v).includes(x.batchId) ? '' : x.batchId, subjectId: x.subjectId && o?.subjects.find((s) => s.id === x.subjectId)?.departmentId !== v ? '' : x.subjectId }));
                }}
              >
                <option value="">{course ? 'College-wide' : 'Pick the department'}</option>
                {!f.degreeName &&
                  depts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {f.degreeId ? '' : `${o?.degrees.find((g) => g.id === d.degreeId)?.shortName ?? ''} `}
                      {d.code} — {d.name}
                    </option>
                  ))}
                {[...new Map(namedDepts.map((x) => [x.name, x])).values()].map((x) => (
                  <option key={`name:${x.name}`} value={`name:${x.name}`}>
                    {f.degreeId || f.degreeName ? '' : `${academicOf(x.degree)?.shortName ?? x.degree.name} `}
                    {x.name} (Dynamic fields)
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className={cx('grid grid-cols-2 gap-3 max-[640px]:grid-cols-1', fixed.has('batchId') && fixed.has('semester') && 'hidden')}>
          <Field label="Batch" required={needBatch} optional={!needBatch} error={errs.batchId} help={named ? 'Batches come from Academic Structure — this department isn’t there yet' : undefined}>
            {(id) => (
              <Select
                id={id}
                value={f.batchId}
                invalid={!!errs.batchId}
                onChange={(e) => {
                  const b = o?.batches.find((x) => x.id === e.target.value);
                  setF((x) => ({ ...x, batchId: e.target.value, degreeId: b?.degreeId ?? x.degreeId }));
                }}
              >
                <option value="">{named ? 'No batches yet' : course ? 'Any batch' : 'Pick the batch'}</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {f.degreeId ? '' : `${o?.degrees.find((g) => g.id === b.degreeId)?.shortName ?? ''} `}
                    {b.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Semester" optional error={errs.semester}>
            {(id) => (
              <Select id={id} value={f.semester} onChange={(e) => set('semester', e.target.value)}>
                <option value="">—</option>
                {semesters.map((sm) => (
                  <option key={sm} value={sm}>
                    Semester {sm}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3 max-[640px]:grid-cols-1">
          <Field label="Section" optional error={errs.sectionId} help={f.departmentId && f.batchId && f.semester ? (sections.length ? undefined : 'None in this semester yet') : 'Department, batch and semester first'}>
            {(id) => (
              <Select id={id} value={section?.id ?? ''} onChange={(e) => set('sectionId', e.target.value)} disabled={!sections.length}>
                <option value="">All sections</option>
                {sections.map((x) => (
                  <option key={x.id} value={x.id}>
                    Section {x.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Start date" optional help={grid ? 'The Program calendar works out when it ends, from this and the outline\u2019s hours.' : undefined} error={errs.startsOn}>
            {(id) => <Input id={id} type="date" value={f.startsOn} max={grid ? undefined : f.endsOn || undefined} onChange={(e) => set('startsOn', e.target.value)} invalid={!!errs.startsOn} />}
          </Field>
          {/* A structure-grid course has no end date to type: its Program calendar lays the planned hours over the
              sessions and says when it ends. Any other course runs between the two dates set here. */}
          {!grid && (
            <Field label="End date" optional error={errs.endsOn}>
              {(id) => <Input id={id} type="date" value={f.endsOn} min={f.startsOn || undefined} onChange={(e) => set('endsOn', e.target.value)} invalid={!!errs.endsOn} />}
            </Field>
          )}
        </div>
      </FormSection>

      {/* A Learning tabs course has none: each tab ticks the files it takes (Course hierarchy). */}
      {f.layout !== 'TABS' && (
      <FormSection n={nResources} title="Resource types" summary={summaries.resources} id="course-form-resources" open={!!open.resources} invalid={has('resources')} onToggle={() => toggle('resources')}>
        <p className="text-12 text-ink-3">The kinds of file its resources may be, and the largest each may be (at most {MAX_RESOURCE_MB} MB; {MAX_VIDEO_MB} MB for a video).</p>
        <div className="overflow-x-auto rounded-10 border border-line-soft">
          <table className="w-full min-w-[520px] text-13">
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
                  <td className="px-3 py-2">
                    <Toggle label={`Allow ${RES_KIND[k].label}`} checked={f.resourceTypes[k].on} onChange={(v) => set('resourceTypes', { ...f.resourceTypes, [k]: { ...f.resourceTypes[k], on: v } })} />
                  </td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <Input aria-label={`${RES_KIND[k].label} largest file in MB`} type="number" min={1} max={k === 'video' ? MAX_VIDEO_MB : MAX_RESOURCE_MB} value={String(f.resourceTypes[k].maxMB)} disabled={!f.resourceTypes[k].on} onChange={(e) => set('resourceTypes', { ...f.resourceTypes, [k]: { ...f.resourceTypes[k], maxMB: Math.max(1, Math.min(50, Number(e.target.value) || 1)) } })} className="h-8 max-w-[80px]" />
                      <span className="text-12 text-ink-3">MB</span>
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="border-t border-line-soft">
                <td className="px-3 py-2 font-medium text-ink">Links</td>
                <td className="px-3 py-2 text-12 text-ink-3">Video and web links</td>
                <td className="px-3 py-2">
                  <Toggle label="Allow links" checked={f.resourceTypes.url.on} onChange={(v) => set('resourceTypes', { ...f.resourceTypes, url: { on: v } })} />
                </td>
                <td />
              </tr>
              <tr className="border-t border-line-soft">
                <td className="px-3 py-2 font-medium text-ink">
                  <span className="inline-flex items-center gap-1">
                    MCQs
                    <InfoTip label="About MCQs" align="left" text="On: + Add MCQ on the course’s files, and students answer the questions. Off: no Add MCQ, and students see none — questions already written are kept." />
                  </span>
                </td>
                <td className="px-3 py-2 text-12 text-ink-3">Questions on its files</td>
                <td className="px-3 py-2">
                  <Toggle label="MCQs" checked={!!f.resourceTypes.mcq?.all} onChange={(v) => set('resourceTypes', { ...f.resourceTypes, mcq: { tabs: f.resourceTypes.mcq?.tabs ?? [], all: v } })} />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </FormSection>
      )}

      <FormSection n={nTests} title="Test configuration" summary={summaries.tests} id="course-form-tests" open={!!open.tests} invalid={has('tests') || !!errs.languages} onToggle={() => toggle('tests')}>
        <p className="text-12 text-ink-3">What this course is tested in. Its programs are written in the Core programming languages ticked (none ticked: any); everything ticked is offered as a skill in its structure.</p>
        <TestConfiguration value={f.languages} onChange={(up) => setF((x) => ({ ...x, languages: up(x.languages) }))} />
      </FormSection>

      <div className="flex flex-wrap items-center gap-4 pt-1">
        <Segmented<CourseStatus>
          label="Status"
          size="sm"
          value={f.status}
          onChange={(v) => set('status', v)}
          options={[
            { value: 'DRAFT', label: 'Draft — staff only' },
            { value: 'PUBLISHED', label: 'Published — students see it' },
            ...(course ? [{ value: 'ARCHIVED' as const, label: 'Archived' }] : []),
          ]}
        />
        <TickRow checked={f.takesAttendance} onChange={(v) => set('takesAttendance', v)} label="Attendance" hint="Teachers mark it day by day" />
        {!course && <TickRow checked={f.teachIt} onChange={(v) => set('teachIt', v)} label="I teach this course" hint="Enrols you as its teacher" />}
      </div>
    </Dialog>
  );
}
