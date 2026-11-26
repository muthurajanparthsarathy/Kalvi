'use client';

/**
 * Marking — one student's hand-in (their answers beside the right ones, automatic marks, a program's code with the tests
 * it passed — its marks can be given from them in a click — marks per question, feedback; mark it or send it back to
 * redo), and LMS → Submissions: work waiting to be marked in every course someone marks.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Drawer, EmptyState, ErrorState, Field, Input, Select, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { QTYPE, type ActivityKind, type CodeConfig, type HandedFile, type Option, type Phase, type Proctor, type QuestionType, type SubmissionStatus } from '@/lib/lms';
import { RichTextView } from './RichText';
import { LmsFrame, LmsTabs, PhaseTag, SubmissionPill } from './Bits';
import { FilesView, MatchView, NumberView, OrderView, ProctorLine } from './Answers';
import { CodeView } from './Code';

type SubmissionDetail = {
  activity: { id: string; title: string; kind: ActivityKind; phase: Phase; total: number; maxMarks: number | null; courseId: string; answerText: boolean; answerFile: boolean };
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
  questions: Array<{
    id: string;
    type: QuestionType;
    prompt: string;
    options: Option[];
    answer: string | string[] | null;
    marks: number;
    given: string | string[] | null;
    auto: number | null;
    awarded: number | null;
    manual: boolean;
    config: CodeConfig | null;
    result: { passed: number; total: number } | null;
    required: boolean;
    pairs: Array<{ id: string; left: string; right: string }> | null;
    tolerance: number | null;
    modelAnswer: string | null;
    files: HandedFile[];
  }>;
};

export function SubmissionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['lms', 'submission', id], queryFn: () => api.get<SubmissionDetail>(`/lms/submissions/${id}`) });
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [overall, setOverall] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const d = q.data;
  const markOf = (qq: SubmissionDetail['questions'][number]) => marks[qq.id] ?? (qq.awarded ?? qq.auto)?.toString() ?? '';
  const total = d ? (d.questions.length ? d.questions.reduce((n, qq) => n + (Number(markOf(qq)) || 0), 0) : Number(overall ?? d.submission.score ?? 0) || 0) : 0;
  const grade = useMutation({
    mutationFn: (status: 'GRADED' | 'RETURNED') =>
      api.post<{ score: number }>(`/lms/submissions/${id}/grade`, {
        status,
        marks: Object.fromEntries(d!.questions.map((qq) => [qq.id, markOf(qq)]).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
        overall: d!.questions.length ? null : overall === null ? d!.submission.score : overall === '' ? null : Number(overall),
        feedback: (feedback ?? d!.submission.feedback) || null,
      }),
    onSuccess: (_r, status) => {
      toast({ message: status === 'GRADED' ? `Marked — ${total} / ${d!.activity.total}` : 'Sent back to redo' });
      void qc.invalidateQueries({ queryKey: ['lms'] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErr(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  return (
    <Drawer
      open
      onClose={onClose}
      width={760}
      title={d ? d.submission.user.name : 'Submission'}
      subtitle={d ? `${d.activity.title}${d.submission.user.rollNumber ? ` · ${d.submission.user.rollNumber}` : ''}${d.activity.kind === 'ASSESSMENT' ? ` · try ${d.submission.attempt}` : ''}` : undefined}
      footer={
        d?.can.grade ? (
          <>
            <span className="num mr-auto text-13 text-ink-2">
              Marks: <b className="font-semibold text-ink">{total}</b> / {d.activity.total}
            </span>
            <Button loading={grade.isPending && grade.variables === 'RETURNED'} onClick={() => grade.mutate('RETURNED')}>
              Send back to redo
            </Button>
            <Button variant="primary" loading={grade.isPending && grade.variables === 'GRADED'} onClick={() => grade.mutate('GRADED')}>
              {d.submission.status === 'GRADED' ? 'Save marks' : 'Mark'}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={8} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 text-12 text-ink-3">
              <SubmissionPill status={d.submission.status} late={d.submission.late} />
              <span>Handed in {fmt.dayTime(d.submission.submittedAt)}</span>
              {d.submission.autoScore !== null && d.questions.some((qq) => !qq.manual) && <span>Marked automatically: {d.submission.autoScore}</span>}
              {d.submission.proctor && <ProctorLine p={d.submission.proctor} className="basis-full" />}
            </div>
            {d.questions.map((qq, i) => (
              <div key={qq.id} className="flex flex-col gap-2 rounded-10 border border-card p-3.5">
                <div className="flex items-start gap-3">
                  <span className="num mt-0.5 text-12 text-ink-4">Q{i + 1}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <RichTextView html={qq.prompt} className="text-13 text-ink" />
                    <span className="text-115 text-ink-4">{QTYPE[qq.type].label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {d.can.grade ? (
                      <Input
                        aria-label={`Marks for question ${i + 1}`}
                        type="number"
                        min={0}
                        max={qq.marks}
                        step="0.5"
                        value={markOf(qq)}
                        onChange={(e) => setMarks((m) => ({ ...m, [qq.id]: e.target.value }))}
                        invalid={!!err[`marks.${qq.id}`]}
                        className="h-8 w-[72px] text-right"
                        placeholder={qq.manual ? '—' : ''}
                      />
                    ) : (
                      <span className="num text-13">{markOf(qq) || '—'}</span>
                    )}
                    <span className="num whitespace-nowrap text-12 text-ink-3">/ {qq.marks}</span>
                  </div>
                </div>
                <GivenAnswer
                  q={qq}
                  // A program's marks from its tests: passed / total of the question's marks (rounded to a half).
                  onTestMarks={
                    d.can.grade && qq.type === 'CODE' && qq.result?.total
                      ? () => setMarks((m) => ({ ...m, [qq.id]: String(Math.round(((qq.result!.passed / qq.result!.total) * qq.marks) * 2) / 2) }))
                      : undefined
                  }
                />
                {err[`marks.${qq.id}`] && <span className="text-12 text-danger">{err[`marks.${qq.id}`]}</span>}
              </div>
            ))}
            {(d.submission.text || d.activity.answerText) && (
              <section className="flex flex-col gap-1.5">
                <h3 className="text-12 font-medium text-ink-3">Written answer</h3>
                <p className="whitespace-pre-wrap rounded-10 bg-subtle p-3 text-13 text-ink">{d.submission.text || <span className="text-ink-4">Nothing written</span>}</p>
              </section>
            )}
            {(d.submission.fileName || d.activity.answerFile) && (
              <section className="flex flex-col gap-1.5">
                <h3 className="text-12 font-medium text-ink-3">File</h3>
                {d.submission.fileUrl ? (
                  <a href={d.submission.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 self-start rounded-8 border border-control px-3 py-2 text-13 text-ink hover:bg-hover">
                    <Icon name="file" size={14} /> {d.submission.fileName}
                  </a>
                ) : (
                  <span className="text-13 text-ink-4">No file</span>
                )}
              </section>
            )}
            {!d.questions.length && (
              <Field label={`Marks (out of ${d.activity.maxMarks ?? '—'})`} error={err.overall}>
                {(fid) => <Input id={fid} type="number" min={0} step="0.5" value={overall ?? d.submission.score?.toString() ?? ''} onChange={(e) => setOverall(e.target.value)} disabled={!d.can.grade} className="max-w-[160px]" />}
              </Field>
            )}
            <Field label="Feedback" optional help="The student sees it once it’s marked or sent back.">
              {(fid) => <Textarea id={fid} value={feedback ?? d.submission.feedback ?? ''} onChange={(e) => setFeedback(e.target.value)} disabled={!d.can.grade} placeholder="What went well, what to work on" />}
            </Field>
          </>
        )}
      </div>
    </Drawer>
  );
}

/** A student's answer beside the right one. */
function GivenAnswer({ q, onTestMarks }: { q: SubmissionDetail['questions'][number]; onTestMarks?: () => void }) {
  if (q.type === 'CODE') {
    return (
      <div className="flex flex-col gap-2 pl-8">
        <CodeView code={q.given as string | null} config={q.config} result={q.result} />
        {onTestMarks && q.result && (
          <div className="flex flex-wrap items-center gap-2 text-12 text-ink-3">
            <Button size="sm" onClick={onTestMarks}>
              Give marks from tests ({Math.round(((q.result.passed / q.result.total) * q.marks) * 2) / 2} / {q.marks})
            </Button>
            <span>The tests ran in the student’s browser — read the code before you mark.</span>
          </div>
        )}
      </div>
    );
  }
  if (q.type === 'ORDERING')
    return (
      <div className="pl-8">
        <OrderView items={q.options} given={Array.isArray(q.given) ? q.given : undefined} right={q.options.map((o) => o.id)} reveal />
      </div>
    );
  if (q.type === 'MATCHING' && q.pairs)
    return (
      <div className="pl-8">
        <MatchView pairs={q.pairs} choices={null} given={Array.isArray(q.given) ? q.given : undefined} reveal />
      </div>
    );
  if (q.type === 'NUMERIC')
    return (
      <div className="pl-8">
        <NumberView given={typeof q.given === 'string' ? q.given : undefined} answer={q.answer} tolerance={q.tolerance} reveal />
      </div>
    );
  if (q.type === 'FILE')
    return (
      <div className="pl-8">
        <FilesView files={q.files} />
      </div>
    );
  if (q.type === 'SINGLE' || q.type === 'MULTIPLE' || q.type === 'TRUE_FALSE' || q.type === 'DROPDOWN') {
    const right = new Set(Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : []);
    const given = new Set(Array.isArray(q.given) ? q.given : q.given ? [q.given] : []);
    return (
      <ul className="flex flex-col gap-1 pl-8">
        {q.options.map((o) => (
          <li key={o.id} className={cx('flex items-center gap-2 rounded-6 px-2 py-1 text-13', given.has(o.id) && (right.has(o.id) ? 'bg-accent-row text-accent-ink' : 'bg-danger-wash text-danger'))}>
            <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px]', right.has(o.id) ? 'border-ok bg-ok text-white' : 'border-check')}>{right.has(o.id) && <Icon name="check" size={10} strokeWidth={3} />}</span>
            {o.text}
            {given.has(o.id) && <span className="ml-auto text-115">their answer</span>}
          </li>
        ))}
        {!given.size && <li className="px-2 text-12 text-ink-4">Not answered</li>}
      </ul>
    );
  }
  return (
    <div className="flex flex-col gap-1 pl-8">
      <p className={cx('whitespace-pre-wrap rounded-8 px-2.5 py-2 text-13', q.given ? 'bg-subtle text-ink' : 'text-ink-4')}>{(q.given as string) || 'Not answered'}</p>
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

type QueueItem = {
  id: string;
  status: SubmissionStatus;
  late: boolean;
  score: number | null;
  autoScore: number | null;
  attempt: number;
  submittedAt: string;
  gradedAt: string | null;
  user: { id: string; name: string; rollNumber: string | null };
  activity: { id: string; title: string; phase: Phase; kind: ActivityKind; total: number };
  course: { id: string; code: string; title: string };
};

/** LMS → Submissions. */
export function GradingQueue() {
  const [view, setView] = useState<'waiting' | 'marked'>('waiting');
  const [course, setCourse] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const waiting = useQuery({ queryKey: ['lms', 'grading', 'waiting'], queryFn: () => api.get<{ items: QueueItem[]; courses: Array<{ id: string; code: string; title: string }> }>('/lms/grading', { view: 'waiting' }) });
  const marked = useQuery({ queryKey: ['lms', 'grading', 'marked'], queryFn: () => api.get<{ items: QueueItem[]; courses: Array<{ id: string; code: string; title: string }> }>('/lms/grading', { view: 'marked' }), enabled: view === 'marked' });
  const q = view === 'waiting' ? waiting : marked;
  const items = (q.data?.items ?? []).filter((s) => !course || s.course.id === course);
  return (
    <LmsFrame crumbs={['Submissions']} title="Submissions" intro="Work students handed in that needs a person — written answers, files and long answers — across the courses you mark. Objective questions are marked automatically.">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <LmsTabs
            value={view}
            onChange={setView}
            items={[
              { value: 'waiting', label: 'To mark', count: waiting.data?.items.length ?? null, tone: 'warn' },
              { value: 'marked', label: 'Marked by staff' },
            ]}
          />
        </div>
        {(waiting.data?.courses.length ?? 0) > 1 && (
          <Select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)} className="w-[260px]">
            <option value="">All courses</option>
            {waiting.data!.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </Select>
        )}
      </div>
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonLines rows={6} />
      ) : !items.length ? (
        <EmptyState title={view === 'waiting' ? 'Nothing to mark' : 'Nothing marked yet'}>{view === 'waiting' ? 'Hand-ins that need you show here as students hand them in.' : 'Work you and other staff mark shows here.'}</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-10 border border-card bg-white">
          {items.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setOpen(s.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-2.5 text-left hover:bg-subtle">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-13 font-medium text-ink">
                    {s.user.name} {s.user.rollNumber && <span className="num font-normal text-ink-3">· {s.user.rollNumber}</span>}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-12 text-ink-3">
                    <PhaseTag phase={s.activity.phase} />
                    <span className="truncate">
                      {s.activity.title} · {s.course.code}
                    </span>
                  </span>
                </span>
                <span className="num text-12 text-ink-3">{view === 'waiting' ? `Handed in ${fmt.dayTime(s.submittedAt)}` : `Marked ${fmt.dayTime(s.gradedAt)}`}</span>
                <span className="w-[150px] text-right max-[700px]:w-auto">{s.status === 'GRADED' && s.score !== null ? <span className="num text-13 font-medium">{s.score} / {s.activity.total}</span> : <SubmissionPill status={s.status} late={s.late} />}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <SubmissionDrawer id={open} onClose={() => setOpen(null)} />}
    </LmsFrame>
  );
}
