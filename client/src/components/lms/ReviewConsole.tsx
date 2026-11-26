'use client';

/**
 * The review console: a teacher goes through one exercise's hand-ins, student by student and question by question, and
 * marks them, as LMS 10-5-2026's Grading Console does.
 *  - Header: back to the exercise, its title, the student under review (Switch student lists everyone who handed it in)
 *    and Previous / Next student, which keep the same question on screen.
 *  - Left: the exercise's questions (Assessment Questions), filtered by difficulty, each with this student's marks for it.
 *  - Centre: the question and the student's answer. Choices are shown beside the right ones. A program shows its code,
 *    problem, test cases and solution, and how each test case ran when it was handed in (hidden ones in full too).
 *    Written answers and files show as handed in. Below that is the hand-in itself (Submission History).
 *  - Right (only for marked exercises): the student's marks so far, then this question's mark (it overrides the
 *    automatic mark, if there is one) and feedback, saved one question at a time. Saving moves on to the next question,
 *    then the next student, unless the teacher switches that off.
 * The student and the question stay in the address (?student=<user id>&q=<question id>), so a reload opens the same place.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Avatar, Button, EmptyState, ErrorState, Menu, SearchInput, Select, SkeletonLines, Spinner, Textarea, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useBackTo } from '@/lib/back';
import { LANGUAGES } from '@/lib/coderun';
import { cx, fmt } from '@/lib/format';
import { tokenize, type TokenKind } from '@/lib/highlight';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, type ActivityKind, type CodeConfig, type Difficulty, type Grading, type HandedFile, type Option, type Phase, type Proctor, type QuestionType, type SubmissionStatus } from '@/lib/lms';
import { FilesView, MatchView, NumberView, OrderView } from './Answers';
import { SubmissionPill } from './Bits';
import { pageOf, projectFiles, WEB_START, WebPreview } from './Code';
import { modeOf } from './Monaco';
import { projectFrom } from './Project';

// ───────────── Data ─────────────

/** One test case of a program as the judge ran it at hand-in. Staff see every case in full, hidden ones too. */
type CaseRow = { ok: boolean; hidden: boolean; sample: boolean; ms: number; input?: string; expected?: string; got?: string | null; error: string | null };
/** What a hand-in keeps for a question: its tests (passed of total, and each case) and the teacher's feedback on it. */
type QResult = { passed?: number; total?: number; cases?: CaseRow[]; feedback?: string };

type ReviewQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  options: Option[];
  /** The right answer: option id(s), accepted answers or a number. */
  answer: string | string[] | null;
  marks: number;
  difficulty: Difficulty | null;
  /** The student's answer: option id(s), text, or their program. */
  given: string | string[] | null;
  /** Marks worked out automatically (null: marked by hand). */
  auto: number | null;
  /** Marks a teacher gave (null: none yet). */
  awarded: number | null;
  manual: boolean;
  config: CodeConfig | null;
  result: QResult | null;
  required: boolean;
  pairs: Array<{ id: string; left: string; right: string }> | null;
  tolerance: number | null;
  modelAnswer: string | null;
  files: HandedFile[];
};

/** GET /lms/submissions/:sid — one hand-in with its questions. */
type ReviewDetail = {
  activity: { id: string; title: string; kind: ActivityKind; phase: Phase; total: number; maxMarks: number | null; courseId: string; answerText: boolean; answerFile: boolean; graded: boolean; anonymous: boolean; grading: Grading };
  can: { grade: boolean };
  submission: {
    id: string;
    user: { id: string; name: string; rollNumber: string | null };
    attempt: number;
    status: SubmissionStatus;
    late: boolean;
    text: string | null;
    fileName: string | null;
    fileUrl: string | null;
    autoScore: number | null;
    score: number | null;
    feedback: string | null;
    submittedAt: string;
    gradedAt: string | null;
    proctor: Proctor | null;
  };
  questions: ReviewQuestion[];
};

type RosterRow = {
  user: { id: string; name: string; rollNumber: string | null; department: string | null; section: string | null };
  submission: { id: string; attempt: number; tries: number; status: SubmissionStatus; late: boolean; autoScore: number | null; score: number | null; submittedAt: string; proctor: Proctor | null } | null;
};
/** GET /lms/activities/:aid/submissions — every student of the course with their latest hand-in. */
type Roster = { activity: { id: string; title: string; total: number; graded: boolean; anonymous: boolean; courseId: string; grading: Grading }; can: { grade: boolean }; items: RosterRow[] };

/** Choice questions are always marked automatically, so their mark can't be changed here. */
const FIXED: QuestionType[] = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'DROPDOWN'];
const TF: Option[] = [
  { id: 'T', text: 'True' },
  { id: 'F', text: 'False' },
];
const QUICK_COMMENTS = [
  'Great work — your solution is correct and clean.',
  'Good attempt — check the edge cases.',
  "Your output format doesn't match the expected output.",
  'Please add comments to explain your logic.',
  'Consider a more efficient approach.',
  'Review the problem statement and try again.',
];

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(0, round2(n))) : 0);
/** This student's marks for a question: a teacher's, else the automatic ones (null: none yet). */
const markOf = (q: ReviewQuestion) => q.awarded ?? q.auto;
const showMark = (m: number | null) => (m === null ? '—' : String(round2(m)));
/** The tests were run (not just feedback kept). */
const judged = (r: QResult | null): r is QResult & { passed: number; total: number } => !!r && typeof r.passed === 'number' && typeof r.total === 'number';
/** A program's title, else the prompt's first line. */
const titleOf = (q: ReviewQuestion) => (q.type === 'CODE' && q.config?.title?.trim()) || q.prompt.split('\n').map((l) => l.trim()).find(Boolean) || 'Question';
const blank = (v: ReviewQuestion['given']) => v === null || (Array.isArray(v) ? !v.length : !v.trim());

