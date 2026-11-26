'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

/** Segmented control — radio group. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  disabled,
  className,
}: {
  value: T | null;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: ReactNode; disabled?: boolean }>;
  label: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex flex-wrap self-start rounded-8 bg-shell p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled || o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'rounded-6 px-3 text-ink-2/90 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm' ? 'h-7 text-125' : 'h-[30px] text-13',
              on ? 'bg-white font-medium text-ink shadow-seg' : 'text-[#5B5F66] hover:text-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** On/off switch (teal when on). */
export function Toggle({ checked, onChange, label, disabled, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-[18px] w-8 shrink-0 cursor-pointer rounded-full border-none p-0 transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-accent' : 'bg-control-hover',
        className,
      )}
    >
      <span className={cx('absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)] transition-[left]', checked ? 'left-4' : 'left-0.5')} />
    </button>
  );
}

/** Checkbox (16px, black when on). */
export function Checkbox({ checked, indeterminate, onChange, label, disabled, className }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; className?: string }) {
  const on = checked || indeterminate;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cx(
        'inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-4 border-[1.5px] p-0 transition-colors disabled:opacity-40',
        on ? 'border-ink bg-ink text-white' : 'border-check bg-white text-transparent hover:border-ink-4',
        className,
      )}
    >
      {indeterminate && !checked ? <span className="h-[1.5px] w-2 bg-white" /> : <Icon name="check" size={10} strokeWidth={3} />}
    </button>
  );
}

/** Radio-like option card (Add person). */
export function OptionCard({ selected, onSelect, children, className }: { selected: boolean; onSelect: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cx(
        'flex w-full items-center gap-3 rounded-9 border bg-white px-3 py-2.5 text-left transition-colors',
        selected ? 'border-ink shadow-[inset_0_0_0_1px_#17181B]' : 'border-control hover:border-check',
        className,
      )}
    >
      <span className={cx('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', selected ? 'border-ink' : 'border-check')}>
        {selected && <span className="h-2 w-2 rounded-full bg-ink" />}
      </span>
      {children}
    </button>
  );
}

/** Chip toggle (Section A/B/C). */
export function Chip({ selected, onClick, children, label }: { selected: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      onClick={onClick}
      className={cx('h-8 min-w-11 rounded-7 border px-3 text-13 transition-colors', selected ? 'border-ink bg-ink text-white' : 'border-control bg-white hover:border-check')}
    >
      {children}
    </button>
  );
}

export const STATUS_COLORS = {
  ok: '#2F7A4D',
  warn: '#B26B00',
  danger: '#B42318',
  progress: '#1D5D52',
  neutral: '#A3A6AC',
} as const;

/** Dot + word status. */
export function Status({ color, tone, children, className, title }: { color?: string; tone?: keyof typeof STATUS_COLORS; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cx('st', className)} style={{ '--c': color ?? (tone ? STATUS_COLORS[tone] : undefined) } as CSSProperties} title={title}>
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** Inline notice — consequences only, never decoration. */
export function Notice({ tone = 'warn', children, className, action }: { tone?: 'warn' | 'info' | 'danger' | 'ok'; children: ReactNode; className?: string; action?: ReactNode }) {
  const tones = {
    warn: 'bg-warn-wash text-warn-text',
    info: 'bg-shell text-[#3B3E44]',
    danger: 'bg-danger-wash text-danger',
    ok: 'bg-accent-row text-accent-ink border border-accent-soft',
  } as const;
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex items-start gap-2.5 rounded-10 p-3 text-13', tones[tone], className)}>
      <Icon name={tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'warn'} className="mt-0.5" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function Avatar({ initials, src, size = 26, tone = 'neutral', className }: { initials: string; src?: string | null; size?: number; tone?: 'neutral' | 'accent' | 'dark'; className?: string }) {
  const tones = { neutral: 'bg-shell text-ink-2', accent: 'bg-accent-soft text-accent', dark: 'bg-accent-wash text-accent' } as const;
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" aria-hidden="true" width={size} height={size} loading="lazy" onError={() => setBroken(src)} className={cx('shrink-0 rounded-full bg-shell object-cover shadow-[0_0_0_1px_rgb(23_24_27/.08)]', className)} style={{ width: size, height: size }} />
    );
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', tones[tone], className)}
      style={{ width: size, height: size, fontSize: size >= 40 ? 13 : size >= 26 ? 10.5 : 10 }}
    >
      {initials}
    </span>
  );
}

/** Colour glyph for a module (identity only). */
export function ModuleGlyph({ color, icon, size = 18, className }: { color: string; icon: string; size?: number; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center text-white', className)} style={{ width: size, height: size, borderRadius: size >= 22 ? 6 : 5, background: color }} aria-hidden="true">
      <Icon d={icon} size={size >= 22 ? 13 : 11} strokeWidth={2} />
    </span>
  );
}

/** College logo square (initials on brand colour). */
export function CollegeMark({ initials, color, size = 28 }: { initials: string; color: string; size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center font-semibold tracking-[.02em] text-white" style={{ width: size, height: size, borderRadius: size > 30 ? 9 : 7, background: color, fontSize: size > 30 ? 12 : 11 }} aria-hidden="true">
      {initials}
    </span>
  );
}

/** Thin progress bar (fbar). */
export function Bar({ value, color = '#1D5D52', opacity = 1, className, label }: { value: number; color?: string; opacity?: number; className?: string; label?: string }) {
  return (
    <div className={cx('flex h-1.5 rounded-[3px] bg-shell', className)} role="img" aria-label={label}>
      <span className="block rounded-[3px]" style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, background: color, opacity }} />
    </div>
  );
}

/** 8-segment setup progress (seg). */
export function Segments({ done, total = 8, color = '#1D5D52' }: { done: number; total?: number; color?: string }) {
  return (
    <span className="flex gap-0.5" role="img" aria-label={`${done} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className="block h-1.5 w-3 rounded-[2px]" style={{ background: i < done ? color : '#EAE9E5' }} />
      ))}
    </span>
  );
}
