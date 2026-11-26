'use client';

/**
 * A course's grades. Staff, three ways: by exercise (each one's hand-ins, marking, average and pass rate → its students →
 * one student's questions), by student (resources done, work handed in — I Do / We Do / You Do on a structure-grid course — marks, average on marked work,
 * exercises passed, attendance → their exercises → questions), and every mark in one grid — each printed through the
 * college’s own report preview (Print / PDF: fields, layout, watermark) or taken as CSV. Students: My grades
 * (MyGradesFlow.tsx), as LMS 10-5-2026's grade book — their exercises with marks and grade → an exercise's questions
 * (?exercise=…) → a question's answer. Numbers count an exercise's best marked try (server grades.ts).
 * MyGrades / MyGradesView / MyExercise below are the earlier student page, no longer shown.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useMemo, useState } from 'react';
import { Button, ButtonLink, Drawer, EmptyState, ErrorState, SearchInput, Segmented, Select, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { seqName, CONTENT, ENROL_STATUS, QTYPE, withSeq, type Content, type CourseDetail, type EnrolStatus, type Phase, type QuestionType } from '@/lib/lms';
import { plainText } from '@/lib/richText';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { printable } from './printable';
import { SeqName, PhaseTag, Stat, Trail, useWords } from './Bits';
import { LMS_GREEN } from './CourseNav';
import { SubmissionDrawer } from './Marking';
import { BranchReport } from './BranchReport';
import { ExerciseReport } from './ExerciseReport';
import { MyGradesFlow } from './MyGradesFlow';
import { ASSESSMENTS, assessmentsLabel, inActivities, StudentReport } from './StudentReport';

type Band = { label: string; from: number; to: number };
/** `answered`: questions answered in the try that counts (the best marked, else the latest). */
/** Questions answered of the exercise's questions ("4 / 5") — the Attempted column of every report. */
export const attemptedOf = (c: Cell | null, x: { questions: number }) => (c ? `${c.answered ?? 0} / ${x.questions}` : `— / ${x.questions}`);

export type Cell = { state: 'MARKED' | 'WAITING' | 'RETURNED'; score: number | null; pct: number | null; passed: boolean | null; band: string | null; tries: number; waiting: boolean; late: boolean; at: string; answered?: number };
export type Exercise = {
  id: string;
  code: string | null;
  title: string;
  /** Assessment 1, 2 … in the course — null for an assignment (server assessmentNumbers). */
  seq?: string | null;
  phase: Phase;
  /** The course's teaching element it belongs to — Learn, Practical, Practice, Test your skills, Assignment … */
  element: string | null;
  kind: string;
  /** QUIZ · PROGRAM · COMBINED · OTHER. */
  content: Content;
  status: string;
  /** When it opens — the By branch report's assessment date. */
  opensAt?: string | null;
  dueAt: string | null;
  total: number;
  questions: number;
  pass: number | null;
  partPass: { quiz: number | null; program: number | null } | null;
  bands: Band[];
  anonymous: boolean;
};
export type ExerciseRow = Exercise & { /** The course tab it's listed under — its own, or for one made without a tab, the tab holding its kind (server activityNamer). */ activity: string; /** Module › Topic — where it sits in the course. */ trail: string[]; students: number; handedIn: number; marked: number; waiting: number; returned: number; average: number | null; highest: number | null; lowest: number | null; passed: number; failed: number; hideNames: boolean };
type PhaseSum = { of: number; handedIn: number; marked: number; average: number | null };
type IDo = { of: number; done: number };
export type StudentRow = { id: string; name: string; number: string | null; /** B.E., MCA … */ degree?: string | null; /** Department code (CSE …). */ branch: string | null; /** "2023–2027". */ batch: string | null; section: string | null; status: EnrolStatus; iDo: IDo; weDo: PhaseSum; youDo: PhaseSum; score: number; outOf: number; average: number | null; passed: number; failed: number; attendance: number | null; lastAt: string | null; cells: Array<Cell | null> };
export type GradesData = { course: { id: string; code: string; title: string }; can: { export: boolean; grade: boolean }; /** The course's tabs that have exercises, in its order. */ activities: string[]; exercises: ExerciseRow[]; students: StudentRow[] };
/** RIGHT · PARTLY · WRONG · UNANSWERED · TO_MARK (by hand, not yet) · ANSWERED (a student's own try, results not out yet). */
type QResult = 'RIGHT' | 'PARTLY' | 'WRONG' | 'UNANSWERED' | 'TO_MARK' | 'ANSWERED';
export type Question = { id: string; n: number; type: QuestionType; prompt: string; difficulty: string | null; marks: number; got: number | null; result: QResult };
type Work = {
  exercise: Exercise;
  student: { id: string; name: string; number: string | null };
  cell: Cell | null;
  attempts: Array<{ attempt: number; status: string; score: number | null; late: boolean; submittedAt: string; submissionId: string }>;
  attempt: { attempt: number; status: string; score: number | null; feedback: string | null; submissionId: string; outcome: { passed: boolean | null; band: string | null } | null; gradedAt: string | null } | null;
  questions: Question[];
};
/** A student's own exercise (My grades → an exercise): marks of a try show once its results are out (`open`). */
export type MyWork = {
  exercise: Omit<Exercise, 'anonymous'> & { opensAt: string | null; showResults: 'AFTER_MARKING' | 'AFTER_DUE' };
  cell: Cell | null;
  attempts: Array<{ attempt: number; status: string; score: number | null; late: boolean; submittedAt: string }>;
  attempt: { attempt: number; status: string; open: boolean; score: number | null; feedback: string | null; outcome: { passed: boolean | null; band: string | null } | null; late: boolean; submittedAt: string; gradedAt: string | null } | null;
  questions: Question[];
};
export type Mine = { iDo: IDo; weDo: PhaseSum; youDo: PhaseSum; score: number; outOf: number; average: number | null; passed: number; failed: number; attendance: number | null; exercises: Array<Omit<Exercise, 'anonymous'> & { opensAt: string | null; cell: Cell | null; feedback: string | null }> };

/** A mark as got / out of — "2 / 4" (column heads name the exercise alone) — or what stands in for one not marked. */
const gotOf = (c: Cell, total: number) => (c.score != null ? `${num(c.score)} / ${total}` : c.state === 'RETURNED' ? 'sent back' : 'waiting');
export const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 100)}%`);
export const num = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 100) / 100}`);
const anon = (id: string) => `Student ${id.slice(-4).toUpperCase()}`;
export const STATE: Record<Cell['state'] | 'NONE', { label: string; tone: string }> = {
  MARKED: { label: 'Marked', tone: 'bg-accent-row text-accent-ink' },
  WAITING: { label: 'Waiting to be marked', tone: 'bg-warn-wash text-warn-text' },
  RETURNED: { label: 'Sent back', tone: 'bg-ask-wash text-ask' },
  NONE: { label: 'Not handed in', tone: 'bg-shell text-ink-3' },
};
const RESULT: Record<QResult, { label: string; tone: string }> = {
  RIGHT: { label: 'Right', tone: 'bg-accent-row text-accent-ink' },
  PARTLY: { label: 'Partly', tone: 'bg-warn-wash text-warn-text' },
  WRONG: { label: 'Wrong', tone: 'bg-danger-wash text-danger' },
  UNANSWERED: { label: 'Not answered', tone: 'bg-shell text-ink-3' },
  TO_MARK: { label: 'To mark', tone: 'bg-ask-wash text-ask' },
  ANSWERED: { label: 'Answered', tone: 'bg-shell text-ink-2' },
};
/** A try's state, in words. */
const TRY_STATE = (status: string) => (status === 'GRADED' ? STATE.MARKED : status === 'RETURNED' ? STATE.RETURNED : STATE.WAITING);