// ───────────── The console ─────────────

export function ReviewConsole({ courseId, activityId }: { courseId: string; activityId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [level, setLevel] = useState<Difficulty | ''>('');
  const [moveOn, setMoveOn] = useState(true);
  // The pending move after a save, and where the teacher is now (a move only happens if they haven't left the question).
  const timer = useRef<number | null>(null);
  const here = useRef('');

  const roster = useQuery({ queryKey: ['lms', 'roster', activityId], queryFn: () => api.get<Roster>(`/lms/activities/${activityId}/submissions`) });
  const rows = useMemo(() => roster.data?.items ?? [], [roster.data]);
  const ready = useMemo(() => rows.filter((r) => r.submission), [rows]);
  const current = ready.find((r) => r.user.id === params.get('student')) ?? ready[0] ?? null;
  const si = current ? ready.indexOf(current) : -1;
  const sid = current?.submission?.id ?? null;

  const sub = useQuery({ queryKey: ['lms', 'submission', sid], queryFn: () => api.get<ReviewDetail>(`/lms/submissions/${sid}`), enabled: !!sid });
  const d = sub.data;
  const questions = d?.questions ?? [];
  const at = questions.findIndex((x) => x.id === params.get('q'));
  const qi = at >= 0 ? at : 0;
  const question = questions[qi] ?? null;

  useEffect(() => {
    here.current = `${sid}:${question?.id ?? ''}`;
  });
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  // The next student's hand-in, fetched ahead so moving on is instant.
  const nextSid = si >= 0 ? (ready[si + 1]?.submission?.id ?? null) : null;
  useEffect(() => {
    if (nextSid) void qc.prefetchQuery({ queryKey: ['lms', 'submission', nextSid], queryFn: () => api.get<ReviewDetail>(`/lms/submissions/${nextSid}`) });
  }, [nextSid, qc]);

  /** Opens a student and / or a question, keeping both in the address. */
  const go = (to: { student?: string; q?: string }) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const p = new URLSearchParams(params.toString());
    const student = to.student ?? current?.user.id;
    const q = to.q ?? question?.id;
    if (student) p.set('student', student);
    if (q) p.set('q', q);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };
  const toStudent = (r: RosterRow | undefined) => r && go({ student: r.user.id });
  const toQuestion = (q: ReviewQuestion | undefined) => q && go({ q: q.id });

  /** After a save: the marks are fetched again; then (if asked) on to the next question, the next student, or done. */
  const saved = (savedSid: string, qid: string) => {
    void qc.invalidateQueries({ queryKey: ['lms', 'submission', savedSid] });
    void qc.invalidateQueries({ queryKey: ['lms', 'roster', activityId] });
    void qc.invalidateQueries({ queryKey: ['lms', 'grading'] });
    void qc.invalidateQueries({ queryKey: ['lms', 'activities'] });
    const n = questions.findIndex((x) => x.id === qid) + 1;
    toast({ message: `Question ${n} saved`, tone: 'success' });
    if (!moveOn) return;
    const nextQ = questions[n];
    const nextStudent = si >= 0 ? ready[si + 1] : undefined;
    const key = `${savedSid}:${qid}`;
    if (timer.current !== null) window.clearTimeout(timer.current);
    // A moment for "Saved" to show before the question changes.
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (here.current !== key) return;
      if (nextQ) go({ q: nextQ.id });
      else if (nextStudent) go({ student: nextStudent.user.id, q: questions[0]?.id });
      else toast({ message: 'All graded!', tone: 'success' });
    }, 700);
  };

  // Back to wherever the review was opened from — the Practice list, Submissions, a report — as the browser's own back
  // arrow would. Its own page only when the review was opened cold, straight from a link (lib/back.ts).
  const back = useBackTo(`/lms/courses/${courseId}/activities/${activityId}`);
  const title = roster.data?.activity.title ?? d?.activity.title ?? '';
  const head = d?.activity ?? roster.data?.activity;
  const marked = !!head && head.graded && head.total > 0;
  const earned = d ? (d.questions.length ? round2(d.questions.reduce((n, x) => n + (markOf(x) ?? 0), 0)) : (d.submission.score ?? 0)) : 0;

  let body: ReactNode;
  if (roster.isError) body = <ErrorState message={(roster.error as Error).message} onRetry={() => roster.refetch()} />;
  else if (!roster.data) body = <SkeletonLines rows={8} />;
  else if (!ready.length) body = <EmptyState title="No learners to review" />;
  else
    body = (
      <div className={cx('grid grid-cols-1 items-start gap-3', marked ? 'lg:grid-cols-[220px_minmax(0,1fr)_280px] xl:grid-cols-[250px_minmax(0,1fr)_300px]' : 'lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)]')}>
        <QuestionRail questions={questions} loading={!d && !sub.isError} current={question?.id ?? null} level={level} onLevel={setLevel} onPick={(id) => go({ q: id })} showScore={marked} />

        <section className="flex min-w-0 flex-col gap-3">
          {sub.isError ? (
            <Card>
              <ErrorState message={(sub.error as Error).message} onRetry={() => sub.refetch()} />
            </Card>
          ) : !d ? (
            <Card>
              <SkeletonLines rows={10} />
            </Card>
          ) : !question ? (
            <>
              <Card>
                <EmptyState compact title="No questions" />
              </Card>
              <HandIn s={d.submission} />
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-12 border border-card bg-white px-4 py-2.5">
                <h2 className="min-w-0 flex-1 truncate text-14 font-semibold text-ink" title={titleOf(question)}>
                  <span className="num">{qi + 1}.</span> {titleOf(question)}
                </h2>
                <LevelPill level={question.difficulty} />
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <Button icon="chevLeft" disabled={qi === 0} onClick={() => toQuestion(questions[qi - 1])}>
                    Previous
                  </Button>
                  <Button variant="primary" iconRight="chevRight" disabled={qi >= questions.length - 1} onClick={() => toQuestion(questions[qi + 1])}>
                    Next
                  </Button>
                </div>
              </div>
              <Card>
                <QuestionBody key={`${d.submission.id}:${question.id}`} q={question} />
              </Card>
              {question.type === 'CODE' && <TestResult result={question.result} />}
              <History s={d.submission} q={question} />
              <HandIn s={d.submission} />
            </>
          )}
        </section>

        {marked && (
          <aside className="flex min-w-0 flex-col gap-3">
            {d ? (
              <>
                <MarksRing earned={earned} total={d.activity.total} />
                {question && (
                  <MarkPanel
                    key={`${d.submission.id}:${question.id}`}
                    sid={d.submission.id}
                    q={question}
                    canGrade={d.can.grade}
                    moveOn={moveOn}
                    onMoveOn={setMoveOn}
                    onSaved={() => saved(d.submission.id, question.id)}
                  />
                )}
              </>
            ) : !sub.isError ? (
              <Card>
                <SkeletonLines rows={6} />
              </Card>
            ) : null}
          </aside>
        )}
      </div>
    );

  return (
    <div className="flex flex-1 flex-col bg-wash">
      <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-white px-5 py-2 max-[900px]:px-3">
        <Button onClick={back} size="sm" icon="arrowLeft">
          Back
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-15 font-semibold text-ink" title={title}>
          {title || (roster.isError ? 'Review' : '…')}
        </h1>
        {current && (
          <div className="flex items-center gap-2">
            <StudentPicker rows={rows} current={current} onPick={(id) => go({ student: id })} />
            <div className="flex h-8 items-stretch overflow-hidden rounded-8 border border-control bg-white">
              <button type="button" aria-label="Previous student" title="Previous student" disabled={si <= 0} onClick={() => toStudent(ready[si - 1])} className="flex w-8 items-center justify-center text-ink-2 hover:bg-shell disabled:cursor-not-allowed disabled:text-ink-6 disabled:hover:bg-transparent">
                <Icon name="chevLeft" size={15} />
              </button>
              <span className="num flex min-w-[52px] items-center justify-center border-x border-control px-1.5 text-12 font-medium text-ink">
                {si + 1} / {ready.length}
              </span>
              <button type="button" aria-label="Next student" title="Next student" disabled={si >= ready.length - 1} onClick={() => toStudent(ready[si + 1])} className="flex w-8 items-center justify-center text-ink-2 hover:bg-shell disabled:cursor-not-allowed disabled:text-ink-6 disabled:hover:bg-transparent">
                <Icon name="chevRight" size={15} />
              </button>
            </div>
          </div>
        )}
      </header>
      <div className="flex flex-1 flex-col gap-3 px-5 pb-8 pt-4 max-[900px]:px-3">{body}</div>
    </div>
  );
}

