'use client';

/**
 * Test your skill, taken — LMS 10-5-2026's player (testYourSkillMcqquestion.tsx) in Kalvi's look, over the page: one
 * question at a time with its chips, Flag and the question palette (Answered / Not answered / Flagged); Previous, Next
 * and, on the last, Submit ("Submit test?" when some are blank). The server marks it (skills.ts check) and sends back
 * the score — passed at 70% — with every question's right answer and explanation: the results, a Question review, Retry
 * (as often as they like) and Done. Closing before the end asks first; the answers go. Staff: a preview, nothing kept.
 */
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CloseButton, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, type Question } from '@/lib/lms';
import { AnswerInput, DIFF_TONE, MCQ_HINT } from './Answering';
import { QuestionPicture } from './Answers';
import { Panel } from './Code';
import { RichTextView } from './RichText';
import { plainText, SKILL_WORD, type SkillQuestion } from './SkillTest';

type Answers = Record<string, string | string[]>;
type Reviewed = Question & { given: string | string[] | null; ok: boolean };
type Checked = { score: number; total: number; correct: number; wrong: number; pct: number; passed: boolean; pass: number; saved: boolean; review: Reviewed[] };
type Filter = 'all' | 'done' | 'left' | 'flagged';

/** An ordering starts in the order it came (its answer until moved), as an exercise's does. */
const startAnswers = (qs: SkillQuestion[]): Answers => Object.fromEntries(qs.filter((q) => q.type === 'ORDERING').map((q) => [q.id, q.options.map((o) => o.id)]));

/** Not answered yet — as an exercise's answering sheet judges it. */
const blankOf = (q: Question, v: string | string[] | undefined) => v === undefined || v === '' || (Array.isArray(v) && (!v.length || (q.type === 'MATCHING' && !v.some(Boolean))));

/** An answer in words, for the review: the choices' words, the order, each pair. */
function words(q: Reviewed, v: string | string[] | null | undefined, right = false): string {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '—';
  const text = (id: string) => q.options.find((o) => o.id === id)?.text ?? '—';
  switch (q.type) {
    case 'SINGLE':
    case 'DROPDOWN':
    case 'TRUE_FALSE':
      return text(String(v));
    case 'MULTIPLE':
      return (Array.isArray(v) ? v : [v]).map(text).join(', ');
    case 'ORDERING':
      return (Array.isArray(v) ? v : [v]).map(text).join(' → ');
    case 'SHORT':
      return right ? (Array.isArray(v) ? v : [v]).join(' or ') : String(v);
    case 'NUMERIC':
      return right && q.tolerance ? `${v} (± ${q.tolerance})` : String(v);
    case 'MATCHING': {
      const pairs = q.pairs ?? [];
      if (right) return pairs.map((p) => `${p.left} → ${p.right}`).join(';  ');
      const got = Array.isArray(v) ? v : [];
      return pairs.map((p, k) => `${p.left} → ${q.choices?.find((c) => c.id === got[k])?.text ?? '—'}`).join(';  ');
    }
    default:
      return Array.isArray(v) ? v.join(', ') : String(v);
  }
}

