'use client';

/**
 * Mock: the whole exercise read back one question at a time, as it was written — the prompt, the choices with the right
 * ones marked, the accepted answers, the pairs, the test cases. Back and Next walk through them; Edit opens the one on
 * screen in the question form. Nothing here can be answered or changed: it is for checking the questions before anyone
 * sits them. (To sit the exercise as a student does, with real marking, use Preview in the course.)
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { useOverlay } from '@/components/ui/overlay';
import { LANGUAGES } from '@/lib/coderun';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, QTYPE, type ActivityDetail, type Question } from '@/lib/lms';
import { isBlankHtml } from '@/lib/richText';
import { RichTextView } from './RichText';

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1">
    <span className="text-12 font-medium text-ink-3">{label}</span>
    <div className="text-13 text-ink">{children}</div>
  </div>
);

/** A choice, with a tick when it is one of the right ones. */
function Choice({ text, right }: { text: string; right: boolean }) {
  return (
    <li className={cx('flex items-start gap-2 rounded-8 border px-3 py-2', right ? 'border-ok/40 bg-ok-wash/40' : 'border-line-soft bg-white')}>
      <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-4 border-[1.5px]', right ? 'border-ok bg-ok text-white' : 'border-check bg-white text-transparent')}>
        <Icon name="check" size={10} strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">{text}</span>
      {right && <span className="shrink-0 text-11 font-semibold text-ok">Right</span>}
    </li>
  );
}

