'use client';

/**
 * Answering an exercise in its own window, as SmartCliff LMS does it (lib/exam.ts opens it from a list's Start).
 *   Instructions (`ExamIntro`, /exam/<id>): the exercise's figures (time, questions, marks, tries, pass mark, how it's
 *     marked, languages), "Instructions for students", marks and evaluation, its details, and beside them "Ready to
 *     begin?" — the agreement to tick, then Start (Continue, for a try already started). Full screen, when the exercise
 *     asks for it, begins with that click.
 *   Answering (`ExamAnswer`, /exam/<id>/answer): Start makes a try on the server (server: work.ts → Answering) — or
 *     carries on with the one already started, so a reload or a closed window loses nothing. One question at a time, with
 *     Previous and Next; beside it the time left (the server's clock, so the computer's doesn't matter) and every question
 *     by number — answered, flagged, required — to jump to. What's answered is saved as it goes. Hand in looks over what's
 *     left first. When the time is up it's handed in by itself (the exercise says so), and the server does the same if the
 *     window is gone. Its security rules (Lockdown.tsx) hold while it's open.
 *   Handed in: said so in the window, which can close; the course's own window shows it at once.
 * Not here (SmartCliff LMS has them): the camera, recording the screen, and a trainer letting a paused test go on — they
 * need a live proctoring service.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, CloseButton, Dialog, Popover, Select, Spinner, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fileOf, LANGUAGES, runTests, type Language } from '@/lib/coderun';
import { projectFrom } from './Project';
import { answerHref, examHref, tellHandIn, useAutosave, useServerClock, type SaveState } from '@/lib/exam';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { CONTENT, DIFFICULTY, FILE_KIND, fileSize, KIND, secured, TEST_TYPE, type ActivityDetail, type Difficulty, type FileRule, type HandedFile, type Option, type Proctor, type Question, type QuestionType, type SubmissionStatus, type Try } from '@/lib/lms';
import { QuestionPicture } from './Answers';
import { RichTextView } from './RichText';
import { CodeQuestion, Panel, ProjectQuestion, starterOf, WebQuestion, type Marking, type WorkLayout } from './Code';
import { FullScreenGate, rulesOf, useLockdown } from './Lockdown';
import { checkSignedIn, useBeforeSignOut } from '@/lib/signedOut';

/** Back to the exercise in the course (when the window can't close itself — it was opened by hand). */
const courseHref = (a: ActivityDetail['activity']) => `/lms/courses/${a.courseId}/activities/${a.id}`;
/** Closes the window — or, opened by hand rather than from a list, goes back to the exercise in the course. */
function closeWindow(fallback: string) {
  window.close();
  window.setTimeout(() => {
    if (!window.closed) window.location.href = fallback;
  }, 300);
}

/** The window's pages: no app around them. */
function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="flex min-h-[var(--app-h)] flex-col items-center bg-[#F4F5F7] px-4 py-8 max-[600px]:py-4">
      <div className={cx('flex w-full flex-col gap-4', wide ? 'max-w-[1180px]' : 'max-w-[640px]')}>{children}</div>
    </main>
  );
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('flex flex-col gap-4 rounded-14 border border-card bg-white p-6 max-[600px]:p-4', className)}>{children}</section>;
}

/** Something stops it: why, and the way out. */
function Stopped({ title, message, href }: { title: string; message: string; href: string | null }) {
  return (
    <Page>
      <Card className="items-center text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-shell text-ink-2">
          <Icon name="info" size={20} />
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="text-16 font-semibold text-ink">{title}</h1>
          <p className="text-13 text-ink-3">{message}</p>
        </div>
        <Button onClick={() => closeWindow(href ?? '/lms/my')}>Close this window</Button>
      </Card>
    </Page>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <main role="status" className="flex min-h-[var(--app-h)] flex-col items-center justify-center gap-2 bg-[#F4F5F7] text-ink-2">
      <Spinner size={22} />
      <p className="text-13 font-medium">{text}</p>
    </main>
  );
}