const Card = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('rounded-12 border border-card bg-white p-4', className)}>{children}</div>;

const LEVEL_TONE: Record<Difficulty, string> = { EASY: 'bg-[#E8F4EC] text-ok', MEDIUM: 'bg-warn-wash text-warn-text', HARD: 'bg-danger-wash text-danger' };
function LevelPill({ level }: { level: Difficulty | null }) {
  if (!level) return null;
  return <span className={cx('inline-flex h-5 shrink-0 items-center rounded-5 px-1.5 text-11 font-semibold', LEVEL_TONE[level])}>{DIFFICULTY[level]}</span>;
}

const Tag = ({ children }: { children: ReactNode }) => <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-shell px-2 text-11 font-medium text-ink-3">{children}</span>;

function NotAnswered() {
  return (
    <div className="flex items-center gap-2 rounded-8 border border-warn/30 bg-warn-wash px-3 py-2 text-13 font-medium text-warn-text">
      <Icon name="warn" size={14} />
      Not Answered
    </div>
  );
}

/** Underlined tabs, with anything else at the right end of the row. */
function UnderTabs<T extends string>({ value, onChange, items, label, trailing }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }>; label: string; trailing?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-x-3 border-b border-line">
      <div role="tablist" aria-label={label} className="flex min-w-0 gap-5 overflow-x-auto">
        {items.map((t) => (
          <button key={t.value} type="button" role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} className={cx('relative h-9 shrink-0 whitespace-nowrap text-13', value === t.value ? 'font-semibold text-ink' : 'text-ink-3 hover:text-ink')}>
            {t.label}
            {value === t.value && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-ink" />}
          </button>
        ))}
      </div>
      {trailing && <div className="ml-auto flex items-center gap-2 pb-1.5">{trailing}</div>}
    </div>
  );
}

// ───────────── Header: the student ─────────────