/** What was written for this question, by its type. */
function Answer({ q }: { q: Question }) {
  const right = new Set(Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : []);
  switch (q.type) {
    case 'SINGLE':
    case 'MULTIPLE':
    case 'DROPDOWN':
    case 'TRUE_FALSE':
      return (
        <Row label={q.type === 'MULTIPLE' ? 'Choices — every right one is ticked' : 'Choices'}>
          <ul className="flex flex-col gap-1.5">
            {q.options.map((o) => (
              <Choice key={o.id} text={o.text} right={right.has(o.id)} />
            ))}
          </ul>
        </Row>
      );
    case 'SHORT':
      return <Row label="Accepted answers">{[...right].length ? <ul className="flex flex-wrap gap-1.5">{[...right].map((t) => <li key={t} className="rounded-6 bg-subtle px-2 py-1">{t}</li>)}</ul> : <span className="text-ink-4">None given — a person marks it</span>}</Row>;
    case 'NUMERIC':
      return (
        <Row label="Right answer">
          <span className="num">{[...right][0] ?? '—'}</span>
          {q.tolerance ? <span className="pl-2 text-12 text-ink-3">± {q.tolerance}</span> : null}
        </Row>
      );
    case 'LONG':
      return <Row label="Model answer">{q.modelAnswer ? <RichTextView html={q.modelAnswer} /> : <span className="text-ink-4">None — a person marks it</span>}</Row>;
    case 'MATCHING':
      return (
        <Row label="Pairs">
          <ul className="flex flex-col gap-1.5">
            {(q.pairs ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-8 border border-line-soft bg-white px-3 py-2">
                <span className="min-w-0 flex-1">{p.left}</span>
                <Icon name="arrowRight" size={13} className="shrink-0 text-ink-4" />
                <span className="min-w-0 flex-1">{p.right}</span>
              </li>
            ))}
          </ul>
        </Row>
      );
    case 'ORDERING':
      return (
        <Row label="The right order">
          <ol className="flex flex-col gap-1.5">
            {q.options.map((o, i) => (
              <li key={o.id} className="flex items-start gap-2 rounded-8 border border-line-soft bg-white px-3 py-2">
                <span className="num text-12 font-semibold text-ink-4">{i + 1}</span>
                <span className="min-w-0 flex-1">{o.text}</span>
              </li>
            ))}
          </ol>
        </Row>
      );
    case 'FILE':
      return (
        <Row label="What students upload">
          {q.fileRule ? `${q.fileRule.multiple ? `Up to ${q.fileRule.maxFiles} files` : 'One file'} · ${q.fileRule.types.join(', ') || 'any kind'} · under ${q.fileRule.maxMB} MB` : 'Any file'}
        </Row>
      );
    case 'CODE': {
      const c = q.config;
      if (!c) return null;
      const tests = c.tests ?? [];
      return (
        <div className="flex flex-col gap-3">
          <Row label="How it runs">
            <span className="flex flex-wrap items-center gap-2">
              <span className="rounded-6 bg-subtle px-2 py-0.5 text-12">{LANGUAGES[c.language]?.label ?? c.language}</span>
              <span className="rounded-6 bg-subtle px-2 py-0.5 text-12">{c.mode === 'function' ? `Function based${c.fn?.name ? ` · ${c.fn.name}()` : ''}` : c.mode === 'starter' ? 'Custom starter' : 'No execution mode picked'}</span>
              <span className="rounded-6 bg-subtle px-2 py-0.5 text-12">{tests.length ? `${tests.length} test case${tests.length === 1 ? '' : 's'}` : 'No test cases'}</span>
            </span>
          </Row>
          {tests.length > 0 && (
            <Row label="Test cases">
              <ul className="flex flex-col gap-1.5">
                {tests.map((t, i) => (
                  <li key={i} className="grid grid-cols-2 gap-2 rounded-8 border border-line-soft bg-white px-3 py-2 max-[640px]:grid-cols-1">
                    <span className="min-w-0">
                      <span className="text-11 font-medium text-ink-4">Input</span>
                      <pre className="whitespace-pre-wrap break-words font-mono text-12 text-ink">{t.input || '(none)'}</pre>
                    </span>
                    <span className="min-w-0">
                      <span className="text-11 font-medium text-ink-4">Must print{t.hidden ? ' · hidden' : t.sample ? ' · sample' : ''}</span>
                      <pre className="whitespace-pre-wrap break-words font-mono text-12 text-ink">{t.output || '(nothing)'}</pre>
                    </span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}

export function MockQuestions({ d, startAt = 0, onEdit, onClose }: { d: ActivityDetail; startAt?: number; onEdit?: (q: Question) => void; onClose: () => void }) {
  const list = d.questions;
  const [at, setAt] = useState(Math.min(Math.max(0, startAt), Math.max(0, list.length - 1)));
  const q = list[at];
  // It opens over the question form: Escape closes this, not the form underneath.
  const shell = useRef<HTMLDivElement>(null);
  useOverlay(shell, true, onClose, { autoFocus: false });
  // Left and right walk through them, as they do in any slideshow.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setAt((n) => Math.max(0, n - 1));
      if (e.key === 'ArrowRight') setAt((n) => Math.min(list.length - 1, n + 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [list.length]);

  return (
    <div ref={shell} role="dialog" aria-modal="true" aria-label={`Mock — ${d.activity.title}`} className="fixed inset-0 z-[100] flex flex-col bg-sheet">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-hairline bg-white px-4 py-2.5">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-14 font-semibold text-ink">Mock · {d.activity.title}</span>
          <span className="text-12 text-ink-3">Every question as it was written — nothing here is answered or marked.</span>
        </span>
        <Button variant="danger" icon="x" onClick={onClose}>
          Close
        </Button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        {!q ? (
          <p className="mx-auto max-w-[760px] px-6 py-10 text-13 text-ink-3">No questions have been written yet.</p>
        ) : (
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 py-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-9 bg-accent text-14 font-bold text-white">{at + 1}</span>
              <span className="rounded-6 bg-subtle px-2 py-0.5 text-12 text-ink-2">{QTYPE[q.type].label}</span>
              {q.difficulty && <span className="rounded-6 bg-subtle px-2 py-0.5 text-12 text-ink-2">{DIFFICULTY[q.difficulty]}</span>}
              <span className="num rounded-6 bg-subtle px-2 py-0.5 text-12 text-ink-2">{q.marks} {q.marks === 1 ? 'mark' : 'marks'}</span>
              {q.required && <span className="rounded-6 bg-warn-wash px-2 py-0.5 text-12 text-warn-text">Must be answered</span>}
            </div>
            <div className="rounded-10 border border-card bg-white p-4 text-14 leading-relaxed text-ink">
              {isBlankHtml(q.prompt) ? <span className="text-ink-4">This question has no wording yet.</span> : <RichTextView html={q.prompt} />}
            </div>
            <Answer q={q} />
            {q.explanation && !isBlankHtml(q.explanation) && (
              <Row label="Explanation — shown with the answers">
                <RichTextView html={q.explanation} />
              </Row>
            )}
          </div>
        )}
      </main>

      <footer className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-t border-hairline bg-sheet px-4 py-2.5 max-[900px]:grid-cols-1">
        <span className="num text-12 text-ink-3">{list.length ? `Question ${at + 1} of ${list.length}` : 'Nothing to show'}</span>
        <div className="flex shrink-0 items-center justify-center gap-2.5">
          <Button icon="arrowLeft" disabled={at <= 0} onClick={() => setAt((n) => n - 1)}>
            Back
          </Button>
          <Button iconRight="arrowRight" disabled={at >= list.length - 1} onClick={() => setAt((n) => n + 1)}>
            Next
          </Button>
          {q && onEdit && (
            <Button variant="primary" icon="edit" onClick={() => onEdit(q)}>
              Edit this question
            </Button>
          )}
        </div>
        <span aria-hidden="true" className="max-[900px]:hidden" />
      </footer>
    </div>
  );
}
