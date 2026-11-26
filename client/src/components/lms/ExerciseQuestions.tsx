'use client';

/**
 * The exercise wizard's Question sources step: where this assignment / assessment's questions come from — Manual to
 * write them yourself, or Other Platform to bring them in from a question bank. AI Automation is shown but off.
 * The questions themselves are written in Manage questions, not here.
 */
import { Button, Notice } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { SourceKey } from '@/lib/lms';
const SOURCES: Array<{ key: SourceKey; label: string; icon: IconName; note: string; off?: boolean }> = [
  { key: 'manual', label: 'Manual', icon: 'edit', note: 'Write them yourself' },
  { key: 'ai', label: 'AI Automation', icon: 'sparkle', note: 'Off for this course', off: true },
  { key: 'platform', label: 'Other Platform', icon: 'globe', note: 'From a question bank' },
];

/** One of the three source cards — a checkbox, its icon and its name. AI Automation is shown but can't be ticked. */
function SourceCard({ on, source, onToggle }: { on: boolean; source: (typeof SOURCES)[number]; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={source.label}
      disabled={source.off}
      onClick={onToggle}
      className={cx(
        'flex items-center gap-2.5 rounded-9 border px-3 py-2.5 text-left transition-colors',
        source.off ? 'cursor-not-allowed border-line-soft bg-subtle' : on ? 'border-accent bg-accent-row shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'border-control bg-white hover:border-check',
      )}
    >
      <span
        className={cx(
          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-4 border-[1.5px] transition-colors',
          source.off ? 'border-check bg-shell text-transparent' : on ? 'border-accent bg-accent text-white' : 'border-check bg-white text-transparent',
        )}
      >
        <Icon name="check" size={10} strokeWidth={3} />
      </span>
      <Icon name={source.icon} size={15} className={cx('shrink-0', source.off ? 'text-ink-5' : on ? 'text-accent' : 'text-ink-4')} />
      <span className="flex min-w-0 flex-col">
        <span className={cx('text-13 font-medium', source.off ? 'text-ink-4' : 'text-ink')}>{source.label}</span>
        <span className="truncate text-11 text-ink-4">{source.note}</span>
      </span>
    </button>
  );
}

export function ExerciseQuestions({
  noun,
  onManage,
  picked,
  onPicked,
  error,
}: {
  noun: string;
  onManage: (() => void | Promise<void>) | null;
  picked: SourceKey[];
  onPicked: (v: SourceKey[]) => void;
  error?: string;
}) {
  const toggle = (k: SourceKey) => onPicked(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1">
        <span className="text-125 font-medium text-[#2B2D31]">
          Where the questions come from<span className="text-danger"> *</span>
        </span>
        <p className="text-12 text-ink-3">Tick one to use a single source, or two or more to combine.</p>
      </div>
      <div className="grid grid-cols-3 gap-2.5 max-[900px]:grid-cols-1">
        {SOURCES.map((s) => (
          <SourceCard key={s.key} source={s} on={picked.includes(s.key)} onToggle={() => toggle(s.key)} />
        ))}
      </div>

      {picked.length === 0 &&
        (error ? (
          <p data-invalid="true" tabIndex={-1} role="alert" className="text-12 text-danger">
            {error}
          </p>
        ) : (
          <p className="text-12 text-ink-3">Pick a source to see how to add questions.</p>
        ))}

      {picked.includes('manual') &&
        (onManage ? (
          <div className="flex flex-wrap items-center gap-3 rounded-10 border border-card bg-white px-3.5 py-3">
            <p className="min-w-0 flex-1 text-12 leading-relaxed text-ink-2">
              You write these yourself in <strong className="font-semibold text-ink">Manage questions</strong> — add them, search them and put them in order there.
            </p>
            <Button icon="edit" onClick={() => void onManage()}>
              Manage questions
            </Button>
          </div>
        ) : (
          <Notice tone="info">
            <strong className="font-semibold">Save the {noun} first.</strong> Once it exists you can open Manage questions and write them — from here, or from its ⋯ menu in the list.
          </Notice>
        ))}

      {picked.includes('platform') && (
        <Notice tone="warn">
          No question platform is connected to this course, so there’s nothing to bring in yet. Tick <strong className="font-semibold">Manual</strong> to write the questions yourself.
        </Notice>
      )}
    </div>
  );
}