/** The college on a printed page, as `printable` wants it. */
const useCollege = () => useMe().data?.college ?? null;

export function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-115 font-medium', tone)}>{children}</span>;
}
export function Outcome({ passed }: { passed: boolean | null | undefined }) {
  if (passed == null) return <span className="text-ink-4">—</span>;
  return <Pill tone={passed ? 'bg-accent-row text-accent-ink' : 'bg-danger-wash text-danger'}>{passed ? 'Passed' : 'Failed'}</Pill>;
}
/** The course tab an exercise is listed under, by its own name; assessments and assignments in their own colours. */
export function ActivityTag({ x }: { x: { activity: string; kind: string } }) {
  return <Pill tone={x.kind === 'ASSESSMENT' ? 'bg-ask-wash text-ask' : 'bg-accent-row text-accent-ink'}>{x.activity}</Pill>;
}
const passLabel = (e: Exercise) => (e.partPass ? [e.partPass.quiz != null && `MCQ ${e.partPass.quiz}`, e.partPass.program != null && `programs ${e.partPass.program}`].filter(Boolean).join(' · ') : e.pass != null ? `${e.pass} / ${e.total}` : null);

export function download(name: string, rows: Array<Array<string | number | null>>) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export type GradesView = 'exercise' | 'student' | 'grid' | 'branch';
type View = GradesView;
const VIEW_LABEL: Record<View, string> = { exercise: 'By exercise', student: 'By student', grid: 'All marks', branch: 'By department' };

/** `views`: which of the staff views this page shows (Grades: by exercise and all marks; Reports: by student, by exercise, by branch). */
export function GradesTab({ detail, views = ['exercise', 'student', 'grid'], report }: { detail: CourseDetail; views?: View[]; report?: boolean }) {
  return detail.can.seeSubmissions ? <CourseGrades courseId={detail.course.id} views={views} report={report} teachers={detail.course.teachers} /> : <MyGradesFlow courseId={detail.course.id} />;
}

/** `report`: the Reports page (LMS 10-5-2026's Course Report) — no headline tiles; its filter card leads. `teachers`: who the By branch report says conducted the tests. */
function CourseGrades({ courseId, views, report, teachers }: { courseId: string; views: View[]; report?: boolean; teachers?: string[] }) {
  const w = useWords();
  const q = useQuery({ queryKey: ['lms', 'grades', courseId], queryFn: () => api.get<GradesData>(`/lms/courses/${courseId}/grades`) });
  const [view, setView] = useState<View>(views[0]!);
  const [exercise, setExercise] = useState<string | null>(null);
  const [work, setWork] = useState<{ exerciseId: string; userId: string } | null>(null);
  const [marking, setMarking] = useState<string | null>(null);
  if (q.isError) return <ErrorState title="Couldn’t load the grades" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const g = q.data;
  if (!g) return <SkeletonLines rows={8} />;
  if (!g.exercises.length || !g.students.length)
    return (
      <EmptyState compact title={g.exercises.length ? 'No students yet' : 'Nothing published yet'}>
        {g.exercises.length ? 'Enrol students to see their grades here.' : `Published ${w.exercises} show here, with every student’s marks.`}
      </EmptyState>
    );
  const ex = g.exercises.find((x) => x.id === exercise) ?? null;
  const handedIn = g.exercises.reduce((n, x) => n + x.handedIn, 0);
  const waiting = g.exercises.reduce((n, x) => n + x.waiting, 0);
  const averages = g.students.map((s) => s.average).filter((x): x is number => x != null);
  // Inside one exercise: its own cards and its own students, nothing about the course around them — the course's
  // totals and the By exercise / All marks switch are the list's, and All exercises is the way back to them.
  const inOne = view === 'exercise' && !!ex;
  return (
    <div className="flex flex-col gap-4">
      {!report && !inOne && (
      <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Exercises" value={g.exercises.length} note={g.activities.map((a) => `${a} ${g.exercises.filter((x) => x.activity === a).length}`).join(' · ')} />
        <Stat label="Handed in" value={pct(handedIn / (g.exercises.length * g.students.length))} note={`${handedIn} of ${g.exercises.length * g.students.length} expected`} />
        <Stat label="Waiting to be marked" value={waiting} note={waiting ? 'Open an exercise to mark them' : 'All marked'} />
        <Stat label="Average on marked work" value={pct(averages.length ? averages.reduce((a, b) => a + b, 0) / averages.length : null)} note={`Across ${averages.length} student${averages.length === 1 ? '' : 's'} with marks`} />
      </div>
      )}
      {!inOne && views.length > 1 && <Segmented<View> label="Grades view" size="sm" value={view} onChange={(v) => (setView(v), setExercise(null))} options={views.map((v) => ({ value: v, label: VIEW_LABEL[v] }))} />}
      {view === 'exercise' && report ? (
        // Reports → By exercise: LMS 10-5-2026's flow — exercises → one's students → one student's questions, as pages.
        <ExerciseReport g={g} />
      ) : view === 'exercise' ? (
        ex ? (
          <ExerciseStudents g={g} ex={ex} onBack={() => setExercise(null)} onOpen={(userId) => setWork({ exerciseId: ex.id, userId })} />
        ) : (
          <ExerciseList g={g} onOpen={setExercise} />
        )
      ) : view === 'student' ? (
        <StudentReport g={g} onWork={(exerciseId, userId) => setWork({ exerciseId, userId })} />
      ) : view === 'branch' ? (
        <BranchReport g={g} teachers={teachers} />
      ) : (
        <MarksGrid g={g} onOpen={(exerciseId, userId) => setWork({ exerciseId, userId })} />
      )}
      {work && <WorkDrawer courseId={courseId} {...work} canMark={g.can.grade} onMark={setMarking} onClose={() => setWork(null)} />}
      {marking && <SubmissionDrawer id={marking} onClose={() => setMarking(null)} />}
    </div>
  );
}

/**
 * Where an exercise sits, as breadcrumbs: the course, its module, its topic, and — picked out — the teaching element it
 * was filed under, which is the one you came in through. The crumbs read like the page's own, so this screen says where
 * it is even though it was opened from a list rather than walked to.
 */
function Where({ course, trail, element }: { course: string; trail: string[]; element: string | null }) {
  const crumbs = [course, ...trail].filter(Boolean);
  if (!crumbs.length && !element) return null;
  return (
    <nav aria-label="Where this exercise sits" title={[...crumbs, element].filter(Boolean).join(' › ')} className="flex min-w-0 flex-wrap items-center gap-1.5 text-12">
      {crumbs.map((c, i) => (
        <Fragment key={`${c}-${i}`}>
          {i > 0 && <Icon name="chevRight" size={11} className="shrink-0 text-ink-5" aria-hidden />}
          <span className={cx('max-w-[260px] truncate', i === crumbs.length - 1 && !element ? 'font-semibold text-ink' : 'text-ink-3')} title={c}>
            {c}
          </span>
        </Fragment>
      ))}
      {element && (
        <>
          {crumbs.length > 0 && <Icon name="chevRight" size={11} className="shrink-0 text-ink-5" aria-hidden />}
          <span aria-current="page" className="shrink-0 rounded-6 bg-accent-wash px-2 py-0.5 font-semibold text-accent-ink">
            {element}
          </span>
        </>
      )}
    </nav>
  );
}

