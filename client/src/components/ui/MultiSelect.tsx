'use client';

/**
 * Multi-select filter: a field-like trigger ("All industries" / "IT Services" / "IT Services +2") opening a
 * checkbox list with optional search, per-option counts, Select all and Clear. Nothing picked = no filter.
 * On a toolbar (size sm) it's a filter: ticks stay a draft until Done, then one onChange, so the list behind it never
 * changes while the panel is open, and closing any other way drops them. A form field (size lg) takes each tick at
 * once, so Save can't miss one. `commitOnDone` sets this either way.
 * With `max`, once that many are ticked the rest can't be (greyed, "4 of 4 picked") and there's no Select all.
 * Its parts are exported, so a filter with more to it than ticks (a minimum to set, say) looks exactly the same.
 */
import { useMemo, useState, type ReactNode, type RefObject } from 'react';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { Popover } from './Popover';

/** `hint` is a second, muted line in the list (searchable too); `group` puts it under one of the `groups` headings. */
export type MultiOption = { value: string; label: string; count?: number; hint?: string; group?: string };
/** Headings for grouped options, in order; `empty` shows under a heading that has no options. */
export type MultiGroup = { key: string; label: string; empty?: string };

/** The field a filter opens from. `text` is the first pick or "All …"; `more` is how many picks follow it. */
export function FilterField({
  buttonRef,
  id,
  open,
  active,
  icon,
  text,
  more = 0,
  label,
  title,
  size = 'sm',
  invalid,
  onClick,
  className,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  id?: string;
  open: boolean;
  active: boolean;
  icon?: IconName;
  text: string;
  more?: number;
  /** Accessible name. */
  label: string;
  title?: string;
  size?: 'sm' | 'lg';
  invalid?: boolean;
  onClick: () => void;
  className?: string;
}) {
  const lg = size === 'lg';
  return (
    <button
      ref={buttonRef}
      id={id}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-invalid={invalid || undefined}
      aria-label={label}
      title={title}
      onClick={onClick}
      className={cx(
        'group flex w-full min-w-0 items-center gap-2 border text-left transition-[border-color,background-color,box-shadow,color] duration-150',
        lg ? 'h-9 rounded-7 px-2.5 text-135' : 'h-[30px] rounded-8 pl-2.5 pr-2 text-125',
        active ? 'border-accent-soft bg-accent-row text-accent-ink' : cx('border-control text-ink-2 hover:border-control-hover', lg ? 'bg-white' : 'bg-field'),
        invalid && !open && 'border-danger!',
        open && 'border-accent! shadow-focus-soft',
        className,
      )}
    >
      {icon && <Icon name={icon} size={13} className={cx('shrink-0 transition-colors', active ? 'text-accent' : 'text-ink-4')} />}
      <span className={cx('min-w-0 flex-1 truncate', active && 'font-medium')}>{text}</span>
      {more > 0 && <span className="num shrink-0 rounded-5 bg-accent px-1.5 text-105 font-semibold leading-[17px] text-white">+{more}</span>}
      <Icon name="chevDown" size={14} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
    </button>
  );
}

/** One tick row of a filter's list: box, label (with a muted second line), count on the right. */
export function FilterOption({ on, off, label, hint, count, title, role = 'option', onClick }: { on: boolean; off?: boolean; label: string; hint?: string; count?: ReactNode; title?: string; role?: 'option' | 'checkbox'; onClick: () => void }) {
  return (
    <button
      type="button"
      role={role}
      {...(role === 'option' ? { 'aria-selected': on } : { 'aria-checked': on })}
      aria-disabled={off || undefined}
      title={title}
      onClick={onClick}
      className={cx(
        'flex w-full items-center gap-2.5 rounded-7 px-2 text-left text-13 outline-none transition-colors focus-visible:bg-shell focus-visible:shadow-none',
        hint ? 'min-h-10 py-1.5' : 'h-8',
        on ? 'text-ink' : 'text-ink-2',
        off ? 'cursor-not-allowed opacity-40' : 'hover:bg-shell',
      )}
    >
      <span className={cx('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-4 border-[1.5px] transition-colors', on ? 'border-accent bg-accent text-white' : 'border-check bg-white text-transparent')}>
        <Icon name="check" size={10} strokeWidth={3} />
      </span>
      {hint ? (
        <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
          <span className={cx('truncate', on && 'font-medium')}>{label}</span>
          <span className="truncate text-115 text-ink-4">{hint}</span>
        </span>
      ) : (
        <span className={cx('min-w-0 flex-1 truncate', on && 'font-medium')}>{label}</span>
      )}
      {count !== undefined && <span className="num shrink-0 text-115 text-ink-4">{count}</span>}
    </button>
  );
}

