'use client';

/**
 * A time of day in 12-hour form (2:30 PM): a field that opens Hour · Minute · AM/PM columns. The value stays "HH:MM"
 * in 24-hour form, like <input type="time">, so nothing else changes. `min` / `max` grey out the times outside them.
 */
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Popover } from './Popover';

type Parts = { h: number; m: number; pm: boolean };
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const parse = (v: string): Parts | null => {
  const x = /^(\d{1,2}):(\d{2})$/.exec(v);
  if (!x) return null;
  const h24 = Number(x[1]);
  return { h: ((h24 + 11) % 12) + 1, m: Number(x[2]), pm: h24 >= 12 };
};
const to24 = (h: number, m: number, pm: boolean) => `${String((h % 12) + (pm ? 12 : 0)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
/** College hours: 8–11 read as morning, 12–7 as afternoon. */
const likelyPm = (h: number) => h === 12 || h <= 7;

export function TimeInput({
  id,
  value,
  onChange,
  min,
  max,
  invalid,
  describedBy,
  placeholder = 'Select time',
  step = 5,
  className,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  /** Minutes between choices (the current minute is always offered). */
  step?: number;
  className?: string;
}) {
  const p = parse(value);
  const minutes = Array.from({ length: Math.ceil(60 / step) }, (_, i) => i * step);
  if (p && !minutes.includes(p.m)) minutes.push(p.m), minutes.sort((a, b) => a - b);
  const ok = (v: string) => (!min || v >= min) && (!max || v <= max);
  const hourOk = (h: number) => minutes.some((m) => ok(to24(h, m, p ? p.pm : likelyPm(h))));
  const periodOk = (pm: boolean) => HOURS.some((h) => minutes.some((m) => ok(to24(h, m, pm))));
  // With no time yet, a minute or AM / PM starts from the earliest allowed hour (or 9 AM).
  const start = (): Parts => parse(min ?? '') ?? { h: 9, m: 0, pm: false };
  /** The picked hour (or period) with the current minute — or the first allowed minute when that one isn't. */
  const pick = (h: number, pm: boolean) => {
    const m = p?.m ?? 0;
    onChange(to24(h, ok(to24(h, m, pm)) ? m : (minutes.find((x) => ok(to24(h, x, pm))) ?? m), pm));
  };

  return (
    <Popover
      label="Pick a time"
      align="right"
      width={272}
      trigger={({ open, toggle, ref }) => (
        <button
          ref={ref}
          id={id}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onClick={toggle}
          className={cx(
            'flex h-9 w-full items-center justify-between gap-2 rounded-7 border border-control bg-white px-2.5 text-left text-135 tabular-nums transition-[border-color,box-shadow] duration-100 focus:border-accent focus:shadow-focus-soft focus:outline-none',
            open && 'border-accent shadow-focus-soft',
            invalid && 'border-danger! focus:shadow-[0_0_0_3px_rgba(180,35,24,.14)]!',
            className,
          )}
        >
          <span className={p ? 'text-ink' : 'text-ink-4'}>{p ? fmt.clock(value) : placeholder}</span>
          <Icon name="clock" size={14} className="shrink-0 text-ink-4" />
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className="grid grid-cols-[1fr_1fr_52px] gap-2.5 p-2.5">
            <Column label="Hour" grid>
              {HOURS.map((h) => (
                <Option key={h} on={p?.h === h} disabled={!hourOk(h)} onPick={() => pick(h, p ? p.pm : likelyPm(h))}>
                  {h}
                </Option>
              ))}
            </Column>
            <Column label="Minute" grid>
              {minutes.map((m) => {
                const base = p ?? start();
                return (
                  <Option key={m} on={p?.m === m} disabled={!ok(to24(base.h, m, base.pm))} onPick={() => onChange(to24(base.h, m, base.pm))}>
                    {String(m).padStart(2, '0')}
                  </Option>
                );
              })}
            </Column>
            <Column label="AM / PM">
              {[false, true].map((pm) => {
                const base = p ?? start();
                return (
                  <Option key={String(pm)} on={!!p && p.pm === pm} disabled={!periodOk(pm)} onPick={() => pick(base.h, pm)}>
                    {pm ? 'PM' : 'AM'}
                  </Option>
                );
              })}
            </Column>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line px-2 py-1.5">
            <button type="button" disabled={!value} onClick={() => (onChange(''), close())} className="rounded-6 px-2 py-1 text-12 font-medium text-ink-3 hover:bg-wash hover:text-ink disabled:opacity-40">
              Clear
            </button>
            <span className="text-12 text-ink-3 tabular-nums">{p ? fmt.clock(value) : 'No time yet'}</span>
            <button type="button" onClick={close} className="rounded-6 bg-ink px-3 py-1 text-12 font-medium text-white hover:bg-ink-hover">
              Done
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}

/** One column (Hour, Minute or AM / PM) — hours and minutes as small grids, so every choice is in view. */
function Column({ label, grid, children }: { label: string; grid?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1.5">
      <span className="px-0.5 text-11 font-medium text-ink-4">{label}</span>
      <div role="listbox" aria-label={label} className={cx('gap-0.5', grid ? 'grid grid-cols-3' : 'flex flex-col')}>
        {children}
      </div>
    </div>
  );
}

function Option({ on, disabled, onPick, children }: { on: boolean; disabled: boolean; onPick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={on}
      aria-disabled={disabled || undefined}
      data-autofocus={on || undefined}
      onClick={() => !disabled && onPick()}
      className={cx(
        'h-7 shrink-0 rounded-6 text-13 tabular-nums transition-colors',
        on ? 'bg-accent-wash font-semibold text-accent-ink' : disabled ? 'cursor-not-allowed text-ink-5' : 'text-ink-2 hover:bg-wash hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}
