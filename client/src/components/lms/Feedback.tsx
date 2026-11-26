'use client';

/**
 * A course's feedback. Staff read its forms as a table — the form and when it runs, its term, how many questions it
 * asks, how many of the students have answered, Results and ⋯ (edit / publish / close / remove) — and make them in
 * a large form — General (term, title, description), Rating scale (numbers, stars or emoji, end labels), Questions
 * (rating or text, category, required, reorder; a starter set), Availability (opens, closes, grace days) and Privacy
 * (anonymous) — then read the results: answered of expected, the overall and per-category averages, each question's
 * average and spread, every comment, who hasn't answered (unless anonymous) — a question-by-question
 * report through the college's own print preview (Print / PDF), or the answers as CSV. Analysis reads the same
 * ratings as scores: a bar a question against the percentage it reached, what each P stands for, and a row each with
 * how many gave every rating — with who is yet to answer under it. One filter bar — question search, category, kind,
 * and a student box on Users — narrows all three alike, and Print / PDF and Export CSV always carry out whichever of
 * the three is open, narrowed as it reads on screen: the report as questions, Analysis as the consolidated
 * parameters, Users as the sheet of students. Students answer each open form once.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button, Checkbox, Dialog, EmptyState, ErrorState, Field, FormStamp, Input, Menu, MenuItem, Notice, SearchInput, Segmented, Select, SkeletonLines, Textarea, Toggle, useConfirm, useToast } from '@/components/ui';
import { ACCENT } from '@/components/ui/charts';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { fromLocalInput, toLocalInput, type CourseDetail } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { Stat } from './Bits';
import { printable } from './printable';
import { LabelBox } from './ExerciseForm';

type Term = 'BEGINNING' | 'MID' | 'END' | 'OTHER';
type Style = 'NUMBER' | 'STAR' | 'EMOJI';
type Scale = { style: Style; min: number; max: number; minLabel: string | null; maxLabel: string | null };
type Question = { id: string; kind: 'RATING' | 'TEXT'; text: string; category: string | null; required: boolean };
type State = 'DRAFT' | 'UPCOMING' | 'OPEN' | 'GRACE' | 'ENDED' | 'CLOSED';
type Form = {
  id: string;
  title: string;
  term: Term;
  description: string | null;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'CLOSED';
  state: State;
  /** It goes out by itself at its start time and stops at its end time. */
  autoPublish: boolean;
  scale: Scale;
  questions: Question[];
  opensAt: string | null;
  closesAt: string | null;
  lateUntil: string | null;
  graceDays: number;
  anonymous: boolean;
  responses: number;
  createdAt: string;
  updatedAt: string;
  answeredAt?: string | null;
};
type List = { can: { manage: boolean; results: boolean; answer: boolean }; expected: number; items: Form[] };
type Results = {
  form: Form;
  course: { code: string; title: string };
  expected: number;
  answered: number;
  average: number | null;
  categories: Array<{ name: string; average: number | null; answers: number }>;
  questions: Array<Question & { answered: number; average: number | null; counts: Array<{ value: number; count: number }>; comments: Array<{ text: string; name: string | null }> }>;
  people: { answered: Array<{ id: string; name: string; number: string | null; at: string }>; waiting: Array<{ id: string; name: string; number: string | null }> } | null;
  rows: Array<{ name: string | null; number: string | null; at: string | null; answers: Record<string, number | string> }>;
};

export const TERM: Record<Term, string> = { BEGINNING: 'Beginning of course', MID: 'Middle of course', END: 'End of course', OTHER: 'Other' };
const STYLE: Record<Style, string> = { NUMBER: 'Numbers', STAR: 'Stars', EMOJI: 'Emoji' };
const EMOJI = ['😞', '🙁', '😐', '🙂', '😄'];
const STATE: Record<State, { label: string; tone: string }> = {
  DRAFT: { label: 'Draft', tone: 'bg-shell text-ink-2' },
  UPCOMING: { label: 'Opens later', tone: 'bg-ask-wash text-ask' },
  OPEN: { label: 'Open', tone: 'bg-accent-row text-accent-ink' },
  GRACE: { label: 'Late answers taken', tone: 'bg-warn-wash text-warn-text' },
  ENDED: { label: 'Ended', tone: 'bg-shell text-ink-3' },
  CLOSED: { label: 'Closed', tone: 'bg-shell text-ink-3' },
};
const MAX_TEXT = 500;
const one = (n: number | null) => (n == null ? '—' : (Math.round(n * 10) / 10).toFixed(1));
const windowLabel = (f: Pick<Form, 'opensAt' | 'closesAt' | 'lateUntil'> & { state?: State }) =>
  f.state === 'CLOSED'
    ? 'closed — no more answers'
    : f.state === 'ENDED'
      ? `closed ${fmt.dayTime(f.closesAt)}`
      : [f.opensAt ? `${f.state === 'UPCOMING' ? 'opens' : 'opened'} ${fmt.dayTime(f.opensAt)}` : f.state === 'DRAFT' ? 'opens when published' : 'open now', f.closesAt ? `closes ${fmt.dayTime(f.closesAt)}` : 'no closing date', f.lateUntil ? `late answers till ${fmt.day(f.lateUntil)}` : null].filter(Boolean).join(' · ');

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-115 font-medium', tone)}>{children}</span>;
}