/** The search box at the top of a filter's list. */
export function FilterSearch({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  return (
    <div className="shrink-0 border-b border-line p-1.5">
      <label className="flex h-9 items-center gap-2 rounded-7 border border-control bg-white px-2.5 text-ink-4 focus-within:border-accent focus-within:shadow-focus-soft">
        <Icon name="search" size={13} />
        <input data-autofocus data-dirty-ignore value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? `Search ${label.toLowerCase()}…`} aria-label={`Search ${label.toLowerCase()}`} className="w-full border-none bg-transparent text-13 text-ink outline-none placeholder:text-ink-4 focus-visible:shadow-none" />
      </label>
    </div>
  );
}

/** A quiet button in a filter's footer (Select all, Clear). */
export function FilterFootButton({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="h-7 rounded-6 px-2 text-12 font-medium text-ink-2 hover:bg-white hover:text-ink disabled:opacity-40">
      {children}
    </button>
  );
}

/** A filter's footer: its quiet buttons, then Done on the right. */
export function FilterFoot({ children, done = 'Done', onDone }: { children?: ReactNode; done?: string; onDone: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1 border-t border-line bg-subtle px-1.5 py-1.5">
      {children}
      <span className="flex-1" />
      <button type="button" onClick={onDone} className="h-7 rounded-6 bg-ink px-2.5 text-12 font-medium text-white hover:bg-ink-hover">
        {done}
      </button>
    </div>
  );
}