/** The columns the by-exercise table prints. */
const EXERCISE_COLUMNS = [
  { key: 'code', label: 'Code' },
  { key: 'title', label: 'Exercise' },
  { key: 'phase', label: 'Activity' },
  { key: 'where', label: 'Where' },
  { key: 'questions', label: 'Questions', num: true },
  { key: 'pass', label: 'Pass mark' },
  { key: 'students', label: 'Students', num: true },
  { key: 'handedIn', label: 'Handed in', num: true },
  { key: 'marked', label: 'Marked', num: true },
  { key: 'waiting', label: 'Waiting', num: true },
  { key: 'total', label: 'Out of', num: true },
  { key: 'average', label: 'Average', num: true },
  { key: 'highest', label: 'Highest', num: true },
  { key: 'lowest', label: 'Lowest', num: true },
  { key: 'passed', label: 'Passed', num: true },
  { key: 'failed', label: 'Failed', num: true },
];


function ExerciseList({ g, onOpen }: { g: GradesData; onOpen: (id: string) => void }) {
  const w = useWords();
  const [search, setSearch] = useState('');
  const [activity, setActivity] = useState<string>('ALL');
  const t = search.trim().toLowerCase();
  const act = activity;
  // Beside the course's tabs, Assessment: every assessment, whichever tab holds it.
  const hasAssessments = g.exercises.some((x) => x.kind === 'ASSESSMENT');
  const rows = g.exercises.filter((x) => (act === 'ALL' || inActivities(x, [act])) && (!t || `${x.code ?? ''} ${x.title}`.toLowerCase().includes(t)));
  // The same rows on the college's own report page (components/reports) — columns, layout, branding and watermark.
  const [printing, setPrinting] = useState(false);
  const college = useCollege();
  const print = useMemo(
    () =>
      printable({
        id: 'lms-grades-by-exercise',
        title: `${g.course.code} — marks by exercise`,
        columns: EXERCISE_COLUMNS,
        rows: rows.map((x) => ({
          code: x.code,
          title: withSeq(x),
          phase: x.activity,
          where: x.trail.join(' › ') || null,
          questions: x.questions,
          pass: passLabel(x),
          students: x.students,
          handedIn: x.handedIn,
          marked: x.marked,
          waiting: x.waiting,
          total: x.total,
          average: x.average == null ? null : pct(x.average),
          highest: x.highest,
          lowest: x.lowest,
          passed: x.pass != null || x.partPass ? x.passed : null,
          failed: x.pass != null || x.partPass ? x.failed : null,
        })),
        filters: [act === 'ALL' ? null : act === ASSESSMENTS ? assessmentsLabel(g.activities) : act, t ? `“${search.trim()}”` : null].filter(Boolean).join(' · '),
        counts: `${rows.length} exercise${rows.length === 1 ? '' : 's'}`,
        summary: [
          ['Exercises', rows.length],
          ['Handed in', rows.reduce((n, x) => n + x.handedIn, 0)],
          ['Marked', rows.reduce((n, x) => n + x.marked, 0)],
          ['Waiting', rows.reduce((n, x) => n + x.waiting, 0)],
        ],
        filename: `${g.course.code}-marks-by-exercise`,
        rowNoun: ['exercise', 'exercises'],
        empty: 'No exercises yet.',
        nameKey: 'title',
        college,
        meta: g.course.title,
      }),
    [g, rows, act, search, t, college],
  );
  const exportCsv = () =>
    download(`${g.course.code}-grades-by-exercise.csv`, [
      ['Code', 'Exercise', 'Activity', 'Where', 'Questions', 'Marks', 'Pass mark', 'Students', 'Handed in', 'Marked', 'Waiting', 'Average %', 'Highest', 'Lowest', 'Passed', 'Failed'],
      ...rows.map((x) => [x.code, x.title, x.activity, x.trail.join(' › '), x.questions, x.total, passLabel(x), x.students, x.handedIn, x.marked, x.waiting, x.average == null ? '' : Math.round(x.average * 100), x.highest, x.lowest, x.pass != null || x.partPass ? x.passed : '', x.pass != null || x.partPass ? x.failed : '']),
    ]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} label="Search exercises" placeholder="Search code or name" className="h-8 w-[220px]" />
        {(g.activities.length > 1 || hasAssessments) && <Segmented<string> label="Activity" size="sm" value={activity} onChange={setActivity} options={[{ value: 'ALL', label: 'All' }, ...g.activities.map((a) => ({ value: a, label: a })), ...(hasAssessments ? [{ value: ASSESSMENTS, label: assessmentsLabel(g.activities) }] : [])]} />}
        <span className="ml-auto flex items-center gap-2">
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" disabled={!rows.length} onClick={exportCsv}>
              Export CSV
            </Button>
          )}
          <Button size="sm" variant="ghost" icon="file" disabled={!rows.length} onClick={() => setPrinting(true)}>
            Print / PDF
          </Button>
        </span>
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[860px] text-13">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
              <th className="px-3 py-2 font-medium">Exercise</th>
              <th className="px-3 py-2 text-right font-medium">Questions</th>
              <th className="px-3 py-2 text-right font-medium">Marks</th>
              <th className="px-3 py-2 font-medium">Handed in</th>
              <th className="px-3 py-2 text-right font-medium">Waiting</th>
              <th className="px-3 py-2 text-right font-medium">Average</th>
              <th className="px-3 py-2 font-medium">Passed / failed</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} onClick={() => onOpen(x.id)} className="cursor-pointer border-b border-line-soft last:border-0 hover:bg-subtle">
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <ActivityTag x={x} />
                    <span className="flex min-w-0 flex-col">
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span title={x.title} className="truncate font-medium text-ink">{x.title}</span>
                        <SeqName n={x.seq} className="text-12" />
                      </span>
                      {/* Where it sits in the course — Module › Topic › the element it was filed under. */}
                      {x.trail.length > 0 && <Trail items={x.trail} keep={2} className="text-11!" />}
                      <span className="num text-12 text-ink-3">
                        {[x.code, x.status === 'INACTIVE' ? 'Inactive' : x.status === 'CLOSED' ? 'Closed' : null, x.dueAt ? `due ${fmt.day(x.dueAt)}` : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="num px-3 py-2 text-right text-ink-2">{x.questions || '—'}</td>
                <td className="num px-3 py-2 text-right text-ink-2">{x.total}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-shell">
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${x.students ? (x.handedIn / x.students) * 100 : 0}%` }} />
                    </span>
                    <span className="num text-12 text-ink-2">
                      {x.handedIn}/{x.students}
                    </span>
                  </span>
                </td>
                <td className={cx('num px-3 py-2 text-right', x.waiting ? 'font-medium text-warn-text' : 'text-ink-4')}>{x.waiting || '—'}</td>
                <td className="num px-3 py-2 text-right font-medium text-ink">{pct(x.average)}</td>
                <td className="num px-3 py-2 text-12 text-ink-2">{x.pass != null || x.partPass ? `${x.passed} passed · ${x.failed} failed` : <span className="text-ink-4">No pass mark</span>}</td>
                <td className="px-2 text-ink-4">
                  <Icon name="chevRight" size={14} />
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="px-3 py-5 text-center text-12 text-ink-3">
                  No exercises match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type Filter = 'ALL' | 'MARKED' | 'WAITING' | 'RETURNED' | 'NONE' | 'PASSED' | 'FAILED';

function ExerciseStudents({ g, ex, onBack, onOpen }: { g: GradesData; ex: ExerciseRow; onBack: () => void; onOpen: (userId: string) => void }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const j = g.exercises.indexOf(ex);
  const hasPass = ex.pass != null || !!ex.partPass;
  const name = (s: StudentRow) => (ex.hideNames ? anon(s.id) : s.name);
  const all = g.students.map((s) => ({ s, c: s.cells[j] ?? null }));
  const t = search.trim().toLowerCase();
  const rows = all.filter(({ s, c }) => {
    if (t && !(`${name(s)} ${ex.hideNames ? '' : (s.number ?? '')}`.toLowerCase().includes(t))) return false;
    if (filter === 'NONE') return !c;
    if (filter === 'PASSED') return c?.passed === true;
    if (filter === 'FAILED') return c?.passed === false;
    if (filter === 'WAITING') return !!c?.waiting;
    if (filter !== 'ALL') return c?.state === filter;
    return true;
  });
  const count = (f: Filter) => all.filter(({ c }) => (f === 'NONE' ? !c : f === 'PASSED' ? c?.passed === true : f === 'FAILED' ? c?.passed === false : f === 'WAITING' ? !!c?.waiting : c?.state === f)).length;
  const [printing, setPrinting] = useState(false);
  const college = useCollege();
  const print = useMemo(
    () =>
      printable({
        id: 'lms-grades-one-exercise',
        // 2: S. No. · Roll No. · Name of the Student · Branch · Section · Batch, as every student sheet.
        fieldsVersion: 2,
        title: `${ex.code ? `${ex.code} — ` : ''}${withSeq(ex)}`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'number', label: 'Roll No.' },
          { key: 'name', label: 'Name of the Student' },
          { key: 'branch', label: 'Department' },
          { key: 'section', label: 'Section' },
          { key: 'batch', label: 'Batch' },
          { key: 'state', label: 'Status' },
          { key: 'tries', label: 'Tries', num: true },
          { key: 'at', label: 'Handed in' },
          { key: 'late', label: 'Late' },
          { key: 'score', label: `Score (/${ex.total})`, num: true },
          { key: 'pct', label: '%', num: true },
          { key: 'band', label: 'Grade' },
          { key: 'result', label: 'Result' },
        ],
        rows: rows.map(({ s, c }, i) => ({
          sno: i + 1,
          number: ex.hideNames ? null : s.number,
          name: name(s),
          branch: ex.hideNames ? null : s.branch,
          section: ex.hideNames ? null : s.section,
          batch: ex.hideNames ? null : s.batch,
          state: STATE[c?.state ?? 'NONE'].label,
          tries: c?.tries ?? 0,
          at: c ? fmt.date(c.at) : null,
          late: c?.late ? 'Late' : null,
          score: c?.score ?? null,
          pct: c?.pct == null ? null : pct(c.pct),
          band: c?.band ?? null,
          result: c?.passed == null ? null : c.passed ? 'Passed' : 'Failed',
        })),
        filters: [filter === 'ALL' ? null : filter === 'PASSED' ? 'Passed' : filter === 'FAILED' ? 'Failed' : STATE[filter].label, t ? `“${search.trim()}”` : null].filter(Boolean).join(' · '),
        counts: `${rows.length} student${rows.length === 1 ? '' : 's'}`,
        summary: [
          ['Handed in', `${ex.handedIn}/${ex.students}`],
          ['Marked', ex.marked],
          ['Average', pct(ex.average)],
          ['Out of', ex.total],
        ],
        filename: `${g.course.code}-${ex.code ?? 'exercise'}-marks`,
        rowNoun: ['student', 'students'],
        empty: 'Nobody has handed this in yet.',
        nameKey: 'name',
        college,
        meta: `${g.course.code} · ${g.course.title}`,
      }),
    [g, ex, rows, filter, search, t, college],
  );
  const exportCsv = () =>
    download(`${g.course.code}-${ex.code ?? 'exercise'}-grades.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', 'Status', 'Tries', 'Handed in', 'Late', `Score (/${ex.total})`, '%', 'Grade', 'Result'],
      ...rows.map(({ s, c }, i) => [i + 1, ex.hideNames ? '' : s.number, name(s), ex.hideNames ? '' : s.branch, ex.hideNames ? '' : s.section, ex.hideNames ? '' : s.batch, STATE[c?.state ?? 'NONE'].label, c?.tries ?? 0, c ? fmt.dayTime(c.at) : '', c?.late ? 'Late' : '', c?.score ?? '', c?.pct == null ? '' : Math.round(c.pct * 100), c?.band ?? '', c?.passed == null ? '' : c.passed ? 'Passed' : 'Failed']),
    ]);
  return (
    <div className="flex flex-col gap-3">
      {/* Which module and topic it sits under, and the element it was filed as — the way in was a list, not a page. */}
      <Where course={g.course.title} trail={ex.trail} element={ex.activity} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" icon="chevLeft" onClick={onBack}>
          All exercises
        </Button>
        <ActivityTag x={ex} />
        <span className="text-14 font-semibold text-ink">
          {ex.code && <span className="num mr-1.5 font-normal text-ink-3">{ex.code}</span>}
          {ex.title} <SeqName n={ex.seq} />
        </span>
        <span className="text-12 text-ink-3">
          {[`${ex.total} marks`, ex.questions ? `${ex.questions} question${ex.questions === 1 ? '' : 's'}` : null, passLabel(ex) ? `pass ${passLabel(ex)}` : null, ex.bands.length ? `grades ${ex.bands.map((b) => b.label).join(' / ')}` : null].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Handed in" value={`${ex.handedIn}/${ex.students}`} note={ex.returned ? `${ex.returned} sent back` : undefined} />
        <Stat label="Marked" value={ex.marked} note={ex.waiting ? `${ex.waiting} waiting` : 'None waiting'} />
        <Stat label="Average" value={pct(ex.average)} />
        <Stat label="Highest / lowest" value={ex.highest == null ? '—' : `${num(ex.highest)} / ${num(ex.lowest)}`} note={`Out of ${ex.total}`} />
        <Stat label="Passed" value={hasPass ? `${ex.passed}/${ex.marked}` : '—'} note={hasPass ? `${ex.failed} failed` : 'No pass mark set'} />
      </div>
      {ex.hideNames && <p className="rounded-8 bg-shell px-3 py-2 text-12 text-ink-2">Marked anonymously — names show once every hand-in is marked.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} label="Search students" placeholder="Search" className="h-8 w-[200px]" />
        <Select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="w-[200px]">
          <option value="ALL">Everyone ({all.length})</option>
          <option value="MARKED">Marked ({count('MARKED')})</option>
          <option value="WAITING">Waiting to be marked ({count('WAITING')})</option>
          <option value="RETURNED">Sent back ({count('RETURNED')})</option>
          <option value="NONE">Not handed in ({count('NONE')})</option>
          {hasPass && <option value="PASSED">Passed ({count('PASSED')})</option>}
          {hasPass && <option value="FAILED">Failed ({count('FAILED')})</option>}
        </Select>
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" icon="file" disabled={!rows.length} onClick={() => setPrinting(true)}>
            Print / PDF
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
          )}
        </span>
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[820px] text-13">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
              <th className="px-3 py-2 font-medium">Student</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Tries</th>
              <th className="px-3 py-2 font-medium">Handed in</th>
              <th className="px-3 py-2 text-right font-medium">Score</th>
              <th className="px-3 py-2 text-right font-medium">%</th>
              <th className="px-3 py-2 font-medium">Grade</th>
              <th className="px-3 py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, c }) => (
              <tr key={s.id} onClick={() => onOpen(s.id)} className="cursor-pointer border-b border-line-soft last:border-0 hover:bg-subtle">
                <td className="px-3 py-2">
                  <span className="flex flex-col">
                    <span className="font-medium text-ink">{name(s)}</span>
                    {!ex.hideNames && <span className="num text-12 text-ink-3">{[s.number, s.branch, s.section ? `Sec ${s.section}` : null, s.batch].filter(Boolean).join(' · ')}</span>}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span className="flex flex-wrap items-center gap-1">
                    <Pill tone={STATE[c?.state ?? 'NONE'].tone}>{STATE[c?.state ?? 'NONE'].label}</Pill>
                    {c?.state === 'MARKED' && c.waiting && <Pill tone={STATE.WAITING.tone}>New try waiting</Pill>}
                  </span>
                </td>
                <td className="num px-3 py-2 text-right text-ink-2">{c?.tries ?? '—'}</td>
                <td className="num px-3 py-2 text-12 text-ink-2">
                  {c ? fmt.dayTime(c.at) : '—'}
                  {c?.late && <span className="ml-1.5 rounded-full bg-warn-wash px-1.5 text-11 font-medium text-warn-text">Late</span>}
                </td>
                <td className="num px-3 py-2 text-right font-medium text-ink">{c?.score != null ? `${num(c.score)}/${ex.total}` : '—'}</td>
                <td className="num px-3 py-2 text-right text-ink-2">{pct(c?.pct)}</td>
                <td className="px-3 py-2 text-12 text-ink-2">{c?.band ?? '—'}</td>
                <td className="px-3 py-2">
                  <Outcome passed={c?.passed} />
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="px-3 py-5 text-center text-12 text-ink-3">
                  No students match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-12 text-ink-3">Click a student for their answers question by question. Their best marked try counts.</p>
    </div>
  );
}