/** "Switch student": everyone in the course; those who haven't handed it in can't be picked. */
function StudentPicker({ rows, current, onPick }: { rows: RosterRow[]; current: RosterRow; onPick: (userId: string) => void }) {
  const [q, setQ] = useState('');
  const t = q.trim().toLowerCase();
  const shown = t ? rows.filter((r) => r.user.name.toLowerCase().includes(t) || (r.user.rollNumber ?? '').toLowerCase().includes(t)) : rows;
  return (
    <Menu
      align="right"
      className="w-[300px] max-w-[calc(100vw-24px)]"
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={open} title="Switch student" className="flex h-9 max-w-[260px] items-center gap-2 rounded-8 py-0.5 pl-0.5 pr-1.5 hover:bg-shell">
          <Avatar initials={fmt.initials(current.user.name) || '?'} size={30} tone="accent" />
          <span className="flex min-w-0 flex-col text-left leading-tight max-[640px]:hidden">
            <span className="truncate text-13 font-semibold text-ink">{current.user.name}</span>
            {current.user.rollNumber && <span className="num truncate text-115 text-ink-3">{current.user.rollNumber}</span>}
          </span>
          <Icon name="chevDown" size={14} className="shrink-0 text-ink-4" />
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-1">
          <span className="px-2.5 pb-0.5 pt-1.5 text-115 font-medium text-group">Switch student</span>
          {rows.length > 8 && <SearchInput label="Search students" placeholder="Search" value={q} onChange={setQ} className="mx-1 h-8" autoFocus />}
          <div className="max-h-[320px] overflow-y-auto">
            {shown.map((r) => {
              const on = r.user.id === current.user.id;
              return (
                <button
                  key={r.user.id}
                  type="button"
                  role="menuitem"
                  disabled={!r.submission}
                  aria-current={on || undefined}
                  onClick={() => {
                    onPick(r.user.id);
                    setQ('');
                    close();
                  }}
                  className={cx('flex w-full items-center gap-2 rounded-7 px-2.5 py-1.5 text-left text-13 disabled:cursor-not-allowed disabled:opacity-45', on ? 'bg-accent-row font-medium text-accent-ink' : 'text-ink enabled:hover:bg-shell')}
                >
                  <span className="min-w-0 flex-1 truncate">{r.user.name}</span>
                  <span className="num shrink-0 text-115 text-ink-4">{r.submission ? r.user.rollNumber : 'Not handed in'}</span>
                </button>
              );
            })}
            {!shown.length && <p className="px-2.5 py-3 text-12 text-ink-4">No matches</p>}
          </div>
        </div>
      )}
    </Menu>
  );
}

// ───────────── Left: the questions ─────────────