const useActivity = (activityId: string) => useQuery({ queryKey: ['lms', 'activity', activityId], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${activityId}`) });

/** "1 h 30 min" / "45 min" */
const minutesText = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` : `${n} min`);
/** What a student calls the thing: an assessment, an assignment, or practice (not graded). */
const wordOf = (a: ActivityDetail['activity']) => (!a.graded ? 'practice' : a.kind === 'ASSESSMENT' ? 'assessment' : 'assignment');
/** A question's type in a word or two (its chip). */
export const TYPE_WORD: Record<QuestionType, string> = { SINGLE: 'Single choice', MULTIPLE: 'Multiple select', DROPDOWN: 'Dropdown', TRUE_FALSE: 'True / false', SHORT: 'Short answer', LONG: 'Long answer', NUMERIC: 'Number', MATCHING: 'Matching', ORDERING: 'Ordering', CODE: 'Program', FILE: 'File upload' };
export const DIFF_TONE: Record<Difficulty, string> = { EASY: 'bg-[#E7F6EE] text-[#047857]', MEDIUM: 'bg-[#FFF4E0] text-[#B45309]', HARD: 'bg-danger-wash text-danger' };
const MANUAL_TYPES: QuestionType[] = ['LONG', 'FILE'];

/** How it's marked, in words — as the exercise's questions and plan say. */
function evaluationOf(d: ActivityDetail) {
  const a = d.activity;
  const types = new Set(d.questions.map((q) => q.type));
  const byTests = types.has('CODE') && a.plan.program?.evaluation === 'TESTS';
  const byHand = d.questions.some((q) => MANUAL_TYPES.includes(q.type) || (q.type === 'CODE' && !byTests)) || (!d.questions.length && (a.answerText || a.answerFile));
  const auto = d.questions.some((q) => !MANUAL_TYPES.includes(q.type) && q.type !== 'CODE');
  const ways = [auto && 'answer key', byTests && 'test cases', byHand && 'your teacher'].filter(Boolean) as string[];
  return ways.length ? `By ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways[ways.length - 1]}` : ways[0]}` : '—';
}

// ───────────── Instructions ─────────────

/** The instructions on the course page (`inline`): the panel's width, no window around them. */
function InPanel({ children }: { children: ReactNode }) {
  return <div className="@container flex w-full min-w-0 flex-col gap-4">{children}</div>;
}

/** Around the instructions: their own window's page, or the course page's panel. */
function IntroShell({ inline, children }: { inline: boolean; children: ReactNode }) {
  return inline ? <InPanel>{children}</InPanel> : <Page wide>{children}</Page>;
}

/**
 * Before it starts: what it is, its instructions, marks and rules, and Start. In its own window — Start goes on to the
 * questions there. `inline`: on the course page, as a student opens an assessment from the course outline — Start opens
 * the questions in a new tab, the page staying where it is.
 */
export function ExamIntro({ activityId, inline = false }: { activityId: string; inline?: boolean }) {
  const router = useRouter();
  const q = useActivity(activityId);
  const [agreed, setAgreed] = useState(false);
  if (q.isError)
    return inline ? (
      <InPanel>
        <Card>
          <h2 className="text-15 font-semibold text-ink">This can’t be opened</h2>
          <p className="text-13 text-ink-3">{(q.error as Error).message}</p>
        </Card>
      </InPanel>
    ) : (
      <Stopped title="This can’t be opened" message={(q.error as Error).message} href={null} />
    );
  if (!q.data)
    return inline ? (
      <div role="status" className="flex items-center gap-2 py-10 text-13 text-ink-3">
        <Spinner size={18} /> Opening…
      </div>
    ) : (
      <Loading text="Opening…" />
    );
  const d = q.data;
  const a = d.activity;
  const s = d.student;
  if (!s) return <Stopped title="Students answer it here" message="You’re staff on this course — open the exercise in the course to see its questions and who has handed in." href={courseHref(a)} />;
  const live = s.answering;
  const word = wordOf(a);
  const n = d.questions.length;
  const programs = d.questions.filter((x) => x.type === 'CODE');
  const languages = [...new Set(programs.map((x) => (x.config ? LANGUAGES[x.config.language]?.label : null)).filter(Boolean))] as string[];
  const attempts = a.kind === 'ASSESSMENT' ? (a.attempts ? String(a.attempts) : 'Unlimited') : '1';
  const pass = a.graded && a.grading.pass != null ? `${a.grading.pass} / ${Math.round(a.total * 100) / 100}` : null;
  const metrics: Array<[string, string]> = [
    ['Duration', a.timeLimit ? minutesText(a.timeLimit) : 'No time limit'],
    ['Questions', String(n)],
    ...(a.graded ? ([['Total marks', String(Math.round(a.total * 100) / 100)]] as Array<[string, string]>) : []),
    ['Attempts', attempts],
    ...(pass ? ([['Passing score', pass]] as Array<[string, string]>) : []),
    ...(a.graded ? ([['Evaluation', evaluationOf(d)]] as Array<[string, string]>) : []),
    ...(languages.length ? ([[languages.length > 1 ? 'Languages' : 'Language', languages.join(', ')]] as Array<[string, string]>) : []),
  ];
  const timed = !!a.timeLimit;
  const steps = [
    programs.length ? 'Read each problem carefully before writing your solution.' : 'Read each question carefully before answering.',
    `${languages.length ? `Use ${languages.join(' or ')} in the editor and complete` : 'Complete'} ${n === 1 ? 'the question' : `all ${n} questions`}${timed ? ` within ${minutesText(a.timeLimit!)}` : ''}.`,
    programs.length > 0 && 'Run the sample test cases before you hand in your solutions.',
    a.plan.flow === 'CONTROLLED' && n > 1 ? 'Questions come one at a time, in order — you can’t go back to one.' : n > 1 ? 'Move between questions with Previous and Next, or their numbers — come back to any of them before you hand in.' : null,
    a.plan.allRequired ? 'Every question must be answered before you hand it in.' : d.questions.some((x) => x.required) ? 'Questions marked Required must be answered before you hand it in.' : null,
    secured(a.security) ? 'Your answers are saved as you go. Closing the window with its × hands in what you’ve answered.' : 'Your answers are saved as you go — if the window closes, open it again from your course to carry on.',
    timed && 'The time counts from when you press Start — even with the window closed.',
    a.kind === 'ASSESSMENT' ? (a.attempts ? `Hand in all your answers before the time is up. You have ${a.attempts} ${a.attempts === 1 ? 'attempt' : 'attempts'}.` : 'Hand in your answers before the time is up. You can take it again any time.') : 'You can change your answer until it’s marked.',
    'If you have a problem with your device or connection, tell your teacher before you start.',
  ].filter(Boolean) as string[];
  const levels = (['EASY', 'MEDIUM', 'HARD'] as Difficulty[])
    .map((lv) => {
      const qs = d.questions.filter((x) => x.difficulty === lv);
      const each = [...new Set(qs.map((x) => x.marks))];
      return { lv, count: qs.length, each: each.length === 1 ? String(each[0]) : 'Varies', total: Math.round(qs.reduce((t, x) => t + x.marks, 0) * 100) / 100 };
    })
    .filter((x) => x.count);
  const rules = rulesOf(a.security, a.timeLimit, a.security.autoSubmit);
  const why = !s.canAnswer ? (s.notYet ? `It opens ${a.opensAt ? fmt.dayTime(a.opensAt) : 'later'}.` : a.status === 'CLOSED' ? `This ${word} is closed — answers aren’t taken any more.` : s.attemptsLeft === 0 ? 'You’ve used all your attempts.' : s.pastDue ? `This ${word} has ended.` : 'You can’t answer it now.') : null;
  const start = () => {
    // On the course page: the questions in a new tab (it asks for full screen itself, when the test wants it).
    if (inline) return void window.open(answerHref(a.id), '_blank', 'noopener,noreferrer');
    // Full screen needs this click; the questions keep it (the window doesn't load again).
    if (a.security.fullscreen) void document.documentElement.requestFullscreen?.().catch(() => null);
    router.push(answerHref(a.id));
  };
  const fact = (k: string, v: ReactNode) => (
    <div key={k} className="flex items-center justify-between gap-3 py-1.5 text-13">
      <span className="text-ink-3">{k}</span>
      <span className="num text-right font-medium text-ink">{v}</span>
    </div>
  );
  return (
    <IntroShell inline={inline}>
      <Card className="gap-3">
        <div className="flex items-start gap-3">
          {!inline && <Button size="icon" variant="ghost" icon="arrowLeft" aria-label="Close" title="Close" onClick={() => closeWindow(courseHref(a))} />}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[19px] font-semibold leading-snug tracking-[-.01em] text-ink">{a.title}</h1>
              <span className={cx('rounded-full px-2 py-0.5 text-11 font-semibold', a.graded ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-2')}>{a.graded ? 'Graded' : 'Non-graded'}</span>
              {a.dueAt && <span className="rounded-full bg-[#FFF1E2] px-2 py-0.5 text-11 font-semibold text-[#B4610F]">Due {fmt.dayTime(a.dueAt)}</span>}
            </div>
            <span className="num text-12 text-ink-3">{[a.code, [`${a.course.code} · ${a.course.title}`, ...(a.trail ?? []), a.course.layout === 'TABS' ? a.element : null].filter(Boolean).join(' › '), a.level ? a.level.charAt(0) + a.level.slice(1).toLowerCase() : null, a.testType ? TEST_TYPE[a.testType] : `${KIND[a.kind].label} · ${CONTENT[a.content].label}`].filter(Boolean).join(' • ')}</span>
          </div>
        </div>
      </Card>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2">
        {metrics.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 rounded-12 border border-card bg-white px-4 py-3">
            <dt className="text-11 font-medium uppercase tracking-[.04em] text-ink-3">{k}</dt>
            <dd className="num text-15 font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className={cx('grid grid-cols-[minmax(0,1fr)_340px] items-start gap-4', inline ? '@max-[860px]:grid-cols-1' : 'max-[960px]:grid-cols-1')}>
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <div className="flex flex-col gap-1">
              <h2 className="text-15 font-semibold text-ink">Instructions for students</h2>
              <p className="text-13 text-ink-3">Read the following instructions carefully before you start the {word}. Follow them all for a smooth and fair evaluation.</p>
            </div>
            {(a.description || a.instructions) && (
              <div className="flex flex-col gap-2 rounded-10 bg-subtle p-4">
                {a.description && <RichTextView html={a.description} className="text-14 leading-relaxed text-ink" />}
                {a.instructions && <p className="whitespace-pre-wrap text-14 leading-relaxed text-ink-2">{a.instructions}</p>}
              </div>
            )}
            <ol className="flex flex-col gap-2">
              {steps.map((t, i) => (
                <li key={t} className="flex items-start gap-3 text-13 leading-relaxed text-ink-2">
                  <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-shell text-12 font-semibold text-ink">{i + 1}</span>
                  <span className="pt-0.5">{t}</span>
                </li>
              ))}
            </ol>
            <div className="flex items-start gap-3 rounded-10 border border-[#F5D9A8] bg-[#FFF8EC] p-3.5">
              <Icon name="warn" size={16} className="mt-0.5 shrink-0 text-[#B4610F]" />
              <p className="text-13 text-ink-2">
                <b className="font-semibold text-ink">Important: </b>
                {timed ? `Hand in all your answers before the time is up. The timer starts only when you press “Start ${word}” and can’t be paused.` : `Hand in your answers before it ends${a.dueAt ? ` — ${fmt.dayTime(a.dueAt)}` : ''}.`}
              </p>
            </div>
          </Card>
          {a.graded && (
            <Card>
              <h2 className="text-15 font-semibold text-ink">Marks &amp; evaluation</h2>
              {levels.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-3">Mark allocation by difficulty</span>
                  <div className="overflow-x-auto rounded-10 border border-card">
                    <table className="w-full text-13">
                      <thead>
                        <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                          <th className="px-3 py-2 font-medium">Level</th>
                          <th className="px-3 py-2 text-right font-medium">Questions</th>
                          <th className="px-3 py-2 text-right font-medium">Marks each</th>
                          <th className="px-3 py-2 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {levels.map((x) => (
                          <tr key={x.lv} className="border-b border-line-soft last:border-0">
                            <td className="px-3 py-2 font-medium text-ink">{DIFFICULTY[x.lv]}</td>
                            <td className="num px-3 py-2 text-right text-ink-2">{x.count}</td>
                            <td className="num px-3 py-2 text-right text-ink-2">{x.each}</td>
                            <td className="num px-3 py-2 text-right font-medium text-ink">{x.total}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {a.content === 'COMBINED' && (a.quizMarks != null || a.programMarks != null) && (
                <div className="flex flex-col gap-2">
                  <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-3">Mark allocation by part</span>
                  <div className="flex flex-wrap gap-2 text-13">
                    {a.quizMarks != null && <span className="rounded-full bg-shell px-3 py-1 text-ink-2">MCQ · {a.quizMarks} marks</span>}
                    {a.programMarks != null && <span className="rounded-full bg-shell px-3 py-1 text-ink-2">Programs · {a.programMarks} marks</span>}
                  </div>
                </div>
              )}
              {pass && (
                <div className="flex flex-col gap-1">
                  <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-3">Pass criteria</span>
                  <span className="num text-13 text-ink">
                    Overall ≥ {pass} ({Math.round(((a.grading.pass ?? 0) / (a.total || 1)) * 100)}%)
                    {a.grading.separate && a.grading.quizPass != null ? ` · MCQ ≥ ${a.grading.quizPass}` : ''}
                    {a.grading.separate && a.grading.programPass != null ? ` · Programs ≥ ${a.grading.programPass}` : ''}
                  </span>
                </div>
              )}
              <p className="text-13 text-ink-2">
                <b className="font-semibold text-ink">How this is evaluated · </b>
                {evaluationOf(d)}. {a.showResults === 'AFTER_DUE' ? 'Marks show after it ends.' : 'Marks show once it’s marked.'}
              </p>
            </Card>
          )}
          <Card>
            <h2 className="text-15 font-semibold text-ink">{word === 'assessment' ? 'Assessment' : word === 'assignment' ? 'Assignment' : 'Practice'} details</h2>
            <dl className="grid grid-cols-2 gap-x-6 max-[600px]:grid-cols-1">
              {fact('Code', a.code ?? '—')}
              {fact('Course', `${a.course.code}`)}
              {fact('Type', `${KIND[a.kind].label} · ${CONTENT[a.content].label}`)}
              {fact('Opens', a.opensAt ? fmt.dayTime(a.opensAt) : 'Now')}
              {fact('Ends', a.dueAt ? fmt.dayTime(a.dueAt) : 'No end time')}
              {fact('Late answers', !a.dueAt ? '—' : a.allowLate ? (a.cutOffAt ? `Until ${fmt.dayTime(a.cutOffAt)}` : 'Taken, marked late') : 'Not taken')}
            </dl>
          </Card>
        </div>
        <aside className={cx('sticky top-4 flex flex-col gap-4', inline ? '@max-[860px]:static' : 'max-[960px]:static')}>
          <Card>
            <div className="flex flex-col gap-1">
              <h2 className="text-15 font-semibold text-ink">{live ? 'Carry on?' : 'Ready to begin?'}</h2>
              <p className="text-13 text-ink-3">{live ? `You started attempt ${live.attempt} ${fmt.dayTime(live.startedAt)}${live.endsAt ? ` — it ends ${fmt.dayTime(live.endsAt)}` : ''}. Pick up where you left off.` : timed ? 'Once you start, the timer begins and can’t be paused.' : 'Your answers are saved as you go.'}</p>
            </div>
            <dl className="flex flex-col divide-y divide-line-soft">
              {fact('Attempts', a.kind === 'ASSESSMENT' ? (a.attempts ? `${s.attemptsLeft ?? 0} of ${a.attempts} left` : 'Unlimited') : '1')}
              {a.graded && fact('Marks', Math.round(a.total * 100) / 100)}
              {pass && fact('Pass score', pass)}
              {fact('Time', timed ? `${minutesText(a.timeLimit!)} to complete` : 'No time limit')}
              {languages.length > 0 && fact(languages.length > 1 ? 'Languages' : 'Language', languages.join(', '))}
              {a.dueAt && fact('Due', fmt.dayTime(a.dueAt))}
            </dl>
            {why ? (
              <p className="rounded-10 bg-shell px-3 py-2.5 text-13 text-ink-2">{why}</p>
            ) : live ? (
              <Button variant="primary" size="lg" icon="nav" onClick={start}>
                Continue
              </Button>
            ) : (
              <>
                <label className="flex cursor-pointer items-start gap-2.5 text-13 text-ink">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#17181B]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                  <span>I’ve read and understood the instructions.</span>
                </label>
                <Button variant="primary" size="lg" icon="nav" disabled={!agreed} onClick={start}>
                  Start {word}
                </Button>
              </>
            )}
          </Card>
          {rules.length > 0 && (
            <Card className="gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-8 bg-shell text-ink-2">
                  <Icon name="lock" size={15} />
                </span>
                <h2 className="text-14 font-semibold text-ink">Monitored {word}</h2>
              </div>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-13 text-ink-2">
                {rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              {(a.security.tabSwitch || a.security.copyPaste || a.security.fullscreen) && <p className="text-12 text-ink-3">Your teacher sees how often the page was left, copying was tried and full screen was left.</p>}
            </Card>
          )}
          <p className="text-center text-12 text-ink-3">
            <Link href={courseHref(a)} className="hover:underline">
              Open it in the course
            </Link>{' '}
            to see what you handed in before.
          </p>
        </aside>
      </div>
    </IntroShell>
  );
}

// ───────────── Answering ─────────────

/** Its grade, when it was marked as it was handed in (everything marked automatically) and its results are out. */
type HandInResult = { score: number; total: number; pct: number; band: string | null; passed: boolean | null };
type Outcome = { status: SubmissionStatus; already?: boolean; forced?: Proctor['forced']; message?: string; result?: HandInResult | null; preview?: PreviewMark | null };
/** What a preview came to: marked by the server's own rules, and written down nowhere. */
type PreviewMark = { score: number; needsPerson: boolean; total: number; marks: Record<string, number | null>; results: Record<string, { passed: number; total: number }>; grade: HandInResult | null };

/**
 * `preview`: staff sitting the exercise themselves to check it works — the students' own screens and rules, but no try
 * is started on the server, nothing is saved as they go, and handing in writes nothing. Students never see this route.
 */
export function ExamAnswer({ activityId, preview = false }: { activityId: string; preview?: boolean }) {
  const qc = useQueryClient();
  const q = useActivity(activityId);
  const student = !!q.data && !q.data.can.staff;
  const staffPreview = preview && !!q.data && q.data.can.staff;
  // Start — or carry on with the try already started (a reload, another window). A preview starts nothing.
  const t = useQuery({ queryKey: ['lms', 'try', activityId], queryFn: () => api.post<Try>(`/lms/activities/${activityId}/start`), enabled: student && !preview, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
  const [done, setDone] = useState<Outcome | null>(null);
  const [round, setRound] = useState(0);
  const finish = (o: Outcome) => {
    setDone(o);
    tellHandIn(activityId);
    void qc.invalidateQueries({ queryKey: ['lms', 'activity', activityId] });
  };
  if (q.isError) return <Stopped title="This can’t be opened" message={(q.error as Error).message} href={null} />;
  if (!q.data) return <Loading text="Opening…" />;
  const d = q.data;
  if (staffPreview)
    return done?.preview ? (
      <PreviewDone d={d} m={done.preview} onAgain={() => (setRound((n) => n + 1), setDone(null))} />
    ) : (
      // `round` remounts the sheet, so "Try it again" starts from blank answers and a fresh clock.
      <AnswerSheet key={round} d={d} t={previewTry(d)} preview onDone={setDone} onOver={() => closeWindow(courseHref(d.activity))} />
    );
  if (!student)
    return (
      <Stopped
        title="Students answer it here"
        message={preview ? 'This preview is for the course’s staff.' : 'You’re staff on this course — open the exercise in the course to see its questions and who has handed in.'}
        href={courseHref(d.activity)}
      />
    );
  if (done) return <HandedIn d={d} outcome={done} />;
  if (t.isError) return <Stopped title="It can’t be started" message={(t.error as Error).message} href={examHref(activityId)} />;
  if (!t.data) return <Loading text="Starting…" />;
  return <AnswerSheet d={d} t={t.data} onDone={finish} onOver={(message) => finish({ status: 'SUBMITTED', already: true, message })} />;
}

function HandedIn({ d, outcome }: { d: ActivityDetail; outcome: Outcome }) {
  const a = d.activity;
  // Out of full screen and free to leave.
  useEffect(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
  }, []);
  const title = outcome.already ? 'Handed in as last saved' : outcome.forced === 'TIME' ? 'Time’s up — your answers have been handed in' : outcome.forced === 'TABS' ? 'Handed in — you left the page too often' : 'Handed in';
  const r = outcome.result ?? null;
  const line =
    outcome.message ??
    (outcome.status === 'GRADED'
      ? a.graded
        ? r
          ? null
          : 'It’s marked — your marks show once results are out.'
        : 'It’s done — practice, not graded.'
      : a.graded
        ? 'Your teacher marks it; your grade shows then.'
        : 'Your teacher sees it in the course.');
  // A graded exercise marked as it was handed in: its grade, there and then — and the way to every question's marks.
  const gradesHref = `/lms/my/${a.courseId}/grades?exercise=${a.id}`;
  return (
    <Page>
      <Card className="items-center text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-row text-accent-ink">
          <Icon name="check" size={22} />
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="text-16 font-semibold text-ink">{title}</h1>
          <p className="text-13 text-ink-3">{a.title}</p>
          {line && <p className="text-13 text-ink-2">{line}</p>}
        </div>
        {r && (
          <div className="grid w-full max-w-[420px] grid-cols-3 gap-2">
            <div className="flex flex-col items-center gap-0.5 rounded-10 border border-card bg-white px-2 py-3">
              <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Score</span>
              <span className="num text-[20px] font-semibold text-ink">
                {r.score}
                <span className="text-13 font-normal text-ink-3">/{r.total}</span>
              </span>
            </div>
            <div className="flex flex-col items-center gap-0.5 rounded-10 border border-card bg-white px-2 py-3">
              <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Percentage</span>
              <span className="num text-[20px] font-semibold text-ink">{r.pct}%</span>
            </div>
            <div className="flex flex-col items-center gap-0.5 rounded-10 border border-card bg-white px-2 py-3">
              <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Grade</span>
              <span className={cx('text-[16px] font-semibold', r.passed === false ? 'text-danger' : 'text-ink')}>{[r.band, r.passed === null ? null : r.passed ? 'Passed' : 'Failed'].filter(Boolean).join(' · ') || '—'}</span>
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => closeWindow(courseHref(a))}>
            Close this window
          </Button>
          {r ? (
            <Link href={gradesHref} className="inline-flex h-8 items-center rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
              View result
            </Link>
          ) : (
            <Link href={courseHref(a)} className="inline-flex h-8 items-center rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
              See it in the course
            </Link>
          )}
        </div>
      </Card>
    </Page>
  );
}

const SAVE_WORDS: Record<SaveState, string> = { saved: 'Saved', saving: 'Saving…', waiting: 'Saving…', offline: 'Not saved — will try again' };

/** Kept for this try in this browser (a reload keeps them): the question it's on, the flags. */
function useKept<T>(key: string, start: T, read: (raw: string) => T, write: (v: T) => string) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw === null ? start : read(raw);
    } catch {
      return start;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, write(v));
    } catch {
      // Private mode: kept only while the page is open.
    }
  }, [key, v, write]);
  return [v, setV] as const;
}
const LAYOUT_KEY = 'kalvi-code-layout';
const LAYOUTS: WorkLayout[] = ['left', 'right', 'top', 'columns'];
const LAYOUT_WORD: Record<WorkLayout, string> = { left: 'Description left', right: 'Description right', top: 'Description on top', columns: 'Three columns' };
/** The program workspace's layout, as last picked in this browser. */
function useWorkLayout() {
  const [v, setV] = useState<WorkLayout>(() => {
    try {
      const raw = localStorage.getItem(LAYOUT_KEY) as WorkLayout | null;
      return raw && LAYOUTS.includes(raw) ? raw : 'left';
    } catch {
      return 'left';
    }
  });
  const set = (n: WorkLayout) => {
    setV(n);
    try {
      localStorage.setItem(LAYOUT_KEY, n);
    } catch {
      // Private mode: kept only while the page is open.
    }
  };
  return [v, set] as const;
}
/** A layout's little picture in the menu: grey blocks for the description (D), code and console. */
function LayoutGlyph({ l, on }: { l: WorkLayout; on: boolean }) {
  const d = cx('rounded-[2px]', on ? 'bg-accent' : 'bg-[#AEB4BD]');
  const c = cx('rounded-[2px]', on ? 'bg-accent/35' : 'bg-[#D7DBE0]');
  const box = 'flex h-[30px] w-[42px] shrink-0 gap-[2px] rounded-[4px] border p-[2px]';
  const frame = on ? 'border-accent bg-white' : 'border-[#D7DBE0] bg-white';
  if (l === 'top')
    return (
      <span className={cx(box, frame, 'flex-col')}>
        <span className={cx(d, 'h-[9px]')} />
        <span className={cx(c, 'flex-1')} />
        <span className={cx(c, 'h-[6px]')} />
      </span>
    );
  if (l === 'columns')
    return (
      <span className={cx(box, frame)}>
        <span className={cx(d, 'w-[10px]')} />
        <span className={cx(c, 'flex-1')} />
        <span className={cx(c, 'w-[10px]')} />
      </span>
    );
  const side = <span className={cx(d, 'w-[13px]')} />;
  const work = (
    <span className="flex flex-1 flex-col gap-[2px]">
      <span className={cx(c, 'flex-1')} />
      <span className={cx(c, 'h-[7px]')} />
    </span>
  );
  return (
    <span className={cx(box, frame)}>
      {l === 'right' ? work : side}
      {l === 'right' ? side : work}
    </span>
  );
}

const writeSet = (s: Set<string>) => JSON.stringify([...s]);
const readSet = (raw: string) => new Set<string>(JSON.parse(raw) as string[]);
const writeNum = (n: number) => String(n);

/*
 * The question window (not a program's) keeps the order of LMS 10-5-2026's MCQ player — the question with its options two
 * to a row, every question by number beside it, Previous and Next under it — in Kalvi's own look, the program window's: a
 * grey workspace with each part a white card (Panel, Code.tsx), the green accent for what's picked and answered, black
 * for the main buttons.
 */
/** Under the question: how it's answered. */
export const MCQ_HINT: Record<QuestionType, string> = {
  SINGLE: 'Choose one answer.',
  MULTIPLE: 'Select all that apply.',
  TRUE_FALSE: 'Choose true or false.',
  DROPDOWN: 'Pick one from the list.',
  SHORT: 'Type a short answer.',
  LONG: 'Write your answer.',
  NUMERIC: 'Enter a number.',
  MATCHING: 'Drag each item onto its match — or pick an item, then its match.',
  ORDERING: 'Drag the items into order, or move them with the arrows.',
  CODE: 'Write your program.',
  FILE: 'Upload your answer.',
};
/** A typed answer's box: the app's field (Input), a size up for an answer. */
const MCQ_FIELD =
  'w-full rounded-8 border border-control bg-white px-3 py-2.5 text-14 text-ink outline-none transition-[border-color,box-shadow] duration-100 placeholder:text-ink-4 focus:border-accent focus:shadow-focus-soft';

/** The palette's filters, each with its count. */
type Filter = 'all' | 'done' | 'left' | 'flagged' | 'required';
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'done', label: 'Answered' },
  { key: 'left', label: 'Not answered' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'required', label: 'Required' },
];

/**
 * The time left, by the server's clock: a warning `warnAt` minutes before, and the end — once each for each end (the
 * teacher may give more time, and then it can end again). Seconds left (null: no end).
 */
function useCountdown(endsAt: string | null, now: () => number, warnAt: number, onWarn: (left: number) => void, onExpire: () => void) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const t = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, [endsAt]);
  const left = endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - now()) / 1000)) : null;
  // The end each was told for.
  const told = useRef<{ warn: string | null; end: string | null }>({ warn: null, end: null });
  const latest = useRef({ onWarn, onExpire });
  latest.current = { onWarn, onExpire };
  useEffect(() => {
    if (left === null || !endsAt) return;
    if (warnAt > 0 && left <= warnAt * 60 && left > 0 && told.current.warn !== endsAt) {
      told.current.warn = endsAt;
      latest.current.onWarn(left);
    }
    if (left === 0 && told.current.end !== endsAt) {
      told.current.end = endsAt;
      latest.current.onExpire();
    }
  }, [left, warnAt, endsAt]);
  return left;
}
const clockText = (left: number) => {
  const h = Math.floor(left / 3600);
  const mm = String(Math.floor((left % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(left % 60).padStart(2, '0')}`;
};
/** Green, amber under five minutes, red under one — as SmartCliff LMS's. */
const timeTone = (left: number) => (left < 60 ? { text: 'text-danger', bar: 'bg-danger', wash: 'bg-danger-wash' } : left < 300 ? { text: 'text-warn-text', bar: 'bg-[#E9A23B]', wash: 'bg-warn-wash' } : { text: 'text-ink', bar: 'bg-[#2E9E5B]', wash: 'bg-shell' });

