'use client';

/**
 * Searchable single choice for a form field (36px, like Select): a field-like trigger opening a list with a search box,
 * options under group headings (an option may sit under several). Type to filter, ↑ ↓ to move, Enter or a click picks.
 */
import { useMemo, useState } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Popover } from './Popover';

/** `groups` = the headings it's listed under (none = listed once, before any heading); `hint` is a muted second line. */
export type SearchOption = { value: string; label: string; hint?: string; groups?: string[] };

export function SearchSelect({
  id,
  label,
  value,
  onChange,
  options,
  groups,
  placeholder = 'Select',
  invalid,
  disabled,
}: {
  id?: string;
  /** Accessible name, e.g. "Role". */
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: SearchOption[];
  /** Heading order; options list under each of their `groups`. */
  groups?: string[];
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [q, setQ] = useState('');
  const picked = options.find((o) => o.value === value);
  // A search matches an option's name (or hint) — or a heading, which then lists all of its options.
  const sections = useMemo(() => {
    const t = q.trim().toLowerCase();
    const hit = (o: SearchOption) => !t || o.label.toLowerCase().includes(t) || !!o.hint?.toLowerCase().includes(t);
    const loose = options.filter((o) => !o.groups?.length && hit(o));
    const named = (groups ?? []).map((g) => ({ key: g, items: options.filter((o) => o.groups?.includes(g) && (hit(o) || (!!t && g.toLowerCase().includes(t)))) })).filter((s) => s.items.length);
    return [...(loose.length ? [{ key: '', items: loose }] : []), ...named];
  }, [options, groups, q]);
  const first = sections[0]?.items[0];

  return (
    <Popover
      label={label}
      role="listbox"
      trigger={({ open, toggle, ref }) => (
        <button
          ref={ref}
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-label={`${label}: ${picked?.label ?? placeholder}`}
          onClick={() => {
            setQ('');
            toggle();
          }}
          className={cx(
            'flex h-9 w-full min-w-0 items-center gap-2 rounded-7 border bg-white px-2.5 text-left text-135 transition-[border-color,box-shadow] duration-100 disabled:bg-subtle disabled:text-ink-3',
            open ? 'border-accent shadow-focus-soft' : invalid ? 'border-danger' : 'border-control hover:border-control-hover',
          )}
        >
          <span className={cx('min-w-0 flex-1 truncate', picked ? 'text-ink' : 'text-ink-4')}>{picked?.label ?? placeholder}</span>
          <Icon name="chevDown" size={14} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
        </button>
      )}
    >
      {(close) => {
        const pick = (v: string) => (onChange(v), close());
        return (
          <>
            <div className="shrink-0 border-b border-line p-1.5">
              <label className="flex h-9 items-center gap-2 rounded-7 border border-control bg-white px-2.5 text-ink-4 focus-within:border-accent focus-within:shadow-focus-soft">
                <Icon name="search" size={13} />
                <input
                  data-dirty-ignore
                  data-autofocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter takes the first match.
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (first) pick(first.value);
                    }
                  }}
                  placeholder={`Search ${label.toLowerCase()}…`}
                  aria-label={`Search ${label.toLowerCase()}`}
                  className="w-full border-none bg-transparent text-13 text-ink outline-none placeholder:text-ink-4 focus-visible:shadow-none"
                />
              </label>
            </div>
            <div className="max-h-[320px] min-h-0 flex-1 overflow-y-auto p-1">
              {sections.length ? (
                sections.map((s) => (
                  <div key={s.key || '_'} role="group" aria-label={s.key || undefined} className="pb-1">
                    {/* The heading stands out (bigger, bold, on a band) and stays in view while its options scroll. */}
                    {s.key && <div className="sticky top-0 z-[1] -mx-1 mb-0.5 flex h-8 items-center bg-subtle px-3 text-13 font-bold tracking-[-.005em] text-ink">{s.key}</div>}
                    {s.items.map((o) => {
                      const on = o.value === value;
                      return (
                        <button
                          key={`${s.key}:${o.value}`}
                          type="button"
                          role="option"
                          aria-selected={on}
                          onClick={() => pick(o.value)}
                          className={cx(
                            // Under a heading, indented one step so it reads as part of it.
                            'flex w-full items-center gap-2 rounded-7 pr-2! text-left text-13 outline-none transition-colors hover:bg-shell focus-visible:bg-shell',
                            s.key ? 'pl-[28px]!' : 'pl-2!',
                            o.hint ? 'min-h-10 py-1.5' : 'h-8',
                            on ? 'font-medium text-accent-ink' : 'text-ink-2',
                          )}
                        >
                          <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
                            <span className="truncate">{o.label}</span>
                            {o.hint && <span className="truncate text-115 text-ink-4">{o.hint}</span>}
                          </span>
                          {on && <Icon name="check" size={13} strokeWidth={2.6} className="shrink-0 text-accent" />}
                        </button>
                      );
                    })}
                  </div>
                ))
              ) : (
                <p className="px-2.5 py-6 text-center text-12 text-ink-4">No matches</p>
              )}
            </div>
          </>
        );
      }}
    </Popover>
  );
}
