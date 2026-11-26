'use client';

/**
 * One We Do / You Do activity.
 *  - Staff: its questions (add, edit, reorder, remove — single / multiple choice, true / false, short and long answers,
 *    programs with test cases), its settings, publish / close, and who handed in (open one to mark it).
 *  - Students: what it is and its rules, and Start — or Continue, Take it again, Change my answer — which opens it in its
 *    own window, as SmartCliff LMS does (Answering.tsx); then where it stands, their marks, the right answers (when the
 *    teacher shows them) and feedback. A quiz is a try each time; an assignment or program can be changed until it's
 *    marked.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, EmptyState, ErrorState, Notice, Select, SkeletonLines, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { openExam, useHandIns } from '@/lib/exam';
import { LANGUAGES } from '@/lib/coderun';
import {
  activityState,
  CERTIFICATION,
  CONTENT,
  DIFFICULTY,
  FILE_KIND,
  KIND,
  LEVEL,
  PART,
  stageWords,
  partOf,
  partsOf,
  QTYPE,
  resultOf,
  secured,
  TEST_TYPE,
  type Activity,
  type ActivityDetail,
  type CourseDetail,
  type Difficulty,
  type Grading,
  type HandedFile,
  type MySubmission,
  type Proctor,
  type Question,
  type SubmissionStatus,
} from '@/lib/lms';
import { ActivityMenu, useActivityStatus } from './Activities';
import { ActivityForm } from './ExerciseForm';
import { RichTextView } from './RichText';
import { ManageQuestions } from './ManageQuestions';
import { SyllabusRail } from './SyllabusRail';
import { ActivityStatusPill, SeqName, LmsFrame, LmsTabs, PhaseTag, StudentStatePill, SubmissionPill } from './Bits';
import { FilesView, MatchView, NumberView, OrderView, ProctorLine, QuestionPicture } from './Answers';
import { StartCard } from './Lockdown';
import { CodeView } from './Code';
import { LiveDashboard } from './LiveDashboard';

/** A student's way back from an exercise: their course, at the item and tab the exercise is on (a Tree course is one page). */
// A Learning tabs course with its own tabs: back to the tab the exercise is in.
const backTo = (a: Pick<ActivityDetail['activity'], 'courseId' | 'nodeId' | 'phase' | 'element' | 'course'>) => `/lms/my/${a.courseId}?node=${a.nodeId ?? 'course'}&tab=${a.course.layout === 'TABS' && a.element ? encodeURIComponent(a.element) : a.phase === 'WE_DO' ? 'weDo' : 'youDo'}`;

/**
 * Where staff manage an exercise: its course's page, the syllabus and the tabs as they are there (LearningTree) — a tab's
 * exercise in that tab's panel, one of the outline's in its place, the certification test on its page. A Tree course has
 * no tabs, so its exercises keep this page — as does one in no item that isn't one of the course's own tests.
 */
function lessonHref(a: ActivityDetail['activity']): string | null {
  if (a.course.layout === 'TREE') return null;
  const q = new URLSearchParams();
  if (a.nodeId === null && a.element === CERTIFICATION) {
    q.set('node', 'course');
    q.set('common', 'certification');
  } else if (a.kind === 'ASSESSMENT' && !a.element) {
    q.set('node', a.nodeId ?? 'course');
    q.set('test', a.id);
  } else if (a.nodeId) {
    q.set('node', a.nodeId);
    q.set('ex', a.id);
  } else return null;
  return `/lms/courses/${a.courseId}/resources?${q.toString()}`;
}