export function SkillPlayer({ courseId, nodeId, title, questions, preview, onClose }: { courseId: string; nodeId: string; title: string; questions: SkillQuestion[]; preview: boolean; onClose: () => void }) {
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const [answers, setAnswers] = useState<Answers>(() => startAnswers(questions));
  const [step, setStep] = useState(0);
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const [asking, setAsking] = useState<null | 'submit' | 'exit'>(null);
  const [result, setResult] = useState<Checked | null>(null);
  const n = questions.length;
  const cur = questions[Math.min(step, n - 1)]!;
  const blank = (q: Question) => blankOf(q, answers[q.id]);
  const left = questions.filter(blank).length;
  const done = n - left;
  // Moved past the start: an ordering counts as answered only once it's been looked at, like every other answer here.
  const touched = Object.keys(answers).some((id) => !questions.find((q) => q.id === id && q.type === 'ORDERING'));

  const check = useMutation({
    mutationFn: () => api.post<Checked>(`/lms/courses/${courseId}/skills/${nodeId}/check`, { answers }),
    onSuccess: (r) => {
      setAsking(null);
      setResult(r);
      box.current?.querySelector('#skill-results')?.scrollTo({ top: 0 });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const go = (i: number) => {
    setStep(Math.max(0, Math.min(n - 1, i)));
    document.getElementById('skill-pane')?.scrollTo({ top: 0 });
  };
  const submit = () => (left ? setAsking('submit') : check.mutate());
  const leave = () => (result || !touched ? onClose() : setAsking('exit'));
  const retry = () => {
    setAnswers(startAnswers(questions));
    setFlags(new Set());
    setFilter('all');
    setStep(0);
    setResult(null);
  };

  // Over the page: its scroll held, Escape asks before leaving.
  useEffect(() => {
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    return () => void (document.body.style.overflow = was);
  }, []);
  const latest = useRef({ leave, asking });
  latest.current = { leave, asking };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"][aria-modal="true"]:not(#skill-player)')) return;
      if (latest.current.asking) setAsking(null);
      else latest.current.leave();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const fits = (q: Question, f: Filter) => (f === 'done' ? !blank(q) : f === 'left' ? blank(q) : f === 'flagged' ? flags.has(q.id) : true);
  const cell = (q: Question, i: number, small = false) => {
    const ans = !blank(q);
    const fl = flags.has(q.id);
    return (
      <button
        key={q.id}
        type="button"
        aria-current={i === step || undefined}
        title={`Question ${i + 1}${fl ? ' — flagged' : ''}${ans ? ' — answered' : ' — not answered'}`}
        onClick={() => go(i)}
        className={cx('num relative inline-flex shrink-0 items-center justify-center rounded-7 border text-12 font-semibold transition-colors duration-100', small ? 'h-8 min-w-[36px] px-2' : 'h-9', ans ? 'border-accent bg-accent text-white' : 'border-card bg-white text-ink-2 hover:bg-shell', i === step && (small ? 'ring-2 ring-ink' : 'ring-2 ring-ink ring-offset-1'))}
      >
        {i + 1}
        {fl && <Icon name="flag" size={10} className="absolute -right-[5px] -top-[5px] text-warn" style={{ fill: 'currentColor' }} />}
      </button>
    );
  };
  const flagged = flags.has(cur.id);
  const flagButton = !result && (
    <button
      type="button"
      aria-pressed={flagged}
      title={flagged ? 'Take the flag off' : 'Flag it to look at again'}
      onClick={() =>
        setFlags((s) => {
          const next = new Set(s);
          if (!next.delete(cur.id)) next.add(cur.id);
          return next;
        })
      }
      className={cx('inline-flex h-7 items-center gap-1 rounded-7 border px-2 text-12 font-medium transition-colors duration-100', flagged ? 'border-[#E8C98F] bg-warn-wash text-warn-text' : 'border-card bg-white text-ink-3 hover:bg-shell hover:text-ink-2')}
    >
      <Icon name="flag" size={13} style={{ fill: flagged ? 'currentColor' : 'none' }} /> {flagged ? 'Flagged' : 'Flag'}
    </button>
  );

  const body = (
    <div ref={box} id="skill-player" role="dialog" aria-modal="true" aria-label={`Test your skill — ${title}`} tabIndex={-1} className="fixed inset-0 z-[55] flex flex-col bg-[#F4F5F7] outline-none">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-white px-4 max-[600px]:px-2.5">
        <div className="flex min-w-0 shrink items-baseline gap-2">
          <h1 className="truncate text-14 font-semibold text-ink">Test your skill</h1>
          <span className="truncate text-12 text-ink-4 max-[700px]:hidden">{title}</span>
          {preview && (
            <span className="shrink-0 rounded-full bg-warn-wash px-2 py-0.5 text-11 font-semibold text-warn-text" title="You are taking it as a student would — nothing is saved">
              Preview · nothing saved
            </span>
          )}
        </div>
        <div className="flex flex-1 items-center justify-end gap-2">
          {!result && (
            <div className="num flex items-center gap-3 text-12 text-ink-3 max-[700px]:hidden">
              <span>
                Total <b className="font-semibold text-ink">{n}</b>
              </span>
              <span>
                Done <b className="font-semibold text-ink">{done}</b>
              </span>
              <span>
                Left <b className="font-semibold text-ink">{left}</b>
              </span>
              <span>
                Flagged <b className="font-semibold text-warn-text">{flags.size}</b>
              </span>
            </div>
          )}
          <CloseButton label="Close" onClick={leave} />
        </div>
      </header>
      <div className="h-[3px] shrink-0 bg-shell">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${result ? 100 : n ? (done / n) * 100 : 0}%` }} />
      </div>

      {result ? (
        <Results r={result} preview={preview} onRetry={retry} onDone={onClose} />
      ) : (
        <>
          {n > 1 && (
            <nav aria-label="Questions" className="hidden shrink-0 gap-1.5 overflow-x-auto border-b border-line bg-white px-3 py-2.5 max-[900px]:flex">
              {questions.map((q, i) => cell(q, i, true))}
            </nav>
          )}
          <div className="flex min-h-0 flex-1 gap-1.5 bg-[#F0F1F3] p-1.5">
            <Panel
              title={
                <span className="num">
                  Question {step + 1} <span className="font-normal text-ink-4">of {n}</span>
                </span>
              }
              icon="quiz"
              right={flagButton}
              className="flex-1"
            >
              <div id="skill-pane" className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-[640px]:px-3.5">
                <div key={step} className="flex animate-up flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-1.5 text-11 font-medium">
                    {cur.difficulty && <span className={cx('rounded-full px-2 py-0.5', DIFF_TONE[cur.difficulty])}>{DIFFICULTY[cur.difficulty]}</span>}
                    <span className="rounded-full bg-[#F2F3F5] px-2 py-0.5 text-ink-2">{SKILL_WORD[cur.type] ?? cur.type}</span>
                  </div>
                  <RichTextView html={cur.prompt} className="text-16 font-semibold leading-relaxed text-ink" />
                  <QuestionPicture image={cur.image} />
                  <div className="flex flex-col gap-2.5">
                    <p className="flex items-center gap-1.5 text-12 text-ink-4">
                      <Icon name="help" size={12} />
                      {MCQ_HINT[cur.type]}
                    </p>
                    <AnswerInput
                      activityId=""
                      marking="MANUAL"
                      project={false}
                      statement={null}
                      qq={cur}
                      index={step}
                      value={answers[cur.id]}
                      onChange={(v) => setAnswers((x) => ({ ...x, [cur.id]: v }))}
                      files={[]}
                      handedIn={[]}
                      onFiles={() => undefined}
                      onCode={() => undefined}
                      onResult={() => undefined}
                      onError={(m) => toast({ message: m, tone: 'error' })}
                    />
                  </div>
                </div>
              </div>
            </Panel>
            <Panel title="Questions" icon="density" className="w-[270px] shrink-0 max-[900px]:hidden">
              <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', 'All'],
                      ['done', 'Answered'],
                      ['left', 'Not answered'],
                      ['flagged', 'Flagged'],
                    ] as const
                  ).map(([key, label]) => {
                    const on = filter === key;
                    return (
                      <button key={key} type="button" aria-pressed={on} onClick={() => setFilter(key)} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-medium transition-colors duration-100', on ? 'bg-ink text-white' : 'bg-shell text-ink-2 hover:bg-[#E6E4DF]')}>
                        {label}
                        <span className={cx('num', on ? 'text-white/70' : 'text-ink-4')}>{questions.filter((q) => fits(q, key)).length}</span>
                      </button>
                    );
                  })}
                </div>
                {questions.some((q) => fits(q, filter)) ? (
                  <div className="grid grid-cols-5 gap-1.5">{questions.map((q, i) => (fits(q, filter) ? cell(q, i) : null))}</div>
                ) : (
                  <p className="text-12 text-ink-3">None here.</p>
                )}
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
                </div>
              </div>
            </Panel>
          </div>
          <footer className="flex shrink-0 items-center gap-3 border-t border-line bg-white px-4 py-2 max-[600px]:px-2.5">
            <Button icon="chevLeft" disabled={step === 0} onClick={() => go(step - 1)} className="h-9! px-3.5!">
              Previous
            </Button>
            <div className="flex min-w-0 flex-1 items-center justify-center gap-[5px] overflow-hidden">
              {Array.from({ length: Math.min(n, step + 5) - Math.max(0, step - 4) }, (_, k) => {
                const i = Math.max(0, step - 4) + k;
                const here = i === step;
                const ans = !blank(questions[i]!);
                return <button key={i} type="button" aria-label={`Question ${i + 1}${ans ? ', answered' : ''}`} aria-current={here || undefined} onClick={() => go(i)} className={cx('h-[7px] shrink-0 rounded-full transition-all duration-200', here ? 'w-[22px] bg-accent' : ans ? 'w-[7px] bg-accent/40' : 'w-[7px] bg-control')} />;
              })}
            </div>
            {step >= n - 1 ? (
              <Button variant="primary" icon="circleCheck" loading={check.isPending} onClick={submit} className="h-9! px-4!">
                Submit
              </Button>
            ) : (
              <Button variant="primary" iconRight="chevRight" onClick={() => go(step + 1)} className="h-9! px-4!">
                Next
              </Button>
            )}
          </footer>
        </>
      )}

      {/* Asked over the test: hand in with some blank, or leave before the end. */}
      {asking && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(23,24,27,.32)] p-4" onClick={() => setAsking(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="skill-ask" onClick={(e) => e.stopPropagation()} className="flex w-full max-w-[420px] animate-pop flex-col gap-2 rounded-14 bg-white p-5 shadow-pop">
            <h2 id="skill-ask" className="text-16 font-semibold text-ink">
              {asking === 'submit' ? 'Submit test?' : 'Leave the test?'}
            </h2>
            <p className="text-13 text-ink-3">{asking === 'submit' ? `You have ${left} unanswered question${left === 1 ? '' : 's'}. Submit anyway?` : 'Your answers so far will be lost.'}</p>
            <div className="flex justify-end gap-2 pt-3">
              <Button autoFocus onClick={() => setAsking(null)}>
                {asking === 'submit' ? 'Keep going' : 'Stay'}
              </Button>
              {asking === 'submit' ? (
                <Button variant="primary" loading={check.isPending} onClick={() => check.mutate()}>
                  Submit
                </Button>
              ) : (
                <Button variant="danger" onClick={onClose}>
                  Leave
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
  return typeof document === 'undefined' ? null : createPortal(body, document.body);
}

/**
 * What a score is met with. The higher it is, the warmer the welcome: under 40 a plain word of encouragement, from 70
 * a shower of flowers, and from 90 clapping among them. The line is said whether or not it passed — the review below
 * is where the work is.
 */
const CHEER = [
  { at: 90, title: 'Outstanding!', line: 'Almost everything right — this one is well and truly learnt.', pieces: ['🌸', '👏', '🌼', '🎉', '🌺', '👏', '🌷', '✨'], clap: true },
  { at: 70, title: 'Well done!', line: 'A good pass — a little more and it is all yours.', pieces: ['🌸', '🌼', '🌷', '🌺'], clap: false },
  { at: 40, title: 'Not far off', line: 'More than half of it is there. Read the review below, then try again.', pieces: [], clap: false },
  { at: 0, title: 'Keep practicing', line: 'Go through the review below — every answer is explained — and have another go.', pieces: [], clap: false },
];
const cheerFor = (pct: number) => CHEER.find((c) => pct >= c.at)!;

/**
 * The flowers falling over a good score. Drawn from the characters the band gives, laid out so no two fall alike, and
 * over in three passes rather than for ever. It is decoration: hidden from a screen reader, and still for anyone who
 * has asked for less motion.
 */
function Shower({ pieces }: { pieces: string[] }) {
  if (!pieces.length) return null;
  const drops = Array.from({ length: 22 }, (_, i) => ({
    piece: pieces[i % pieces.length]!,
    left: (i * 37) % 97,
    delay: ((i * 5) % 9) * 0.4,
    seconds: 4 + ((i * 7) % 25) / 10,
    size: 15 + ((i * 11) % 13),
  }));
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden">
      <style>{`@keyframes kalvi-petal{0%{transform:translateY(-32px) rotate(0deg);opacity:0}12%{opacity:.95}100%{transform:translateY(var(--kalvi-drop)) rotate(240deg);opacity:0}}@media (prefers-reduced-motion:reduce){.kalvi-petal{animation:none!important;opacity:.35}}`}</style>
      {drops.map((d, i) => (
        <span key={i} className="kalvi-petal absolute top-0 select-none leading-none" style={{ left: `${d.left}%`, fontSize: d.size, ['--kalvi-drop' as string]: '260px', animation: `kalvi-petal ${d.seconds}s linear ${d.delay}s 3 both` }}>
          {d.piece}
        </span>
      ))}
    </div>
  );
}

/** The results, as LMS's: the percentage, how it was met, the score, right and wrong — then every question reviewed. */
function Results({ r, preview, onRetry, onDone }: { r: Checked; preview: boolean; onRetry: () => void; onDone: () => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const flip = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const cheer = cheerFor(r.pct);
  return (
    <div id="skill-results" className="min-h-0 flex-1 overflow-y-auto bg-[#F0F1F3] p-1.5">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-1.5">
        <section aria-label="Your result" className="relative flex flex-col items-center gap-1 overflow-hidden rounded-8 border border-[#E3E5E8] bg-white px-6 py-7 text-center">
          <Shower pieces={cheer.pieces} />
          <span className={cx('num relative text-[48px] font-semibold leading-none tracking-[-0.02em]', r.passed ? 'text-ok' : 'text-danger')}>{r.pct}%</span>
          <p className="relative flex items-center justify-center gap-2 pt-2 text-18 font-semibold text-ink">
            {cheer.clap && (
              <span aria-hidden="true" className="kalvi-clap text-[22px] leading-none">
                👏
              </span>
            )}
            {cheer.title}
            {cheer.clap && (
              <span aria-hidden="true" className="kalvi-clap text-[22px] leading-none" style={{ animationDelay: '.25s' }}>
                👏
              </span>
            )}
          </p>
          {cheer.clap && <style>{`@keyframes kalvi-clap{0%,100%{transform:scale(1) rotate(0)}30%{transform:scale(1.25) rotate(-12deg)}60%{transform:scale(1.1) rotate(10deg)}}.kalvi-clap{animation:kalvi-clap 1.1s ease-in-out 4 both}@media (prefers-reduced-motion:reduce){.kalvi-clap{animation:none!important}}`}</style>}
          <p className="relative max-w-[460px] text-13 text-ink-3">{cheer.line}</p>
          <div className="num relative flex flex-wrap justify-center gap-x-4 gap-y-1 pt-1 text-13 text-ink-3">
            <span>
              Score <b className="font-semibold text-ink">{r.score}/{r.total}</b>
            </span>
            <span>
              Correct <b className="font-semibold text-ok">{r.correct}</b>
            </span>
            <span>
              Incorrect <b className="font-semibold text-danger">{r.wrong}</b>
            </span>
          </div>
          {preview && <p className="relative pt-1 text-12 text-ink-4">Preview — nothing was saved.</p>}
          <div className="relative flex gap-2 pt-4">
            <Button icon="rotate" onClick={onRetry} className="h-9! px-4!">
              Retry
            </Button>
            <Button variant="primary" onClick={onDone} className="h-9! px-5!">
              Done
            </Button>
          </div>
        </section>
        <Panel title="Question review" icon="quiz">
          <ol className="flex flex-col">
            {r.review.map((q, i) => {
              const shown = open.has(q.id);
              return (
                <li key={q.id} className="border-t border-line-soft first:border-t-0">
                  <button type="button" aria-expanded={shown} onClick={() => flip(q.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover">
                    <span aria-hidden className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white', q.ok ? 'bg-ok' : 'bg-danger')}>
                      <Icon name={q.ok ? 'check' : 'x'} size={13} strokeWidth={2.5} />
                    </span>
                    <span className="num w-8 shrink-0 text-12 font-semibold text-ink-4">Q{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-13 text-ink">{plainText(q.prompt)}</span>
                    <span className="sr-only">{q.ok ? 'Correct' : 'Incorrect'}</span>
                    <Icon name={shown ? 'chevUp' : 'chevDown'} size={14} className="shrink-0 text-ink-4" />
                  </button>
                  {shown && (
                    <dl className="flex flex-col gap-2 px-4 pb-4 pl-[60px] text-13">
                      <div>
                        <dt className="text-12 font-medium text-ink-4">Your answer</dt>
                        <dd className={cx('[overflow-wrap:anywhere]', q.ok ? 'text-ok' : 'text-danger')}>{words(q, q.given)}</dd>
                      </div>
                      <div>
                        <dt className="text-12 font-medium text-ink-4">Correct answer</dt>
                        <dd className="text-ink [overflow-wrap:anywhere]">{words(q, q.answer ?? null, true)}</dd>
                      </div>
                      {q.explanation && (
                        <div>
                          <dt className="text-12 font-medium text-ink-4">Explanation</dt>
                          <dd className="whitespace-pre-wrap text-ink-2">{q.explanation}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>
    </div>
  );
}