function QuestionRail({ questions, loading, current, level, onLevel, onPick, showScore }: { questions: ReviewQuestion[]; loading: boolean; current: string | null; level: Difficulty | ''; onLevel: (v: Difficulty | '') => void; onPick: (id: string) => void; showScore: boolean }) {
  const levels = (Object.keys(DIFFICULTY) as Difficulty[]).filter((l) => questions.some((x) => x.difficulty === l));
  const shown = questions.map((q, i) => ({ q, n: i + 1 })).filter(({ q }) => !level || q.difficulty === level);
  return (
    <aside className="flex min-w-0 flex-col overflow-hidden rounded-12 border border-card bg-white">
      <div className="flex flex-col gap-2.5 px-3.5 pb-3 pt-3">
        <h2 className="text-14 font-semibold text-ink">Assessment Questions</h2>
        {levels.length > 0 && (
          <label className="flex flex-col gap-1">
            <span className="text-12 font-medium text-ink-3">Difficulty</span>
            <Select value={level} onChange={(e) => onLevel(e.target.value as Difficulty | '')} className="h-8">
              <option value="">All Questions</option>
              {levels.map((l) => (
                <option key={l} value={l}>
                  {DIFFICULTY[l]}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <div className="max-h-[280px] overflow-y-auto border-t border-line lg:max-h-[calc(100dvh-190px)]">
        {loading ? (
          <div className="p-3.5">
            <SkeletonLines rows={5} />
          </div>
        ) : !questions.length ? (
          <p className="px-4 py-8 text-center text-12 text-ink-4">No questions</p>
        ) : !shown.length ? (
          <p className="px-4 py-8 text-center text-12 text-ink-4">No questions match this filter.</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map(({ q, n }) => {
              const on = q.id === current;
              return (
                <li key={q.id}>
                  <button type="button" onClick={() => onPick(q.id)} aria-current={on || undefined} title={`${n}. ${titleOf(q)}`} className={cx('relative flex w-full flex-col gap-1 px-3.5 py-2 text-left', on ? 'bg-accent-row' : 'hover:bg-subtle')}>
                    {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-accent" />}
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className={cx('num shrink-0 text-12 font-semibold', on ? 'text-accent' : 'text-ink-4')}>{n}.</span>
                      <span className={cx('truncate text-13', on ? 'font-semibold text-accent-ink' : 'font-medium text-ink-2')}>{titleOf(q)}</span>
                    </span>
                    {(q.difficulty || showScore) && (
                      <span className="flex items-center gap-2 pl-4">
                        <LevelPill level={q.difficulty} />
                        {showScore && (
                          <span className={cx('num ml-auto text-12', on ? 'font-semibold text-accent-ink' : markOf(q) ? 'font-medium text-ink-2' : 'text-ink-4')}>
                            {showMark(markOf(q))} / {q.marks}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

// ───────────── Centre: the answer ─────────────

function QuestionBody({ q }: { q: ReviewQuestion }) {
  if (q.type === 'CODE') return <ProgramView q={q} />;
  const list = Array.isArray(q.given) ? q.given : undefined;
  return (
    <div className="flex flex-col gap-3.5">
      <p className="whitespace-pre-wrap text-14 leading-relaxed text-ink">{q.prompt}</p>
      {FIXED.includes(q.type) ? (
        <ChoiceView q={q} />
      ) : q.type === 'FILE' ? (
        q.files.length ? <FilesView files={q.files} /> : <NotAnswered />
      ) : q.type === 'ORDERING' ? (
        blank(q.given) ? <NotAnswered /> : <OrderView items={q.options} given={list} right={q.options.map((o) => o.id)} reveal />
      ) : q.type === 'MATCHING' && q.pairs ? (
        blank(q.given) ? <NotAnswered /> : <MatchView pairs={q.pairs} choices={null} given={list} reveal />
      ) : q.type === 'NUMERIC' ? (
        blank(q.given) ? (
          <>
            <NotAnswered />
            {typeof q.answer === 'string' && (
              <span className="num text-12 text-ok">
                Right answer: {q.answer}
                {q.tolerance ? ` ± ${q.tolerance}` : ''}
              </span>
            )}
          </>
        ) : (
          <NumberView given={typeof q.given === 'string' ? q.given : undefined} answer={q.answer} tolerance={q.tolerance} reveal />
        )
      ) : (
        <TextAnswer q={q} />
      )}
    </div>
  );
}

/** The options, lettered: the right one(s) and what the student picked. */
function ChoiceView({ q }: { q: ReviewQuestion }) {
  const options = q.options.length ? q.options : q.type === 'TRUE_FALSE' ? TF : [];
  const right = new Set(Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : []);
  const given = new Set(Array.isArray(q.given) ? q.given : q.given ? [q.given] : []);
  return (
    <div className="flex flex-col gap-2.5">
      {!given.size && <NotAnswered />}
      <ul className="flex flex-col gap-2">
        {options.map((o, i) => {
          const isRight = right.has(o.id);
          const picked = given.has(o.id);
          const tag = isRight && picked ? '✓ Correct Answer' : isRight ? 'Correct Answer' : picked ? "✗ Student's Choice" : null;
          return (
            <li key={o.id} className={cx('flex items-center gap-3 rounded-10 border px-3.5 py-2.5', isRight && picked ? 'border-ok/50 bg-[#EEF7F1]' : isRight ? 'border-ok/25 bg-[#F6FBF8]' : picked ? 'border-danger/40 bg-danger-wash' : 'border-card bg-white')}>
              <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-11 font-semibold', isRight ? 'border-ok/50 bg-[#E3F1E8] text-ok' : picked ? 'border-danger/40 bg-white text-danger' : 'border-check text-ink-3')}>{String.fromCharCode(65 + i)}</span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap text-13 text-ink">{o.text}</span>
              {tag && <span className={cx('shrink-0 text-12', isRight ? 'text-ok' : 'text-danger', picked ? 'font-semibold' : 'font-medium')}>{tag}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A short or long written answer, with the accepted answers or the model answer. */
function TextAnswer({ q }: { q: ReviewQuestion }) {
  const text = typeof q.given === 'string' ? q.given : '';
  return (
    <div className="flex flex-col gap-2">
      {text.trim() ? <p className="whitespace-pre-wrap rounded-8 border border-card bg-subtle px-3 py-2.5 text-13 text-ink">{text}</p> : <NotAnswered />}
      {q.type === 'SHORT' && Array.isArray(q.answer) && q.answer.length > 0 && <span className="text-12 text-ink-3">Accepted: {q.answer.join(' · ')}</span>}
      {q.type === 'LONG' && q.modelAnswer && (
        <details className="rounded-8 bg-accent-row px-2.5 py-1.5 text-12 text-accent-ink">
          <summary className="cursor-pointer font-medium">Model answer</summary>
          <p className="mt-1 whitespace-pre-wrap">{q.modelAnswer}</p>
        </details>
      )}
    </div>
  );
}

type ProgramTab = 'answer' | 'problem' | 'tests' | 'solution';
const PROGRAM_TABS: Array<{ value: ProgramTab; label: string }> = [
  { value: 'answer', label: 'Student Answer' },
  { value: 'problem', label: 'Problem Statement' },
  { value: 'tests', label: 'Test Cases' },
  { value: 'solution', label: 'Solution' },
];

/** A program: the student's code, the problem, its test cases and the teacher's solution. */
function ProgramView({ q }: { q: ReviewQuestion }) {
  const [tab, setTab] = useState<ProgramTab>('answer');
  const c = q.config;
  const language = c?.language ?? 'text';
  const code = typeof q.given === 'string' ? q.given : '';
  return (
    <div className="flex flex-col gap-3">
      <UnderTabs
        label="Program"
        value={tab}
        onChange={setTab}
        items={PROGRAM_TABS}
        trailing={
          <>
            {c && <Tag>{LANGUAGES[c.language]?.label ?? c.language}</Tag>}
            {!q.manual && <span className="inline-flex h-5 items-center rounded-full bg-accent-wash px-2 text-11 font-semibold text-accent-ink">Test-case graded</span>}
          </>
        }
      />
      {tab === 'answer' ? (
        code.trim() ? <AnswerCode code={code} language={language} /> : <NotAnswered />
      ) : tab === 'problem' ? (
        <div className="flex flex-col gap-3 text-13 text-ink">
          {c?.title && <h3 className="text-15 font-semibold">{c.title}</h3>}
          <p className="whitespace-pre-wrap leading-relaxed">{q.prompt}</p>
          {!!c?.constraints?.length && (
            <div className="flex flex-col gap-1">
              <h4 className="text-12 font-semibold text-ink-3">Constraints</h4>
              <ul className="list-disc pl-5">
                {c.constraints.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {!!c?.hints?.length && (
            <div className="flex flex-col gap-1">
              <h4 className="text-12 font-semibold text-ink-3">Hints</h4>
              <ul className="list-disc pl-5">
                {c.hints.map((h, i) => (
                  <li key={i}>{h.text}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : tab === 'tests' ? (
        <TestsList tests={c?.tests ?? []} />
      ) : c?.solution?.trim() ? (
        <AnswerCode code={c.solution} language={language} />
      ) : (
        <p className="py-6 text-center text-13 text-ink-4">No solution</p>
      )}
    </div>
  );
}

/** Code as handed in: one file, or a project's files (a web page's can be seen as the page). */
function AnswerCode({ code, language }: { code: string; language: string }) {
  const files = projectFiles(code);
  const web = language === 'web';
  const [file, setFile] = useState(0);
  const [page, setPage] = useState(web);
  if (!files?.length) return <CodeBlock code={code} lang={language} />;
  const at = Math.min(file, files.length - 1);
  const f = files[at]!;
  const chip = (on: boolean) => cx('h-7 rounded-6 px-2.5 font-mono text-12', on ? 'bg-ink text-white' : 'text-ink-2 hover:bg-shell');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {files.map((x, i) => (
          <button key={x.name} type="button" onClick={() => (setFile(i), setPage(false))} className={chip(!page && i === at)}>
            {x.name}
          </button>
        ))}
        {web && (
          <button type="button" onClick={() => setPage(true)} className={chip(page)}>
            Page
          </button>
        )}
      </div>
      {web && page ? (
        <div className="h-[420px] overflow-hidden rounded-8 border border-card">
          <WebPreview doc={pageOf(projectFrom(code, WEB_START))} label="The page handed in" />
        </div>
      ) : (
        <CodeBlock code={f.content} lang={modeOf(f.name)} />
      )}
    </div>
  );
}

const TOKEN_TONE: Record<TokenKind, string | undefined> = {
  plain: undefined,
  keyword: 'text-[#B48AF7]',
  string: 'text-[#F2C230]',
  number: 'text-[#A6E07E]',
  comment: 'italic text-[#7D8590]',
  meta: 'text-[#B48AF7]',
};

/** Read-only code on a dark panel, with line numbers and colours. */
function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const text = code.replace(/\s+$/, '');
  const tokens = useMemo(() => tokenize(text, lang), [text, lang]);
  const lines = text.split('\n').length;
  return (
    <div className="max-h-[520px] overflow-auto rounded-8 bg-[#16202B]" role="region" aria-label="Code">
      <div className="flex min-w-max py-2.5 font-mono text-13 leading-[1.6] [tab-size:4]">
        <span aria-hidden="true" className="sticky left-0 z-[1] flex shrink-0 select-none flex-col border-r border-[#26313D] bg-[#16202B] px-3 text-right text-[#6B7480]">
          {Array.from({ length: lines }, (_, i) => (
            <span key={i} className="num min-w-[2ch]">
              {i + 1}
            </span>
          ))}
        </span>
        <pre className="flex-1 whitespace-pre pl-4 pr-6 text-[#E6EDF3]">
          <code>{tokens.map((t, i) => (TOKEN_TONE[t.kind] ? <span key={i} className={TOKEN_TONE[t.kind]}>{t.text}</span> : t.text))}</code>
        </pre>
      </div>
    </div>
  );
}

function IOBox({ label, value, tone, className }: { label: string; value: string; tone?: 'ok' | 'bad'; className?: string }) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">{label}</span>
      <pre className={cx('max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-6 border p-2 font-mono text-12 leading-[1.5]', tone === 'ok' ? 'border-ok/25 bg-[#F4FAF6] text-ink' : tone === 'bad' ? 'border-danger/25 bg-danger-wash text-ink' : 'border-card bg-subtle text-ink')}>
        {value || <span className="text-ink-4">(empty)</span>}
      </pre>
    </div>
  );
}

/** The question's test cases, as the teacher set them. */
function TestsList({ tests }: { tests: CodeConfig['tests'] }) {
  if (!tests.length) return <p className="py-6 text-center text-13 text-ink-4">No test cases</p>;
  return (
    <ul className="@container flex flex-col gap-2">
      {tests.map((t, i) => (
        <li key={i} className="flex flex-col gap-2 rounded-10 border border-card p-3">
          <span className="flex items-center gap-2 text-13 font-medium text-ink">
            Case {i + 1}
            {t.hidden ? (
              <Tag>
                <Icon name="lock" size={11} /> Hidden
              </Tag>
            ) : t.sample ? (
              <Tag>Sample</Tag>
            ) : null}
          </span>
          <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">
            <IOBox label="Input" value={t.input} />
            <IOBox label="Expected" value={t.output} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** How each test case ran when it was handed in: open one to see its input, the expected and actual output, and any error. */
function TestResult({ result }: { result: QResult | null }) {
  const ran = judged(result);
  const cases = result?.cases ?? [];
  return (
    <section className="@container overflow-hidden rounded-12 border border-card bg-white">
      <div className="flex items-center gap-2 px-4 py-3">
        <h3 className="text-14 font-semibold text-ink">Test Result</h3>
        {ran && (
          <span className={cx('num ml-auto inline-flex h-6 items-center rounded-full px-2.5 text-12 font-semibold', result.passed === result.total && result.total > 0 ? 'bg-accent-row text-accent-ink' : result.passed ? 'bg-warn-wash text-warn-text' : 'bg-danger-wash text-danger')}>
            {result.passed} / {result.total} passed
          </span>
        )}
      </div>
      {!ran ? (
        <p className="border-t border-line px-4 py-6 text-center text-13 text-ink-4">No test results</p>
      ) : cases.length > 0 ? (
        <ul className="divide-y divide-line border-t border-line">
          {cases.map((c, i) => (
            <li key={i}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 hover:bg-subtle [&::-webkit-details-marker]:hidden">
                  <Icon name="chevRight" size={13} className="text-ink-4 transition-transform group-open:rotate-90" />
                  <span className="text-13 font-medium text-ink">Case {i + 1}</span>
                  {c.hidden ? (
                    <Tag>
                      <Icon name="lock" size={11} /> Hidden
                    </Tag>
                  ) : c.sample ? (
                    <Tag>Sample</Tag>
                  ) : null}
                  {typeof c.ms === 'number' && <span className="num ml-auto text-12 text-ink-4">{c.ms} ms</span>}
                  <span className={cx('inline-flex w-[68px] shrink-0 items-center justify-end gap-1 text-12 font-semibold', c.ok ? 'text-ok' : 'text-danger', typeof c.ms !== 'number' && 'ml-auto')}>
                    <Icon name={c.ok ? 'check' : 'x'} size={12} strokeWidth={2.4} />
                    {c.ok ? 'Passed' : 'Failed'}
                  </span>
                </summary>
                <div className="grid grid-cols-1 gap-2 px-4 pb-3 @lg:grid-cols-3 @lg:pl-10">
                  <IOBox label="Input" value={c.input ?? ''} />
                  <IOBox label="Expected" value={c.expected ?? ''} />
                  <IOBox label="Output" value={c.got ?? ''} tone={c.ok ? 'ok' : 'bad'} />
                  {c.error && <IOBox label="Error" value={c.error} tone="bad" className="@lg:col-span-3" />}
                </div>
              </details>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** The hand-in, for this question: its try, when, where it stands, tests passed and marks. */
function History({ s, q }: { s: ReviewDetail['submission']; q: ReviewQuestion }) {
  const th = 'h-9 px-4 text-left text-11 font-semibold uppercase tracking-[.05em] text-ink-4 whitespace-nowrap';
  const td = 'h-11 px-4 align-middle text-13 text-ink-2';
  return (
    <section className="overflow-hidden rounded-12 border border-card bg-white">
      <h3 className="px-4 pb-2.5 pt-3 text-14 font-semibold text-ink">Submission History</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[540px] border-collapse">
          <thead className="border-y border-card bg-shell">
            <tr>
              <th className={th}>Attempt</th>
              <th className={th}>Submitted On</th>
              <th className={th}>Status</th>
              <th className={th}>Test Cases</th>
              <th className={th}>Mark</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={cx(td, 'num')}>{s.attempt}</td>
              <td className={cx(td, 'num whitespace-nowrap')}>{fmt.dayTime(s.submittedAt)}</td>
              <td className={td}>
                <SubmissionPill status={s.status} late={s.late} />
              </td>
              <td className={cx(td, 'num')}>{judged(q.result) ? `${q.result.passed} / ${q.result.total}` : '—'}</td>
              <td className={cx(td, 'num whitespace-nowrap')}>
                {showMark(markOf(q))} / {q.marks}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** An assignment's own written answer and file, when it has them (they're marked as a whole, not here). */
function HandIn({ s }: { s: ReviewDetail['submission'] }) {
  if (!s.text && !s.fileName) return null;
  return (
    <section className="flex flex-col gap-3 rounded-12 border border-card bg-white px-4 py-3">
      {s.text && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-13 font-semibold text-ink">Written answer</h3>
          <p className="whitespace-pre-wrap rounded-8 bg-subtle p-3 text-13 text-ink">{s.text}</p>
        </div>
      )}
      {s.fileName && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-13 font-semibold text-ink">File</h3>
          {s.fileUrl ? (
            <a href={s.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 self-start rounded-8 border border-control px-3 py-2 text-13 text-ink hover:bg-hover">
              <Icon name="file" size={14} /> {s.fileName}
            </a>
          ) : (
            <span className="inline-flex items-center gap-2 text-13 text-ink-3">
              <Icon name="file" size={14} /> {s.fileName}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

// ───────────── Right: the marks ─────────────

const RING = 112;
const STROKE = 9;
const RADIUS = (RING - STROKE) / 2;
const ROUND = 2 * Math.PI * RADIUS;

/** The student's marks so far for the whole exercise, out of its total. */
function MarksRing({ earned, total }: { earned: number; total: number }) {
  const pct = total > 0 ? Math.round((earned / total) * 100) : 0;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * ROUND;
  return (
    <section className="flex flex-col gap-1.5 rounded-12 border border-card bg-white px-4 pb-4 pt-3">
      <h2 className="text-14 font-semibold text-ink">Overall Marks</h2>
      <div className="relative mx-auto" style={{ width: RING, height: RING }}>
        <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} role="img" aria-label={`${earned} of ${total} marks, ${pct} percent`}>
          <circle cx={RING / 2} cy={RING / 2} r={RADIUS} fill="none" strokeWidth={STROKE} className="stroke-shell" />
          {dash > 0 && (
            <circle
              cx={RING / 2}
              cy={RING / 2}
              r={RADIUS}
              fill="none"
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${dash} ${ROUND}`}
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
              className="stroke-accent"
              style={{ transition: 'stroke-dasharray 400ms ease' }}
            />
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="num text-18 font-semibold leading-none text-ink">
            {earned} / {total}
          </span>
          <span className="num mt-1 text-12 font-medium text-ink-3">{pct}%</span>
        </div>
      </div>
    </section>
  );
}

/**
 * One question's mark and feedback. The mark starts at what it has (a teacher's, else the automatic one, else 0) and
 * stays within 0 and the question's marks; a choice question's can't be changed. Cancel puts back what's saved.
 */
function MarkPanel({ sid, q, canGrade, moveOn, onMoveOn, onSaved }: { sid: string; q: ReviewQuestion; canGrade: boolean; moveOn: boolean; onMoveOn: (v: boolean) => void; onSaved: () => void }) {
  const toast = useToast();
  const start = () => String(round2(q.awarded ?? q.auto ?? 0));
  const [text, setText] = useState(start);
  const [feedback, setFeedback] = useState(q.result?.feedback ?? '');
  const [tab, setTab] = useState<'write' | 'quick'>('write');
  const [saved, setSaved] = useState(false);
  const fixed = FIXED.includes(q.type) || !canGrade;
  const value = clamp(Number.parseFloat(text), q.marks);

  const save = useMutation({
    mutationFn: () => api.post<{ ok: boolean; status: SubmissionStatus; score: number | null; marked: number; all: boolean }>(`/lms/submissions/${sid}/questions/${q.id}/mark`, { score: value, feedback: feedback.trim() || null }),
    onSuccess: () => {
      setText(String(value));
      setSaved(true);
      onSaved();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });

  /** Only text that can still become a mark (digits, one point, two decimals); above the maximum becomes the maximum. */
  const type = (raw: string) => {
    if (raw !== '' && !/^\d*\.?\d{0,2}$/.test(raw)) return;
    const v = Number.parseFloat(raw);
    setText(Number.isFinite(v) && v > q.marks ? String(q.marks) : raw);
    setSaved(false);
  };
  const step = (by: number) => {
    setText(String(clamp(value + by, q.marks)));
    setSaved(false);
  };
  const cancel = () => {
    setText(start());
    setFeedback(q.result?.feedback ?? '');
    setTab('write');
    setSaved(false);
  };
  const quick = (c: string) => {
    setFeedback((f) => (f.trim() ? `${f.trim()} ${c}` : c).slice(0, 5000));
    setTab('write');
    setSaved(false);
  };
  const stepper = 'flex w-9 items-center justify-center text-ink-2 hover:bg-shell disabled:cursor-not-allowed disabled:text-ink-6 disabled:hover:bg-transparent';

  return (
    <>
      <section className="rounded-12 border border-[#F1DDBF] bg-[#FFFCF6] px-4 pb-3.5 pt-3">
        <div className="flex items-start justify-between gap-2">
          <span className="text-13 font-semibold text-warn-ink">Manual Mark Override{q.manual ? '' : ' (Optional)'}</span>
          <span className="num shrink-0 pt-px text-12 text-ink-3">Maximum: {q.marks}</span>
        </div>
        <div className="mt-3 flex items-center gap-2.5">
          <div className={cx('flex h-10 items-stretch overflow-hidden rounded-8 border border-control bg-white focus-within:border-accent', fixed && 'bg-subtle')}>
            <button type="button" aria-label="Decrease mark" disabled={fixed || value <= 0} onClick={() => step(-1)} className={stepper}>
              <Icon name="minus" size={14} />
            </button>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Mark out of ${q.marks}`}
              value={text}
              disabled={fixed}
              onChange={(e) => type(e.target.value)}
              onBlur={() => setText(String(value))}
              className="num w-[72px] border-x border-control bg-transparent text-center text-16 font-semibold text-ink outline-none disabled:cursor-not-allowed disabled:text-ink-3"
            />
            <button type="button" aria-label="Increase mark" disabled={fixed || value >= q.marks} onClick={() => step(1)} className={stepper}>
              <Icon name="plus" size={14} />
            </button>
          </div>
          <span className="num text-18 font-semibold text-ink">/ {q.marks}</span>
        </div>
      </section>

      <section className="flex flex-col rounded-12 border border-card bg-white px-4 pb-4 pt-3">
        <h3 className="text-14 font-semibold text-ink">Feedback for Student</h3>
        <UnderTabs
          label="Feedback"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'write', label: 'Write Feedback' },
            { value: 'quick', label: 'Quick Comments' },
          ]}
        />
        {tab === 'write' ? (
          <Textarea aria-label="Feedback for student" rows={4} maxLength={5000} value={feedback} disabled={!canGrade} onChange={(e) => (setFeedback(e.target.value), setSaved(false))} className="mt-3" />
        ) : (
          <ul className="mt-3 flex flex-col gap-1.5">
            {QUICK_COMMENTS.map((c) => (
              <li key={c}>
                <button type="button" disabled={!canGrade} onClick={() => quick(c)} className="w-full rounded-8 border border-card bg-subtle px-2.5 py-1.5 text-left text-12 leading-snug text-ink-2 enabled:hover:border-accent enabled:hover:bg-accent-row enabled:hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-50">
                  {c}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-3">
        <label className="flex cursor-pointer select-none items-center gap-2 text-12 text-ink-2">
          <input type="checkbox" className="h-4 w-4 accent-[#17181B]" checked={moveOn} onChange={(e) => onMoveOn(e.target.checked)} />
          Move to next question after save
        </label>
        <div className="flex items-center gap-2">
          <Button size="lg" onClick={cancel} disabled={save.isPending}>
            Cancel
          </Button>
          <Button size="lg" variant="primary" className="flex-1" disabled={!canGrade || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : saved ? (
              <>
                <Icon name="check" size={14} /> Saved
              </>
            ) : (
              'Save Mark & Feedback'
            )}
          </Button>
        </div>
      </div>
    </>
  );
}
