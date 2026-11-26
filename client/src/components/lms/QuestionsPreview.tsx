'use client';

/**
 * Preview: the whole set of questions as a list — each one's title, difficulty, marks and test cases, with Edit and
 * Remove on it, and the quota and marks beside them. It is for looking over what has been written before anyone sits
 * it; Mock reads a question's wording and answer back one at a time, and the course's Preview sits the exercise as a
 * student does.
 */
import { useMemo, useRef, useState } from 'react';
import { Button, CloseButton, Select } from '@/components/ui';
import { useOverlay } from '@/components/ui/overlay';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, QTYPE, type ActivityDetail, type Difficulty, type Question } from '@/lib/lms';
import { plainText } from '@/lib/richText';

const DIFFS: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const TONE: Record<Difficulty, string> = {
  EASY: 'bg-ok-wash/60 text-ok',
  MEDIUM: 'bg-warn-wash text-warn-text',
  HARD: 'bg-danger-wash text-danger',
};

const Figure = ({ label, value, tone }: { label: string; value: string | number; tone?: string }) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className="text-12 text-ink-3">{label}</span>
    <span className={cx('num text-13 font-semibold', tone ?? 'text-ink')}>{value}</span>
  </div>
);

/** The title a question shows in the list: its own, or the first line of its wording. */
const titleOf = (q: Question) => q.config?.title?.trim() || plainText(q.prompt).split('\n')[0]?.trim() || 'Untitled question';

export function QuestionsPreview({
  d,
  planned,
  onEdit,
  onRemove,
  onClose,
}: {
  d: ActivityDetail;
  /** How many the exercise's plan asks for — 0 when it asks for no particular number. */
  planned: number;
  onEdit?: (q: Question) => void;
  onRemove?: (q: Question) => void;
  onClose: () => void;
}) {
  const [only, setOnly] = useState<Difficulty | ''>('');
  // It opens over the question form, so Escape has to close this one and leave that one alone.
  const shell = useRef<HTMLDivElement>(null);
  useOverlay(shell, true, onClose, { autoFocus: false });
  const all = d.questions;
  const shown = only ? all.filter((q) => q.difficulty === only) : all;
  const marks = useMemo(() => all.reduce((n, q) => n + q.marks, 0), [all]);
  // Numbered within its own difficulty, the way the exercise is planned.
  const place = useMemo(() => {
    const seen: Record<string, number> = {};
    return Object.fromEntries(all.map((q) => [q.id, (seen[q.difficulty ?? '—'] = (seen[q.difficulty ?? '—'] ?? 0) + 1)]));
  }, [all]);

  return (
    <div ref={shell} role="dialog" aria-modal="true" aria-label={`Preview — ${d.activity.title}`} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-full w-full max-w-[1100px] flex-col overflow-hidden rounded-12 bg-sheet shadow-xl">
        <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-hairline bg-white px-4 py-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-8 bg-accent text-white">
            <Icon name="eye" size={14} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-14 font-semibold text-ink">{d.activity.title}</span>
            <span className="text-12 text-ink-3">Preview — every question as it stands</span>
          </span>
          <span className="num shrink-0 rounded-full bg-shell px-2.5 py-1 text-12 font-medium text-ink-2">{all.length} questions</span>
          <Select aria-label="Difficulty" value={only} onChange={(e) => setOnly(e.target.value as Difficulty | '')} className="w-[170px]">
            <option value="">All difficulties</option>
            {DIFFS.map((x) => (
              <option key={x} value={x}>
                {DIFFICULTY[x]}
              </option>
            ))}
          </Select>
          <CloseButton label="Close" onClick={onClose} />
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-4 overflow-hidden p-4 max-[900px]:grid-cols-1">
          <ul className="flex min-h-0 flex-col gap-2.5 overflow-y-auto">
            {shown.length === 0 && <li className="rounded-10 border border-line-soft bg-white px-4 py-6 text-center text-13 text-ink-3">No questions{only ? ` at ${DIFFICULTY[only].toLowerCase()}` : ''} yet.</li>}
            {shown.map((q) => {
              const tests = q.config?.tests?.length ?? 0;
              return (
                <li key={q.id} className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3.5">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className={cx('num flex h-7 w-7 shrink-0 items-center justify-center rounded-8 text-13 font-bold', q.difficulty ? TONE[q.difficulty] : 'bg-shell text-ink-2')}>{place[q.id]}</span>
                    <span className="min-w-0 flex-1 text-14 font-semibold text-ink">{titleOf(q)}</span>
                    <span className="shrink-0 rounded-full bg-ok-wash/60 px-2 py-0.5 text-11 font-semibold text-ok">Saved</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {q.difficulty && <span className={cx('rounded-6 px-2 py-0.5 text-11 font-medium', TONE[q.difficulty])}>{DIFFICULTY[q.difficulty]}</span>}
                    <span className="num text-12 text-ink-3">{q.marks} marks</span>
                    <span className="text-12 text-ink-3">{QTYPE[q.type].label}</span>
                    {q.type === 'CODE' && <span className="num text-12 text-ink-3">{tests ? `${tests} test case${tests === 1 ? '' : 's'}` : 'No test cases'}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-2">
                      {onEdit && (
                        <Button size="sm" icon="edit" onClick={() => onEdit(q)}>
                          Edit
                        </Button>
                      )}
                      {onRemove && (
                        <Button size="sm" icon="trash" onClick={() => onRemove(q)}>
                          Remove
                        </Button>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto">
            <section className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3.5">
              <span className="text-125 font-semibold text-ink">Overall questions</span>
              <Figure label="Planned" value={planned || '—'} />
              <Figure label="Written" value={all.length} />
              <Figure label="Still to write" value={planned ? Math.max(0, planned - all.length) : '—'} tone={planned && all.length >= planned ? 'text-ok' : 'text-warn-ink'} />
              {planned > 0 && (
                <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-shell">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.round((all.length / planned) * 100))}%` }} />
                </span>
              )}
            </section>
            <section className="flex flex-col gap-2 rounded-10 border border-card bg-white p-3.5">
              <span className="text-125 font-semibold text-ink">Overall marks</span>
              <Figure label="Exercise total" value={d.activity.totalMarks ?? d.activity.total ?? '—'} />
              <Figure label="On its questions" value={marks} />
              {DIFFS.filter((x) => all.some((q) => q.difficulty === x)).map((x) => (
                <Figure key={x} label={DIFFICULTY[x]} value={`${all.filter((q) => q.difficulty === x).length} · ${all.filter((q) => q.difficulty === x).reduce((n, q) => n + q.marks, 0)} marks`} />
              ))}
            </section>
          </aside>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-hairline bg-white px-4 py-3">
          <span className="num min-w-0 flex-1 text-12 text-ink-3">
            {all.length} written{planned ? ` · ${Math.max(0, planned - all.length)} still to write` : ''}
          </span>
          <Button onClick={onClose}>Continue editing</Button>
          <Button variant="primary" icon="check" onClick={onClose}>
            Done
          </Button>
        </footer>
      </div>
    </div>
  );
}