function MarksGrid({ g, onOpen }: { g: GradesData; onOpen: (exerciseId: string, userId: string) => void }) {
  const w = useWords();
  const max = g.exercises.reduce((n, x) => n + x.total, 0);
  // One column per exercise, so the preview lets the college leave some out and pick the page size.
  const [printing, setPrinting] = useState(false);
  const college = useCollege();
  const print = useMemo(
    () =>
      printable({
        id: 'lms-marks-grid',
        // 2: S. No. · Roll No. · Name of the Student · Branch · Section · Batch, as every student sheet.
        fieldsVersion: 2,
        title: `${g.course.code} — marks`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'number', label: 'Roll No.' },
          { key: 'name', label: 'Name of the Student' },
          { key: 'branch', label: 'Department' },
          { key: 'section', label: 'Section' },
          { key: 'batch', label: 'Batch' },
          ...g.exercises.map((x, j) => ({ key: `e${j}`, label: seqName(x) ?? x.code ?? x.title, num: true })),
          { key: 'score', label: 'Total', num: true },
        ],
        rows: g.students.map((s, i) => ({
          sno: i + 1,
          number: s.number,
          name: s.name,
          branch: s.branch,
          section: s.section,
          batch: s.batch,
          ...Object.fromEntries(s.cells.map((c, j) => [`e${j}`, c ? gotOf(c, g.exercises[j]!.total) : null])),
          score: `${num(s.score)} / ${max}`,
        })),
        counts: `${g.students.length} student${g.students.length === 1 ? '' : 's'} · ${g.exercises.length} exercise${g.exercises.length === 1 ? '' : 's'}`,
        summary: [
          ['Students', g.students.length],
          ['Exercises', g.exercises.length],
          ['Out of', max],
        ],
        filename: `${g.course.code}-marks`,
        rowNoun: ['student', 'students'],
        empty: 'Nobody is enrolled yet.',
        nameKey: 'name',
        orientation: 'landscape',
        college,
        meta: g.course.title,
      }),
    [g, max, college],
  );
  const exportCsv = () =>
    download(`${g.course.code}-marks.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', ...g.exercises.map((x) => `${x.activity}: ${x.code ? `${x.code} ` : ''}${withSeq(x)}`), 'Total'],
      ...g.students.map((s, i) => [i + 1, s.number, s.name, s.branch, s.section, s.batch, ...s.cells.map((c, j) => (c ? gotOf(c, g.exercises[j]!.total) : '')), `${num(s.score)} / ${max}`]),
    ]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-12 text-ink-3">Best marked try of each exercise. Click a mark for the answers.</span>
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" icon="file" disabled={!g.students.length} onClick={() => setPrinting(true)}>
            Print / PDF
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
          )}
        </span>
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full text-13">
          <thead>
            <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
              <th className="sticky left-0 z-[1] min-w-[200px] bg-subtle px-3 py-2 font-medium">Student</th>
              {g.exercises.map((x) => (
                <th key={x.id} className="max-w-[140px] px-3 py-2 text-right font-medium" title={withSeq(x)}>
                  <span className="block truncate">{seqName(x) ?? x.code ?? x.title}</span>
                  {/* Its tab, when the name doesn't already say it (Assessment 3 — under Test your skill). */}
                  {!x.seq?.startsWith(x.activity) && <span className="block truncate font-normal text-ink-4">{x.activity}</span>}
                </th>
              ))}
              <th className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {g.students.map((s) => (
              <tr key={s.id} className="border-b border-line-soft last:border-0">
                <td className="sticky left-0 z-[1] bg-white px-3 py-2">
                  <span className="block truncate font-medium text-ink">{s.name}</span>
                  <span className="num text-12 text-ink-3">{[s.number, s.branch, s.section ? `Sec ${s.section}` : null, s.batch].filter(Boolean).join(' · ')}</span>
                </td>
                {s.cells.map((c, j) => (
                  <td key={j} className="num whitespace-nowrap px-3 py-2 text-right">
                    {c ? (
                      <button type="button" onClick={() => onOpen(g.exercises[j]!.id, s.id)} className={cx('rounded-6 px-1.5 hover:bg-shell', c.score != null ? (c.passed === false ? 'text-danger' : 'text-ink') : 'text-12 text-warn-text')}>
                        {gotOf(c, g.exercises[j]!.total)}
                      </button>
                    ) : (
                      <span className="text-ink-4">—</span>
                    )}
                  </td>
                ))}
                <td className="num whitespace-nowrap px-3 py-2 text-right font-medium text-ink">
                  {num(s.score)} / {max}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function WorkDrawer({ courseId, exerciseId, userId, canMark, onMark, onClose }: { courseId: string; exerciseId: string; userId: string; canMark: boolean; onMark: (submissionId: string) => void; onClose: () => void }) {
  const [attempt, setAttempt] = useState<number | undefined>();
  const q = useQuery({ queryKey: ['lms', 'grades', courseId, 'work', exerciseId, userId, attempt ?? 'best'], queryFn: () => api.get<Work>(`/lms/courses/${courseId}/grades/${exerciseId}/students/${userId}`, { attempt }) });
  const w = q.data;
  return (
    <Drawer
      open
      onClose={onClose}
      confirmDiscard={false}
      width={760}
      title={w ? `${w.student.name} — ${w.exercise.title}` : 'Loading…'}
      subtitle={w ? [w.student.number, w.exercise.code, `${w.exercise.total} marks`, passLabel(w.exercise) ? `pass ${passLabel(w.exercise)}` : null].filter(Boolean).join(' · ') : undefined}
      footer={
        w?.attempt && canMark ? (
          <Button variant="primary" icon="edit" onClick={() => onMark(w.attempt!.submissionId)}>
            {w.attempt.status === 'SUBMITTED' ? 'Mark this hand-in' : 'Open the hand-in'}
          </Button>
        ) : undefined
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !w ? (
        <SkeletonLines rows={6} />
      ) : !w.attempt ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">Not handed in.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {w.attempts.length > 1 && (
              <Select aria-label="Try" value={String(w.attempt.attempt)} onChange={(e) => setAttempt(Number(e.target.value))} className="w-[230px]">
                {w.attempts.map((x) => (
                  <option key={x.attempt} value={x.attempt}>
                    Try {x.attempt} — {x.score != null ? `${num(x.score)}/${w.exercise.total}` : x.status === 'RETURNED' ? 'sent back' : 'waiting'}
                  </option>
                ))}
              </Select>
            )}
            <Pill tone={w.attempt.status === 'GRADED' ? STATE.MARKED.tone : w.attempt.status === 'RETURNED' ? STATE.RETURNED.tone : STATE.WAITING.tone}>{w.attempt.status === 'GRADED' ? 'Marked' : w.attempt.status === 'RETURNED' ? 'Sent back' : 'Waiting to be marked'}</Pill>
            {w.attempt.score != null && (
              <span className="num text-14 font-semibold text-ink">
                {num(w.attempt.score)} / {w.exercise.total} <span className="font-normal text-ink-3">({pct(w.exercise.total ? w.attempt.score / w.exercise.total : null)})</span>
              </span>
            )}
            {w.attempt.outcome?.band && <Pill tone="bg-shell text-ink-2">{w.attempt.outcome.band}</Pill>}
            {w.attempt.outcome?.passed != null && <Outcome passed={w.attempt.outcome.passed} />}
          </div>
          {w.attempt.feedback && (
            <div className="rounded-10 border border-line-soft bg-subtle px-3 py-2 text-13 text-ink-2">
              <span className="block text-12 font-medium text-ink-3">Feedback</span>
              <span className="whitespace-pre-wrap">{w.attempt.feedback}</span>
            </div>
          )}
          {w.questions.length ? (
            <QuestionTable questions={w.questions} />
          ) : (
            <p className="text-12 text-ink-3">An assignment without questions — marked as a whole.</p>
          )}
        </>
      )}
      </div>
    </Drawer>
  );
}

/** One try's questions: the marks each got, and right / partly / wrong. `mine`: the student's own, in words for them. */
export function QuestionTable({ questions, mine }: { questions: Question[]; mine?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-10 border border-card bg-white">
      <table className="w-full min-w-[600px] text-13">
        <thead>
          <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
            <th className="w-[36px] px-3 py-2 font-medium">#</th>
            <th className="px-3 py-2 font-medium">Question</th>
            <th className="px-3 py-2 font-medium">Difficulty</th>
            <th className="px-3 py-2 text-right font-medium">Marks</th>
            <th className="px-3 py-2 font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {questions.map((x) => (
            <tr key={x.id} className="border-b border-line-soft last:border-0">
              <td className="num px-3 py-2 text-12 text-ink-4">{x.n}</td>
              <td className="max-w-[340px] px-3 py-2">
                <span className="flex flex-col">
                  <span className="line-clamp-2 text-ink">{plainText(x.prompt)}</span>
                  <span className="text-12 text-ink-3">{QTYPE[x.type]?.label ?? x.type}</span>
                </span>
              </td>
              <td className="px-3 py-2 text-12 text-ink-2">{x.difficulty ? x.difficulty[0] + x.difficulty.slice(1).toLowerCase() : '—'}</td>
              <td className="num px-3 py-2 text-right font-medium text-ink">
                {x.got != null ? num(x.got) : '—'}
                <span className="font-normal text-ink-4">/{x.marks}</span>
              </td>
              <td className="px-3 py-2">
                <Pill tone={RESULT[x.result].tone}>{mine && x.result === 'TO_MARK' ? 'Waiting to be marked' : RESULT[x.result].label}</Pill>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** My grades' soft colours: done and passed green, waiting amber, failed red, sent back blue, nothing yet grey. */
const SOFT = {
  green: 'bg-[#E7F3E4] text-[#1F6B2E]',
  amber: 'bg-[#FDF1DC] text-[#94590A]',
  red: 'bg-[#FDECEA] text-[#B42318]',
  blue: 'bg-ask-wash text-ask',
  grey: 'bg-[#F1F1EE] text-ink-3',
};
/** Where a student's own work stands, in their words. */
const MY_STATE: Record<Cell['state'] | 'NONE', { label: string; tone: string }> = {
  MARKED: { label: 'Marked', tone: SOFT.green },
  WAITING: { label: 'Awaiting marking', tone: SOFT.amber },
  RETURNED: { label: 'Sent back', tone: SOFT.blue },
  NONE: { label: 'Not handed in', tone: SOFT.grey },
};
/** An exercise by what's in it: MCQ, programs, both, or written answers and files. */
const CONTENT_ICON: Record<Content, IconName> = { QUIZ: 'quiz', PROGRAM: 'squareCode', COMBINED: 'laptop', OTHER: 'file' };
type MyRow = Mine['exercises'][number];

function SoftPill({ tone, title, children }: { tone: string; title?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={cx('inline-flex h-[26px] shrink-0 items-center whitespace-nowrap rounded-[7px] px-2.5 text-[13.5px] font-medium', tone)}>
      {children}
    </span>
  );
}
/** Nothing to show (yet): a dash — never a zero that isn't one. */
const Dash = () => (
  <span className="text-ink-4" aria-label="None">
    —
  </span>
);
/** Score: the best marked try over the exercise's marks, and its percent. */
function MyScore({ x }: { x: MyRow }) {
  if (x.cell?.score == null) return <Dash />;
  return (
    <span className="num inline-flex items-baseline gap-3 whitespace-nowrap">
      <b className="font-semibold text-ink">
        {num(x.cell.score)} / {x.total}
      </b>
      <span className="text-ink-3">{pct(x.cell.pct)}</span>
    </span>
  );
}
/** Result: passed or failed against the pass mark, and the grade band — once marked. */
function MyResult({ x }: { x: MyRow }) {
  const c = x.cell;
  if (!c || (c.passed == null && !c.band)) return <Dash />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {c.passed != null && <SoftPill tone={c.passed ? SOFT.green : SOFT.red}>{c.passed ? 'Passed' : 'Failed'}</SoftPill>}
      {c.band && <SoftPill tone={SOFT.grey}>{c.band}</SoftPill>}
    </span>
  );
}
const stateOf = (x: MyRow) => MY_STATE[x.cell?.state ?? 'NONE'];
/** Marked, with a later try still waiting: said on hover. */
const stateHint = (x: MyRow) => (x.cell?.state === 'MARKED' && x.cell.waiting ? 'A later try is awaiting marking' : undefined);

/** One of a student's summary numbers: an icon and its name, then the value (a dash when there's none). */
function Fact({ icon, label, value, note, warn }: { icon: IconName; label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 px-5 max-[560px]:py-3">
      <span className="flex items-center gap-2.5 text-[14.5px] text-ink">
        <Icon name={icon} size={19} strokeWidth={1.6} className="shrink-0 text-ink-2" />
        <span className="truncate">{label}</span>
      </span>
      <span className={cx('num text-[22px] font-semibold leading-tight', warn ? 'text-danger' : value === '—' ? 'text-ink-4' : 'text-ink')}>{value}</span>
      {note && <span className={cx('text-12', warn ? 'text-danger' : 'text-ink-3')}>{note}</span>}
    </div>
  );
}

/**
 * A student's work of one kind (assignments, or assessments) — a table on a wide screen: the exercise (its icon, title
 * and code), when it's due, the pass mark, where the marking stands, their score and the result; each row opens the
 * exercise's own page (?exercise=…). On a phone, the same as a card each.
 */
function MyWorkTable({ title, col, rows, hrefOf }: { title: string; col: string; rows: MyRow[]; hrefOf: (id: string) => string }) {
  const router = useRouter();
  const due = (x: MyRow) => (x.dueAt ? fmt.dayTime(x.dueAt) : 'No due date');
  const sub = (x: MyRow) => x.code ?? CONTENT[x.content]?.label ?? '';
  // What's in it decides its icon (an older answer without it: a page).
  const icon = (x: MyRow) => CONTENT_ICON[x.content] ?? 'file';
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h2 className="text-[24px] font-semibold leading-tight tracking-[-0.015em] text-ink">{title}</h2>
      <div className="overflow-hidden rounded-[10px] border border-[#E6E5E1] bg-white max-[760px]:hidden">
        <table className="w-full table-fixed text-[14px]">
          <colgroup>
            <col className="w-[32%]" />
            <col className="w-[15%]" />
            <col className="w-[11%]" />
            <col className="w-[16%]" />
            <col className="w-[14%]" />
            <col className="w-[9%]" />
            <col className="w-[3%] min-w-[40px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-[#ECEBE7] bg-[#FAFAF8] text-left text-ink">
              <th scope="col" className="px-5 py-3 font-semibold">
                {col}
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Due
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Pass mark
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Marking status
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Score
              </th>
              <th scope="col" className="px-3 py-3 font-semibold">
                Result
              </th>
              <th scope="col" className="py-3">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const href = hrefOf(x.id);
              const st = stateOf(x);
              const pass = passLabel({ ...x, anonymous: false });
              return (
                <tr
                  key={x.id}
                  // The whole row opens it for a mouse; the title is the link a keyboard reaches.
                  onClick={(e) => !(e.target as HTMLElement).closest('a') && router.push(href)}
                  className="cursor-pointer border-b border-[#F0EFEB] align-middle transition-colors last:border-0 hover:bg-[#FAFAF8]"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3.5">
                      <Icon name={icon(x)} size={26} strokeWidth={1.5} className="shrink-0" style={{ color: LMS_GREEN }} />
                      <div className="flex min-w-0 flex-col">
                        <Link href={href} className="truncate rounded-[4px] font-semibold text-ink outline-none hover:underline hover:underline-offset-2 focus-visible:shadow-focus" title={x.title}>
                          {x.title}
                        </Link>
                        <span className="num truncate text-[13.5px] text-ink-3">{sub(x)}</span>
                        {x.feedback && (
                          <span className="truncate text-12 italic text-ink-3" title={x.feedback}>
                            “{x.feedback}”
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="num px-3 py-3 text-ink-2">{due(x)}</td>
                  <td className="num px-3 py-3 font-semibold text-ink">{pass ?? <Dash />}</td>
                  <td className="px-3 py-3">
                    <SoftPill tone={st.tone} title={stateHint(x)}>
                      {st.label}
                    </SoftPill>
                  </td>
                  <td className="px-3 py-3">
                    <MyScore x={x} />
                  </td>
                  <td className="px-3 py-3">
                    <MyResult x={x} />
                  </td>
                  <td className="py-3 pr-4 text-right">
                    <Icon name="chevRight" size={17} strokeWidth={1.8} className="inline-block text-ink-3" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="hidden flex-col gap-2.5 max-[760px]:flex">
        {rows.map((x) => {
          const st = stateOf(x);
          const pass = passLabel({ ...x, anonymous: false });
          return (
            <li key={x.id}>
              <Link href={hrefOf(x.id)} className="flex flex-col gap-3 rounded-[10px] border border-[#E6E5E1] bg-white p-4 outline-none transition-colors hover:bg-[#FAFAF8] focus-visible:shadow-focus">
                <span className="flex items-center gap-3">
                  <Icon name={icon(x)} size={24} strokeWidth={1.5} className="shrink-0" style={{ color: LMS_GREEN }} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold text-ink [overflow-wrap:anywhere]">{x.title}</span>
                    <span className="num text-[13.5px] text-ink-3">{sub(x)}</span>
                  </span>
                  <Icon name="chevRight" size={17} strokeWidth={1.8} className="shrink-0 text-ink-3" />
                </span>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13.5px]">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-ink-3">Due</dt>
                    <dd className="num text-ink">{due(x)}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-ink-3">Pass mark</dt>
                    <dd className="num font-semibold text-ink">{pass ?? <Dash />}</dd>
                  </div>
                  <div className="flex flex-col items-start gap-1">
                    <dt className="text-ink-3">Marking status</dt>
                    <dd>
                      <SoftPill tone={st.tone} title={stateHint(x)}>
                        {st.label}
                      </SoftPill>
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1">
                    <dt className="text-ink-3">Score</dt>
                    <dd>
                      <MyScore x={x} />
                    </dd>
                  </div>
                  <div className="col-span-2 flex flex-col items-start gap-1">
                    <dt className="text-ink-3">Result</dt>
                    <dd>
                      <MyResult x={x} />
                    </dd>
                  </div>
                </dl>
                {x.feedback && <span className="line-clamp-2 text-12 italic text-ink-3">“{x.feedback}”</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * A student's My grades: three panels — their average on marked work (a try waiting to be marked doesn't count, so it
 * never pulls the average down), their assessments handed in with how the marking stands, and their resources,
 * assignments and attendance — then their work, a table for each kind. Opening one: its own page (?exercise=…).
 */
function MyGrades({ courseId }: { courseId: string }) {
  const w = useWords();
  const pathname = usePathname();
  const open = useSearchParams().get('exercise');
  const q = useQuery({ queryKey: ['lms', 'grades', courseId, 'mine'], queryFn: () => api.get<Mine>(`/lms/courses/${courseId}/grades/mine`) });
  // An exercise picked: its own page, at ?exercise=… (Back and a reload keep it).
  if (open) return <MyExercise key={open} courseId={courseId} id={open} back={pathname} />;
  if (q.isError) return <ErrorState title="Couldn’t load your grades" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const m = q.data;
  if (!m) return <SkeletonLines rows={6} />;
  return <MyGradesView m={m} hrefOf={(id) => `${pathname}?exercise=${id}`} words={w} />;
}

/** My grades as it reads, from the student's numbers (no fetching — the page above loads them). */
export function MyGradesView({ m, hrefOf, words: w }: { m: Mine; hrefOf: (id: string) => string; words: ReturnType<typeof useWords> }) {
  const phases = (['WE_DO', 'YOU_DO'] as Phase[]).filter((p) => m.exercises.some((x) => x.phase === p));
  const youDo = m.exercises.filter((x) => x.phase === 'YOU_DO');
  const waiting = youDo.filter((x) => x.cell?.state === 'WAITING').length;
  const sentBack = youDo.filter((x) => x.cell?.state === 'RETURNED').length;
  const heading = (p: Phase) => `${w[p]}s`;
  // "Open an assessment …" — in the words of the work there is.
  const what = !w.tree ? 'an exercise' : phases.length > 1 ? 'an assignment or assessment' : `an ${w[phases[0] ?? 'YOU_DO'].toLowerCase()}`;
  const handedNote = !m.youDo.of
    ? w.tree
      ? `No ${w.youDo.toLowerCase()} yet`
      : `No ${w.youDo} exercises yet`
    : !m.youDo.handedIn
      ? 'Nothing handed in yet'
      : [`${m.youDo.marked} marked`, waiting ? `${waiting} awaiting marking` : null, sentBack ? `${sentBack} sent back` : null].filter(Boolean).join(' · ');
  const panel = 'flex min-w-0 flex-col gap-1 rounded-[10px] border px-6 py-5';
  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-[1.15fr_1fr_1.55fr] gap-4 max-[1000px]:grid-cols-1">
        <section aria-label="Average on marked work" className={cx(panel, 'border-[#D6E6CF] bg-[#EEF5EA]')}>
          <h2 className="text-[15.5px] font-semibold" style={{ color: LMS_GREEN }}>
            Average on marked work
          </h2>
          <span className={cx('num text-[38px] font-bold leading-[1.15] tracking-[-0.02em]', m.outOf ? 'text-ink' : 'text-ink-4')}>{m.outOf ? pct(m.average) : '—'}</span>
          <span className="num text-[14.5px] text-ink-3">{m.outOf ? `${num(m.score)} / ${m.outOf} marks` : 'No marked work yet'}</span>
        </section>
        <section aria-label={`${w.youDo} handed in`} className={cx(panel, 'border-[#E6E5E1] bg-white')}>
          <h2 className="text-[15.5px] font-semibold text-ink">{w.youDo} handed in</h2>
          <span className={cx('num text-[38px] font-bold leading-[1.15] tracking-[-0.02em]', m.youDo.of ? 'text-ink' : 'text-ink-4')}>{m.youDo.of ? `${m.youDo.handedIn} / ${m.youDo.of}` : '—'}</span>
          <span className="num text-[14.5px] text-ink-3">{handedNote}</span>
        </section>
        <section aria-label={`${w.iDo}, ${w.weDo.toLowerCase()} and attendance`} className="grid min-w-0 grid-cols-3 divide-x divide-[#ECEBE7] rounded-[10px] border border-[#E6E5E1] bg-[#FCFCFB] py-5 max-[560px]:grid-cols-1 max-[560px]:divide-x-0 max-[560px]:divide-y max-[560px]:py-1">
          <Fact icon="layers" label={w.iDo} value={m.iDo.of ? `${m.iDo.done} / ${m.iDo.of}` : '—'} note={m.iDo.of ? (w.tree ? 'done' : 'resources done') : undefined} />
          <Fact icon="clipboard" label={w.weDo} value={m.weDo.of ? `${m.weDo.handedIn} / ${m.weDo.of}` : '—'} note={m.weDo.of ? (m.weDo.average == null ? 'handed in' : `handed in · avg ${pct(m.weDo.average)}`) : undefined} />
          <Fact icon="calendar" label="Attendance" value={pct(m.attendance)} warn={m.attendance != null && m.attendance < 0.75} note={m.attendance != null && m.attendance < 0.75 ? 'Below 75%' : undefined} />
        </section>
      </div>
      {!m.exercises.length ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">{w.tree ? 'No assignments or assessments yet.' : 'No exercises yet.'}</p>
      ) : (
        <div className="flex flex-col gap-8">
          {phases.map((p) => (
            <MyWorkTable key={p} title={heading(p)} col={w.tree ? w[p] : 'Exercise'} rows={m.exercises.filter((x) => x.phase === p)} hrefOf={hrefOf} />
          ))}
          <p className="-mt-4 text-[14px] text-ink-3">Open {what} to view question-by-question marks.</p>
        </div>
      )}
    </div>
  );
}

/** My grades → one exercise: the student's own tries, question by question — as staff see one student's, for them alone. */
function MyExercise({ courseId, id, back }: { courseId: string; id: string; back: string }) {
  const [attempt, setAttempt] = useState<number | undefined>();
  const q = useQuery({
    queryKey: ['lms', 'grades', courseId, 'mine', id, attempt ?? 'best'],
    queryFn: () => api.get<MyWork>(`/lms/courses/${courseId}/grades/mine/${id}`, { attempt }),
    placeholderData: (prev) => prev,
  });
  const backLink = (
    <ButtonLink size="sm" variant="ghost" icon="chevLeft" href={back}>
      All my grades
    </ButtonLink>
  );
  if (q.isError)
    return (
      <div className="flex flex-col items-start gap-3">
        {backLink}
        <ErrorState title="Couldn’t load this exercise" message={(q.error as Error).message} onRetry={() => q.refetch()} />
      </div>
    );
  const m = q.data;
  if (!m) return <SkeletonLines rows={8} />;
  const x = m.exercise;
  const c = m.cell;
  const t = m.attempt;
  const pass = passLabel({ ...x, anonymous: false });
  const counts = (['RIGHT', 'PARTLY', 'WRONG', 'UNANSWERED', 'TO_MARK'] as const).map((r) => ({ r, n: m.questions.filter((y) => y.result === r).length })).filter((y) => y.n);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {backLink}
        <PhaseTag phase={x.phase} />
        <span className="text-14 font-semibold text-ink">
          {x.code && <span className="num mr-1.5 font-normal text-ink-3">{x.code}</span>}
          {x.title}
        </span>
        <span className="text-12 text-ink-3">
          {[`${x.total} marks`, x.questions ? `${x.questions} question${x.questions === 1 ? '' : 's'}` : null, pass ? `pass ${pass}` : null, x.bands.length ? `grades ${x.bands.map((b) => b.label).join(' / ')}` : null, x.dueAt ? `due ${fmt.dayTime(x.dueAt)}` : null].filter(Boolean).join(' · ')}
        </span>
        <ButtonLink size="sm" variant="ghost" icon="external" href={`/lms/courses/${courseId}/activities/${x.id}`} className="ml-auto">
          Open the exercise
        </ButtonLink>
      </div>
      <div className="grid grid-cols-5 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Your mark" value={c?.score != null ? `${num(c.score)}/${x.total}` : '—'} note={c?.score != null ? (c.tries > 1 ? 'Your best marked try' : 'Marked') : STATE[c?.state ?? 'NONE'].label} />
        <Stat label="Percent" value={pct(c?.pct)} note={c?.band ? `Grade ${c.band}` : undefined} />
        <Stat label="Result" value={c?.passed == null ? '—' : <span className={c.passed ? 'text-accent-ink' : 'text-danger'}>{c.passed ? 'Passed' : 'Failed'}</span>} note={pass ? `Pass mark ${pass}` : 'No pass mark'} />
        <Stat label="Tries" value={c?.tries ?? 0} note={c?.waiting ? 'A try is waiting to be marked' : undefined} />
        <Stat label="Handed in" value={c ? fmt.day(c.at) : '—'} note={c ? `at ${fmt.time12(c.at)}${c.late ? ' · late' : ''}` : undefined} />
      </div>
      {!t ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">You haven’t handed this in yet — open the exercise to answer it.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {m.attempts.length > 1 ? (
              <Select aria-label="Try" value={String(t.attempt)} onChange={(e) => setAttempt(Number(e.target.value))} className="w-[230px]">
                {m.attempts.map((y) => (
                  <option key={y.attempt} value={y.attempt}>
                    Try {y.attempt} — {y.score != null ? `${num(y.score)}/${x.total}` : TRY_STATE(y.status).label.toLowerCase()}
                  </option>
                ))}
              </Select>
            ) : (
              <span className="text-13 font-medium text-ink">Try {t.attempt}</span>
            )}
            <Pill tone={TRY_STATE(t.status).tone}>{TRY_STATE(t.status).label}</Pill>
            {t.score != null && (
              <span className="num text-14 font-semibold text-ink">
                {num(t.score)} / {x.total} <span className="font-normal text-ink-3">({pct(x.total ? t.score / x.total : null)})</span>
              </span>
            )}
            {t.outcome?.band && <Pill tone="bg-shell text-ink-2">{t.outcome.band}</Pill>}
            {t.outcome?.passed != null && <Outcome passed={t.outcome.passed} />}
            <span className="num text-12 text-ink-3">
              handed in {fmt.dayTime(t.submittedAt)}
              {t.late ? ' · late' : ''}
            </span>
          </div>
          {!t.open && (
            <p className="rounded-8 bg-shell px-3 py-2 text-12 text-ink-2">
              {t.status === 'GRADED' ? 'Your marks for each question show after the due time.' : t.status === 'RETURNED' ? 'This try was sent back to you to redo.' : 'This try is waiting to be marked — your marks for each question show once it’s marked.'}
            </p>
          )}
          {t.feedback && (
            <div className="rounded-10 border border-line-soft bg-subtle px-3 py-2 text-13 text-ink-2">
              <span className="block text-12 font-medium text-ink-3">Feedback</span>
              <span className="whitespace-pre-wrap">{t.feedback}</span>
            </div>
          )}
          {t.open && counts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {counts.map(({ r, n }) => (
                <Pill key={r} tone={RESULT[r].tone}>
                  {r === 'TO_MARK' ? 'Waiting to be marked' : RESULT[r].label} · {n}
                </Pill>
              ))}
            </div>
          )}
          {m.questions.length ? <QuestionTable questions={m.questions} mine /> : <p className="text-12 text-ink-3">An assignment without questions — marked as a whole.</p>}
        </>
      )}
    </div>
  );
}
