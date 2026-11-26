'use client';

/**
 * A resource's MCQs as students meet them (LMS 10-5-2026's quiz pop-up; server: modules/lms/resourceMcq.ts). At a slide
 * or page with questions, or when a video reaches their moment (it pauses), they come up one at a time: pick an option,
 * Submit Answer — the server marks it and only then says which was right and why — Next Question, and at the end the
 * score (Great job! / Keep studying!) and Continue. Skip closes it; nothing forces an answer, as in LMS. A student's
 * answers are kept; staff trying it (Quiz on the toolbar, Edit mode off) see the same, and nothing is kept.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { mcqKey, placeName, type PlaceKind } from './ResourceMcqs';

/** A question as anyone answering it gets it — never its right option (that comes back with the answer). */
export type QuizMcq = { id: string; position: number; question: string; options: string[]; mine?: { choice: number; correct: boolean; tries: number } | null };
type Marked = { correct: boolean; answer: number; explanation: string | null; saved: boolean };

const LETTERS = 'ABCDEF';

/** The resource's questions for whoever is answering them (a student: theirs marked once answered; staff: all of it). */
export function useQuizMcqs(courseId: string, resourceId: string, on: boolean) {
  return useQuery({ queryKey: mcqKey(courseId, resourceId), queryFn: () => api.get<{ items: QuizMcq[] }>(`/lms/courses/${courseId}/resources/${resourceId}/mcqs`), enabled: on });
}

/** The quiz at one place: its questions one after another, then the score. `onDone`: Skip, or Continue at the end. */
export function ResourceQuiz({ courseId, resourceId, kind, position, items, onDone }: { courseId: string; resourceId: string; kind: PlaceKind; position: number; items: QuizMcq[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [i, setI] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [marked, setMarked] = useState<Marked | null>(null);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const q = items[i];
  const answer = useMutation({
    mutationFn: () => api.post<Marked>(`/lms/courses/${courseId}/resources/${resourceId}/mcqs/${q!.id}/answer`, { choice }),
    onSuccess: (m) => {
      setMarked(m);
      if (m.correct) setScore((s) => s + 1);
    },
  });
  const finish = () => {
    // Their answers: kept on the server — the list learns which they've answered (so a page doesn't pop up again).
    void qc.invalidateQueries({ queryKey: mcqKey(courseId, resourceId) });
    onDone();
  };
  const next = () => {
    if (i + 1 < items.length) {
      setI(i + 1);
      setChoice(null);
      setMarked(null);
    } else setOver(true);
  };
  const place = placeName(kind, position);
  const heading = position === 0 || kind === 'after' ? 'Quiz' : `Quiz · ${place}`;
  const pct = items.length ? Math.round((score / items.length) * 100) : 0;
  const video = kind === 'second';

  if (!q) return null;
  return (
    <Dialog
      open
      onClose={finish}
      confirmDiscard={false}
      width={620}
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-8 bg-accent-row text-accent">
            <Icon name="check" size={14} />
          </span>
          {heading}
        </span>
      }
      description={over ? undefined : `Question ${i + 1} of ${items.length}`}
      footer={
        over ? (
          <Button variant="primary" iconRight="arrowRight" onClick={finish}>
            {video ? 'Resume video' : 'Continue reading'}
          </Button>
        ) : (
          <>
            <span className="num mr-auto text-12 text-ink-3">
              Score: {score}/{items.length}
            </span>
            <Button variant="ghost" onClick={finish}>
              Skip
            </Button>
            {!marked ? (
              <Button variant="primary" disabled={choice == null} loading={answer.isPending} onClick={() => answer.mutate()}>
                Submit answer
              </Button>
            ) : (
              <Button variant="primary" iconRight="arrowRight" onClick={next}>
                {i + 1 < items.length ? 'Next question' : 'See results'}
              </Button>
            )}
          </>
        )
      }
    >
      {over ? (
        // The score at the end.
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <span className={cx('flex h-14 w-14 items-center justify-center rounded-full', pct >= 60 ? 'bg-accent-row text-accent' : 'bg-warn-wash text-warn-text')}>
            <Icon name={pct >= 60 ? 'trophy' : 'book'} size={24} />
          </span>
          <b className="text-[18px] font-semibold text-ink">{pct >= 60 ? 'Great job!' : 'Keep studying!'}</b>
          <span className="text-13 text-ink-3">
            {position === 0 || kind === 'after' ? '' : `${place} · `}
            {score} of {items.length} correct
          </span>
          <span className={cx('num text-[28px] font-semibold', pct >= 60 ? 'text-accent-ink' : 'text-warn-text')}>{pct}%</span>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="whitespace-pre-wrap text-15 font-medium leading-relaxed text-ink">{q.question}</p>
          <ul role="radiogroup" aria-label="Options" className="flex flex-col gap-2">
            {q.options.map((o, k) => {
              const picked = choice === k;
              const right = marked && marked.answer === k;
              const wrong = marked && picked && !marked.correct;
              return (
                <li key={k}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={picked}
                    disabled={!!marked}
                    onClick={() => setChoice(k)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-10 border px-3 py-2.5 text-left text-14 transition-colors disabled:cursor-default',
                      right ? 'border-accent bg-accent-row' : wrong ? 'border-danger bg-danger-wash' : picked ? 'border-ink bg-subtle' : 'border-card hover:border-check',
                    )}
                  >
                    <span className={cx('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[1.5px] text-12 font-semibold', right ? 'border-accent bg-accent text-white' : wrong ? 'border-danger bg-danger text-white' : picked ? 'border-ink bg-ink text-white' : 'border-check text-ink-3')}>
                      {right ? <Icon name="check" size={13} strokeWidth={2.6} /> : wrong ? <Icon name="x" size={13} strokeWidth={2.6} /> : LETTERS[k]}
                    </span>
                    <span className="min-w-0 flex-1 text-ink">{o}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {marked && (
            <>
              <p className={cx('flex items-center gap-1.5 text-13 font-semibold', marked.correct ? 'text-accent-ink' : 'text-danger')}>
                <Icon name={marked.correct ? 'circleCheck' : 'warn'} size={14} />
                {marked.correct ? 'Correct! Well done.' : 'Incorrect — check the highlighted answer above.'}
              </p>
              {marked.explanation && (
                <div className="flex gap-2 rounded-10 border border-[#F0D9AD] bg-warn-wash px-3 py-2.5 text-13 text-ink-2">
                  <Icon name="sparkle" size={14} className="mt-0.5 shrink-0 text-warn-text" />
                  <span>
                    <b className="font-semibold text-ink">Explanation: </b>
                    {marked.explanation}
                  </span>
                </div>
              )}
            </>
          )}
          {answer.isError && <p className="text-12 text-danger">{(answer.error as Error).message}</p>}
        </div>
      )}
    </Dialog>
  );
}
