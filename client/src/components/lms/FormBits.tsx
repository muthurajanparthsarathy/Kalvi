'use client';

/**
 * The small pieces every long LMS form is built from — a numbered section that folds, and a label over a control that
 * isn't a single input. They live here, and not in ExerciseForm, so the exercise wizard can pull in the question form
 * without the two files importing each other.
 */
import type { ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

/** One section of a form (the exercise form, the question form) — its number, title and, folded, what's in it. */
export function FormSection({
  n,
  title,
  summary,
  open,
  invalid,
  onToggle,
  children,
  id,
}: {
  n: number;
  title: string;
  summary: string;
  open: boolean;
  invalid: boolean;
  onToggle: () => void;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className={cx('shrink-0 scroll-mt-2 rounded-12 border bg-white', invalid ? 'border-danger' : 'border-card')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 rounded-12 px-4 py-3 text-left hover:bg-subtle">
        <span className={cx('num flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-semibold', invalid ? 'bg-danger-wash text-danger' : 'bg-shell text-ink-2')}>{n}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-14 font-semibold text-ink">{title}</span>
          {!open && <span className="truncate text-12 text-ink-3">{summary}</span>}
        </span>
        {invalid && <span className="shrink-0 rounded-full bg-danger-wash px-2 text-115 font-medium text-danger">Needs a look</span>}
        <Icon name="chevDown" size={15} className={cx('shrink-0 text-ink-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="flex flex-col gap-4 border-t border-line-soft px-4 pb-4 pt-3.5">{children}</div>}
    </section>
  );
}

/** A label over a control that isn't a single input (segmented choices, a read-only value). */
export function LabelBox({ label, required, hint, className, children }: { label: string; required?: boolean; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <span className="text-125 font-medium text-[#2B2D31]">
        {label}
        {required && <span className="text-danger"> *</span>}
      </span>
      {children}
      {hint && <span className="text-12 text-ink-3">{hint}</span>}
    </div>
  );
}