/**
 * What the preview came to: the score the same marking would give a student, question by question. Nothing here was
 * written down — no hand-in, no attempt used, no marks book entry.
 */
function PreviewDone({ d, m, onAgain }: { d: ActivityDetail; m: PreviewMark; onAgain: () => void }) {
  const a = d.activity;
  useEffect(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
  }, []);
  return (
    <div role="main" className="flex h-[var(--app-h)] flex-col overflow-y-auto bg-[#F4F5F7] px-4 py-8">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
        <div className="flex flex-col gap-1 rounded-12 border border-card bg-white p-5">
          <span className="w-fit rounded-full bg-warn-wash px-2 py-0.5 text-11 font-semibold text-warn-text">Preview · nothing saved</span>
          <h1 className="pt-1.5 text-18 font-semibold text-ink">{a.title}</h1>
          <p className="text-13 text-ink-3">
            Marked exactly as a student&rsquo;s hand-in would be. No hand-in was made, no attempt was used and nothing reached the marks book.
          </p>
          {a.graded && (
            <p className="num pt-2 text-15 font-semibold text-ink">
              {m.score} / {m.total}
              {m.grade?.band ? <span className="pl-2 text-13 font-medium text-ink-2">{m.grade.band}</span> : null}
              {m.grade && m.grade.passed !== null ? <span className={cx('pl-2 text-13 font-medium', m.grade.passed ? 'text-ok' : 'text-danger')}>{m.grade.passed ? 'Pass' : 'Below the pass mark'}</span> : null}
            </p>
          )}
          {m.needsPerson && <p className="text-12 text-ink-3">Some of it a person has to mark — written answers, files and programs without test cases never mark themselves.</p>}
        </div>
        <ol className="flex flex-col gap-1.5">
          {d.questions.map((qq, i) => {
            const got = m.marks[qq.id] ?? null;
            const ran = m.results[qq.id];
            const tone = got === null ? 'text-ink-3' : got >= qq.marks ? 'text-ok' : got > 0 ? 'text-warn-ink' : 'text-danger';
            return (
              <li key={qq.id} className="flex items-start gap-3 rounded-10 border border-line-soft bg-white px-3.5 py-2.5">
                <span className="num pt-px text-12 font-semibold text-ink-4">{i + 1}</span>
                <span className="min-w-0 flex-1 text-13 text-ink">
                  <RichTextView html={qq.prompt} />
                  {ran && <span className="num text-12 text-ink-3">{ran.passed} of {ran.total} test cases passed</span>}
                </span>
                <span className={cx('num shrink-0 text-13 font-semibold', tone)}>{got === null ? 'A person marks it' : `${got} / ${qq.marks}`}</span>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap gap-2.5 pb-6">
          <Button variant="primary" onClick={onAgain}>
            Try it again
          </Button>
          <Button onClick={() => closeWindow(courseHref(a))}>Close the preview</Button>
        </div>
      </div>
    </div>
  );
}

/** A try that exists only in this window: a preview answers against it and nothing is ever sent. */
function previewTry(d: ActivityDetail): Try {
  const now = new Date();
  const mins = d.activity.timeLimit;
  return {
    id: 'preview',
    attempt: 1,
    startedAt: now.toISOString(),
    endsAt: mins ? new Date(now.getTime() + mins * 60_000).toISOString() : null,
    autoSubmit: false,
    now: now.toISOString(),
    answers: {},
    results: {},
    text: null,
    counts: { tabSwitches: 0, copyBlocked: 0, fullscreenExits: 0 },
  };
}

function AnswerSheet({ d, t, preview = false, onDone, onOver }: { d: ActivityDetail; t: Try; preview?: boolean; onDone: (o: Outcome) => void; onOver: (message: string) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const a = d.activity;
  const fileRef = useRef<HTMLInputElement>(null);
  const questions = d.questions;
  // Changing an assignment's hand-in: its files stay unless new ones are picked.
  const start = a.kind === 'ASSESSMENT' ? null : (d.student?.submissions[0] ?? null);
  // A program starts from its starter code, an ordering in the order it came; then whatever the try has saved.
  const [answers, setAnswers] = useState<Record<string, string | string[]>>(() => ({
    ...Object.fromEntries(questions.filter((qq) => qq.type === 'CODE' && qq.config && starterOf(qq.config)).map((qq) => [qq.id, starterOf(qq.config!)])),
    ...Object.fromEntries(questions.filter((qq) => qq.type === 'ORDERING').map((qq) => [qq.id, qq.options.map((o) => o.id)])),
    ...Object.fromEntries(Object.entries(t.answers).filter(([qid]) => questions.find((qq) => qq.id === qid)?.type !== 'FILE')),
  }));
  // File-upload questions: what's picked now — sent with the hand-in.
  const [qFiles, setQFiles] = useState<Record<string, File[]>>({});
  // Tests passed by each program as it is now (changing the code clears them until it's run again).
  const [results, setResults] = useState<Record<string, { passed: number; total: number }>>(t.results);
  const [text, setText] = useState(t.text ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [end, setEnd] = useState({ at: t.endsAt, auto: t.autoSubmit });
  const [serverNow, setServerNow] = useState(t.now);
  const now = useServerClock(serverNow);
  const blank = (qq: Question) => {
    if (qq.type === 'FILE') return !qFiles[qq.id]?.length && !start?.files?.[qq.id]?.length;
    const v = answers[qq.id];
    if (qq.type === 'CODE') return typeof v !== 'string' || !v.trim() || v.trim() === (qq.config ? starterOf(qq.config) : '').trim();
    return v === undefined || v === '' || (Array.isArray(v) && (!v.length || (qq.type === 'MATCHING' && !v.some(Boolean))));
  };
  const must = (qq: Question) => qq.required || a.plan.allRequired;
  const unanswered = questions.filter(blank);
  const [flagged, setFlagged] = useKept(`kalvi-try-${t.id}-flags`, new Set<string>(), readSet, writeSet);
  const flag = (id: string) =>
    setFlagged((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  // One question at a time; a written answer or a file (an assignment's) is a last step of its own.
  const extra = a.answerText || a.answerFile;
  const steps = questions.length + (extra ? 1 : 0);
  // Controlled flow: in order, no going back (a reload keeps the place).
  const controlled = a.plan.flow === 'CONTROLLED' && questions.length > 1;
  const [stepKept, setStep] = useKept(`kalvi-try-${t.id}-step`, 0, Number, writeNum);
  const step = Math.min(Math.max(0, stepKept || 0), Math.max(0, steps - 1));
  const cur = questions[step] ?? null;
  const last = step >= steps - 1;
  const [filter, setFilter] = useState<Filter>('all');
  const [review, setReview] = useState(false);
  // A program takes the whole window, as SmartCliff LMS's editor: one slim bar, then the description beside the work.
  const program = cur?.type === 'CODE' && !!cur.config;
  const [problemOpen, setProblemOpen] = useState(true);
  const [layout, setLayout] = useWorkLayout();
  // Submit question (a program's, as LMS 10-5-2026's editor): saved there and then, and marked Submitted ✓ — until the
  // answer changes. Kept for this try in this tab.
  const [submittedKept, setSubmitted] = useKept<Record<string, string>>(`kalvi-try-${t.id}-submitted`, {}, (raw) => JSON.parse(raw) as Record<string, string>, (v) => JSON.stringify(v));
  const [savingQ, setSavingQ] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  // Details (the bar): the exercise's settings in a window.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Score Overview (a question window's bar, as LMS's): answered so far, and the marks.
  const [overviewOpen, setOverviewOpen] = useState(false);
  // An assignment is work, not a timed test: no clock on show (a time limit, if one is set, still applies).
  const timed = a.kind !== 'ASSIGNMENT';
  // Its security rules while they answer; past the tab limit or out of time it hands itself in.
  const forced = useRef<Proctor['forced']>(null);
  const lock = useLockdown(a.security, {
    initial: t.counts,
    onForce: (why) => force(why),
    notice: (message) => toast({ message, tone: 'error' }),
  });
  const handing = useRef(false);
  const submit = useMutation({
    mutationFn: () => {
      // A preview is never written down: the server marks it by the same rules and keeps nothing.
      if (preview)
        return api
          .post<PreviewMark>(`/lms/activities/${a.id}/preview-mark`, { answers, text: a.answerText ? text || null : null })
          .then((m) => ({ status: 'SUBMITTED' as SubmissionStatus, already: false, result: null, preview: m }));
      const form = new FormData();
      form.append('attempt', t.id);
      form.append('answers', JSON.stringify(answers));
      form.append('results', JSON.stringify(results));
      if (secured(a.security)) form.append('proctor', JSON.stringify({ ...lock.counts, forced: forced.current }));
      if (a.answerText && text) form.append('text', text);
      if (file) form.append('file', file);
      for (const [qid, list] of Object.entries(qFiles)) for (const f of list) form.append(`q_${qid}`, f);
      return api.upload<{ status: SubmissionStatus; already?: boolean; result?: HandInResult | null }>(`/lms/activities/${a.id}/submit`, form);
    },
    onMutate: () => {
      handing.current = true;
    },
    onSuccess: (r) => {
      lock.release();
      onDone({ status: r.status, already: r.already, forced: forced.current, result: r.result ?? null, preview: 'preview' in r ? ((r as { preview?: PreviewMark }).preview ?? null) : null });
    },
    onError: (e) => {
      handing.current = false;
      forced.current = null;
      // Handed in already (the server: time up) — that's the answer.
      if (e instanceof ApiError && e.status === 409) {
        lock.release();
        return onOver(e.message);
      }
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const force = (why: 'TIME' | 'TABS') => {
    if (submit.isPending || forced.current) return;
    setReview(false);
    forced.current = why;
    submit.mutate();
  };
  // Saved as they go: answers (not files — they come with the hand-in), tests passed, the written answer, what was seen.
  const auto = useAutosave({
    activityId: a.id,
    tryId: t.id,
    enabled: !preview && !submit.isPending && !submit.isSuccess,
    payload: () => ({ answers: Object.fromEntries(Object.entries(answers).filter(([qid]) => questions.find((qq) => qq.id === qid)?.type !== 'FILE')), results, text: a.answerText ? text : undefined, counts: { tabSwitches: lock.counts.tabSwitches, copyBlocked: lock.counts.copyBlocked, fullscreenExits: lock.counts.fullscreenExits } }),
    onSaved: (r) => {
      setServerNow(r.now);
      setEnd({ at: r.endsAt, auto: r.autoSubmit });
    },
    onOver: (message) => {
      if (handing.current) return;
      lock.release();
      onOver(message);
    },
  });
  // Signing out in another tab: what's answered is saved before the session goes (then this window closes).
  useBeforeSignOut(() => auto.saveNow());
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    auto.changed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, results, text, lock.counts]);
  const left = useCountdown(
    end.at,
    now,
    a.security.warnAt,
    (secs) => {
      const mins = Math.ceil(secs / 60);
      toast({ message: secs < 60 ? 'Less than a minute left — hand it in now' : `${mins} minute${mins === 1 ? '' : 's'} left — hand it in soon`, tone: 'error' });
    },
    () => (end.auto ? force('TIME') : toast({ message: 'Time is up — hand it in now', tone: 'error' })),
  );
  const total = end.at ? Math.max(1, (Date.parse(end.at) - Date.parse(t.startedAt)) / 1000) : null;
  const go = (n: number) => {
    // Signed out meanwhile (another tab): to the sign-in page, rather than answering into nothing.
    void checkSignedIn();
    setStep(Math.min(Math.max(0, n), steps - 1));
    document.getElementById('answer-pane')?.scrollTo({ top: 0 });
  };
  const next = async () => {
    // In order, no going back: a question left blank stays blank.
    if (controlled && cur && blank(cur)) {
      if (must(cur)) return toast({ message: 'Answer this question first', tone: 'error' });
      if (!(await confirm({ title: 'Go on without answering?', body: 'You can’t come back to this question.', action: 'Next question' }))) return;
    }
    go(step + 1);
  };
  // Closing the window (Exit) always asks first: with security on it hands in what's answered; without, it's saved to
  // carry on later. (The browser's own × asks too — Lockdown.)
  const [closing, setClosing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (!submit.isPending) setClosing(true);
  };
  /** Close (no security): saved, then the window closes. Not saved (offline): it stays open and says so. */
  const leave = async () => {
    setLeaving(true);
    if (!(await auto.saveNow())) {
      setLeaving(false);
      setClosing(false);
      return toast({ message: 'Your latest answers aren’t saved yet — check your connection, then close again.', tone: 'error' });
    }
    lock.release();
    closeWindow(courseHref(a));
  };
  // The palette's difficulty filter (when the questions have levels) and its status filters.
  const [level, setLevel] = useState<Difficulty | ''>('');
  const fits = (qq: Question, f: Filter) => (f === 'done' ? !blank(qq) : f === 'left' ? blank(qq) : f === 'flagged' ? flagged.has(qq.id) : f === 'required' ? must(qq) : true);
  const atLevel = questions.map((qq, i) => ({ qq, i })).filter(({ qq }) => !level || qq.difficulty === level);
  const shown = atLevel.filter(({ qq }) => fits(qq, filter));
  // A question's square: green answered, white not, the one open ringed in black; a flag on its corner when flagged, a
  // red dot when it's required and blank.
  const cell = (qq: Question, i: number, small = false) => {
    const ans = !blank(qq);
    const fl = flagged.has(qq.id);
    return (
      <button
        key={qq.id}
        type="button"
        disabled={controlled && i !== step}
        aria-current={i === step || undefined}
        title={`Question ${i + 1}${fl ? ' — flagged' : ''}${ans ? ' — answered' : ' — not answered'}${must(qq) ? ' — required' : ''}`}
        onClick={() => go(i)}
        className={cx(
          'num relative inline-flex shrink-0 items-center justify-center rounded-7 border text-12 font-semibold transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-60',
          small ? 'h-8 min-w-[36px] px-2' : 'h-9',
          ans ? 'border-accent bg-accent text-white' : 'border-card bg-white text-ink-2 hover:bg-shell',
          i === step && (small ? 'ring-2 ring-ink' : 'ring-2 ring-ink ring-offset-1'),
        )}
      >
        {i + 1}
        {fl && <Icon name="flag" size={10} className="absolute -right-[5px] -top-[5px] text-warn" style={{ fill: 'currentColor' }} />}
        {must(qq) && !ans && <span className="absolute -bottom-[3px] -left-[3px] h-2 w-2 rounded-full border-2 border-white bg-danger" />}
      </button>
    );
  };
  // A question's chips — its level, its type, its marks, Required — as a program's description has them.
  const chips = (qq: Question, className?: string) => (
    <div className={cx('flex flex-wrap items-center gap-1.5 text-11 font-medium', className)}>
      {qq.difficulty && <span className={cx('rounded-full px-2 py-0.5', DIFF_TONE[qq.difficulty])}>{DIFFICULTY[qq.difficulty]}</span>}
      <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 text-ink-2">{TYPE_WORD[qq.type]}</span>
      {a.graded && (
        <span className="num rounded-full bg-[#F2F3F5] px-2 py-0.5 text-ink-2">
          {qq.marks} mark{qq.marks === 1 ? '' : 's'}
        </span>
      )}
      {must(qq) && <span className="rounded-full bg-danger-wash px-2 py-0.5 text-danger">Required</span>}
    </div>
  );
  // Flag, on the question's card: to come back to it.
  const flagButton = cur && (
    <button
      type="button"
      aria-pressed={flagged.has(cur.id)}
      title={flagged.has(cur.id) ? 'Take the flag off' : 'Flag it to look at again'}
      onClick={() => flag(cur.id)}
      className={cx('inline-flex h-7 items-center gap-1 rounded-7 border px-2 text-12 font-medium transition-colors duration-100', flagged.has(cur.id) ? 'border-[#E8C98F] bg-warn-wash text-warn-text' : 'border-card bg-white text-ink-3 hover:bg-shell hover:text-ink-2')}
    >
      <Icon name="flag" size={13} style={{ fill: flagged.has(cur.id) ? 'currentColor' : 'none' }} /> {flagged.has(cur.id) ? 'Flagged' : 'Flag'}
    </button>
  );
  const answerInput = (qq: Question) => (
    <AnswerInput
      activityId={a.id}
      marking={a.plan.program?.evaluation ?? 'MANUAL'}
      project={a.phase === 'WE_DO' || !a.graded || a.testType === 'MOCK'}
      problemOpen={problemOpen}
      layout={layout}
      statement={
        <>
          {chips(qq, '-mt-1')}
          <RichTextView html={qq.prompt} className="text-14 leading-relaxed text-ink" />
          <QuestionPicture image={qq.image} />
        </>
      }
      qq={qq}
      index={step}
      value={answers[qq.id]}
      onChange={(v) => setAnswers((x) => ({ ...x, [qq.id]: v }))}
      files={qFiles[qq.id] ?? []}
      handedIn={start?.files?.[qq.id] ?? []}
      onFiles={(v) => setQFiles((x) => ({ ...x, [qq.id]: v }))}
      onCode={(v) => {
        setAnswers((x) => ({ ...x, [qq.id]: v }));
        setResults((r) => {
          const n = { ...r };
          delete n[qq.id];
          return n;
        });
      }}
      onResult={(r) => setResults((x) => ({ ...x, [qq.id]: r }))}
      onError={(m) => toast({ message: m, tone: 'error' })}
    />
  );
  // Previous, and Next — Submit on the last step: the app's buttons, the main one black (as Start is).
  const prevButton = (
    <Button icon="chevLeft" disabled={step === 0 || controlled} onClick={() => go(step - 1)} className="h-9! px-3.5!">
      Previous
    </Button>
  );
  // The last step's Submit: a required question left blank holds it back ("Answer required"). Everything answered: handed
  // in at once; else the window that says what's left (SubmitDialog).
  const requiredLeft = questions.filter((qq) => must(qq) && blank(qq)).length;
  const nextButton = last ? (
    <Button
      variant="primary"
      icon={requiredLeft ? 'warn' : 'circleCheck'}
      loading={submit.isPending}
      disabled={requiredLeft > 0}
      title={requiredLeft ? 'Answer the required questions first' : `Submit the ${wordOf(a)}`}
      onClick={() => (unanswered.length ? setReview(true) : submit.mutate())}
      className="h-9! px-4!"
    >
      {requiredLeft ? 'Answer required' : 'Submit'}
    </Button>
  ) : (
    <Button variant="primary" iconRight="chevRight" onClick={() => void next()} className="h-9! px-4!">
      Next
    </Button>
  );
  const isSubmitted = (qq: Question) => submittedKept[qq.id] !== undefined && submittedKept[qq.id] === JSON.stringify(answers[qq.id] ?? null);
  /**
   * Submit question, as LMS 10-5-2026's editor: saved there and then — and, when its programs are marked by Automation,
   * run against every test case on the server, the tests passed kept with the try and its score said ("Question 2
   * submitted · Score 7.5 / 10"). The hand-in runs them all again; that's what counts. The runner down: submitted all the
   * same, its tests run when it's handed in.
   */
  const submitQuestion = async () => {
    if (!cur || savingQ) return;
    setSavingQ(true);
    try {
      let said = `Question ${step + 1} submitted`;
      const cfg = cur.type === 'CODE' ? cur.config : null;
      if (cfg && a.plan.program?.evaluation === 'TESTS' && cfg.language !== 'web' && cfg.tests.length) {
        try {
          const lang = cfg.language as Language;
          const code = typeof answers[cur.id] === 'string' ? (answers[cur.id] as string) : '';
          const entry = fileOf(lang, cfg.starter);
          const p = projectFrom(code, { files: [{ name: entry, content: code.startsWith('{') ? cfg.starter : code }], main: entry, folders: [] });
          const r = await runTests(a.id, cur.id, { files: p.files, main: p.main });
          setResults((x) => ({ ...x, [cur.id]: { passed: r.passed, total: r.total } }));
          said += a.graded ? ` · Score ${r.total ? Math.round(((cur.marks * r.passed) / r.total) * 100) / 100 : 0} / ${cur.marks}` : ` · ${r.passed}/${r.total} tests passed`;
        } catch {
          said += ' — its tests run when you hand it in';
        }
      }
      await auto.saveNow();
      setSubmitted((m) => ({ ...m, [cur.id]: JSON.stringify(answers[cur.id] ?? null) }));
      toast({ message: said, tone: 'success' });
    } finally {
      setSavingQ(false);
    }
  };
  const titleOf = (qq: Question) => qq.config?.title?.trim() || qq.prompt.split('\n')[0]!.trim().slice(0, 90) || TYPE_WORD[qq.type];
  // What handing it in is called: an assignment's programs are an exercise (as LMS says), else its own word.
  const finishWord = a.kind === 'ASSIGNMENT' ? 'exercise' : wordOf(a);
  const problemRows: ProblemRow[] = questions.map((qq, i) => ({ id: qq.id, index: i, title: titleOf(qq), difficulty: qq.difficulty, state: isSubmitted(qq) ? 'submitted' : blank(qq) ? 'open' : 'answered', locked: controlled && i !== step }));
  const gate = a.security.fullscreen && lock.outOfFull ? <FullScreenGate exits={lock.counts.fullscreenExits} onBack={lock.enterFull} /> : null;
  const done = questions.length - unanswered.length;
  return (
    <div role="main" aria-label={a.title} className="relative flex h-[var(--app-h)] flex-col bg-[#F4F5F7]">
      {/* Two rows on the left — where it sits (course › its place in the outline), then its name — and every control on
          the right, centred against both. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-5 py-3 max-[600px]:gap-x-2 max-[600px]:px-2.5 max-[600px]:py-2">
        {/* At least this wide before the controls give way to a line of their own (a narrow window). */}
        <div className="flex min-w-[min(100%,320px)] flex-1 flex-col gap-1">
          <p className="truncate text-14 font-medium leading-5 text-ink-3 max-[700px]:text-12">{[`${a.course.code} · ${a.course.title}`, ...(a.trail ?? []), a.course.layout === 'TABS' ? a.element : null].filter(Boolean).join(' › ')}</p>
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="truncate text-[24px] font-semibold leading-8 tracking-[-0.01em] text-ink max-[700px]:text-[18px] max-[700px]:leading-6">{a.title}</h1>
            {preview && (
              <span className="shrink-0 rounded-full bg-warn-wash px-2 py-0.5 text-11 font-semibold text-warn-text" title="You are sitting it as a student would — nothing here is saved or marked">
                Preview · nothing saved
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
          {/* The problems — the list (search, difficulty, sort) and Prev / Next — even for a single one. */}
          {program && cur && questions.length > 0 && (
            <>
              <button type="button" aria-haspopup="dialog" aria-expanded={problemsOpen} title="All problems" onClick={() => setProblemsOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-8 border border-card px-3 text-13 font-semibold text-ink hover:bg-shell">
                <Icon name="density" size={14} /> <span className="max-[800px]:hidden">Problems</span>
                <span className="num font-semibold text-ink-4">
                  {step + 1}/{questions.length}
                </span>
              </button>
              <span className="flex shrink-0 items-center">
                <button type="button" aria-label="Previous problem" title="Previous problem" disabled={step === 0 || controlled} onClick={() => go(step - 1)} className="flex h-9 items-center gap-1 rounded-l-8 border border-card pl-2.5 pr-3 text-13 font-medium text-ink-2 hover:bg-shell disabled:opacity-40">
                  <Icon name="chevLeft" size={14} /> <span className="max-[800px]:hidden">Prev</span>
                </button>
                <button type="button" aria-label="Next problem" title="Next problem" disabled={step >= questions.length - 1} onClick={() => void next()} className="-ml-px flex h-9 items-center gap-1 rounded-r-8 border border-card pl-3 pr-2.5 text-13 font-medium text-ink-2 hover:bg-shell disabled:opacity-40">
                  <span className="max-[800px]:hidden">Next</span> <Icon name="chevRight" size={14} />
                </button>
              </span>
              <span aria-hidden="true" className="mx-1 h-6 w-px bg-line max-[600px]:hidden" />
            </>
          )}
          {/* A question window shows its counts; a program's bar keeps to Layout and Exit (no counts, no flag). */}
          {!program && (
            <div className="num flex items-center gap-3 text-12 text-ink-3 max-[700px]:hidden">
              <span>
                Total <b className="font-semibold text-ink">{questions.length}</b>
              </span>
              <span>
                Done <b className="font-semibold text-ink">{done}</b>
              </span>
              <span>
                Left <b className="font-semibold text-ink">{unanswered.length}</b>
              </span>
              <span>
                Flagged <b className="font-semibold text-warn-text">{flagged.size}</b>
              </span>
            </div>
          )}
          {/* Saving: a question window says it as it goes (a preview saves nothing); a program's bar only when it can't
              save (offline), so nothing's lost unseen. */}
          {(auto.state === 'offline' || (!program && !preview)) && (
            <span className={cx('inline-flex items-center gap-1 text-12 max-[600px]:hidden', auto.state === 'offline' ? 'text-danger' : 'text-ink-4')} role="status">
              {auto.state === 'saved' ? <Icon name="check" size={12} /> : auto.state === 'offline' ? <Icon name="warn" size={12} /> : <Spinner size={11} />}
              {SAVE_WORDS[auto.state]}
            </span>
          )}
          {/* The time: in a program's bar; a question window has it in its Questions panel — here only when that's hidden. */}
          {left !== null && timed && (
            <span className={cx('num h-9 items-center gap-1.5 rounded-8 px-3 text-14 font-semibold tabular-nums', program ? 'inline-flex' : 'hidden max-[900px]:inline-flex', timeTone(left).wash, timeTone(left).text)}>
              <Icon name="clock" size={14} /> {clockText(left)}
            </span>
          )}
          {/* Details: what the exercise is set to — time, marks, tries, dates, marking, rules. */}
          <button type="button" aria-haspopup="dialog" aria-expanded={detailsOpen} title="Details of this exercise" onClick={() => setDetailsOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-8 border border-card px-3 text-13 font-medium text-ink-2 hover:bg-shell">
            <Icon name="info" size={14} /> <span className="max-[1000px]:hidden">Details</span>
          </button>
          {/* Overview (a question window): answered so far, and the marks. */}
          {!program && (
            <button type="button" aria-haspopup="dialog" aria-expanded={overviewOpen} title={a.graded ? 'Score overview' : 'Question overview'} onClick={() => setOverviewOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-8 border border-card px-3 text-13 font-medium text-ink-2 hover:bg-shell">
              <Icon name="chart" size={14} /> <span className="max-[1000px]:hidden">Overview</span>
            </button>
          )}
          {program && cur && (
            <>
              {/* Layout, beside Exit: how the description, code and console sit, and Show description. */}
              <Popover
                role="menu"
                label="Layout"
                align="right"
                width={248}
                trigger={({ open, toggle, ref }) => (
                  <button ref={ref} type="button" aria-haspopup="menu" aria-expanded={open} title="Layout" onClick={toggle} className={cx('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-8 border px-3 text-13 font-medium', open ? 'border-ink bg-shell text-ink' : 'border-card text-ink-2 hover:bg-shell')}>
                    <Icon name="columns" size={14} /> <span className="max-[1000px]:hidden">Layout</span> <Icon name="chevDown" size={12} className="text-ink-4" />
                  </button>
                )}
              >
                {(closeMenu) => (
                  <div className="flex flex-col gap-0.5 p-1">
                    <span className="px-2 pb-1 pt-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Layout</span>
                    {LAYOUTS.map((l) => {
                      const on = layout === l;
                      return (
                        <button
                          key={l}
                          type="button"
                          role="menuitemradio"
                          aria-checked={on}
                          onClick={() => {
                            setLayout(l);
                            setProblemOpen(true);
                            closeMenu();
                          }}
                          className={cx('flex items-center gap-2.5 rounded-7 px-2 py-1.5 text-left text-13', on ? 'bg-accent-row font-medium text-ink' : 'text-ink-2 hover:bg-shell')}
                        >
                          <LayoutGlyph l={l} on={on} />
                          <span className="flex-1">{LAYOUT_WORD[l]}</span>
                          {on && <Icon name="check" size={14} className="text-accent" />}
                        </button>
                      );
                    })}
                    <span className="my-1 h-px bg-line" aria-hidden />
                    <button type="button" role="menuitemcheckbox" aria-checked={problemOpen} onClick={() => setProblemOpen((v) => !v)} className="flex items-center gap-2.5 rounded-7 px-2 py-1.5 text-left text-13 text-ink-2 hover:bg-shell">
                      <Icon name="sidebar" size={14} className="mx-[14px] text-ink-3" />
                      <span className="flex-1">Show description</span>
                      <span aria-hidden className={cx('relative h-4 w-7 shrink-0 rounded-full transition-colors', problemOpen ? 'bg-accent' : 'bg-[#D3D7DD]')}>
                        <span className={cx('absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-[left]', problemOpen ? 'left-[14px]' : 'left-0.5')} />
                      </span>
                    </button>
                  </div>
                )}
              </Popover>
            </>
          )}
          {/* Exit: asks first (closing) — with security on it hands in what's answered, otherwise it's saved to carry on. */}
          <button type="button" aria-label="Exit" title="Exit" onClick={close} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-8 border border-danger/25 bg-danger-wash px-3 text-13 font-medium text-danger transition-colors hover:bg-danger hover:text-white">
            <Icon name="x" size={14} /> <span className="max-[1000px]:hidden">Exit</span>
          </button>
        </div>
      </header>
      {/* How far through: answered of all. */}
      <div className="h-[3px] shrink-0 bg-shell">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${questions.length ? (done / questions.length) * 100 : 0}%` }} />
      </div>
      {/* Narrow screens: the numbers in a strip (the Questions panel needs the room). */}
      {questions.length > 1 && !program && (
        <nav aria-label="Questions" className="hidden shrink-0 gap-1.5 overflow-x-auto border-b border-line bg-white px-3 py-2.5 max-[900px]:flex">
          {questions.map((qq, i) => cell(qq, i, true))}
        </nav>
      )}
      {program && cur ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Layout → Show description hides and shows the description. */}
          <div className="min-h-0 flex-1">{answerInput(cur)}</div>
          <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-white px-4 py-2 max-[600px]:px-2.5">
            {questions.length > 1 && (
              <span className="num whitespace-nowrap text-13 font-semibold text-ink">
                Problem {step + 1} of {questions.length}
              </span>
            )}
            <span className="ml-auto flex items-center gap-3 max-[600px]:w-full">
              <button
                type="button"
                disabled={savingQ || blank(cur) || isSubmitted(cur)}
                title={blank(cur) ? 'Write your code before submitting' : isSubmitted(cur) ? 'Already submitted — change your code to submit again' : 'Submit your answer to this question'}
                onClick={() => void submitQuestion()}
                className={cx('inline-flex h-9 min-w-[160px] items-center justify-center gap-1.5 rounded-7 px-4 text-13 font-semibold text-white max-[600px]:min-w-0 max-[600px]:flex-1', isSubmitted(cur) ? 'bg-[#12A765]' : 'bg-[#009F9A] hover:bg-[#008A86]', 'disabled:cursor-not-allowed', !isSubmitted(cur) && 'disabled:bg-[#94A3B8]')}
              >
                {savingQ ? <Spinner size={13} /> : isSubmitted(cur) ? <Icon name="check" size={14} /> : null}
                {isSubmitted(cur) && !savingQ ? 'Submitted' : 'Submit question'}
              </button>
              {/* Submit exercise only on the last problem, as LMS 10-5-2026's editor: it opens the review (FinishDialog). */}
              {last && (
                <>
                  <span className="h-6 w-px bg-line max-[600px]:hidden" aria-hidden />
                  <button
                    type="button"
                    disabled={submit.isPending}
                    title={`Review every answer and hand in the ${wordOf(a)}`}
                    onClick={() => setReview(true)}
                    className="inline-flex h-9 min-w-[160px] items-center justify-center gap-1.5 rounded-7 bg-ink px-4 text-13 font-semibold text-white hover:bg-ink-hover disabled:opacity-60 max-[600px]:min-w-0 max-[600px]:flex-1"
                  >
                    {submit.isPending && <Spinner size={13} />}
                    Submit {finishWord}
                  </button>
                </>
              )}
            </span>
          </footer>
          {problemsOpen && (
            <ProblemsDrawer
              title={a.title}
              rows={problemRows}
              current={step}
              onClose={() => setProblemsOpen(false)}
              onPick={(i) => {
                setProblemsOpen(false);
                go(i);
              }}
            />
          )}
        </div>
      ) : (
        <>
          {/* The workspace, as a program's: grey, with the question and the questions each a white card. */}
          <div className="flex min-h-0 flex-1 gap-1.5 bg-[#F0F1F3] p-1.5">
            <Panel
              title={
                cur ? (
                  <span className="num">
                    Question {step + 1} <span className="font-normal text-ink-4">of {questions.length}</span>
                  </span>
                ) : questions.length ? (
                  'Anything else'
                ) : a.answerText ? (
                  'Your answer'
                ) : (
                  'Your file'
                )
              }
              icon={cur ? 'quiz' : 'edit'}
              right={flagButton}
              className="flex-1"
            >
              <div id="answer-pane" className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-[640px]:px-3.5">
                <div key={step} className="flex animate-up flex-col gap-4">
                  {cur ? (
                    <>
                      {chips(cur)}
                      <RichTextView html={cur.prompt} className="text-16 font-semibold leading-relaxed text-ink" />
                      <QuestionPicture image={cur.image} />
                      <div className="flex flex-col gap-2.5">
                        <p className="flex items-center gap-1.5 text-12 text-ink-4">
                          <Icon name="help" size={12} />
                          {MCQ_HINT[cur.type]}
                        </p>
                        {answerInput(cur)}
                      </div>
                    </>
                  ) : (
                    // The last step: an assignment's written answer and / or file.
                    <>
                      {a.answerText && (
                        <textarea
                          aria-label="Your answer"
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          rows={8}
                          placeholder={questions.length ? 'Optional — anything else to add' : 'Write your answer here…'}
                          className={cx(MCQ_FIELD, 'block max-w-[720px] resize-y')}
                        />
                      )}
                      {a.answerFile && (
                        <div className="flex max-w-[720px] items-center gap-3 rounded-10 border border-dashed border-control p-3">
                          <Button icon="upload" onClick={() => fileRef.current?.click()}>
                            {file ? 'Change file' : 'Attach a file'}
                          </Button>
                          <span className="min-w-0 flex-1 truncate text-13 text-ink-3">{file ? `${file.name} · ${fileSize(file.size)}` : start?.fileName ? `Handed in: ${start.fileName} (attach another to replace it)` : 'Up to 10 MB — sent when you hand in'}</span>
                          <input
                            ref={fileRef}
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null;
                              if (f && f.size > 10 * 1024 * 1024) return toast({ message: 'Keep the file under 10 MB', tone: 'error' });
                              setFile(f);
                            }}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </Panel>
            <Panel title="Questions" icon="density" className="w-[270px] shrink-0 max-[900px]:hidden">
              <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
                {timed && left !== null && (
                  <div className={cx('flex flex-col gap-2 rounded-8 p-3', timeTone(left).wash)}>
                    <span className="text-11 font-semibold uppercase tracking-[.05em] text-ink-3">Time left</span>
                    <span className={cx('num text-[24px] font-semibold leading-none', timeTone(left).text)}>{clockText(left)}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-white">
                      <span className={cx('block h-full rounded-full transition-[width]', timeTone(left).bar)} style={{ width: `${total ? Math.min(100, (left / total) * 100) : 0}%` }} />
                    </span>
                    {!end.auto && left === 0 && <span className="text-12 text-danger">Time is up — hand it in now.</span>}
                  </div>
                )}
                {questions.length > 0 && (
                  <>
                    {questions.some((qq) => qq.difficulty) && (
                      <Select aria-label="Difficulty" value={level} onChange={(e) => setLevel(e.target.value as Difficulty | '')}>
                        <option value="">All difficulties</option>
                        {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[])
                          .filter((lv) => questions.some((qq) => qq.difficulty === lv))
                          .map((lv) => (
                            <option key={lv} value={lv}>
                              {DIFFICULTY[lv]} ({questions.filter((qq) => qq.difficulty === lv).length})
                            </option>
                          ))}
                      </Select>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {FILTERS.filter((f) => f.key !== 'required' || questions.some(must)).map((f) => {
                        const on = filter === f.key;
                        return (
                          <button key={f.key} type="button" aria-pressed={on} onClick={() => setFilter(f.key)} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-medium transition-colors duration-100', on ? 'bg-ink text-white' : 'bg-shell text-ink-2 hover:bg-[#E6E4DF]')}>
                            {f.label}
                            <span className={cx('num', on ? 'text-white/70' : 'text-ink-4')}>{atLevel.filter(({ qq }) => fits(qq, f.key)).length}</span>
                          </button>
                        );
                      })}
                    </div>
                    {shown.length ? <div className="grid grid-cols-5 gap-1.5">{shown.map(({ qq, i }) => cell(qq, i))}</div> : <p className="text-12 text-ink-3">None here.</p>}
                    <div className="flex flex-col gap-1.5 border-t border-line-soft pt-3 text-12 text-ink-3">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-3 w-3 rounded-[4px] bg-accent" /> Answered
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-3 w-3 rounded-[4px] border border-card bg-white" /> Not answered
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <Icon name="flag" size={12} className="text-warn" style={{ fill: 'currentColor' }} /> Flagged
                      </span>
                      {questions.some(must) && (
                        <span className="inline-flex items-center gap-2">
                          <span className="mx-0.5 h-2 w-2 rounded-full bg-danger" /> Required, not answered
                        </span>
                      )}
                      {controlled && <span>One at a time, in order — no going back.</span>}
                    </div>
                  </>
                )}
                {extra && questions.length > 0 && (
                  <button type="button" disabled={controlled && step !== steps - 1} onClick={() => go(steps - 1)} className={cx('rounded-8 border px-3 py-2 text-left text-12 font-medium disabled:opacity-60', step === steps - 1 ? 'border-accent bg-accent-row text-accent-ink' : 'border-card text-ink-2 hover:bg-shell')}>
                    {a.answerText ? 'Your written answer' : 'Your file'}
                    {a.answerFile && a.answerText ? ' and file' : ''}
                  </button>
                )}
              </div>
            </Panel>
          </div>
          {/* Previous; the dots around the question open (green answered); Next — Submit on the last. */}
          <footer className="flex shrink-0 items-center gap-3 border-t border-line bg-white px-4 py-2 max-[600px]:px-2.5">
            {prevButton}
            <div className="flex min-w-0 flex-1 items-center justify-center gap-[5px] overflow-hidden">
              {Array.from({ length: Math.min(steps, step + 5) - Math.max(0, step - 4) }, (_, k) => {
                const i = Math.max(0, step - 4) + k;
                const here = i === step;
                const answered = i < questions.length && !blank(questions[i]!);
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={controlled}
                    aria-label={`Question ${i + 1}${answered ? ', answered' : ''}`}
                    aria-current={here || undefined}
                    onClick={() => go(i)}
                    className={cx('h-[7px] shrink-0 rounded-full transition-all duration-200 disabled:cursor-default', here ? 'w-[22px] bg-accent' : answered ? 'w-[7px] bg-accent/40' : 'w-[7px] bg-control')}
                  />
                );
              })}
            </div>
            {nextButton}
          </footer>
        </>
      )}
      {review && program && (
        <FinishDialog
          name={a.title}
          word={finishWord}
          questions={questions}
          titleOf={titleOf}
          completed={(qq) => (qq.type === 'CODE' ? isSubmitted(qq) : !blank(qq))}
          blank={blank}
          must={must}
          saved={auto.state}
          after={a.kind === 'ASSESSMENT' ? (a.attempts ? 'It uses one of your attempts — you can’t change your answers after.' : 'You can’t change this attempt after.') : 'You can change it until it’s marked.'}
          busy={submit.isPending}
          canGo={!controlled}
          onGo={(i) => {
            setReview(false);
            go(i);
          }}
          onClose={() => setReview(false)}
          onSubmit={() => submit.mutate()}
        />
      )}
      {review && !program && (
        <SubmitDialog
          word={wordOf(a)}
          required={questions.flatMap((qq, i) => (must(qq) && blank(qq) ? [i] : []))}
          unanswered={questions.flatMap((qq, i) => (!must(qq) && blank(qq) ? [i] : []))}
          flagged={questions.flatMap((qq, i) => (flagged.has(qq.id) ? [i] : []))}
          busy={submit.isPending}
          canGo={!controlled}
          onGo={(i) => {
            setReview(false);
            go(i);
          }}
          onClose={() => setReview(false)}
          onSubmit={() => submit.mutate()}
        />
      )}
      {detailsOpen && <ExerciseDetails d={d} attempt={t.attempt} onClose={() => setDetailsOpen(false)} />}
      {overviewOpen && <ScoreOverview d={d} answered={done} onClose={() => setOverviewOpen(false)} />}
      {closing && (
        <Dialog
          open
          onClose={() => setClosing(false)}
          confirmDiscard={false}
          title={secured(a.security) ? 'Close and hand in?' : 'Close this window?'}
          description={
            secured(a.security)
              ? `This ${wordOf(a)} has security rules on, so closing it hands in what you’ve answered (${done} of ${questions.length}).${a.kind === 'ASSESSMENT' && a.attempts ? ' It uses one of your attempts.' : ''}`
              : `What you’ve answered is saved — open it again from your course to carry on${end.at ? ' while there’s time left. The time keeps running' : ''}.`
          }
          footer={
            <>
              <Button onClick={() => setClosing(false)}>Keep answering</Button>
              <Button variant="primary" loading={submit.isPending || leaving} onClick={() => (secured(a.security) ? submit.mutate() : void leave())}>
                {secured(a.security) ? 'Hand in and close' : 'Close'}
              </Button>
            </>
          }
        />
      )}
      {gate}
    </div>
  );
}

type ProblemRow = { id: string; index: number; title: string; difficulty: Difficulty | null; state: 'submitted' | 'answered' | 'open'; locked: boolean };
/** A level's card colours in Details: Easy green, Medium amber, Hard red. */
const LEVEL_CARD: Record<Difficulty, string> = { EASY: 'border-[#BBE5CC] bg-[#F3FBF6] text-[#047857]', MEDIUM: 'border-[#F5D9A8] bg-[#FFF9EE] text-[#B45309]', HARD: 'border-[#F6C9C4] bg-[#FEF5F4] text-[#B42318]' };
/** The exercise's own level chip: Beginner green, Intermediate amber, Expert red. */
const LEVEL_CHIP: Record<string, string> = { BEGINNER: 'bg-[#E7F6EE] text-[#047857]', INTERMEDIATE: 'bg-[#FFF4E0] text-[#B45309]', EXPERT: 'bg-danger-wash text-danger' };
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Details (the answer window's bar): every setting of the exercise, in cards, most important first — what it is (its
 * code, kind, type, level, graded), the key facts (how long for a test — an assignment has no clock shown — questions,
 * marks, pass mark, tries, its end); its questions by level (Easy · Medium · Hard, each with its marks) or each
 * question's marks; then Schedule, Marking, Answering and Monitoring side by side; what it's about last.
 */
function ExerciseDetails({ d, attempt, onClose }: { d: ActivityDetail; attempt: number; onClose: () => void }) {
  const a = d.activity;
  const qs = d.questions;
  const test = a.kind === 'ASSESSMENT';
  const total = round2(a.total);
  const pass = a.graded && a.grading.pass != null ? `${a.grading.pass} / ${total}` : null;
  const levelWord = a.level ? a.level.charAt(0) + a.level.slice(1).toLowerCase() : null;
  const chips: Array<{ text: string; tone: string }> = [
    ...(a.code ? [{ text: a.code, tone: 'num bg-ink text-white' }] : []),
    { text: KIND[a.kind].label, tone: 'bg-[#EEF2FF] text-[#3730A3]' },
    { text: CONTENT[a.content].label, tone: 'bg-shell text-ink-2' },
    ...(a.testType ? [{ text: TEST_TYPE[a.testType], tone: 'bg-[#FFF1E2] text-[#B4610F]' }] : []),
    ...(a.level && levelWord ? [{ text: levelWord, tone: LEVEL_CHIP[a.level] ?? 'bg-shell text-ink-2' }] : []),
    { text: a.graded ? 'Graded' : 'Practice — not graded', tone: a.graded ? 'bg-[#E7F6EE] text-[#047857]' : 'bg-shell text-ink-2' },
  ];
  const facts: Array<{ icon: IconName; label: string; value: string }> = [
    ...(test ? [{ icon: 'clock' as IconName, label: 'Duration', value: a.timeLimit ? minutesText(a.timeLimit) : 'No limit' }] : []),
    { icon: 'quiz', label: 'Questions', value: String(qs.length) },
    ...(a.graded ? [{ icon: 'trophy' as IconName, label: 'Total marks', value: String(total) }] : []),
    ...(pass ? [{ icon: 'flag' as IconName, label: 'Pass mark', value: pass }] : []),
    ...(test ? [{ icon: 'history' as IconName, label: 'Attempt', value: a.attempts ? `${attempt} of ${a.attempts}` : `${attempt} · no limit` }] : []),
    { icon: 'calendar', label: 'Ends', value: a.dueAt ? fmt.dayTime(a.dueAt) : 'No end time' },
  ];
  // Its questions by level — when it's planned by level, or its questions carry one.
  const levelled = [a.plan.quiz, a.plan.program, a.plan.other].some((p) => p?.strategy === 'LEVEL') || qs.some((x) => x.difficulty);
  const levels = (['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((lv) => {
    const at = qs.filter((x) => x.difficulty === lv);
    const marks = [...new Set(at.map((x) => x.marks))];
    return { lv, count: at.length, each: marks.length === 1 ? round2(marks[0]!) : null, total: round2(at.reduce((t, x) => t + x.marks, 0)) };
  });
  const unlevelled = qs.filter((x) => !x.difficulty).length;
  const sameMarks = [...new Set(qs.map((x) => x.marks))];
  const languages = [...new Set(qs.filter((x) => x.type === 'CODE').map((x) => (x.config ? LANGUAGES[x.config.language]?.label : null)).filter(Boolean))] as string[];
  // Its programs' execution type, as the exercise form sets it (graded work): Automation — the test cases run when it's
  // handed in; Manual — the teacher marks.
  const programs = a.content === 'PROGRAM' || a.content === 'COMBINED' || qs.some((x) => x.type === 'CODE');
  const rules = rulesOf(a.security, a.timeLimit, a.security.autoSubmit);
  type Row = [string, ReactNode];
  const rows = (list: Row[]) => (
    <dl className="flex flex-col divide-y divide-line-soft px-4">
      {list.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4 py-2.5 text-13">
          <dt className="shrink-0 text-ink-3">{k}</dt>
          <dd className="num text-right font-medium text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
  const card = (icon: IconName, title: string, body: ReactNode, wide = false) => (
    <section className={cx('flex min-w-0 flex-col overflow-hidden rounded-12 border border-card bg-white', wide && 'col-span-2 max-[760px]:col-span-1')}>
      <header className="flex items-center gap-2 border-b border-line-soft bg-[#FAFAF8] px-4 py-2.5">
        <Icon name={icon} size={15} className="text-ink-3" />
        <h3 className="text-13 font-semibold text-ink">{title}</h3>
      </header>
      {body}
    </section>
  );
  const marksRows: Row[] = a.graded
    ? [
        ...(!levelled && qs.length ? ([['Marks per question', sameMarks.length === 1 ? `${round2(sameMarks[0]!)} each` : qs.map((x, i) => `Q${i + 1} ${round2(x.marks)}`).join(' · ')]] as Row[]) : []),
        ...(a.content === 'COMBINED' && (a.quizMarks != null || a.programMarks != null) ? ([['MCQ', `${a.quizMarks ?? 0} marks`], ['Programs', `${a.programMarks ?? 0} marks`]] as Row[]) : []),
        ['Total', `${total} marks`],
      ]
    : [['Marks', 'Practice — no marks']];
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={1040} title={a.title} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex flex-col gap-4">
        {/* What it is. */}
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((c) => (
            <span key={c.text} className={cx('rounded-full px-2.5 py-1 text-12 font-semibold', c.tone)}>
              {c.text}
            </span>
          ))}
        </div>

        {/* The key facts. */}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
          {facts.map((f) => (
            <div key={f.label} className="flex flex-col gap-2 rounded-12 border border-card bg-white p-3.5">
              <dt className="flex items-center gap-2 text-12 font-medium text-ink-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-8 bg-shell text-ink-2">
                  <Icon name={f.icon} size={14} />
                </span>
                {f.label}
              </dt>
              <dd className="num text-[17px] font-semibold leading-tight text-ink">{f.value}</dd>
            </div>
          ))}
        </dl>

        {/* Its questions and marks: by level, or each question's. */}
        {card(
          'layers',
          'Questions & marks',
          <div className="flex flex-col">
            {levelled && (
              <div className={cx('grid gap-3 p-4', unlevelled ? 'grid-cols-4 max-[860px]:grid-cols-2' : 'grid-cols-3 max-[640px]:grid-cols-1')}>
                {levels.map((x) => (
                  <div key={x.lv} className={cx('flex flex-col gap-1.5 rounded-10 border px-4 py-3', LEVEL_CARD[x.lv], !x.count && 'opacity-60')}>
                    <span className="text-12 font-bold uppercase tracking-[.05em]">{DIFFICULTY[x.lv]}</span>
                    <span className="num text-[22px] font-bold leading-none text-ink">
                      {x.count} <span className="text-13 font-medium text-ink-3">{x.count === 1 ? 'question' : 'questions'}</span>
                    </span>
                    {a.graded && (
                      <span className="num text-12 text-ink-2">
                        {x.count ? (
                          <>
                            {x.each != null ? `${x.each} marks each · ` : ''}
                            <b className="font-semibold text-ink">{x.total} marks</b>
                          </>
                        ) : (
                          'No questions'
                        )}
                      </span>
                    )}
                  </div>
                ))}
                {unlevelled > 0 && (
                  <div className="flex flex-col gap-1.5 rounded-10 border border-card bg-white px-4 py-3">
                    <span className="text-12 font-bold uppercase tracking-[.05em] text-ink-3">No level</span>
                    <span className="num text-[22px] font-bold leading-none text-ink">
                      {unlevelled} <span className="text-13 font-medium text-ink-3">{unlevelled === 1 ? 'question' : 'questions'}</span>
                    </span>
                  </div>
                )}
              </div>
            )}
            <div className={cx(levelled && 'border-t border-line-soft')}>{rows(marksRows)}</div>
          </div>,
        )}

        <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
          {card(
            'calendar',
            'Schedule',
            rows([
              ['Opens', a.opensAt ? fmt.dayTime(a.opensAt) : 'Now'],
              ['Ends', a.dueAt ? fmt.dayTime(a.dueAt) : 'No end time'],
              ['Late answers', !a.dueAt ? '—' : a.allowLate ? (a.cutOffAt ? `Until ${fmt.dayTime(a.cutOffAt)}` : 'Taken, marked late') : 'Not taken'],
              ...(a.graded ? ([['Results', a.showResults === 'AFTER_DUE' ? 'After it ends' : 'Once marked']] as Row[]) : []),
            ]),
          )}
          {card(
            'trophy',
            'Marking',
            rows([
              ...(a.graded && programs ? ([['Execution type', a.plan.program?.evaluation === 'TESTS' ? 'Automation' : 'Manual']] as Row[]) : []),
              ['Marked', a.graded ? evaluationOf(d) : 'Practice — no marks'],
              ...(pass ? ([['Pass mark', `${pass} (${Math.round(((a.grading.pass ?? 0) / (total || 1)) * 100)}%)`]] as Row[]) : []),
              ...(a.grading.separate && a.grading.quizPass != null ? ([['MCQ pass', String(a.grading.quizPass)]] as Row[]) : []),
              ...(a.grading.separate && a.grading.programPass != null ? ([['Programs pass', String(a.grading.programPass)]] as Row[]) : []),
              ...(a.grading.bands.length ? ([['Grades', a.grading.bands.map((g) => `${g.label} ${g.from}–${g.to}%`).join(' · ')]] as Row[]) : []),
            ]),
          )}
          {card(
            'edit',
            'Answering',
            rows([
              ['Order', a.plan.flow === 'CONTROLLED' ? 'One at a time, in order' : 'Any order'],
              ['Every question required', a.plan.allRequired ? 'Yes' : 'No'],
              ...(languages.length ? ([[languages.length > 1 ? 'Languages' : 'Language', languages.join(', ')]] as Row[]) : []),
              ...(a.content === 'OTHER' ? ([['Written answer', a.answerText ? 'Yes' : 'No'], ['File upload', a.answerFile ? 'Yes' : 'No']] as Row[]) : []),
              ...(a.skills.length ? ([['Skills', a.skills.join(', ')]] as Row[]) : []),
            ]),
          )}
          {card(
            'lock',
            'Monitoring',
            rules.length ? (
              <ul className="flex list-disc flex-col gap-1.5 py-3 pl-9 pr-4 text-13 text-ink-2">
                {rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-13 text-ink-2">No monitoring — nothing is watched while you answer.</p>
            ),
          )}
        </div>

        {(a.description || a.instructions) &&
          card(
            'book',
            'About',
            <div className="flex flex-col gap-2 p-4">
              {a.description && <RichTextView html={a.description} className="text-13 leading-relaxed text-ink" />}
              {a.instructions && <p className="whitespace-pre-wrap text-13 leading-relaxed text-ink-2">{a.instructions}</p>}
            </div>,
          )}
      </div>
    </Dialog>
  );
}

const DIFF_TEXT: Record<Difficulty, string> = { EASY: 'text-[#12A765]', MEDIUM: 'text-[#D97706]', HARD: 'text-[#DC2626]' };

const DIFF_ORDER: Record<Difficulty, number> = { EASY: 0, MEDIUM: 1, HARD: 2 };
type ProblemSort = 'order' | 'difficulty' | 'title';

/**
 * All the problems of an exercise, in a drawer from the right, as LMS 10-5-2026's multi-file editor has it
 * (ProblemNavigator): ESC, how many are submitted with a bar, the difficulty to show (a list: All, Easy, Medium, Hard,
 * each with how many), search (by name, or a problem's number), sort (Order, Difficulty, Title A–Z), then the list —
 * status, problem, difficulty — the one open marked. In a controlled flow the others are locked, and it says why.
 */
function ProblemsDrawer({ title, rows, current, onPick, onClose }: { title: string; rows: ProblemRow[]; current: number; onPick: (i: number) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [diff, setDiff] = useState<Difficulty | 'ALL'>('ALL');
  const [sort, setSort] = useState<ProblemSort>('order');
  const list = useRef<HTMLUListElement>(null);
  // Esc is the drawer's (not the page's); the problem open is brought into view.
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    requestAnimationFrame(() => list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' }));
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  const t = q.trim().toLowerCase();
  const shown = rows.filter((r) => (diff === 'ALL' || r.difficulty === diff) && (!t || r.title.toLowerCase().includes(t) || String(r.index + 1) === t));
  if (sort === 'title') shown.sort((x, y) => x.title.localeCompare(y.title));
  if (sort === 'difficulty') shown.sort((x, y) => (x.difficulty ? DIFF_ORDER[x.difficulty] : 9) - (y.difficulty ? DIFF_ORDER[y.difficulty] : 9) || x.index - y.index);
  const submitted = rows.filter((r) => r.state === 'submitted').length;
  const count = (d: Difficulty) => rows.filter((r) => r.difficulty === d).length;
  const anyLocked = rows.some((r) => r.locked);
  return (
    <div className="fixed inset-0 z-[80]" role="presentation">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(16,27,59,.35)]" />
      <aside role="dialog" aria-modal="true" aria-label="Problems" className="absolute inset-y-0 right-0 flex w-[min(780px,100vw)] flex-col bg-[#FBFAF7] shadow-[-12px_0_40px_rgba(0,0,0,.18)]">
        <div className="flex items-center gap-2.5 px-[18px] pb-2 pt-3.5">
          <button type="button" aria-label="Close problems" title="Close (Esc)" onClick={onClose} className="h-[30px] rounded-6 border border-card bg-white px-2.5 text-12 font-bold tracking-[.4px] text-ink-2 hover:bg-shell">
            ESC
          </button>
          <span className="text-13 text-ink-3">Pick a problem to open it</span>
          <CloseButton label="Close" className="ml-auto" onClick={onClose} />
        </div>
        <div className="mx-[18px] mb-[18px] mt-1 flex min-h-0 flex-1 flex-col overflow-hidden rounded-12 border border-card bg-white">
          <div className="flex flex-col gap-2.5 border-b border-line-soft px-[18px] pb-3 pt-3.5">
            <div className="flex items-center gap-3">
              <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold text-ink" title={title}>
                {title}
              </h2>
              <span className="num shrink-0 whitespace-nowrap text-13 font-semibold text-ink-2">
                {submitted} / {rows.length} submitted
              </span>
            </div>
            <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-shell">
              <span className="block h-full rounded-full bg-[#009F9A] transition-[width] duration-300" style={{ width: `${rows.length ? (submitted / rows.length) * 100 : 0}%` }} />
            </span>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              {/* Difficulty: All, Easy, Medium or Hard — each with how many. */}
              <label title="Difficulty" className={cx('flex h-8 items-center gap-1.5 rounded-8 border px-2', diff === 'ALL' ? 'border-card text-ink-2' : 'border-ink text-ink')}>
                <Icon name="filter" size={14} />
                <select value={diff} onChange={(e) => setDiff(e.target.value as Difficulty | 'ALL')} aria-label="Difficulty" className="cursor-pointer border-none bg-transparent text-12 text-ink outline-none">
                  <option value="ALL">All difficulties ({rows.length})</option>
                  {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY[d]} ({count(d)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex h-8 min-w-[170px] flex-1 items-center gap-1.5 rounded-8 border border-card px-2.5 text-ink-4 focus-within:border-accent">
                <Icon name="search" size={14} />
                <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search problems" aria-label="Search problems" className="min-w-0 flex-1 border-none bg-transparent text-13 text-ink outline-none placeholder:text-ink-4" />
              </label>
              <label title="Sort" className="flex h-8 items-center gap-1.5 rounded-8 border border-card px-2 text-ink-2">
                <Icon name="chevUpDown" size={14} />
                <select value={sort} onChange={(e) => setSort(e.target.value as ProblemSort)} aria-label="Sort problems" className="cursor-pointer border-none bg-transparent text-12 text-ink outline-none">
                  <option value="order">Order</option>
                  <option value="difficulty">Difficulty</option>
                  <option value="title">Title A–Z</option>
                </select>
              </label>
            </div>
          </div>
          <div aria-hidden className="grid grid-cols-[clamp(76px,18vw,88px)_1fr_clamp(84px,20vw,110px)] border-b border-line-soft bg-white text-12 font-bold tracking-[.4px] text-ink-2">
            <span className="py-2.5 pl-[18px]">STATUS</span>
            <span className="px-3 py-2.5">PROBLEM</span>
            <span className="py-2.5 pr-[18px] text-right">DIFFICULTY</span>
          </div>
          <ul ref={list} className="min-h-0 flex-1 overflow-y-auto">
            {shown.map((r) => {
              const here = r.index === current;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={r.locked}
                    aria-current={here || undefined}
                    title={r.locked ? 'Submit the problem open now first' : here ? 'You are here' : `Open problem ${r.index + 1}`}
                    onClick={() => onPick(r.index)}
                    className={cx('grid w-full grid-cols-[clamp(76px,18vw,88px)_1fr_clamp(84px,20vw,110px)] items-center border-b border-line-soft text-left disabled:cursor-not-allowed', here ? 'bg-[#EEF0FF]' : 'hover:bg-[#F7F6F3] disabled:hover:bg-transparent')}
                  >
                    <span className="py-3 pl-[18px]">
                      {r.state === 'submitted' ? (
                        <span title="Submitted" className="flex h-6 w-6 items-center justify-center rounded-full bg-[#12A765] text-white">
                          <Icon name="check" size={14} />
                        </span>
                      ) : (
                        <span title={r.state === 'answered' ? 'Answered, not submitted' : here ? 'Open now' : 'Not submitted'} className={cx('block h-6 w-6 rounded-full border-[1.5px]', r.state === 'answered' ? 'border-[#12A765] bg-[#E7F6EE]' : here ? 'border-[#C7CCFA]' : 'border-card', r.locked && 'opacity-60')} />
                      )}
                    </span>
                    <span className="flex min-w-0 items-center gap-2 px-3 py-3">
                      <span className={cx('line-clamp-2 text-[14.5px] leading-[1.35] [overflow-wrap:anywhere]', here ? 'font-bold' : 'font-medium', r.locked ? 'text-ink-4' : 'text-ink')}>
                        {r.index + 1}. {r.title}
                      </span>
                      {r.locked && <Icon name="lock" size={14} className="shrink-0 text-[#D99A2B]" aria-label="Locked" />}
                    </span>
                    <span className={cx('whitespace-nowrap py-3 pr-[18px] text-right text-13 font-bold', r.difficulty ? DIFF_TEXT[r.difficulty] : 'text-ink-4', r.locked && 'opacity-55')}>{r.difficulty ? DIFFICULTY[r.difficulty] : '—'}</span>
                  </button>
                </li>
              );
            })}
            {!shown.length && (
              <li className="px-[18px] py-10 text-center text-13 text-ink-3">
                {t ? `No problems match “${q.trim()}”${diff !== 'ALL' ? ` in ${DIFFICULTY[diff]}` : ''}.` : diff !== 'ALL' ? `No ${DIFFICULTY[diff].toLowerCase()} problems.` : 'No problems.'}
              </li>
            )}
          </ul>
          {anyLocked && (
            <div className="flex items-center gap-2 border-t border-line-soft px-[18px] py-2.5 text-12 text-ink-3">
              <Icon name="lock" size={13} className="text-[#D99A2B]" /> Submit a problem to unlock the next one.
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

/**
 * Submit exercise (a program's, on its last problem), as LMS 10-5-2026's multi-file editor asks before it finishes: the
 * exercise, how many of its questions are completed (a bar), then Completed and Incomplete — each question with its
 * state (Submitted; Started, not submitted; Not attempted) and Review, which goes to it — whether everything is saved,
 * and Submit. It opens on what still needs work, or on Completed when nothing does. A required question not answered
 * holds it back, as it always has here.
 */
function FinishDialog({ name, word, questions, titleOf, completed, blank, must, saved, after, busy, canGo, onGo, onClose, onSubmit }: { name: string; word: string; questions: Question[]; titleOf: (q: Question) => string; completed: (q: Question) => boolean; blank: (q: Question) => boolean; must: (q: Question) => boolean; saved: SaveState; after: string; busy: boolean; canGo: boolean; onGo: (i: number) => void; onClose: () => void; onSubmit: () => void }) {
  const at = questions.map((q, i) => ({ q, i }));
  const done = at.filter(({ q }) => completed(q));
  const todo = at.filter(({ q }) => !completed(q));
  const [tab, setTab] = useState<'completed' | 'incomplete'>(todo.length ? 'incomplete' : 'completed');
  const pct = questions.length ? Math.round((done.length / questions.length) * 100) : 0;
  const required = todo.filter(({ q }) => must(q) && blank(q));
  const rows = (tab === 'completed' ? done : todo).map(({ q, i }) =>
    completed(q)
      ? { q, i, label: 'Submitted', icon: 'circleCheck' as const, tone: 'text-[#12A765]' }
      : blank(q)
        ? { q, i, label: must(q) ? 'Not attempted · required' : 'Not attempted', icon: 'minus' as const, tone: 'text-[#B42318]' }
        : { q, i, label: 'Started, not submitted', icon: 'warn' as const, tone: 'text-[#B54708]' },
  );
  const savedLine = saved === 'saved' ? 'All responses saved' : saved === 'offline' ? 'Not saved yet — trying again' : 'Saving your responses…';
  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      confirmDiscard={false}
      width={600}
      title={busy ? 'Submitting…' : `Submit ${word}?`}
      footer={
        <>
          {required.length > 0 && <span className="mr-auto text-12 text-danger">{required.length === 1 ? 'A required question isn’t answered yet.' : `${required.length} required questions aren’t answered yet.`}</span>}
          <button type="button" disabled={busy || required.length > 0} onClick={onSubmit} className="inline-flex h-9 items-center gap-1.5 rounded-7 bg-ink px-4 text-13 font-semibold text-white hover:bg-ink-hover disabled:cursor-not-allowed disabled:bg-[#94A3B8]">
            {busy && <Spinner size={13} />}
            {busy ? 'Submitting…' : `Submit ${word}`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {/* The exercise, and how far through. */}
        <div>
          <p className="text-14 font-bold text-ink [overflow-wrap:anywhere]">{name}</p>
          <div className="num mt-1 flex justify-between text-[11.5px] text-ink-3">
            <span>
              {done.length} of {questions.length} questions completed
            </span>
            <span>{pct}% complete</span>
          </div>
          <div aria-hidden className="mt-1 h-[5px] overflow-hidden rounded-full bg-[#F1F1F3]">
            <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {/* Completed | Incomplete. */}
        <div>
          <div role="tablist" aria-label="Questions" className="flex gap-1 border-b border-line">
            {(
              [
                ['completed', 'Completed', done.length],
                ['incomplete', 'Incomplete', todo.length],
              ] as const
            ).map(([key, label, n]) => {
              const on = tab === key;
              return (
                <button key={key} type="button" role="tab" aria-selected={on} onClick={() => setTab(key)} className={cx('-mb-px inline-flex h-[38px] items-center gap-[7px] border-b-2 px-3 text-13 font-semibold', on ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                  <Icon name={key === 'completed' ? 'check' : 'warn'} size={14} className={key === 'completed' ? 'text-[#12A765]' : 'text-[#B54708]'} />
                  {label}
                  <span className={cx('num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11.5px] font-bold', on ? 'bg-accent-wash text-accent-ink' : 'bg-[#F2F4F7] text-ink-2')}>{n}</span>
                </button>
              );
            })}
          </div>
          <div role="tabpanel" className="max-h-[240px] overflow-y-auto overscroll-contain">
            {!rows.length ? (
              <p className="px-2 py-[22px] text-center text-[12.5px] text-ink-3">{tab === 'completed' ? 'No question is completed yet.' : 'Every question is completed.'}</p>
            ) : (
              rows.map((r, n) => (
                <div key={r.q.id} className={cx('flex items-center gap-2.5 px-0.5 py-[9px]', n > 0 && 'border-t border-[#F1F1F3]')}>
                  <Icon name={r.icon} size={16} className={cx('shrink-0', r.tone)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-13 font-semibold text-ink">
                      Question {r.i + 1}
                      {titleOf(r.q) ? ` · ${titleOf(r.q)}` : ''}
                    </p>
                    <p className="mt-px text-[11.5px] text-ink-3">{r.label}</p>
                  </div>
                  <button type="button" disabled={busy || !canGo} title={canGo ? `Go to question ${r.i + 1}` : 'Questions come in order — you can’t go back'} onClick={() => onGo(r.i)} className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-7 border border-control bg-white px-2.5 text-12 font-semibold text-ink hover:border-control-hover hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50">
                    Review <Icon name="chevRight" size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        {/* Whether it's all saved, and what submitting means. */}
        <div className="flex items-center gap-2.5 rounded-10 border border-line px-3 py-2.5">
          <span aria-hidden className={cx('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border', saved === 'saved' ? 'border-[#BBF7D0] bg-[#ECFDF3] text-[#12A765]' : saved === 'offline' ? 'border-[#FECDCA] bg-[#FEF3F2] text-danger' : 'border-line bg-shell text-ink-3')}>
            {saved === 'saved' || saved === 'offline' ? <Icon name={saved === 'saved' ? 'upload' : 'warn'} size={15} /> : <Spinner size={13} />}
          </span>
          <div>
            <p className="text-[12.5px] font-bold text-ink">{savedLine}</p>
            <p className="mt-px text-[11.5px] text-ink-3">{after}</p>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Submit, with questions left — as LMS 10-5-2026's MCQ player asks ("Submit Assessment?"): what's still to answer, in
 * sections that open to their numbers — Required Unanswered (which holds it back), Unanswered, Flagged — a number going
 * to its question; then Keep reviewing or Submit now.
 */
function SubmitDialog({ word, required, unanswered, flagged, busy, canGo, onGo, onClose, onSubmit }: { word: string; required: number[]; unanswered: number[]; flagged: number[]; busy: boolean; canGo: boolean; onGo: (i: number) => void; onClose: () => void; onSubmit: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const sections = [
    { key: 'required', label: 'Required, not answered', items: required, tone: 'text-danger', wash: 'bg-danger-wash' },
    { key: 'unanswered', label: 'Not answered', items: unanswered, tone: 'text-ink-2', wash: 'bg-shell' },
    { key: 'flagged', label: 'Flagged', items: flagged, tone: 'text-warn-text', wash: 'bg-warn-wash' },
  ].filter((x) => x.items.length > 0);
  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      confirmDiscard={false}
      width={440}
      title={`Submit ${word}?`}
      description={required.length ? `${required.length} required question${required.length === 1 ? '' : 's'} unanswered` : 'Review before submitting'}
      footer={
        <div className="flex w-full gap-2.5">
          <Button size="lg" onClick={onClose} disabled={busy} className="flex-1">
            Keep reviewing
          </Button>
          <Button size="lg" variant="primary" onClick={onSubmit} loading={busy} disabled={required.length > 0} className="flex-1">
            Submit now
          </Button>
        </div>
      }
    >
      <div className="flex max-h-[55vh] flex-col gap-2.5 overflow-y-auto">
        {sections.map((x) => (
          <div key={x.key}>
            <button type="button" aria-expanded={open === x.key} onClick={() => setOpen(open === x.key ? null : x.key)} className={cx('flex w-full items-center justify-between rounded-10 px-3.5 py-2.5 text-left', x.wash)}>
              <span className={cx('text-13 font-semibold', x.tone)}>
                {x.label} ({x.items.length})
              </span>
              <Icon name={open === x.key ? 'chevUp' : 'chevDown'} size={14} className={x.tone} />
            </button>
            {open === x.key && (
              <div className="flex flex-wrap gap-1.5 pb-1 pt-3">
                {x.items.map((i) => (
                  <button key={i} type="button" disabled={!canGo} title={canGo ? `Go to question ${i + 1}` : undefined} onClick={() => onGo(i)} className={cx('num h-9 w-9 rounded-8 border text-12 font-bold disabled:cursor-default', x.tone, x.wash, 'border-current/25')}>
                    {i + 1}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/** One question's answer, by its type (also Test your skill's player, SkillPlayer.tsx). */
export function AnswerInput({
  activityId,
  marking,
  project,
  statement,
  qq,
  index: i,
  value,
  onChange,
  files,
  handedIn,
  onFiles,
  onCode,
  onResult,
  onError,
  problemOpen,
  layout,
}: {
  activityId: string;
  /** A program's description panel: shown, or folded away to give the editor the room. */
  problemOpen?: boolean;
  layout?: WorkLayout;
  /** A program: marked from its tests (Run tests) or by the teacher (Run Code), as the exercise's plan says. */
  marking: Marking;
  /** A program in the multi-file editor (an assignment, a practice, a mock test — as in SmartCliff LMS); a final test's is one file. */
  project: boolean;
  /** A program's problem statement, shown beside its editor. */
  statement: ReactNode;
  qq: Question;
  index: number;
  value: string | string[] | undefined;
  onChange: (v: string | string[]) => void;
  files: File[];
  handedIn: HandedFile[];
  onFiles: (v: File[]) => void;
  onCode: (v: string) => void;
  onResult: (r: { passed: number; total: number }) => void;
  onError: (m: string) => void;
}) {
  // Every kind but a program: the options as cards two to a row, true / false side by side, typed answers in the app's
  // field — picked in the green accent.
  const label = `Answer to question ${i + 1}`;
  if (qq.type === 'DROPDOWN') return <PickOne label={label} options={qq.options} value={(value as string) ?? ''} onChange={onChange} />;
  if (qq.type === 'NUMERIC')
    return (
      <div className="flex max-w-[280px] flex-col gap-1.5">
        <input aria-label={label} type="number" step="any" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="Your answer — a number" className={MCQ_FIELD} />
        {qq.tolerance ? <span className="num text-12 text-ink-4">Within ±{qq.tolerance}</span> : null}
      </div>
    );
  if (qq.type === 'ORDERING') return <OrderInput items={qq.options} order={(value as string[]) ?? qq.options.map((o) => o.id)} onChange={onChange} />;
  if (qq.type === 'MATCHING' && qq.pairs) return <MatchInput pairs={qq.pairs} choices={qq.choices ?? []} value={(value as string[] | undefined) ?? []} onChange={onChange} />;
  if (qq.type === 'FILE' && qq.fileRule) return <FileInput rule={qq.fileRule} files={files} handedIn={handedIn} onChange={onFiles} onError={onError} />;
  if (qq.type === 'TRUE_FALSE')
    return (
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2.5 max-[480px]:grid-cols-1">
        {qq.options.map((o, k) => {
          const word = o.text.trim().toLowerCase();
          const yes = word === 'true' || word === 'yes' ? true : word === 'false' || word === 'no' ? false : k === 0;
          const on = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.id)}
              className={cx(
                'flex h-12 items-center justify-center gap-2.5 rounded-8 border text-14 font-medium transition-colors duration-100 focus-visible:shadow-focus',
                on ? 'border-accent bg-accent-row text-accent-ink ring-1 ring-accent' : 'border-[#E3E5E8] bg-white text-ink-2 hover:border-control-hover hover:bg-hover',
              )}
            >
              <span aria-hidden className={cx('flex h-6 w-6 items-center justify-center rounded-full transition-colors duration-100', on ? 'bg-accent text-white' : 'bg-shell text-ink-4')}>
                <Icon name={yes ? 'check' : 'x'} size={13} strokeWidth={2.5} />
              </span>
              {o.text}
            </button>
          );
        })}
      </div>
    );
  if (qq.type === 'SINGLE' || qq.type === 'MULTIPLE') {
    const multi = qq.type === 'MULTIPLE';
    const ticked = multi ? ((value as string[] | undefined) ?? []) : [];
    return (
      <div role={multi ? 'group' : 'radiogroup'} aria-label={label} className="grid grid-cols-2 gap-2.5 max-[640px]:grid-cols-1">
        {qq.options.map((o, k) => {
          const on = multi ? ticked.includes(o.id) : value === o.id;
          return <ChoiceCard key={o.id} name={qq.id} letter={String.fromCharCode(65 + k)} text={o.text} on={on} multi={multi} onPick={() => onChange(multi ? (on ? ticked.filter((y) => y !== o.id) : [...ticked, o.id]) : o.id)} />;
        })}
      </div>
    );
  }
  if (qq.type === 'CODE' && qq.config) {
    const Program = qq.config.language === 'web' ? WebQuestion : project ? ProjectQuestion : CodeQuestion;
    return <Program activityId={activityId} questionId={qq.id} statement={statement} index={i} config={qq.config} code={(value as string) ?? ''} onCode={onCode} onResult={onResult} marking={marking} problemOpen={problemOpen} layout={layout} />;
  }
  if (qq.type === 'SHORT') return <input aria-label={label} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="Your answer" className={cx(MCQ_FIELD, 'max-w-[520px]')} />;
  return <textarea aria-label={label} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} rows={6} placeholder="Your answer" className={cx(MCQ_FIELD, 'block max-w-[720px] resize-y')} />;
}

/** An answer option: a card with its letter, the radio (one answer) or tick box (several) — green when picked. */
function ChoiceCard({ name, letter, text, on, multi, onPick }: { name: string; letter: string; text: string; on: boolean; multi: boolean; onPick: () => void }) {
  return (
    <label
      className={cx(
        'flex cursor-pointer select-none items-start gap-3 rounded-8 border px-3.5 py-3 transition-colors duration-100 has-[:focus-visible]:shadow-focus',
        on ? 'border-accent bg-accent-row ring-1 ring-accent' : 'border-[#E3E5E8] bg-white hover:border-control-hover hover:bg-hover',
      )}
    >
      <input type={multi ? 'checkbox' : 'radio'} name={name} className="sr-only" checked={on} onChange={onPick} />
      <span aria-hidden className={cx('mt-[2px] flex h-[18px] w-[18px] shrink-0 items-center justify-center border-2 transition-colors duration-100', multi ? 'rounded-[5px]' : 'rounded-full', on ? 'border-accent bg-accent' : 'border-check bg-white')}>
        {on && (multi ? <Icon name="check" size={11} strokeWidth={3} className="text-white" /> : <span className="h-1.5 w-1.5 rounded-full bg-white" />)}
      </span>
      <span className="flex min-w-0 flex-1 items-start gap-2.5">
        <span aria-hidden className={cx('num flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-6 text-11 font-semibold transition-colors duration-100', on ? 'bg-accent text-white' : 'bg-shell text-ink-3')}>
          {letter}
        </span>
        <span className={cx('min-w-0 break-words text-14 leading-[22px]', on ? 'font-medium text-ink' : 'text-ink-2')}>{text}</span>
      </span>
    </label>
  );
}

/** A dropdown answer: the pick (or "Select an answer…") in a box; the options lettered, the picked one ticked. */
function PickOne({ label, options, value, onChange }: { label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  const sel = options.find((o) => o.id === value);
  return (
    <div className="max-w-[480px]">
      <Popover
        role="listbox"
        label={label}
        trigger={({ open, toggle, ref }) => (
          <button
            ref={ref}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={`${label}: ${sel ? sel.text : 'not answered'}`}
            onClick={toggle}
            className={cx(
              'flex h-11 w-full items-center justify-between gap-2 rounded-8 border bg-white px-3 text-left text-14 outline-none transition-[border-color,box-shadow] duration-100',
              open ? 'border-accent shadow-focus-soft' : 'border-control hover:border-control-hover focus-visible:border-accent focus-visible:shadow-focus-soft',
              sel ? 'text-ink' : 'text-ink-4',
            )}
          >
            <span className="min-w-0 truncate">{sel ? sel.text : 'Select an answer…'}</span>
            <Icon name="chevDown" size={15} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
          </button>
        )}
      >
        {(close) => (
          <div className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto p-1">
            {options.map((o, k) => {
              const on = o.id === value;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    onChange(o.id);
                    close();
                  }}
                  className={cx('flex w-full items-center gap-2.5 rounded-6 px-2.5 py-2 text-left text-13 text-ink outline-none focus-visible:bg-hover', on ? 'bg-accent-row font-medium' : 'hover:bg-hover')}
                >
                  <span aria-hidden className={cx('num flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold', on ? 'bg-accent text-white' : 'bg-shell text-ink-3')}>
                    {String.fromCharCode(65 + k)}
                  </span>
                  <span className="min-w-0 flex-1">{o.text}</span>
                  {on && <Icon name="check" size={14} className="shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>
        )}
      </Popover>
    </div>
  );
}

/**
 * A matching question: the items, and what they match. Drag an item onto its match — or pick an item, then its match (a
 * match picked with no item picked goes to the first item left unmatched). A match goes with one item.
 */
function MatchInput({ pairs, choices, value, onChange }: { pairs: Array<{ id: string; left: string }>; choices: Option[]; value: string[]; onChange: (v: string[]) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const given = pairs.map((_, k) => value[k] ?? '');
  const match = (k: number, id: string) => {
    const next = given.map((c) => (c === id ? '' : c));
    next[k] = id;
    onChange(next);
    setPicked(null);
  };
  const head = 'pb-1.5 text-11 font-semibold uppercase tracking-[.05em] text-ink-4';
  const box = 'mb-1.5 flex w-full items-center gap-2 rounded-8 border px-3 py-2.5 text-left text-13 text-ink transition-colors duration-100';
  return (
    <div className="grid max-w-[720px] grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <div>
        <p className={head}>Items</p>
        {pairs.map((p, k) => {
          const done = !!given[k];
          const on = picked === k;
          return (
            <button
              key={p.id}
              type="button"
              draggable
              aria-pressed={on}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', p.left);
                e.dataTransfer.effectAllowed = 'move';
                setDragged(k);
              }}
              onDragEnd={() => setDragged(null)}
              onClick={() => setPicked(on ? null : k)}
              className={cx(box, 'cursor-grab', on ? 'border-ink bg-white ring-1 ring-ink' : done ? 'border-accent/50 bg-accent-row' : 'border-[#E3E5E8] bg-white hover:border-control-hover', dragged === k && 'opacity-50')}
            >
              <Icon name="grip" size={13} className="shrink-0 text-ink-5" />
              <span className="min-w-0 flex-1">{p.left}</span>
              {done && <Icon name="check" size={13} strokeWidth={2.5} className="shrink-0 text-accent" />}
            </button>
          );
        })}
      </div>
      <div>
        <p className={head}>Match to</p>
        {choices.map((c) => {
          const k = given.indexOf(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null) match(dragged, c.id);
                setDragged(null);
              }}
              onClick={() => {
                const to = picked ?? given.findIndex((x) => !x);
                if (to >= 0) match(to, c.id);
              }}
              className={cx(box, 'justify-between', k >= 0 ? 'border-accent/50 bg-accent-row' : 'border-[#E3E5E8] bg-subtle hover:border-control-hover')}
            >
              <span className="min-w-0">{c.text}</span>
              {k >= 0 && <span className="shrink-0 text-12 font-medium text-accent-ink">← {pairs[k]!.left}</span>}
            </button>
          );
        })}
      </div>
      {given.some(Boolean) && (
        <button
          type="button"
          onClick={() => {
            onChange(pairs.map(() => ''));
            setPicked(null);
          }}
          className="col-span-full inline-flex items-center gap-1 justify-self-start text-12 text-ink-3 hover:text-ink"
        >
          <Icon name="rotate" size={12} /> Clear all matches
        </button>
      )}
    </div>
  );
}

/** An ordering question: drag the items into order (or move one with its arrows); each shows its place. */
function OrderInput({ items, order, onChange }: { items: Option[]; order: string[]; onChange: (v: string[]) => void }) {
  // The order while an item is being dragged (put in place as it goes over the others), handed on when it's let go.
  const [live, setLive] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = live ?? order;
  const text = (id: string) => items.find((o) => o.id === id)?.text ?? '';
  const moved = (list: string[], from: number, to: number) => {
    const next = [...list];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x!);
    return next;
  };
  return (
    <ol className="flex max-w-[560px] flex-col gap-1.5">
      {shown.map((id, i) => (
        <li
          key={id}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('text/plain', text(id));
            e.dataTransfer.effectAllowed = 'move';
            setDrag(i);
            setLive(order);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (drag === null || drag === i || !live) return;
            setLive(moved(live, drag, i));
            setDrag(i);
          }}
          onDrop={(e) => e.preventDefault()}
          onDragEnd={() => {
            if (live) onChange(live);
            setLive(null);
            setDrag(null);
          }}
          className={cx('flex cursor-grab items-center gap-2.5 rounded-8 border border-[#E3E5E8] bg-white py-1.5 pl-2 pr-1.5 text-13 text-ink transition-opacity', drag === i && 'opacity-50')}
        >
          <Icon name="grip" size={14} className="shrink-0 text-ink-5" />
          <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-6 bg-shell text-11 font-semibold text-ink-3">{i + 1}</span>
          <span className="min-w-0 flex-1">{text(id)}</span>
          <Button size="icon" variant="ghost" aria-label={`Move “${text(id)}” up`} disabled={i === 0} onClick={() => onChange(moved(order, i, i - 1))}>
            <Icon name="chevUp" size={13} />
          </Button>
          <Button size="icon" variant="ghost" aria-label={`Move “${text(id)}” down`} disabled={i === shown.length - 1} onClick={() => onChange(moved(order, i, i + 1))}>
            <Icon name="chevDown" size={13} />
          </Button>
        </li>
      ))}
    </ol>
  );
}

/** The question window's Overview: how many are answered, and what the marks are (by level, when it has levels). */
function ScoreOverview({ d, answered, onClose }: { d: ActivityDetail; answered: number; onClose: () => void }) {
  const a = d.activity;
  const qs = d.questions;
  const left = Math.max(0, qs.length - answered);
  const marks = round2(a.total);
  const each = [...new Set(qs.map((x) => x.marks))];
  const levels = (['EASY', 'MEDIUM', 'HARD'] as Difficulty[])
    .map((lv) => {
      const at = qs.filter((x) => x.difficulty === lv);
      const m = [...new Set(at.map((x) => x.marks))];
      return { lv, count: at.length, each: m.length === 1 ? round2(m[0]!) : null, total: round2(at.reduce((t, x) => t + x.marks, 0)) };
    })
    .filter((x) => x.count > 0);
  const byLevel = levels.length > 1;
  const head = (t: string, first = false) => <p className={cx('pb-1 text-11 font-semibold uppercase tracking-[.05em] text-ink-4', !first && 'pt-4')}>{t}</p>;
  const row = (k: string, v: ReactNode) => (
    <div className="flex items-center justify-between gap-4 border-b border-line-soft py-2.5 text-13">
      <span className="shrink-0 text-ink-3">{k}</span>
      <span className="num min-w-0 truncate text-right font-medium text-ink">{v}</span>
    </div>
  );
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={400} title={a.graded ? 'Score overview' : 'Question overview'} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex flex-col">
        {head('Questions', true)}
        {row('Total', qs.length)}
        {row('Answered', answered)}
        {row('Not answered', left)}
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-shell">
          <div className={cx('h-full rounded-full transition-[width]', left === 0 ? 'bg-ok' : 'bg-accent')} style={{ width: `${qs.length ? Math.min(100, (answered / qs.length) * 100) : 0}%` }} />
        </div>
        {a.graded && marks > 0 && (
          <>
            {head('Marks')}
            {row('Total marks', marks)}
            {!byLevel && row('Marks per question', each.length === 1 ? round2(each[0]!) : qs.map((x) => round2(x.marks)).join(' / '))}
            {byLevel && (
              <div className="flex flex-col gap-1.5 pt-2.5">
                {levels.map((x) => (
                  <div key={x.lv} className={cx('flex items-center justify-between gap-3 rounded-8 border px-3 py-2 text-12', LEVEL_CARD[x.lv])}>
                    <span className="flex items-center gap-2">
                      <b className="font-semibold">{DIFFICULTY[x.lv]}</b>
                      <span className="num opacity-75">
                        {x.count} {x.count === 1 ? 'question' : 'questions'}
                      </span>
                    </span>
                    <span className="num flex items-center gap-1.5">
                      {x.each !== null && <span className="opacity-75">{x.each} each ·</span>}
                      <b className="font-semibold">{x.total} marks</b>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** A file-upload question: pick files of the kinds, number and size it takes (sent with the hand-in). */
function FileInput({ rule, files, handedIn, onChange, onError }: { rule: FileRule; files: File[]; handedIn: HandedFile[]; onChange: (v: File[]) => void; onError: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const limit = rule.multiple ? rule.maxFiles : 1;
  const accept = rule.types.map((t) => FILE_KIND[t].accept).join(',');
  const add = (picked: File[]) => {
    const big = picked.find((f) => f.size > rule.maxMB * 1024 * 1024);
    if (big) return onError(`“${big.name}” is over ${rule.maxMB} MB`);
    const next = rule.multiple ? [...files, ...picked] : picked.slice(0, 1);
    if (next.length > limit) return onError(`Up to ${limit} files`);
    onChange(next);
  };
  return (
    <div className="flex max-w-[720px] flex-col gap-2 rounded-10 border border-dashed border-control p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button icon="upload" onClick={() => ref.current?.click()} disabled={files.length >= limit}>
          {files.length ? (rule.multiple ? 'Add a file' : 'Change file') : rule.multiple ? 'Choose files' : 'Choose a file'}
        </Button>
        <span className="text-12 text-ink-3">
          {rule.types.map((t) => FILE_KIND[t].label).join(', ')} · up to {rule.maxMB} MB{rule.multiple ? ` · up to ${limit} files` : ''} · sent when you hand in
        </span>
        <input ref={ref} type="file" className="hidden" accept={accept} multiple={rule.multiple} onChange={(e) => (add(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
      </div>
      {files.map((f, i) => (
        <div key={i} className="flex items-center gap-2 text-13">
          <Icon name="file" size={14} className="text-ink-3" />
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-12 text-ink-4">{fileSize(f.size)}</span>
          <Button size="icon" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
            <Icon name="x" size={12} />
          </Button>
        </div>
      ))}
      {!files.length && handedIn.length > 0 && <span className="text-12 text-ink-3">Handed in: {handedIn.map((f) => f.name).join(', ')} — choose new files to replace them</span>}
    </div>
  );
}