/** A rating answer in the form's style — what students click, and what the builder previews. */
function RatingInput({ scale, value, onChange, label, disabled }: { scale: Scale; value: number | null; onChange?: (v: number) => void; label: string; disabled?: boolean }) {
  const values = Array.from({ length: scale.max - scale.min + 1 }, (_, i) => scale.min + i);
  return (
    <div className="flex flex-col gap-1">
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {values.map((v, i) => {
          const on = value === v;
          const lit = scale.style === 'STAR' && value != null && v <= value;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${v}${i === 0 && scale.minLabel ? ` — ${scale.minLabel}` : i === values.length - 1 && scale.maxLabel ? ` — ${scale.maxLabel}` : ''}`}
              disabled={disabled}
              onClick={() => onChange?.(v)}
              className={cx(
                'flex h-9 min-w-9 items-center justify-center rounded-8 border px-2 disabled:cursor-default',
                scale.style === 'NUMBER' && cx('num text-13 font-semibold', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 enabled:hover:border-control-hover'),
                scale.style === 'STAR' && cx('border-transparent text-[22px] leading-none', lit ? 'text-[#E8A33D]' : 'text-[#D6D3CC] enabled:hover:text-[#E8A33D]'),
                scale.style === 'EMOJI' && cx('text-[22px] leading-none', on ? 'border-ink bg-subtle' : 'border-transparent opacity-60 enabled:hover:opacity-100'),
              )}
            >
              {scale.style === 'NUMBER' ? v : scale.style === 'STAR' ? '★' : EMOJI[v - 1]}
            </button>
          );
        })}
      </div>
      {(scale.minLabel || scale.maxLabel) && (
        <div className="flex justify-between gap-4 text-12 text-ink-3" style={{ maxWidth: values.length * 42 }}>
          <span>{scale.minLabel}</span>
          <span>{scale.maxLabel}</span>
        </div>
      )}
    </div>
  );
}

export function FeedbackTab({ detail }: { detail: CourseDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const id = detail.course.id;
  const q = useQuery({ queryKey: ['lms', 'feedback', id], queryFn: () => api.get<List>(`/lms/courses/${id}/feedback`) });
  const [editing, setEditing] = useState<Form | 'new' | null>(null);
  /** The form whose dates are open (Closed → its start and end again). */
  const [dates, setDates] = useState<Form | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['lms', 'feedback'] });
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const status = useMutation({
    mutationFn: (v: { id: string; status: Form['status'] }) => api.patch(`/lms/feedback/${v.id}/status`, { status: v.status }),
    onSuccess: (_r, v) => (toast({ message: v.status === 'PUBLISHED' ? 'Published — students can answer it' : v.status === 'SCHEDULED' ? 'It publishes itself at its start time' : v.status === 'CLOSED' ? 'Closed — no more answers' : 'Unpublished — students don’t see it now' }), refresh()),
    onError: fail,
  });
  const remove = useMutation({ mutationFn: (fid: string) => api.del(`/lms/feedback/${fid}`), onSuccess: () => (toast({ message: 'Feedback form removed' }), refresh()), onError: fail });
  if (q.isError) return <ErrorState title="Couldn’t load feedback" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return <SkeletonLines rows={6} />;
  if (viewing && d.can.results) return <ResultsView id={viewing} onBack={() => setViewing(null)} />;
  const staff = d.can.results;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-12 text-ink-3">{staff ? `${d.items.length} form${d.items.length === 1 ? '' : 's'} · ${d.expected} students can answer` : 'Tell your teachers how the course is going — each form once.'}</span>
        {d.can.manage && (
          <Button size="sm" variant="primary" icon="plus" className="ml-auto" onClick={() => setEditing('new')}>
            New feedback form
          </Button>
        )}
      </div>
      {!d.items.length ? (
        <EmptyState
          compact
          title={staff ? 'No feedback forms yet' : 'No feedback to give yet'}
          actions={
            d.can.manage ? (
              <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
                New feedback form
              </Button>
            ) : undefined
          }
        >
          {staff ? 'Ask students how the course is going — at its beginning, middle or end. Ratings and comments, anonymous if you like.' : 'Feedback forms from your teachers show here when they open.'}
        </EmptyState>
      ) : (
        <>
          {/* Staff read the forms as a table — one row a form, with its term, how many questions it asks and how many have answered. */}
          {staff ? (
            <div className="overflow-x-auto rounded-10 border border-card bg-white">
              <table className="w-full min-w-[880px] text-13">
                <thead>
                  <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                    <th scope="col" className="w-[56px] px-4 py-2.5 font-medium">
                      S.No
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Feedback form
                    </th>
                    <th scope="col" className="w-[140px] px-3 py-2.5 font-medium">
                      Term
                    </th>
                    <th scope="col" className="w-[96px] px-3 py-2.5 text-center font-medium">
                      Questions
                    </th>
                    <th scope="col" className="w-[180px] px-3 py-2.5 font-medium">
                      Answered
                    </th>
                    <th scope="col" className="w-[150px] px-4 py-2.5 text-right font-medium">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((f, i) => {
                    // What the one publish action does here: it's out (by hand or waiting for its start time), or it's over.
                    const live = f.status === 'PUBLISHED' || f.status === 'SCHEDULED';
                    const ended = f.state === 'ENDED' || f.state === 'CLOSED';
                    const starts = f.opensAt ? new Date(f.opensAt).getTime() : null;
                    const rating = f.questions.filter((x) => x.kind === 'RATING').length;
                    return (
                      <tr key={f.id} className="border-b border-line-soft align-top last:border-0 hover:bg-subtle">
                        <td className="num px-4 py-3 text-ink-3">{i + 1}</td>
                        <td className="px-3 py-3">
                          <span className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => setViewing(f.id)} className="text-13 font-semibold text-ink hover:underline hover:underline-offset-2">
                              {f.title}
                            </button>
                            <Pill tone={STATE[f.state].tone}>{STATE[f.state].label}</Pill>
                            {/* It needs nobody to press Publish — its start time does that, and its end time stops it. */}
                            {f.autoPublish && <Pill tone="bg-ask-wash text-ask">Automatic</Pill>}
                            {f.anonymous && <Pill tone="bg-shell text-ink-2">Anonymous</Pill>}
                          </span>
                          <span className="block text-12 text-ink-3">{windowLabel(f)}</span>
                        </td>
                        <td className="px-3 py-3 text-ink-2">{TERM[f.term]}</td>
                        <td className="num px-3 py-3 text-center text-ink-2" title={`${rating} rating · ${f.questions.length - rating} text`}>
                          {f.questions.length}
                        </td>
                        <td className="px-3 py-3">
                          <span className="flex items-center gap-2" title={`${f.responses} of ${d.expected} answered`}>
                            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-shell">
                              <span className="block h-full rounded-full" style={{ width: `${d.expected ? Math.min(100, (f.responses / d.expected) * 100) : 0}%`, background: ACCENT }} />
                            </span>
                            <span className="num shrink-0 text-12 text-ink-2">
                              {f.responses}/{d.expected}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center justify-end gap-1.5">
                            <Button size="sm" onClick={() => setViewing(f.id)}>
                              Results
                            </Button>
                            {d.can.manage && (
                              <Menu
                                align="right"
                                trigger={({ toggle }) => (
                                  <Button size="icon" variant="ghost" aria-label={`More for ${f.title}`} onClick={toggle}>
                                    <Icon name="dots" size={14} />
                                  </Button>
                                )}
                              >
                                {(close) => (
                                  <>
                                    <MenuItem icon="edit" onClick={() => (close(), setEditing(f))}>
                                      Edit
                                    </MenuItem>
                                    {/*
                                      One action for putting it out and taking it back. A draft: Publish — at its start time
                                      when that is still ahead (it goes out by itself then), else straight away. Out already:
                                      Unpublish — back to a draft, or closed once answers are in, so they're kept. Its end
                                      time past, or closed by hand: Closed, which opens its dates again.
                                    */}
                                    {ended ? (
                                      <MenuItem icon="lock" onClick={() => (close(), setDates(f))}>
                                        Closed
                                      </MenuItem>
                                    ) : live ? (
                                      <MenuItem icon="history" onClick={() => (close(), status.mutate({ id: f.id, status: f.responses ? 'CLOSED' : 'DRAFT' }))}>
                                        Unpublish
                                      </MenuItem>
                                    ) : (
                                      <MenuItem icon="eye" onClick={() => (close(), status.mutate({ id: f.id, status: starts && starts > Date.now() ? 'SCHEDULED' : 'PUBLISHED' }))}>
                                        Publish
                                      </MenuItem>
                                    )}
                                    <MenuItem
                                      icon="trash"
                                      danger
                                      onClick={async () => {
                                        close();
                                        if (await confirm({ title: `Remove “${f.title}”?`, body: f.responses ? `Its ${f.responses} answers go too. Close it instead to keep them.` : 'Nobody has answered it yet.', action: 'Remove' }))
                                          remove.mutate(f.id);
                                      }}
                                    >
                                      Remove
                                    </MenuItem>
                                  </>
                                )}
                              </Menu>
                            )}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* A student's own list: the form, when it is open, and whether they have answered it. */
            <ul className="flex flex-col divide-y divide-line rounded-10 border border-card bg-white">
              {d.items.map((f) => {
                const open = f.state === 'OPEN' || f.state === 'GRACE';
                return (
                  <li key={f.id} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-13 font-semibold text-ink">{f.title}</span>
                        <Pill tone={STATE[f.state].tone}>{STATE[f.state].label}</Pill>
                        {f.anonymous && <Pill tone="bg-shell text-ink-2">Anonymous</Pill>}
                      </span>
                      <span className="text-12 text-ink-3">{[TERM[f.term], f.status !== 'DRAFT' ? windowLabel(f) : null].filter(Boolean).join(' · ')}</span>
                    </span>
                    {f.answeredAt ? (
                      <span className="flex items-center gap-1.5 text-12 text-accent-ink">
                        <Icon name="check" size={13} /> Answered {fmt.day(f.answeredAt)}
                      </span>
                    ) : open && d.can.answer ? (
                      <Button size="sm" variant="primary" onClick={() => setAnswering(f.id)}>
                        Give feedback
                      </Button>
                    ) : (
                      <span className="text-12 text-ink-3">{f.state === 'UPCOMING' ? `Opens ${fmt.dayTime(f.opensAt)}` : 'Not answered'}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {editing && <FeedbackFormDialog courseId={id} form={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {dates && <FeedbackDatesDialog form={dates} onClose={() => setDates(null)} onSaved={refresh} />}
      {answering && <AnswerDialog id={answering} onClose={() => setAnswering(null)} onDone={refresh} />}
    </div>
  );
}

// ───────────── Making a form ─────────────

const newId = () => `q${Math.random().toString(36).slice(2, 9)}`;
/** A starter set: teaching, content and the course as a whole. */
const STARTER: Array<Omit<Question, 'id'>> = [
  { kind: 'RATING', text: 'The teacher explained the topics clearly', category: 'Teaching', required: true },
  { kind: 'RATING', text: 'The pace of the classes was right for me', category: 'Teaching', required: true },
  { kind: 'RATING', text: 'My doubts were answered', category: 'Teaching', required: true },
  { kind: 'RATING', text: 'The course material was useful', category: 'Content', required: true },
  { kind: 'RATING', text: 'The exercises helped me learn', category: 'Content', required: true },
  { kind: 'RATING', text: 'Overall, how would you rate this course?', category: 'Overall', required: true },
  { kind: 'TEXT', text: 'What did you like most?', category: 'Overall', required: false },
  { kind: 'TEXT', text: 'What should be improved?', category: 'Overall', required: false },
];

type Key = 'general' | 'scale' | 'questions' | 'availability' | 'privacy';
/**
 * The form is filled in two steps, with a rail down its left: Configuration (what it is, how it's rated, when it's
 * open, whether it's anonymous) and Questions. Every field is the same as before — only the way they're laid out.
 */
type StepKey = 'config' | 'questions';
const STEP_ORDER: StepKey[] = ['config', 'questions'];
const STEPS: Record<StepKey, { title: string; hint: string; icon: IconName; heading: string; lead: string }> = {
  config: { title: 'Configuration', hint: 'title, scale & schedule', icon: 'arrange', heading: 'Configuration', lead: 'What the form is, how answers are rated, and when students can answer it.' },
  questions: { title: 'Questions', hint: 'what you ask', icon: 'quiz', heading: 'Questions', lead: 'What students are asked — a rating against the scale, or an answer in their own words.' },
};
/** One headed set of fields inside a step — Basic information, Rating scale, Schedule & settings. */
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3.5">
    <h4 className="text-11 font-semibold uppercase tracking-[.07em] text-ink-4">{title}</h4>
    {children}
  </section>
);

/** Which step a section's fields sit in, so a field the server turns down opens its own step. */
const STEP_OF: Record<Key, StepKey> = { general: 'config', scale: 'config', availability: 'config', privacy: 'config', questions: 'questions' };
type F = { title: string; term: Term; description: string; scale: Scale; questions: Question[]; opensAt: string; closesAt: string; graceDays: string; anonymous: boolean; autoPublish: boolean };

/**
 * Its dates on their own — Closed opens this, so a form that has run its course goes out again without walking the
 * whole editor. Only when it opens and when it closes; everything else about it stays as it was. Publish puts it out:
 * at its start time when that is still ahead (it goes out by itself then), else straight away.
 */
function FeedbackDatesDialog({ form, onClose, onSaved }: { form: Form; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [opensAt, setOpensAt] = useState(toLocalInput(form.opensAt));
  const [closesAt, setClosesAt] = useState(toLocalInput(form.closesAt));
  const [err, setErr] = useState<Record<string, string>>({});
  // A start time still ahead of us publishes it by itself then; anything else goes out now.
  const later = !!opensAt && new Date(opensAt).getTime() > Date.now();
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title,
        term: form.term,
        description: form.description,
        scale: form.scale,
        questions: form.questions,
        opensAt: fromLocalInput(opensAt),
        closesAt: fromLocalInput(closesAt),
        graceDays: form.graceDays,
        anonymous: form.anonymous,
        autoPublish: later,
      };
      // The dates first — then out it goes, unless its start time is doing that for us.
      await api.put(`/lms/feedback/${form.id}`, body);
      if (!later) await api.patch(`/lms/feedback/${form.id}/status`, { status: 'PUBLISHED' });
    },
    onSuccess: () => {
      toast({ message: later ? 'It publishes itself at its start time' : 'Published — students can answer it' });
      onSaved();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErr(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Publish “${form.title}”`}
      description="When it opens and when it closes — the questions and the rest stay as they are."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="eye" loading={save.isPending} onClick={() => save.mutate()}>
            Publish
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="grid grid-cols-2 gap-3 max-[560px]:grid-cols-1">
          <Field label="Opens" optional help="Empty: as soon as it’s published" error={err.opensAt}>
            {(fid) => <Input id={fid} type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} invalid={!!err.opensAt} />}
          </Field>
          <Field label="Closes" optional help="Empty: until you close it" error={err.closesAt}>
            {(fid) => <Input id={fid} type="datetime-local" value={closesAt} min={opensAt || undefined} onChange={(e) => setClosesAt(e.target.value)} invalid={!!err.closesAt} />}
          </Field>
        </div>
        <p className="text-12 text-ink-3">{later ? `It goes out by itself on ${fmt.dayTime(fromLocalInput(opensAt))}${closesAt ? `, and stops on ${fmt.dayTime(fromLocalInput(closesAt))}` : ''}.` : `It goes out now${closesAt ? `, and stops on ${fmt.dayTime(fromLocalInput(closesAt))}` : ' and stays open until you unpublish it'}.`}</p>
      </div>
    </Dialog>
  );
}

function FeedbackFormDialog({ courseId, form, onClose, onSaved }: { courseId: string; form: Form | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const locked = !!form?.responses;
  const [f, setF] = useState<F>(() => ({
    title: form?.title ?? `${TERM.END} feedback`,
    term: form?.term ?? 'END',
    description: form?.description ?? '',
    scale: form?.scale ?? { style: 'NUMBER', min: 1, max: 5, minLabel: 'Poor', maxLabel: 'Excellent' },
    questions: form?.questions ?? [],
    opensAt: toLocalInput(form?.opensAt),
    closesAt: toLocalInput(form?.closesAt),
    graceDays: String(form?.graceDays ?? 0),
    anonymous: form?.anonymous ?? true,
    // A new form goes out by itself: give it a start time and nobody has to come back and press Publish.
    autoPublish: form ? form.autoPublish : true,
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const [step, setStep] = useState<StepKey>('config');
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, patch: Partial<Question>) => setF((x) => ({ ...x, questions: x.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));
  const move = (i: number, by: number) =>
    setF((x) => {
      const qs = [...x.questions];
      const [q] = qs.splice(i, 1);
      qs.splice(i + by, 0, q!);
      return { ...x, questions: qs };
    });
  const categories = [...new Set(f.questions.map((q) => q.category).filter((c): c is string => !!c))];
  const sectionOf = (k: string): Key => (k.startsWith('questions') ? 'questions' : k.startsWith('scale') ? 'scale' : k === 'opensAt' || k === 'closesAt' || k === 'graceDays' || k === 'autoPublish' ? 'availability' : k === 'anonymous' ? 'privacy' : 'general');
  const save = useMutation({
    mutationFn: () => {
      const body = { title: f.title, term: f.term, description: f.description || null, scale: f.scale, questions: f.questions.map((q) => ({ ...q, category: q.category?.trim() || null })), opensAt: fromLocalInput(f.opensAt), closesAt: fromLocalInput(f.closesAt), graceDays: Number(f.graceDays) || 0, anonymous: f.anonymous, autoPublish: f.autoPublish };
      return form ? api.put(`/lms/feedback/${form.id}`, body) : api.post(`/lms/courses/${courseId}/feedback`, body);
    },
    onSuccess: () => {
      toast({ message: form ? 'Feedback form saved' : 'Feedback form added — publish it when it’s ready' });
      onSaved();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        setErr(fe);
        // Straight to the step holding the first field the server turned down.
        const bad = Object.keys(fe).map((k) => STEP_OF[sectionOf(k)]).find(Boolean);
        if (bad) setStep(bad);
      }
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const ratings = f.questions.filter((q) => q.kind === 'RATING').length;
  const at = STEP_ORDER.indexOf(step);
  const last = at === STEP_ORDER.length - 1;
  const stepSummary: Record<StepKey, string> = {
    config: `${TERM[f.term]} · ${STYLE[f.scale.style]} ${f.scale.min}–${f.scale.max} · ${windowLabel({ opensAt: fromLocalInput(f.opensAt), closesAt: fromLocalInput(f.closesAt), lateUntil: null })}`,
    questions: `${f.questions.length} question${f.questions.length === 1 ? '' : 's'} — ${ratings} rating, ${f.questions.length - ratings} text${categories.length ? ` · ${categories.join(', ')}` : ''}`,
  };
  return (
    <Dialog
      open
      onClose={onClose}
      width={1040}
      className="h-[min(760px,calc(var(--app-h)-32px))]"
      title={form ? 'Edit feedback form' : 'New feedback form'}
      description="Students answer once while it’s open. Publish it when it’s ready."
      stamp={<FormStamp entity={form ? { type: 'lms_feedback', id: form.id } : null} />}
      footer={
        <>
          <span className="num mr-auto text-12 text-ink-3">
            Step {at + 1} of {STEP_ORDER.length} · {STEPS[step].title}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          {at > 0 && (
            <Button icon="arrowLeft" onClick={() => setStep(STEP_ORDER[at - 1]!)}>
              Back
            </Button>
          )}
          {last ? (
            <Button variant="primary" icon="check" loading={save.isPending} onClick={() => save.mutate()}>
              {form ? 'Save changes' : 'Add feedback form'}
            </Button>
          ) : (
            <Button variant="primary" iconRight="arrowRight" onClick={() => setStep(STEP_ORDER[at + 1]!)}>
              Next
            </Button>
          )}
        </>
      }
    >
      {/* Steps down the left, the step's fields beside them — the fields themselves are unchanged. */}
      <div className="grid min-h-0 flex-1 grid-cols-[228px_minmax(0,1fr)] gap-5 max-[760px]:grid-cols-1 max-[760px]:gap-3">
        <nav aria-label="Steps" className="flex min-h-0 flex-col gap-1 border-r border-line-soft pr-4 max-[760px]:border-b max-[760px]:border-r-0 max-[760px]:pb-3 max-[760px]:pr-0">
          <p className="px-2.5 pb-1.5 text-11 font-semibold uppercase tracking-[.07em] text-ink-4">Steps</p>
          <div className="flex flex-col gap-1 max-[760px]:flex-row">
            {STEP_ORDER.map((k, n) => {
              const st = STEPS[k];
              const on = step === k;
              const bad = (Object.keys(err) as string[]).some((x) => STEP_OF[sectionOf(x)] === k);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStep(k)}
                  aria-current={on ? 'step' : undefined}
                  className={cx('flex min-w-0 flex-1 items-start gap-2.5 rounded-10 px-2.5 py-2.5 text-left transition-colors', on ? 'bg-accent-wash' : 'hover:bg-hover')}
                >
                  <span className={cx('mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-12 font-semibold', bad ? 'bg-danger-wash text-danger' : on ? 'bg-accent text-white' : 'bg-control text-ink-2')}>
                    {bad ? <Icon name="warn" size={14} /> : <Icon name={st.icon} size={14} />}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className={cx('text-135 font-semibold leading-snug', on ? 'text-accent-ink' : 'text-ink')}>
                      {n + 1}. {st.title}
                    </span>
                    <span className="truncate text-12 text-ink-4">{st.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {/* How far through it is, at the foot of the rail. */}
          <div className="mt-auto flex flex-col gap-1.5 px-2.5 pb-1 pt-4 max-[760px]:hidden">
            <span className="text-11 font-semibold uppercase tracking-[.07em] text-ink-4">Progress</span>
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-shell">
              <span className="block h-full rounded-full transition-[width]" style={{ width: `${((at + 1) / STEP_ORDER.length) * 100}%`, background: ACCENT }} />
            </span>
            <span className="num text-12 text-ink-3">
              Step {at + 1} of {STEP_ORDER.length}
            </span>
            <span className="text-12 leading-relaxed text-ink-4">{stepSummary[step]}</span>
          </div>
        </nav>

        <main className="flex min-h-0 flex-col gap-5 overflow-y-auto pb-1 pr-1">
          <header className="flex flex-col gap-0.5 border-b border-line-soft pb-3">
            <h3 className="text-15 font-semibold tracking-[-.01em] text-ink">{STEPS[step].heading}</h3>
            <p className="text-125 text-ink-3">{STEPS[step].lead}</p>
          </header>
          {locked && <Notice tone="info">{form!.responses} answered already — its questions, scale and anonymity stay as they were answered. Its title, description and dates can still change.</Notice>}

          {step === 'config' && (
            <>
            <Group title="Basic information">
              <LabelBox label="Feedback term" required>
                <Segmented<Term>
                  label="Feedback term"
                  value={f.term}
                  onChange={(t) => setF((x) => ({ ...x, term: t, title: !x.title || Object.values(TERM).some((l) => x.title === `${l} feedback`) ? (t === 'OTHER' ? 'Course feedback' : `${TERM[t]} feedback`) : x.title }))}
                  options={(Object.keys(TERM) as Term[]).map((t) => ({ value: t, label: TERM[t] }))}
                />
              </LabelBox>
              <Field label="Title" required error={err.title}>
                {(fid) => <Input id={fid} value={f.title} maxLength={120} onChange={(e) => set('title', e.target.value)} invalid={!!err.title} />}
              </Field>
              <Field label="Description" optional help="Shown to students above the questions" error={err.description}>
                {(fid) => <Textarea id={fid} value={f.description} maxLength={1000} onChange={(e) => set('description', e.target.value)} placeholder="Why you’re asking, and how it’ll be used" />}
              </Field>
            </Group>

            <Group title="Rating scale">
              <div className="grid grid-cols-[1fr_1fr] gap-4 max-[900px]:grid-cols-1">
                <div className="flex flex-col gap-4">
                  <LabelBox label="Rating type" required hint="Every rating question uses it.">
                    <Segmented<Style> label="Rating type" value={f.scale.style} disabled={locked} onChange={(st) => set('scale', { ...f.scale, style: st, min: st === 'NUMBER' ? f.scale.min : 1, max: st === 'EMOJI' ? 5 : f.scale.max })} options={(Object.keys(STYLE) as Style[]).map((st) => ({ value: st, label: STYLE[st] }))} />
                  </LabelBox>
                  <div className="grid grid-cols-2 gap-3">
                    <LabelBox label="From">
                      <select aria-label="Scale from" className="h-9 rounded-7 border border-control bg-white px-2.5 text-135 disabled:bg-subtle" disabled={locked || f.scale.style !== 'NUMBER'} value={f.scale.min} onChange={(e) => set('scale', { ...f.scale, min: Number(e.target.value) })}>
                        {[0, 1].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </LabelBox>
                    <LabelBox label="To">
                      <select aria-label="Scale to" className="h-9 rounded-7 border border-control bg-white px-2.5 text-135 disabled:bg-subtle" disabled={locked || f.scale.style === 'EMOJI'} value={f.scale.max} onChange={(e) => set('scale', { ...f.scale, max: Number(e.target.value) })}>
                        {[3, 4, 5, 7, 10].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </LabelBox>
                    <Field label="Lowest means" optional>
                      {(fid) => <Input id={fid} value={f.scale.minLabel ?? ''} maxLength={40} disabled={locked} onChange={(e) => set('scale', { ...f.scale, minLabel: e.target.value || null })} placeholder="Poor" />}
                    </Field>
                    <Field label="Highest means" optional>
                      {(fid) => <Input id={fid} value={f.scale.maxLabel ?? ''} maxLength={40} disabled={locked} onChange={(e) => set('scale', { ...f.scale, maxLabel: e.target.value || null })} placeholder="Excellent" />}
                    </Field>
                  </div>
                </div>
                <LabelBox label="What students see">
                  <div className="rounded-10 border border-line-soft bg-subtle p-3">
                    <RatingInput scale={f.scale} value={null} label="Preview" />
                  </div>
                </LabelBox>
              </div>
            </Group>

            <Group title="Schedule &amp; settings">
              {/* The usual way: the dates do the publishing, so nobody has to come back and press a button. */}
              <div className={cx('flex items-start gap-3 rounded-10 border p-3', f.autoPublish ? 'border-accent/40 bg-accent-wash' : 'border-line-soft bg-subtle')}>
                <Toggle label="Publish automatically" checked={f.autoPublish} onChange={(v) => set('autoPublish', v)} />
                <span className="flex flex-col">
                  <span className="text-13 font-medium text-ink">Publish automatically</span>
                  <span className="text-12 text-ink-3">
                    It goes out by itself at the start time below and stops taking answers at the end time. You can still publish it or take it down by hand at any time, from ⋯ on its row.
                  </span>
                  {f.autoPublish && !f.opensAt && <span className="pt-1 text-12 font-medium text-warn-text">Give it a start time — that’s when it publishes itself.</span>}
                  {err.autoPublish && <span className="pt-1 text-12 text-danger">{err.autoPublish}</span>}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 max-[760px]:grid-cols-1">
                <Field label="Opens" optional={!f.autoPublish} required={f.autoPublish} help={f.autoPublish ? 'It publishes itself then' : 'Empty: as soon as it’s published'} error={err.opensAt}>
                  {(fid) => <Input id={fid} type="datetime-local" value={f.opensAt} onChange={(e) => set('opensAt', e.target.value)} invalid={!!err.opensAt} />}
                </Field>
                <Field label="Closes" optional help={f.autoPublish ? 'It stops taking answers then — empty: until you close it' : 'Empty: until you close it'} error={err.closesAt}>
                  {(fid) => <Input id={fid} type="datetime-local" value={f.closesAt} min={f.opensAt || undefined} onChange={(e) => set('closesAt', e.target.value)} invalid={!!err.closesAt} />}
                </Field>
                <Field label="Grace days" optional help="Late answers taken this many days after it closes" error={err.graceDays}>
                  {(fid) => <Input id={fid} type="number" min={0} max={30} value={f.graceDays} disabled={!f.closesAt} onChange={(e) => set('graceDays', e.target.value)} invalid={!!err.graceDays} />}
                </Field>
              </div>
              <div className="flex items-start gap-3 rounded-10 border border-line-soft bg-subtle p-3">
                <Toggle label="Anonymous" checked={f.anonymous} disabled={locked} onChange={(v) => set('anonymous', v)} />
                <span className="flex flex-col">
                  <span className="text-13 font-medium text-ink">Anonymous</span>
                  <span className="text-12 text-ink-3">Nobody sees who said what — not even who has answered. Kalvi keeps who answered only so nobody answers twice. Students are told it’s anonymous.</span>
                </span>
              </div>
            </Group>
            </>
          )}

          {step === 'questions' && (
            <>
              {err.questions && <span className="text-12 text-danger">{err.questions}</span>}
              <datalist id="feedback-categories">
                {[...new Set([...categories, 'Teaching', 'Content', 'Overall'])].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              {f.questions.length ? (
                <ol className="flex flex-col gap-2">
                  {f.questions.map((q, i) => (
                    <li key={q.id} className={cx('flex flex-col gap-2 rounded-10 border p-3', err[`questions.${i}.text`] ? 'border-danger' : 'border-line-soft')}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="num w-6 text-12 font-semibold text-ink-3">{i + 1}.</span>
                        <Segmented<Question['kind']>
                          label={`Question ${i + 1} type`}
                          size="sm"
                          value={q.kind}
                          disabled={locked}
                          onChange={(k) => setQ(i, { kind: k })}
                          options={[
                            { value: 'RATING', label: 'Rating' },
                            { value: 'TEXT', label: 'Text' },
                          ]}
                        />
                        <input list="feedback-categories" aria-label={`Question ${i + 1} category`} value={q.category ?? ''} maxLength={60} disabled={locked} onChange={(e) => setQ(i, { category: e.target.value || null })} placeholder="Category" className="h-8 w-[160px] rounded-7 border border-control bg-white px-2.5 text-13 disabled:bg-subtle" />
                        <label className="flex items-center gap-1.5 text-12 text-ink-2">
                          <Checkbox label={`Question ${i + 1} required`} checked={q.required} disabled={locked} onChange={(v) => setQ(i, { required: v })} />
                          Required
                        </label>
                        <span className="ml-auto flex items-center">
                          <Button size="icon" variant="ghost" aria-label={`Move question ${i + 1} up`} disabled={locked || i === 0} onClick={() => move(i, -1)}>
                            <Icon name="chevDown" size={14} className="rotate-180" />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label={`Move question ${i + 1} down`} disabled={locked || i === f.questions.length - 1} onClick={() => move(i, 1)}>
                            <Icon name="chevDown" size={14} />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label={`Remove question ${i + 1}`} disabled={locked} onClick={() => setF((x) => ({ ...x, questions: x.questions.filter((_, k) => k !== i) }))}>
                            <Icon name="trash" size={14} />
                          </Button>
                        </span>
                      </div>
                      <Input aria-label={`Question ${i + 1}`} value={q.text} maxLength={MAX_TEXT} disabled={locked} placeholder={q.kind === 'RATING' ? 'A statement to rate — “The classes were well paced”' : 'An open question — “What should be improved?”'} onChange={(e) => setQ(i, { text: e.target.value })} invalid={!!err[`questions.${i}.text`]} />
                      {err[`questions.${i}.text`] && <span className="text-12 text-danger">{err[`questions.${i}.text`]}</span>}
                      <span className="text-12 text-ink-4">{q.kind === 'RATING' ? `Rated ${f.scale.min}–${f.scale.max} (${STYLE[f.scale.style].toLowerCase()})` : `Answered in up to ${MAX_TEXT} characters`}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-10 border border-dashed border-card px-4 py-5 text-center text-12 text-ink-3">No questions yet — add your own, or start from the usual set.</p>
              )}
              {!locked && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" icon="plus" onClick={() => setF((x) => ({ ...x, questions: [...x.questions, { id: newId(), kind: 'RATING', text: '', category: categories.at(-1) ?? null, required: true }] }))}>
                    Add rating question
                  </Button>
                  <Button size="sm" icon="plus" onClick={() => setF((x) => ({ ...x, questions: [...x.questions, { id: newId(), kind: 'TEXT', text: '', category: categories.at(-1) ?? null, required: false }] }))}>
                    Add text question
                  </Button>
                  <Button size="sm" variant="ghost" icon="sparkle" onClick={() => setF((x) => ({ ...x, questions: [...x.questions, ...STARTER.map((q) => ({ ...q, id: newId() }))] }))}>
                    Add the usual set ({STARTER.length})
                  </Button>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </Dialog>
  );
}

// ───────────── Answering ─────────────

type Full = Form & { courseId: string; mine: { answers: Record<string, number | string>; submittedAt: string } | null };

function AnswerDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['lms', 'feedback', 'form', id], queryFn: () => api.get<Full>(`/lms/feedback/${id}`) });
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const f = q.data;
  const send = useMutation({
    mutationFn: () => api.post(`/lms/feedback/${id}/answers`, { answers }),
    onSuccess: () => {
      toast({ message: 'Thank you — your feedback is in' });
      onDone();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErr(Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^answers\./, ''), v])));
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const missing = f ? f.questions.filter((x) => x.required && (answers[x.id] === undefined || (typeof answers[x.id] === 'string' && !(answers[x.id] as string).trim()))).length : 0;
  // Grouped by category, in the order they first come.
  const groups = f ? [...new Set(f.questions.map((x) => x.category ?? ''))].map((c) => ({ name: c, questions: f.questions.filter((x) => (x.category ?? '') === c) })) : [];
  let n = 0;
  return (
    <Dialog
      open
      onClose={onClose}
      width={760}
      title={f?.title ?? 'Feedback'}
      description={f ? [TERM[f.term], f.anonymous ? 'Anonymous — your teachers won’t see who said what' : 'Your teachers will see your name with your answers', f.closesAt ? `open till ${fmt.dayTime(f.lateUntil ?? f.closesAt)}` : null].filter(Boolean).join(' · ') : undefined}
      footer={
        f && !f.mine ? (
          <>
            <span className="mr-auto text-12 text-ink-3">{missing ? `${missing} required question${missing === 1 ? '' : 's'} left` : 'All required questions answered'}</span>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={missing > 0} loading={send.isPending} onClick={() => send.mutate()}>
              Send feedback
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !f ? (
        <SkeletonLines rows={6} />
      ) : (
        <div className="flex flex-col gap-4">
          {f.description && <p className="whitespace-pre-wrap text-13 text-ink-2">{f.description}</p>}
          {f.mine && <Notice tone="ok">You answered on {fmt.dayTime(f.mine.submittedAt)}. Thank you!</Notice>}
          {groups.map((g) => (
            <section key={g.name || 'general'} className="flex flex-col gap-3">
              {g.name && <h3 className="text-12 font-semibold uppercase tracking-wide text-ink-3">{g.name}</h3>}
              {g.questions.map((x) => {
                n += 1;
                const v = f.mine ? f.mine.answers[x.id] : answers[x.id];
                return (
                  <div key={x.id} className={cx('flex flex-col gap-2 rounded-10 border p-3', err[x.id] ? 'border-danger' : 'border-line-soft')}>
                    <span className="text-13 font-medium text-ink">
                      {n}. {x.text}
                      {x.required && <span className="text-danger"> *</span>}
                    </span>
                    {x.kind === 'RATING' ? (
                      <RatingInput scale={f.scale} value={typeof v === 'number' ? v : null} label={x.text} disabled={!!f.mine} onChange={(val) => setAnswers((a) => ({ ...a, [x.id]: val }))} />
                    ) : (
                      <div className="flex flex-col gap-1">
                        <Textarea aria-label={x.text} value={typeof v === 'string' ? v : ''} maxLength={MAX_TEXT} disabled={!!f.mine} onChange={(e) => setAnswers((a) => ({ ...a, [x.id]: e.target.value }))} placeholder={x.required ? 'Your answer' : 'Your answer · optional'} />
                        {!f.mine && <span className="num self-end text-11 text-ink-4">{(typeof v === 'string' ? v : '').length}/{MAX_TEXT}</span>}
                      </div>
                    )}
                    {err[x.id] && <span className="text-12 text-danger">{err[x.id]}</span>}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}

// ───────────── Results ─────────────

function download(name: string, rows: Array<Array<string | number | null>>) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

/** A bar for an average on the scale (from its lowest to its highest). */
function AverageBar({ value, scale }: { value: number | null; scale: Scale }) {
  const share = value == null ? 0 : (value - scale.min) / (scale.max - scale.min);
  return (
    <span className="flex items-center gap-2">
      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-shell">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(0, share) * 100}%`, background: ACCENT }} />
      </span>
      <span className="num w-[64px] text-right text-13 font-semibold text-ink">
        {one(value)}
        <span className="font-normal text-ink-4">/{scale.max}</span>
      </span>
    </span>
  );
}

/** The two ways the students' own answers read: a row each across the questions, or a card each down the page. */
type UserLayout = 'horizontal' | 'vertical';
type AnswerRow = Results['rows'][number];
/** The three ways the results read — each prints and exports what it shows. */
type View = 'report' | 'analysis' | 'users';
/** The kind box on the shared filter bar. */
type QKind = 'all' | 'RATING' | 'TEXT';
const VIEW_NOUN: Record<View, string> = { report: 'the question-by-question report', analysis: 'the analysis', users: 'the student answers' };

/**
 * Users — the same answers read student by student. Horizontal is the sheet: a row per student, a column per question,
 * which is how you compare people. Vertical is a card per student with every question under it, which is how you read
 * one person's answers. An anonymous form has no names, so its students are numbered in the order they answered.
 */
function UserAnswers({
  form,
  questions,
  rows,
  total,
  narrowed,
  layout,
  onLayout,
  label,
}: {
  form: Form;
  /** The questions the filter bar leaves — the columns, in other words. */
  questions: Results['questions'];
  /** The students the filter bar leaves. */
  rows: AnswerRow[];
  /** How many answered in all, so a narrowed list can say what it is out of. */
  total: number;
  narrowed: boolean;
  layout: UserLayout;
  onLayout: (l: UserLayout) => void;
  label: (v: number) => string;
}) {
  const named = !form.anonymous;
  const who = (row: AnswerRow, i: number) => (named && row.name ? row.name : `Student ${i + 1}`);
  /** One answer, as it was given: a rating against the form's scale, or what they wrote. */
  const Answer = ({ q, v }: { q: Results['questions'][number]; v: number | string | undefined }) => {
    if (v === undefined || v === '' || v === null) return <span className="text-ink-4">—</span>;
    if (q.kind === 'RATING') {
      const n = Number(v);
      return (
        <span className="num inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="rounded-6 bg-accent-row px-1.5 py-0.5 text-12 font-semibold text-accent-ink">{label(n)}</span>
          <span className="text-11 text-ink-4">/{form.scale.max}</span>
        </span>
      );
    }
    return <span className="whitespace-pre-wrap text-ink-2">{String(v)}</span>;
  };
  const answered = (row: AnswerRow) => questions.filter((q) => row.answers[q.id] !== undefined && row.answers[q.id] !== '').length;
  const th = 'h-9 whitespace-nowrap px-3 text-left text-11 font-semibold uppercase tracking-[.05em] text-ink-4';
  const td = 'px-3 py-2.5 align-top text-13 text-ink';

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-13 font-semibold text-ink">Student by student</h3>
        <span className="num text-12 text-ink-3">
          {rows.length} {rows.length === 1 ? 'answer' : 'answers'}
          {narrowed && total !== rows.length ? ` of ${total}` : ''}
          {narrowed ? ` · ${questions.length} question${questions.length === 1 ? '' : 's'}` : ''}
          {form.anonymous ? ' · anonymous — no names' : ''}
        </span>
        <span className="ml-auto">
          <Segmented<UserLayout>
            label="How the answers are laid out"
            size="sm"
            value={layout}
            onChange={onLayout}
            options={[
              { value: 'horizontal', label: 'Horizontal' },
              { value: 'vertical', label: 'Vertical' },
            ]}
          />
        </span>
      </div>

      {!rows.length || !questions.length ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">{narrowed ? 'Nothing matches the filter.' : 'Nobody has answered yet.'}</p>
      ) : layout === 'horizontal' ? (
        /* Across: a row per student, a column per question — the first column stays put while the rest scroll. */
        <div className="overflow-x-auto rounded-10 border border-card bg-white">
          <table className="w-full border-collapse">
            <thead className="border-b border-card bg-shell">
              <tr>
                <th className={cx(th, 'sticky left-0 z-[1] min-w-[150px] bg-shell')}>Student</th>
                {named && <th className={cx(th, 'min-w-[104px]')}>Roll no.</th>}
                <th className={cx(th, 'min-w-[132px]')}>Answered</th>
                {questions.map((q, i) => (
                  <th key={q.id} className={cx(th, 'min-w-[160px] max-w-[260px] normal-case tracking-normal')} title={q.text}>
                    <span className="flex flex-col gap-0.5">
                      <span className="num text-ink-4">
                        {i + 1}.{q.category ? ` ${q.category}` : ''}
                      </span>
                      <span className="line-clamp-2 whitespace-normal text-12 font-semibold text-ink-2">{q.text}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={`${row.number ?? ''}-${i}`} className="border-b border-card last:border-b-0 hover:bg-shell">
                  <td className={cx(td, 'sticky left-0 z-[1] min-w-[150px] whitespace-nowrap bg-white font-medium')}>{who(row, i)}</td>
                  {named && <td className={cx(td, 'num min-w-[104px] whitespace-nowrap text-ink-3')}>{row.number || '—'}</td>}
                  <td className={cx(td, 'num whitespace-nowrap text-ink-3')}>{row.at ? fmt.dayTime(row.at) : '—'}</td>
                  {questions.map((q) => (
                    <td key={q.id} className={cx(td, 'max-w-[320px]')}>
                      <Answer q={q} v={row.answers[q.id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Down: a card per student, every question under their name. */
        <ul className="flex flex-col gap-3">
          {rows.map((row, i) => (
            <li key={`${row.number ?? ''}-${i}`} className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
              <div className="flex flex-wrap items-center gap-2 border-b border-line-soft pb-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-row text-12 font-semibold text-accent-ink">{i + 1}</span>
                <span className="text-13 font-semibold text-ink">{who(row, i)}</span>
                {named && row.number && <span className="num text-12 text-ink-3">{row.number}</span>}
                <span className="num ml-auto text-12 text-ink-3">
                  {answered(row)} of {questions.length} answered{row.at ? ` · ${fmt.dayTime(row.at)}` : ''}
                </span>
              </div>
              <ol className="flex flex-col gap-2.5">
                {questions.map((q, n) => (
                  <li key={q.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,320px)] items-start gap-4 max-[760px]:grid-cols-1 max-[760px]:gap-1">
                    <span className="flex min-w-0 flex-col">
                      <span className="text-13 text-ink-2">
                        <span className="num pr-1.5 text-ink-4">{n + 1}.</span>
                        {q.text}
                      </span>
                      {q.category && <span className="text-11 text-ink-4">{q.category}</span>}
                    </span>
                    <span className="min-w-0 text-13 max-[760px]:pl-5">
                      <Answer q={q} v={row.answers[q.id]} />
                    </span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A rating question's score as a percentage of the most it could have scored — the measure the whole analysis goes by. */
const scored = (q: Results['questions'][number], max: number) => {
  const total = q.counts.reduce((n, c) => n + c.value * c.count, 0);
  return q.answered ? (total / (q.answered * max)) * 100 : 0;
};

/**
 * Analysis — the rating questions read as scores rather than as answers: a bar a question (P1, P2 …) against the
 * percentage it reached, the questions those stand for, then one row each with how many gave every rating and the
 * percentage it comes to. Underneath: how many of the course's students have answered, and who hasn't (a named form).
 * Text questions aren't scored; they stay under Question by question.
 */
function Analysis({ r, questions, label, narrowed }: { r: Results; /** The rating questions the filter bar leaves. */ questions: Results['questions']; label: (v: number) => string; narrowed: boolean }) {
  const { form } = r;
  const rated = questions;
  const values = Array.from({ length: form.scale.max - form.scale.min + 1 }, (_, i) => form.scale.max - i);
  const lines = [100, 75, 50, 25, 0];
  const overall = rated.length ? rated.reduce((n, q) => n + scored(q, form.scale.max), 0) / rated.length : 0;
  const waiting = r.people?.waiting ?? [];
  if (!rated.length)
    return <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">{narrowed ? 'No rating question matches the filter.' : 'This form asks no rating questions — there is nothing to score.'}</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-3 max-[900px]:grid-cols-1">
        <section className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
          <h3 className="text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Overall percentage</h3>
          <div className="relative h-[260px]">
            {lines.map((v) => (
              <span key={v} className="absolute left-9 right-0 border-t border-dashed border-line" style={{ top: `${100 - v}%` }} aria-hidden="true" />
            ))}
            {lines.map((v) => (
              <span key={v} className="num absolute left-0 w-7 -translate-y-1/2 text-right text-11 text-ink-4" style={{ top: `${100 - v}%` }}>
                {v}
              </span>
            ))}
            <div className="absolute inset-y-0 left-9 right-0 flex items-end justify-around gap-3">
              {rated.map((q) => {
                const pct = scored(q, form.scale.max);
                return (
                  <span key={q.id} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={q.text}>
                    <span className="num text-11 font-semibold text-ink">{Math.round(pct)}%</span>
                    <span className="w-full max-w-[52px] rounded-t-[3px] bg-accent" style={{ height: `max(3px, ${pct}%)` }} />
                  </span>
                );
              })}
            </div>
          </div>
          <div className="flex justify-around gap-3 pl-9">
            {rated.map((q, i) => (
              <span key={q.id} className="num min-w-0 flex-1 text-center text-12 font-medium text-ink-2">
                P{i + 1}
              </span>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
          <h3 className="text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Captions</h3>
          <ul className="flex flex-col gap-2.5">
            {rated.map((q, i) => (
              <li key={q.id} className="flex items-start gap-2.5">
                <span className="num mt-px inline-flex h-[22px] shrink-0 items-center rounded-6 bg-accent px-1.5 text-11 font-semibold text-white">P{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-13 text-ink">{q.text}</span>
                  {q.category && <span className="text-11 text-ink-4">{q.category}</span>}
                </span>
                <span className="num shrink-0 text-13 font-semibold text-accent-ink">{Math.round(scored(q, form.scale.max))}%</span>
              </li>
            ))}
          </ul>
          <p className="mt-auto text-11 text-ink-4">A question's percentage is what its answers scored out of {form.scale.max} × the answers it got.</p>
        </section>
      </div>
      <section className="flex flex-col gap-3 rounded-10 border border-card bg-white p-4">
        <h3 className="text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Consolidated report</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-13">
            <thead>
              <tr className="border-b border-line text-left text-12 text-ink-3">
                <th className="w-[56px] px-3 py-2.5 font-medium">S.No</th>
                <th className="px-3 py-2.5 font-medium">Parameter</th>
                {values.map((v) => (
                  <th key={v} className="w-[64px] px-3 py-2.5 text-center font-medium">
                    {label(v)}
                  </th>
                ))}
                <th className="w-[110px] px-3 py-2.5 text-right font-medium">Percentage</th>
              </tr>
            </thead>
            <tbody>
              {rated.map((q, i) => {
                const pct = scored(q, form.scale.max);
                return (
                  <tr key={q.id} className="border-b border-line-soft last:border-0">
                    <td className="num px-3 py-3 text-ink-3">{i + 1}</td>
                    <td className="px-3 py-3">
                      <span className="block text-ink">{q.text}</span>
                      {q.category && <span className="text-11 text-ink-4">{q.category}</span>}
                    </td>
                    {values.map((v) => (
                      <td key={v} className="num px-3 py-3 text-center text-ink-2">
                        {q.counts.find((c) => c.value === v)?.count ?? 0}
                      </td>
                    ))}
                    <td className={cx('num px-3 py-3 text-right font-semibold', pct >= 60 ? 'text-accent-ink' : pct > 0 ? 'text-warn-text' : 'text-danger')}>{pct.toFixed(2)}%</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-subtle">
                <td className="px-3 py-2.5" />
                <td className="px-3 py-2.5 text-12 font-medium text-ink-2">All {rated.length} parameters</td>
                {values.map((v) => (
                  <td key={v} className="num px-3 py-2.5 text-center text-12 text-ink-3">
                    {rated.reduce((n, q) => n + (q.counts.find((c) => c.value === v)?.count ?? 0), 0)}
                  </td>
                ))}
                <td className="num px-3 py-2.5 text-right text-12 font-semibold text-ink">{overall.toFixed(2)}%</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="text-13 text-ink-2">
          Out of <span className="num font-semibold text-ink">{r.expected}</span> students — <span className="num font-semibold text-accent-ink">{r.answered}</span> answered,{' '}
          <span className="num font-semibold text-danger">{Math.max(0, r.expected - r.answered)}</span> haven't.
        </p>
        {form.anonymous ? (
          <p className="text-12 text-ink-4">An anonymous form — who has answered and who hasn't stays hidden.</p>
        ) : waiting.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-11 font-semibold uppercase tracking-[.04em] text-ink-4">Yet to answer</span>
            <span className="flex flex-wrap gap-1.5">
              {waiting.map((w) => (
                <span key={w.id} className="rounded-full bg-danger-wash px-2 py-0.5 text-12 text-danger">
                  {w.name}
                  {w.number ? ` · ${w.number}` : ''}
                </span>
              ))}
            </span>
          </div>
        ) : (
          <p className="text-12 text-accent-ink">Everyone has answered.</p>
        )}
      </section>
    </div>
  );
}

/**
 * The results page. The same answers read three ways — the question-by-question report, Analysis (the ratings as
 * scores) and Users (student by student) — over one filter bar they all share, and Print / PDF and Export CSV always
 * carry out whichever view is open, narrowed exactly as it is on screen.
 */
function ResultsView({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useQuery({ queryKey: ['lms', 'feedback', 'results', id], queryFn: () => api.get<Results>(`/lms/feedback/${id}/results`) });
  const [showWaiting, setShowWaiting] = useState(false);
  const [printing, setPrinting] = useState(false);
  // Which of the three is open. Analysis: the ratings as a score out of the scale. Users: the answers student by
  // student rather than question by question.
  const [view, setView] = useState<View>('report');
  const [layout, setLayout] = useState<UserLayout>('horizontal');
  // The one filter bar all three views share — the same question search, category and kind wherever you are, plus the
  // student box Users adds. Whatever is on narrows the page, the print and the CSV alike.
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const [kind, setKind] = useState<QKind>('all');
  const [who, setWho] = useState('');
  const college = useMe().data?.college ?? null;
  if (q.isError) return <ErrorState title="Couldn’t load the results" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const r = q.data;
  if (!r) return <SkeletonLines rows={8} />;
  const { form, questions } = r;
  const comments = questions.reduce((n, x) => n + x.comments.length, 0);
  const named = !form.anonymous;
  // A value on the form's own scale: its emoji, its stars, or the number. Past the emoji we have, the number stands in.
  const label = (v: number) => (form.scale.style === 'EMOJI' ? (EMOJI[v - 1] ?? String(v)) : form.scale.style === 'STAR' ? `${v}★` : String(v));

  // ── The filter the three views share ──
  const cats = Array.from(new Set(questions.map((x) => x.category).filter((c): c is string => !!c)));
  const needle = search.trim().toLowerCase();
  const whoNeedle = who.trim().toLowerCase();
  // Analysis scores rating questions only, so Kind reads as Rating there whatever the box was left on.
  const kindOn: QKind = view === 'analysis' ? 'RATING' : kind;
  const shown = questions.filter(
    (x) =>
      (cat === 'all' || (x.category ?? '') === cat) &&
      (kindOn === 'all' || x.kind === kindOn) &&
      (!needle || x.text.toLowerCase().includes(needle) || (x.category ?? '').toLowerCase().includes(needle)),
  );
  const rated = shown.filter((x) => x.kind === 'RATING');
  const rows = r.rows.filter((row) => !whoNeedle || `${row.name ?? ''} ${row.number ?? ''}`.toLowerCase().includes(whoNeedle));
  const narrowed = !!needle || cat !== 'all' || kind !== 'all' || !!whoNeedle;
  const clear = () => {
    setSearch('');
    setCat('all');
    setKind('all');
    setWho('');
  };
  /** What the filter bar is set to, in words — it goes out under the title of every print. */
  const filterLine = [cat === 'all' ? null : `Category: ${cat}`, kindOn === 'all' ? null : kindOn === 'RATING' ? 'Rating questions' : 'Text questions', needle ? `Search “${search.trim()}”` : null, view === 'users' && whoNeedle ? `Student “${who.trim()}”` : null]
    .filter(Boolean)
    .join(' · ');

  const values = Array.from({ length: form.scale.max - form.scale.min + 1 }, (_, i) => form.scale.max - i);
  const overall = rated.length ? rated.reduce((n, x) => n + scored(x, form.scale.max), 0) / rated.length : 0;
  const answeredIn = (row: AnswerRow) => shown.filter((x) => row.answers[x.id] !== undefined && row.answers[x.id] !== '').length;
  const whoName = (row: AnswerRow, i: number) => (named && row.name ? row.name : `Student ${i + 1}`);
  const shownCats = r.categories.filter((c) => shown.some((x) => x.category === c.name));
  const stamp = `${r.course.code}-feedback-${form.title.replace(/[^\w]+/g, '-').toLowerCase()}`;
  // Every print goes out on the same letterhead with the same term line and whatever the filter bar is set to.
  const head = { filters: [TERM[form.term], form.anonymous ? 'Anonymous' : null, filterLine || null].filter(Boolean).join(' · '), college, meta: `${r.course.code} · ${r.course.title}` };
  /** Whether the open view has anything to print or export. */
  const hasPrint = view === 'analysis' ? rated.length > 0 : view === 'users' ? rows.length > 0 && shown.length > 0 : shown.length > 0;

  // Print widths that keep words whole: a column asks for the room the longest word it holds needs — in its heading or
  // its cells (a letter ≈ 0.2 of a share) — and a numbered column for its digits, never less than its own floor, so
  // "assessments", "Answered", "Rating" or row 10 don't split across lines. Shares are relative: what's left goes to
  // the columns that wrap at spaces (a name, a question, a written answer).
  const wordW = (texts: Array<string | null | undefined>, floor: number) => Math.max(floor, 0.25 + 0.2 * Math.max(0, ...texts.flatMap((t) => (t ? t.split(/\s+/) : [])).map((w) => w.length)));
  const digitW = (n: number) => 0.45 + 0.25 * String(Math.max(1, n)).length;

  // The open view on the college's own report page (components/reports) — the same Fields / Layout / watermark /
  // Export / Print window as every other LMS print, so Analysis and Users come out on the letterhead the report does.
  const print =
    view === 'analysis'
      ? // Analysis — the consolidated report: a parameter a row, how many gave each rating, what it scored.
        printable({
          id: 'lms-feedback-analysis',
          title: `${form.title} — analysis`,
          columns: [
            { key: 'no', label: 'S.No', num: true, w: Math.max(0.5, digitW(rated.length)) },
            { key: 'parameter', label: 'Parameter', w: 5 },
            { key: 'category', label: 'Category', w: wordW(['Category', ...rated.map((x) => x.category)], 1.6) },
            // Emoji and stars don't print, so a rating column is headed by its number — and one digit needs no room.
            ...values.map((v) => ({ key: `v${v}`, label: String(v), num: true, w: 0.75 })),
            { key: 'answers', label: 'Answers', num: true, w: 1 },
            { key: 'percentage', label: 'Percentage', num: true, w: 1.3 },
          ],
          rows: rated.map((x, i) => ({
            no: i + 1,
            parameter: x.text,
            category: x.category,
            ...Object.fromEntries(values.map((v) => [`v${v}`, x.counts.find((c) => c.value === v)?.count ?? 0])),
            answers: x.answered,
            percentage: `${scored(x, form.scale.max).toFixed(2)}%`,
          })),
          counts: `${rated.length} parameter${rated.length === 1 ? '' : 's'} · ${r.answered}/${r.expected} answered`,
          summary: [
            ['Overall percentage', `${overall.toFixed(2)}%`],
            ['Answered', `${r.answered}/${r.expected}`],
            ['Parameters', rated.length],
            ['Yet to answer', Math.max(0, r.expected - r.answered)],
          ],
          filename: `${stamp}-analysis`,
          rowNoun: ['parameter', 'parameters'],
          empty: 'No rating question to score.',
          nameKey: 'parameter',
          ...head,
        })
      : view === 'users'
        ? // Users — the sheet: a student a row, a question a column, as the horizontal table reads on screen.
          printable({
            id: 'lms-feedback-users',
            title: `${form.title} — student by student`,
            columns: [
              { key: 'no', label: '#', num: true, w: digitW(rows.length) },
              // Wide enough for a full name and a full roll number — a rating is one digit, so its column is as wide as
              // its heading's longest word; a written answer wraps at spaces and takes what's left.
              { key: 'student', label: 'Student', w: 2.4 },
              ...(named ? [{ key: 'number', label: 'Roll no.', w: wordW(['Roll', ...rows.map((row) => row.number)], 1.8) }] : []),
              { key: 'at', label: 'Answered at', w: wordW(['Answered at'], 1.8) },
              { key: 'done', label: 'Answered', num: true, w: wordW(['Answered'], 1) },
              ...shown.map((x, i) => ({ key: `q${i + 1}`, label: `${i + 1}. ${x.text}`, num: x.kind === 'RATING', w: x.kind === 'RATING' ? wordW([x.text], 1.4) : 2.4 })),
            ],
            rows: rows.map((row, i) => ({
              no: i + 1,
              student: whoName(row, i),
              ...(named ? { number: row.number } : {}),
              at: row.at ? fmt.dayTime(row.at) : null,
              done: `${answeredIn(row)}/${shown.length}`,
              ...Object.fromEntries(shown.map((x, k) => [`q${k + 1}`, row.answers[x.id] ?? null])),
            })),
            counts: `${rows.length} student${rows.length === 1 ? '' : 's'} · ${shown.length} question${shown.length === 1 ? '' : 's'}`,
            summary: [
              ['Answered', `${r.answered}/${r.expected}`],
              ['Students here', rows.length],
              ['Questions here', shown.length],
              ['Overall rating', r.average == null ? '—' : `${one(r.average)} / ${form.scale.max}`],
            ],
            filename: `${stamp}-students`,
            rowNoun: ['student', 'students'],
            empty: 'Nobody has answered yet.',
            nameKey: 'student',
            orientation: 'landscape',
            ...head,
          })
        : // The report — one row per question, so it reads as a report rather than as a sheet of answers.
          printable({
            id: 'lms-feedback-results',
            title: `${form.title} — results`,
            columns: [
              { key: 'no', label: '#', w: digitW(shown.length) },
              { key: 'category', label: 'Category', w: wordW(['Category', ...shown.map((x) => x.category)], 1.6) },
              { key: 'text', label: 'Question', w: 4.5 },
              { key: 'kind', label: 'Kind', w: wordW(['Kind', ...(shown.some((x) => x.kind === 'RATING') ? ['Rating'] : []), 'Text'], 0.9) },
              { key: 'answered', label: 'Answered', num: true, w: wordW(['Answered'], 1) },
              { key: 'average', label: `Average (/${form.scale.max})`, num: true, w: wordW(['Average'], 1.1) },
              { key: 'spread', label: 'Spread', w: 2.6 },
              { key: 'comments', label: 'Comments', num: true, w: wordW(['Comments'], 1) },
            ],
            rows: shown.map((x, i) => ({
              no: i + 1,
              category: x.category,
              text: x.text,
              kind: x.kind === 'RATING' ? 'Rating' : 'Text',
              answered: x.answered,
              average: x.average == null ? null : one(x.average),
              spread: x.counts.length ? x.counts.map((c) => `${label(c.value)} ×${c.count}`).join(', ') : null,
              comments: x.comments.length || null,
            })),
            counts: `${shown.length} question${shown.length === 1 ? '' : 's'} · ${r.answered}/${r.expected} answered`,
            summary: [
              ['Answered', `${r.answered}/${r.expected}`],
              ['Overall rating', r.average == null ? '—' : `${one(r.average)} / ${form.scale.max}`],
              ['Questions', shown.length],
              ['Comments', shown.reduce((n, x) => n + x.comments.length, 0)],
            ],
            filename: stamp,
            rowNoun: ['question', 'questions'],
            empty: 'Nobody has answered yet.',
            nameKey: 'text',
            ...head,
          });

  // CSV follows the open view too: the parameters from Analysis, the students from Users, the questions from the report.
  const exportCsv = () => {
    if (view === 'analysis')
      download(`${stamp}-analysis.csv`, [
        ['S.No', 'Parameter', 'Category', ...values.map((v) => `Rated ${v}`), 'Answers', 'Percentage'],
        ...rated.map((x, i) => [i + 1, x.text, x.category ?? '', ...values.map((v) => x.counts.find((c) => c.value === v)?.count ?? 0), x.answered, `${scored(x, form.scale.max).toFixed(2)}%`]),
        ['', `All ${rated.length} parameters`, '', ...values.map((v) => rated.reduce((n, x) => n + (x.counts.find((c) => c.value === v)?.count ?? 0), 0)), rated.reduce((n, x) => n + x.answered, 0), `${overall.toFixed(2)}%`],
      ]);
    else if (view === 'users')
      download(`${stamp}-students.csv`, [
        [...(named ? ['Roll no.', 'Name'] : ['Student']), 'Answered at', 'Answered', ...shown.map((x, i) => `${i + 1}. ${x.category ? `[${x.category}] ` : ''}${x.text}`)],
        ...rows.map((row, i) => [...(named ? [row.number, row.name] : [whoName(row, i)]), row.at ? fmt.dayTime(row.at) : '', `${answeredIn(row)}/${shown.length}`, ...shown.map((x) => row.answers[x.id] ?? '')]),
      ]);
    else
      download(`${stamp}-questions.csv`, [
        ['#', 'Category', 'Question', 'Kind', 'Answered', `Average (/${form.scale.max})`, 'Spread', 'Comments'],
        ...shown.map((x, i) => [
          i + 1,
          x.category ?? '',
          x.text,
          x.kind === 'RATING' ? 'Rating' : 'Text',
          x.answered,
          x.average == null ? '' : one(x.average),
          x.counts.length ? x.counts.map((c) => `${label(c.value)} ×${c.count}`).join(', ') : '',
          x.comments.length,
        ]),
      ]);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" icon="chevLeft" onClick={onBack}>
          All feedback
        </Button>
        <span className="text-14 font-semibold text-ink">{form.title}</span>
        <Pill tone={STATE[form.state].tone}>{STATE[form.state].label}</Pill>
        {form.anonymous && <Pill tone="bg-shell text-ink-2">Anonymous</Pill>}
        <span className="text-12 text-ink-3">{[TERM[form.term], windowLabel(form)].join(' · ')}</span>
        <span className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            variant={view === 'analysis' ? 'primary' : 'ghost'}
            icon="chart"
            aria-pressed={view === 'analysis'}
            disabled={!r.answered}
            title={r.answered ? 'Each question as a percentage, and how the answers spread' : 'Nobody has answered yet'}
            onClick={() => setView((v) => (v === 'analysis' ? 'report' : 'analysis'))}
          >
            Analysis
          </Button>
          <Button
            size="sm"
            variant={view === 'users' ? 'primary' : 'ghost'}
            icon="user"
            aria-pressed={view === 'users'}
            disabled={!r.rows.length}
            title={r.rows.length ? 'Every student’s own answers' : 'Nobody has answered yet'}
            onClick={() => setView((v) => (v === 'users' ? 'report' : 'users'))}
          >
            Users
          </Button>
        </span>
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={print.data} spec={print.spec} />
      <div className="grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
        <Stat label="Answered" value={`${r.answered}/${r.expected}`} note={r.expected ? `${Math.round((r.answered / r.expected) * 100)}% of the students` : 'No students'} />
        <Stat label="Overall rating" value={r.average == null ? '—' : `${one(r.average)} / ${form.scale.max}`} note={`${STYLE[form.scale.style]} ${form.scale.min}–${form.scale.max}`} />
        <Stat label="Questions" value={questions.length} note={`${questions.filter((x) => x.kind === 'RATING').length} rating · ${questions.filter((x) => x.kind === 'TEXT').length} text`} />
        <Stat label="Comments" value={comments} note={form.anonymous ? 'Anonymous' : 'With names'} />
      </div>
      {/* Under the four figures: the same filter on all three views, and the two buttons that carry the open one out. */}
      <div className="flex flex-wrap items-center gap-2 rounded-10 border border-card bg-white px-3 py-2">
        <span className="shrink-0 text-11 font-semibold uppercase tracking-[.04em] text-ink-4">Filter</span>
        <SearchInput value={search} onChange={setSearch} label="Search questions" placeholder="Search questions" className="w-[220px] max-[760px]:w-full" />
        {cats.length > 0 && (
          <Select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)} className="w-[180px]">
            <option value="all">All categories</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
        <Select
          aria-label="Question kind"
          value={kindOn}
          disabled={view === 'analysis'}
          title={view === 'analysis' ? 'Analysis scores rating questions only' : undefined}
          onChange={(e) => setKind(e.target.value as QKind)}
          className="w-[168px]"
        >
          <option value="all">Rating and text</option>
          <option value="RATING">Rating only</option>
          <option value="TEXT">Text only</option>
        </Select>
        {view === 'users' && named && <SearchInput value={who} onChange={setWho} label="Search students" placeholder="Name or roll no." className="w-[200px] max-[760px]:w-full" />}
        <span className="num ml-auto whitespace-nowrap text-12 text-ink-3">
          {view === 'users'
            ? `${rows.length}/${r.rows.length} students · ${shown.length}/${questions.length} questions`
            : view === 'analysis'
              ? `${rated.length}/${questions.filter((x) => x.kind === 'RATING').length} parameters`
              : `${shown.length}/${questions.length} questions`}
        </span>
        {narrowed && (
          <Button size="sm" variant="ghost" icon="x" onClick={clear}>
            Clear
          </Button>
        )}
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line max-[760px]:hidden" />
        {/* The two that carry the page out are the solid ones on the bar — the filter beside them only narrows it. */}
        <Button size="sm" variant="primary" icon="file" disabled={!hasPrint} title={hasPrint ? `Print ${VIEW_NOUN[view]} — as it reads here` : 'Nothing to print'} onClick={() => setPrinting(true)}>
          Print / PDF
        </Button>
        <Button size="sm" variant="primary" icon="download" disabled={!hasPrint} title={hasPrint ? `${VIEW_NOUN[view]} as a spreadsheet` : 'Nothing to export'} onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      {!r.answered ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">{form.status === 'DRAFT' ? 'A draft — publish it so students can answer.' : 'Nobody has answered yet.'}</p>
      ) : view === 'analysis' ? (
        <Analysis r={r} questions={rated} label={label} narrowed={narrowed} />
      ) : view === 'users' ? (
        <UserAnswers form={form} questions={shown} rows={rows} total={r.rows.length} narrowed={narrowed} layout={layout} onLayout={setLayout} label={label} />
      ) : !shown.length ? (
        <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">No question matches the filter.</p>
      ) : (
        <>
          {shownCats.length > 0 && (
            <section className="flex flex-col gap-2 rounded-10 border border-card bg-white p-4">
              <h3 className="text-13 font-semibold text-ink">By category</h3>
              <ul className="flex flex-col gap-2.5">
                {shownCats.map((c) => (
                  <li key={c.name} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)] items-center gap-3">
                    <span className="flex flex-col">
                      <span className="truncate text-13 font-medium text-ink">{c.name}</span>
                      <span className="text-11 text-ink-4">{c.answers} ratings</span>
                    </span>
                    <AverageBar value={c.average} scale={form.scale} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="flex flex-col gap-2">
            <h3 className="text-13 font-semibold text-ink">Question by question</h3>
            {shown.map((x, i) => {
              const most = Math.max(1, ...x.counts.map((c) => c.count));
              return (
                <div key={x.id} className="flex flex-col gap-2.5 rounded-10 border border-card bg-white p-4">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-13 font-medium text-ink">
                      {i + 1}. {x.text}
                    </span>
                    {x.category && <Pill tone="bg-shell text-ink-2">{x.category}</Pill>}
                    <span className="num ml-auto text-12 text-ink-3">
                      {x.answered} answer{x.answered === 1 ? '' : 's'}
                    </span>
                  </div>
                  {x.kind === 'RATING' ? (
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6 max-[760px]:grid-cols-1">
                      <div className="flex flex-col gap-1">
                        <span className="text-12 text-ink-3">Average</span>
                        <AverageBar value={x.average} scale={form.scale} />
                      </div>
                      <ul className="flex flex-col gap-1" aria-label="How the ratings split">
                        {[...x.counts].reverse().map((c) => (
                          <li key={c.value} className="grid grid-cols-[40px_minmax(0,1fr)_64px] items-center gap-2 text-12">
                            <span className="num text-right text-ink-2">{label(c.value)}</span>
                            <span className="h-2 overflow-hidden rounded-full bg-shell">
                              <span className="block h-full rounded-full" style={{ width: `${(c.count / most) * 100}%`, background: ACCENT, opacity: 0.35 + (0.65 * (c.value - form.scale.min)) / (form.scale.max - form.scale.min) }} />
                            </span>
                            <span className="num text-ink-3">
                              {c.count} · {x.answered ? Math.round((c.count / x.answered) * 100) : 0}%
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : x.comments.length ? (
                    <ul className="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto">
                      {x.comments.map((c, k) => (
                        <li key={k} className="rounded-8 bg-subtle px-3 py-2 text-13 text-ink-2">
                          <span className="whitespace-pre-wrap">“{c.text}”</span>
                          <span className="block text-11 text-ink-4">{c.name ?? 'Anonymous'}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-12 text-ink-4">No answers to this one.</span>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
      {r.people && (
        <section className="flex flex-col gap-2 rounded-10 border border-card bg-white p-4">
          <button type="button" onClick={() => setShowWaiting((x) => !x)} className="flex items-center gap-2 text-left text-13 font-semibold text-ink">
            Not answered yet ({r.people.waiting.length})
            <Icon name="chevDown" size={14} className={cx('text-ink-4 transition-transform', showWaiting && 'rotate-180')} />
          </button>
          {showWaiting &&
            (r.people.waiting.length ? (
              <ul className="grid grid-cols-3 gap-x-4 gap-y-1 text-12 text-ink-2 max-[760px]:grid-cols-1">
                {r.people.waiting.map((p) => (
                  <li key={p.id} className="truncate">
                    <span className="num mr-1.5 text-ink-4">{p.number}</span>
                    {p.name}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-12 text-ink-3">Everyone has answered.</span>
            ))}
        </section>
      )}
    </div>
  );
}