export function ActivityPage({ courseId, id }: { courseId: string; id: string }) {
  const router = useRouter();
  const q = useQuery({ queryKey: ['lms', 'activity', id], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${id}`) });
  const d = q.data;
  // Staff manage it on its course's page, where the syllabus and the tabs stay as they are (lessonHref).
  const lesson = d?.can.staff ? lessonHref(d.activity) : null;
  useEffect(() => {
    if (lesson) router.replace(lesson);
  }, [lesson, router]);
  const home = d && !d.can.staff ? `/lms/my/${courseId}` : `/lms/courses/${courseId}`;
  // Course › its module, topic … › its tab (or We Do / You Do) › the activity.
  const a0 = d?.activity;
  const tabWord = a0 ? (a0.course.layout === 'TABS' && a0.element ? a0.element : stageWords(a0.course.layout)[a0.phase]) : 'Activity';
  const tabHref = d && !d.can.staff ? backTo(d.activity) : a0?.course.layout === 'TABS' ? `/lms/courses/${courseId}/resources?node=${a0.nodeId ?? 'course'}&tab=${encodeURIComponent(tabWord)}` : `/lms/courses/${courseId}?tab=${d?.activity.phase === 'WE_DO' ? 'wedo' : 'youdo'}`;
  const crumbs = [{ label: a0 ? a0.course.title : 'Course', href: home }, ...(a0?.trail ?? []), { label: tabWord, href: tabHref }, d?.activity.title ?? '…'];
  if (q.isError) {
    return (
      <LmsFrame crumbs={crumbs}>
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      </LmsFrame>
    );
  }
  if (!d || lesson) {
    return (
      <LmsFrame crumbs={crumbs}>
        <SkeletonLines rows={8} />
      </LmsFrame>
    );
  }
  return d.can.staff ? <StaffView d={d} crumbs={crumbs} /> : <StudentView d={d} crumbs={crumbs} />;
}

/** What the exercise is: its kind, tags and status, its name, its marks, time and dates, what it's about. `as`: its name's heading. */
export function Head({ d, as: Title = 'h1' }: { d: ActivityDetail; as?: 'h1' | 'h2' }) {
  const a = d.activity;
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <PhaseTag phase={a.phase} layout={a.course.layout} />
        <span className="num text-12 text-ink-3">
          {a.code ? `${a.code} · ` : ''}
          {KIND[a.kind].label} · {CONTENT[a.content].label}
        </span>
        {a.testType && <Tag>{TEST_TYPE[a.testType]}</Tag>}
        {a.level && <Tag>{LEVEL[a.level]}</Tag>}
        {!a.graded && <Tag>Practice — not graded</Tag>}
        {d.can.staff ? <ActivityStatusPill a={a} simple /> : <StudentStatePill a={a} mine={d.student?.submissions[0]} answering={d.student?.answering} />}
      </div>
      <Title className="text-[19px] font-semibold leading-snug tracking-[-.01em] text-ink">
        {a.title} <SeqName n={a.seq} className="text-15" />
      </Title>
      <p className="num text-12 text-ink-3">
        {a.course.code} · {a.course.title}
        {a.graded ? ` · ${a.total} marks` : ''}
        {a.timeLimit ? ` · ${a.timeLimit} minute${a.timeLimit === 1 ? '' : 's'}` : ''}
        {a.opensAt ? ` · starts ${fmt.dayTime(a.opensAt)}` : ''}
        {a.dueAt ? ` · ends ${fmt.dayTime(a.dueAt)}` : ' · no end time'}
        {a.kind === 'ASSESSMENT' ? (a.attempts ? ` · ${a.attempts} ${a.attempts === 1 ? 'try' : 'tries'}` : ' · no limit on tries') : ''}
        {a.dueAt && !a.allowLate ? ' · no late answers' : a.cutOffAt ? ` · late answers until ${fmt.dayTime(a.cutOffAt)}` : ''}
        {a.gradeBy ? ` · mark by ${fmt.dayTime(a.gradeBy)}` : ''}
      </p>
      {a.description && <RichTextView html={a.description} className="max-w-[820px] text-14 leading-relaxed text-ink" />}
      {a.instructions && <p className="max-w-[820px] whitespace-pre-wrap text-14 leading-relaxed text-ink-2">{a.instructions}</p>}
    </header>
  );
}

const Tag = ({ children }: { children: React.ReactNode }) => <span className="rounded-full bg-shell px-2 text-115 font-medium text-ink-2">{children}</span>;

// ───────────── Staff ─────────────

function StaffView({ d, crumbs }: { d: ActivityDetail; crumbs: Array<string | { label: string; href: string }> }) {
  const router = useRouter();
  const a = d.activity;
  // Opens on its questions. Submissions are their own view, reached from the button here or ?tab=submissions (the
  // Review button on a list) — there's no tab strip: this page is about writing the questions.
  const asked = useSearchParams().get('tab');
  const [tab, setTab] = useState<'questions' | 'submissions'>(asked === 'submissions' && d.can.seeSubmissions ? 'submissions' : 'questions');
  const [settings, setSettings] = useState(false);
  const course = useQuery({ queryKey: ['lms', 'course', a.courseId], queryFn: () => api.get<CourseDetail>(`/lms/courses/${a.courseId}`) });
  const status = useActivityStatus(a.id);
  const state = activityState(a);
  return (
    <LmsFrame
      full
      crumbs={crumbs}
      actions={
        <>
          {d.can.seeSubmissions && (
            <Button size="sm" icon={tab === 'submissions' ? 'quiz' : 'person'} onClick={() => setTab(tab === 'submissions' ? 'questions' : 'submissions')}>
              {tab === 'submissions' ? 'Questions' : 'Submissions'}
            </Button>
          )}
          {d.can.editActivities && (
            <>
              <Button size="sm" icon="calendar" onClick={() => setSettings(true)}>
                Settings
              </Button>
              {a.status === 'DRAFT' && (
                <Button size="sm" variant="primary" loading={status.isPending} onClick={() => status.mutate({ status: 'PUBLISHED', done: 'Published — students see it (its questions from the start time)' })}>
                  Publish
                </Button>
              )}
              {a.status === 'INACTIVE' && (
                <Button size="sm" variant="primary" loading={status.isPending} onClick={() => status.mutate({ status: 'PUBLISHED', done: 'Activated — students see it again' })}>
                  Activate
                </Button>
              )}
            </>
          )}
          <ActivityMenu a={a} can={d.can} onRemoved={() => router.push(`/lms/courses/${a.courseId}?tab=${a.phase === 'WE_DO' ? 'wedo' : 'youdo'}`)} />
        </>
      }
    >
      <div className="grid min-w-0 grid-cols-[272px_minmax(0,1fr)] items-start gap-5 max-[1100px]:grid-cols-1">
        <SyllabusRail courseId={a.courseId} outline={course.data?.outline ?? []} current={a.nodeId} className="max-h-[calc(100vh-180px)] sticky top-4 max-[1100px]:static max-[1100px]:max-h-[320px]" />
        <div className="flex min-w-0 flex-col gap-4">
          <Head d={d} />
          {a.status === 'DRAFT' && <Notice tone="info">A draft — students don’t see it yet. Add its questions, then Publish{d.role === null ? '' : ' (its students are told)'}.</Notice>}
          {a.status === 'INACTIVE' && <Notice tone="info">Inactive — students don’t see it; what they handed in is kept. Activate it to show it again.</Notice>}
          {state === 'SCHEDULED' && <Notice tone="info">Scheduled — students see it listed now, and its questions from {fmt.dayTime(a.opensAt)}.</Notice>}
          {state === 'CLOSED' && a.status === 'PUBLISHED' && <Notice tone="info">Ended {fmt.dayTime(a.dueAt)} — late answers aren’t taken. Change the end time in Settings to open it again.</Notice>}
          {tab === 'questions' ? <ManageQuestions d={d} onEditExercise={d.can.editActivities ? () => setSettings(true) : undefined} /> : <Roster activityId={a.id} />}
        </div>
      </div>
      {settings && course.data && <ActivityForm detail={course.data} phase={a.phase} activity={a} questions={d.questions} onClose={() => setSettings(false)} />}
    </LmsFrame>
  );
}


/** Every student of the course, live — where each stands now (LiveDashboard, as LMS 10-5-2026's Live dashboard). */
export function Roster({ activityId }: { activityId: string }) {
  return <LiveDashboard activityId={activityId} />;
}

/** "Passed · Good" under a score — when the exercise has a pass mark or grade bands. */
function ResultLine({ grading, score, total }: { grading: Grading; score: number; total: number }) {
  const r = resultOf(grading, score, total);
  if (r.passed === null && !r.band) return null;
  return (
    <span className="text-115">
      {r.passed !== null && <span className={r.passed ? 'text-ok' : 'text-danger'}>{r.passed ? 'Passed' : 'Not passed'}</span>}
      {r.passed !== null && r.band ? <span className="text-ink-4"> · </span> : null}
      {r.band && <span className="text-ink-3">{r.band}</span>}
    </span>
  );
}

// ───────────── Students ─────────────

function StudentView({ d, crumbs }: { d: ActivityDetail; crumbs: Array<string | { label: string; href: string }> }) {
  const s = d.student!;
  const a = d.activity;
  const latest = s.submissions[0] ?? null;
  // Answered in its own window (Answering.tsx): what's handed in there shows here at once.
  useHandIns();
  const exam = a.kind === 'ASSESSMENT' || secured(a.security);
  const live = s.answering;
  const again = s.attemptsLeft === null ? 'Retake — no limit on attempts' : `Retake — ${s.attemptsLeft} ${s.attemptsLeft === 1 ? 'attempt' : 'attempts'} left`;
  const title = live ? `Carry on with attempt ${live.attempt}` : latest ? (exam ? again : latest.status === 'RETURNED' ? 'Sent back to redo' : 'Retake — your new hand-in replaces this one, until it’s marked') : 'Before you start';
  const action = live ? 'Continue' : latest ? (latest.status === 'RETURNED' ? 'Redo' : 'Retake') : 'Start';
  const note = live
    ? `You started it ${fmt.dayTime(live.startedAt)}${live.endsAt ? ` — it ends ${fmt.dayTime(live.endsAt)}, and the time runs even with its window closed` : ''}. What you answered is saved.`
    : `It opens in its own window${a.timeLimit ? ` — you have ${a.timeLimit} minute${a.timeLimit === 1 ? '' : 's'} from Start` : ''}. What you answer is saved as you go.`;
  return (
    <LmsFrame crumbs={crumbs}>
      <Head d={d} />
      {s.notYet && <Notice tone="info">Starts {a.opensAt ? fmt.dayTime(a.opensAt) : 'later'} — its questions show here then.</Notice>}
      {a.status === 'CLOSED' && (latest ? <Notice tone="info">Closed — answers aren’t taken any more.</Notice> : <Notice tone="danger">Missed — it was closed before you handed it in.</Notice>)}
      {s.pastDue && a.status === 'PUBLISHED' && !latest &&
        (a.allowLate && !s.pastCutOff ? (
          <Notice>The end time has passed — you can still hand it in{a.cutOffAt ? ` until ${fmt.dayTime(a.cutOffAt)}` : ''}; it’s marked late.</Notice>
        ) : (
          <Notice tone="danger">Missed — {s.pastCutOff ? `the cut-off was ${fmt.dayTime(a.cutOffAt)}` : `it ended ${fmt.dayTime(a.dueAt)} and late answers aren’t taken`}.</Notice>
        ))}
      {/* What they can do now comes first — start (again), carry on, or change an answer — then what they handed in. */}
      {s.canAnswer && <StartCard security={a.security} timeLimit={a.timeLimit} autoTimed={a.security.autoSubmit} onStart={() => openExam(a.id)} title={title} action={action} note={note} />}
      {latest && (
        <div className="flex flex-col gap-3">
          {exam && s.canAnswer && <h3 className="text-14 font-semibold text-ink">{s.submissions.length === 1 ? 'Your earlier try' : 'Your earlier tries'}</h3>}
          {s.submissions.map((sub) => (
            <HandedIn key={sub.id} d={d} sub={sub} />
          ))}
        </div>
      )}
      {!latest && !s.canAnswer && !s.notYet && a.status !== 'CLOSED' && !(s.pastDue && (!a.allowLate || s.pastCutOff)) && <Notice tone="info">You can’t answer this.</Notice>}
    </LmsFrame>
  );
}

function HandedIn({ d, sub }: { d: ActivityDetail; sub: MySubmission }) {
  const a = d.activity;
  const open = sub.score !== null;
  return (
    <section className="flex flex-col gap-3 rounded-12 border border-card bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <SubmissionPill status={sub.status} late={sub.late} />
        <span className="text-12 text-ink-3">
          {a.kind === 'ASSESSMENT' ? `Try ${sub.attempt} · ` : ''}Handed in {fmt.dayTime(sub.submittedAt)}
        </span>
        {!a.graded ? (
          <span className="ml-auto text-12 text-ink-3">Practice — not graded</span>
        ) : open ? (
          <span className="ml-auto flex flex-col items-end">
            <span className="num text-15 font-semibold text-ink">
              {sub.score} / {a.total}
            </span>
            <ResultLine grading={a.grading} score={sub.score!} total={a.total} />
          </span>
        ) : sub.status === 'GRADED' ? (
          <span className="ml-auto text-12 text-ink-3">Marks show {a.showResults === 'AFTER_DUE' ? 'after the end time' : 'soon'}</span>
        ) : sub.status === 'SUBMITTED' ? (
          <span className="ml-auto text-12 text-ink-3">Waiting for your teacher to mark it</span>
        ) : null}
      </div>
      {sub.feedback && (
        <div className="rounded-10 bg-accent-row p-3 text-13 text-accent-ink">
          <b className="font-medium">Feedback: </b>
          <span className="whitespace-pre-wrap">{sub.feedback}</span>
        </div>
      )}
      {d.questions.length > 0 && (
        <ol className="flex flex-col gap-2.5">
          {d.questions.map((qq, i) => {
            const given = sub.answers[qq.id];
            const got = sub.marks?.[qq.id];
            return (
              <li key={qq.id} className="flex flex-col gap-1.5 border-t border-line-soft pt-2.5 first:border-0 first:pt-0">
                <div className="flex items-start gap-3">
                  <span className="num flex h-7 shrink-0 items-center rounded-8 bg-accent px-2 text-13 font-bold text-white">Q{i + 1}</span>
                  <RichTextView html={qq.prompt} className="min-w-0 flex-1 text-13 font-medium text-ink" />
                  {open && got !== undefined && <span className="num shrink-0 text-12 text-ink-3">{got} / {qq.marks}</span>}
                </div>
                <QuestionPicture image={qq.image} className="pl-7" />
                <Answered q={qq} given={given} reveal={d.student!.resultsOpen} result={sub.results?.[qq.id]} files={sub.files?.[qq.id]} />
              </li>
            );
          })}
        </ol>
      )}
      {sub.text && <p className="whitespace-pre-wrap rounded-10 bg-subtle p-3 text-13 text-ink">{sub.text}</p>}
      {sub.fileUrl && (
        <a href={sub.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 self-start rounded-8 border border-control px-3 py-1.5 text-13 hover:bg-hover">
          <Icon name="file" size={14} /> {sub.fileName}
        </a>
      )}
    </section>
  );
}

function Answered({ q, given, reveal, result, files }: { q: Question; given: string | string[] | undefined; reveal: boolean; result?: { passed: number; total: number }; files?: HandedFile[] }) {
  if (q.type === 'CODE') return (
    <div className="pl-7">
      <CodeView code={given as string | undefined} config={q.config} result={result} />
    </div>
  );
  const why = reveal && q.explanation ? <span className="text-12 text-ink-3">Why: {q.explanation}</span> : null;
  if (q.type === 'ORDERING')
    return (
      <div className="flex flex-col gap-1 pl-7">
        <OrderView items={q.options} given={Array.isArray(given) ? given : undefined} right={Array.isArray(q.answer) ? q.answer : null} reveal={reveal} />
        {why}
      </div>
    );
  if (q.type === 'MATCHING' && q.pairs)
    return (
      <div className="flex flex-col gap-1 pl-7">
        <MatchView pairs={q.pairs} choices={q.choices} given={Array.isArray(given) ? given : undefined} reveal={reveal} />
        {why}
      </div>
    );
  if (q.type === 'NUMERIC')
    return (
      <div className="flex flex-col gap-1 pl-7">
        <NumberView given={typeof given === 'string' ? given : undefined} answer={q.answer} tolerance={q.tolerance} reveal={reveal} />
        {why}
      </div>
    );
  if (q.type === 'FILE')
    return (
      <div className="pl-7">
        <FilesView files={files} />
      </div>
    );
  if (q.options.length) {
    const mine = new Set(Array.isArray(given) ? given : given ? [given] : []);
    const right = new Set(Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : []);
    return (
      <ul className="flex flex-col gap-1 pl-7">
        {q.options.map((o) => (
          <li key={o.id} className={cx('flex items-center gap-2 rounded-6 px-2 py-0.5 text-13', mine.has(o.id) ? (reveal ? (right.has(o.id) ? 'bg-accent-row text-accent-ink' : 'bg-danger-wash text-danger') : 'bg-shell text-ink') : 'text-ink-3')}>
            {mine.has(o.id) ? <Icon name="check" size={12} /> : <span className="w-3" />}
            {o.text}
            {reveal && right.has(o.id) && <span className="ml-auto text-115 text-ok">Right answer</span>}
          </li>
        ))}
        {reveal && q.explanation && <li className="px-2 text-12 text-ink-3">Why: {q.explanation}</li>}
      </ul>
    );
  }
  return (
    <div className="flex flex-col gap-1 pl-7">
      <p className={cx('whitespace-pre-wrap text-13', given ? 'text-ink' : 'text-ink-4')}>{(given as string) || 'Not answered'}</p>
      {reveal && q.type === 'SHORT' && Array.isArray(q.answer) && q.answer.length > 0 && <span className="text-12 text-ok">Right answer: {q.answer[0]}</span>}
      {reveal && q.type === 'LONG' && q.modelAnswer && <span className="whitespace-pre-wrap text-12 text-ok">Model answer: {q.modelAnswer}</span>}
      {reveal && q.explanation && <span className="text-12 text-ink-3">Why: {q.explanation}</span>}
    </div>
  );
}