export function MultiSelect({
  label,
  allLabel,
  icon,
  options,
  value,
  onChange,
  size = 'sm',
  searchable,
  className,
  id,
  invalid,
  panelWidth,
  empty,
  prefix,
  groups,
  commitOnDone = size === 'sm',
  max,
}: {
  /** Accessible name, e.g. "Industry". */
  label: string;
  /** Shown when nothing is picked, e.g. "All industries". */
  allLabel: string;
  icon?: IconName;
  options: MultiOption[];
  value: string[];
  onChange: (v: string[]) => void;
  /** sm = 30px toolbar control · lg = 36px form field (same as Input). */
  size?: 'sm' | 'lg';
  /** Defaults to on when there are more than 6 options. */
  searchable?: boolean;
  className?: string;
  id?: string;
  /** Red border (form fields). */
  invalid?: boolean;
  /** Panel width in px; sm defaults to 264, lg to the trigger's width. */
  panelWidth?: number;
  /** Shown in the list when there are no options at all. */
  empty?: string;
  /** Names the filter once something is picked, e.g. "R1" → "R1: Selected". */
  prefix?: string;
  /** Group the list under headings (options carry `group`); each heading can select or clear its group. */
  groups?: MultiGroup[];
  /** Save once, on Done, instead of on every tick. On for a filter (sm), off for a form field (lg). */
  commitOnDone?: boolean;
  /** At most this many can be ticked (the rest grey out once it's reached). */
  max?: number;
}) {
  const [q, setQ] = useState('');
  // The ticks while the list is open (commitOnDone): saved on Done, dropped otherwise.
  const [draft, setDraft] = useState<string[] | null>(null);
  const cur = commitOnDone ? (draft ?? value) : value;
  const put = (v: string[]) => (commitOnDone ? setDraft(v) : onChange(v));
  const picked = new Set(cur);
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t) || !!o.hint?.toLowerCase().includes(t)) : options;
  }, [options, q]);
  const withSearch = searchable ?? options.length > 6;
  const active = value.length > 0;
  const full = max !== undefined && cur.length >= max;
  const toggle = (v: string) => (picked.has(v) ? put(cur.filter((x) => x !== v)) : !full && put([...cur, v]));
  const lg = size === 'lg';
  const row = (o: MultiOption) => {
    const on = picked.has(o.value);
    const off = full && !on;
    return <FilterOption key={o.value} on={on} off={off} label={o.label} hint={o.hint} count={o.count} title={off ? `Up to ${max} — untick one to pick another` : undefined} onClick={() => toggle(o.value)} />;
  };

  return (
    <Popover
      label={label}
      role="dialog"
      width={panelWidth ?? (lg ? undefined : 264)}
      trigger={({ open, toggle: flip, ref }) => (
        <FilterField
          buttonRef={ref}
          id={id}
          open={open}
          active={active}
          icon={icon}
          text={active ? `${prefix ? `${prefix}: ` : ''}${labelOf(value[0]!)}` : allLabel}
          more={value.length - 1}
          label={`${label}: ${active ? value.map(labelOf).join(', ') : allLabel}`}
          size={size}
          invalid={invalid}
          onClick={() => {
            setQ('');
            setDraft(null);
            flip();
          }}
          className={className}
        />
      )}
    >
      {(close) => (
        <>
          {withSearch && <FilterSearch value={q} onChange={setQ} label={label} />}
          <div role="listbox" aria-multiselectable="true" aria-label={label} className="max-h-[280px] min-h-0 flex-1 overflow-y-auto p-1">
            {groups ? (
              groups.map((g) => {
                const items = shown.filter((o) => o.group === g.key);
                if (q.trim() && !items.length) return null;
                const allOn = items.length > 0 && items.every((o) => picked.has(o.value));
                return (
                  <div key={g.key} role="group" aria-label={g.label} className="pb-1">
                    <div className="flex h-7 items-center gap-2 px-2 text-115 font-medium text-group">
                      <span className="min-w-0 flex-1 truncate">{g.label}</span>
                      <span className="num text-ink-4">{items.length}</span>
                      {items.length > 0 && max === undefined && (
                        <button
                          type="button"
                          onClick={() => put(allOn ? cur.filter((v) => !items.some((o) => o.value === v)) : [...new Set([...cur, ...items.map((o) => o.value)])])}
                          className="rounded-5 px-1 font-medium text-link hover:underline"
                        >
                          {allOn ? 'Clear' : 'Select all'}
                        </button>
                      )}
                    </div>
                    {items.length ? items.map(row) : <p className="px-2 pb-1.5 text-12 text-ink-4">{g.empty ?? 'None'}</p>}
                  </div>
                );
              })
            ) : shown.length ? (
              shown.map(row)
            ) : (
              <p className="px-2.5 py-6 text-center text-12 text-ink-4">{options.length ? 'No matches' : (empty ?? 'Nothing to choose yet')}</p>
            )}
          </div>
          <FilterFoot
            onDone={() => {
              if (commitOnDone && draft && (draft.length !== value.length || draft.some((v) => !value.includes(v)))) onChange(draft);
              setDraft(null);
              close();
            }}
          >
            {max === undefined ? (
              <FilterFootButton disabled={!shown.length} onClick={() => put([...new Set([...cur, ...shown.map((o) => o.value)])])}>Select all</FilterFootButton>
            ) : (
              <span className={cx('num px-2 text-12 font-medium', full ? 'text-accent-ink' : 'text-ink-3')}>
                {Math.min(cur.length, max)} of {max} picked
              </span>
            )}
            <FilterFootButton disabled={!cur.length} onClick={() => put([])}>Clear</FilterFootButton>
          </FilterFoot>
        </>
      )}
    </Popover>
  );
}
