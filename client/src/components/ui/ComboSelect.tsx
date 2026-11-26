'use client';

/**
 * Searchable dropdown for Dynamic-field values: type to filter, pick one (or several with `multiple`),
 * or add a name that isn't in the list via “Custom…”. Values are plain strings.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useClickOutside } from './overlay';

type Props = {
  id?: string;
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  multiple?: boolean;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  /** Shown under the list, e.g. “Manage the list in Settings → Dynamic fields”. */
  footer?: React.ReactNode;
  noun?: string;
};

export function ComboSelect({ id, options, value, onChange, multiple, placeholder = 'Select', invalid, disabled, footer, noun = 'value' }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [customMode, setCustomMode] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setQ('');
    setCustomMode(false);
  }, []);
  useClickOutside(box, open, close);

  const lower = (s: string) => s.trim().toLowerCase();
  const has = (v: string) => value.some((x) => lower(x) === lower(v));
  const filtered = useMemo(() => {
    const t = lower(q);
    return t ? options.filter((o) => lower(o).includes(t)) : options;
  }, [options, q]);
  const exact = options.some((o) => lower(o) === lower(q)) || value.some((x) => lower(x) === lower(q));
  const customs = value.filter((v) => !options.some((o) => lower(o) === lower(v)));

  const pick = (v: string) => {
    const name = v.trim();
    if (!name) return;
    if (multiple) onChange(has(name) ? value.filter((x) => lower(x) !== lower(name)) : [...value, name]);
    else {
      onChange([name]);
      close();
    }
    setQ('');
    setCustomMode(false);
  };
  const openBox = () => {
    if (disabled) return;
    setOpen(true);
    setTimeout(() => search.current?.focus(), 0);
  };

  return (
    <div ref={box} className="relative">
      <div
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        tabIndex={disabled ? -1 : 0}
        onClick={openBox}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault();
            openBox();
          }
        }}
        className={cx(
          'flex min-h-9 w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-7 border bg-white py-1 pl-2.5 pr-8 text-135 transition-[border-color,box-shadow]',
          invalid ? 'border-danger' : open ? 'border-accent shadow-focus-soft' : 'border-control hover:border-control-hover',
          disabled && 'cursor-not-allowed bg-subtle text-ink-3',
        )}
      >
        {multiple && value.length ? (
          value.map((v) => (
            <span key={v} className="inline-flex h-6 items-center gap-1 rounded-6 bg-shell pl-2 pr-1 text-12 font-medium">
              {v}
              {customs.includes(v) && <span className="text-11 font-normal text-ink-4">custom</span>}
              <button
                type="button"
                aria-label={`Remove ${v}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(value.filter((x) => x !== v));
                }}
                className="inline-flex h-4 w-4 items-center justify-center rounded-4 text-ink-4 hover:bg-white hover:text-ink"
              >
                <Icon name="x" size={10} />
              </button>
            </span>
          ))
        ) : !multiple && value[0] ? (
          <span className="truncate">
            {value[0]}
            {customs.includes(value[0]) && <span className="ml-1.5 text-11 text-ink-4">custom</span>}
          </span>
        ) : (
          <span className="text-ink-4">{placeholder}</span>
        )}
        <Icon name="chevDown" size={14} className={cx('pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4 transition-transform', open && 'rotate-180')} />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-[60] mt-1.5 flex animate-pop flex-col overflow-hidden rounded-10 border border-card bg-white shadow-[0_12px_32px_rgba(0,0,0,.16)]">
          <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2">
            <Icon name={customMode ? 'plus' : 'search'} size={14} className="text-ink-4" />
            <input
              ref={search}
              data-dirty-ignore
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  close();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!customMode && filtered.length === 1) pick(filtered[0]!);
                  else if (q.trim()) pick(q);
                }
              }}
              placeholder={customMode ? `Type the ${noun} name, then press Enter` : `Search ${noun}…`}
              className="h-7 flex-1 bg-transparent text-13 outline-none placeholder:text-ink-4"
              maxLength={80}
            />
          </div>
          {!customMode && (
            <ul role="listbox" aria-multiselectable={multiple} className="max-h-60 overflow-y-auto p-1">
              {filtered.map((o) => {
                const on = has(o);
                return (
                  <li key={o}>
                    <button type="button" role="option" aria-selected={on} onClick={() => pick(o)} className={cx('flex h-8 w-full items-center gap-2 rounded-7 px-2.5 text-left text-13 hover:bg-shell', on && 'font-medium')}>
                      {multiple ? (
                        <span className={cx('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-4 border', on ? 'border-ink bg-ink text-white' : 'border-control-hover')}>{on && <Icon name="check" size={10} strokeWidth={3} />}</span>
                      ) : (
                        <Icon name="check" size={13} className={cx('shrink-0', on ? 'text-ink' : 'text-transparent')} />
                      )}
                      <span className="truncate">{o}</span>
                    </button>
                  </li>
                );
              })}
              {!filtered.length && <li className="px-2.5 py-2 text-12 text-ink-3">No {noun} matches “{q}”.</li>}
            </ul>
          )}
          <div className="flex flex-col border-t border-line-soft p-1">
            {q.trim() && !exact ? (
              <button type="button" onClick={() => pick(q)} className="flex h-8 items-center gap-2 rounded-7 px-2.5 text-left text-13 text-link hover:bg-shell">
                <Icon name="plus" size={13} /> Add “{q.trim()}” as custom
              </button>
            ) : !customMode ? (
              <button
                type="button"
                onClick={() => {
                  setCustomMode(true);
                  setQ('');
                  setTimeout(() => search.current?.focus(), 0);
                }}
                className="flex h-8 items-center gap-2 rounded-7 px-2.5 text-left text-13 hover:bg-shell"
              >
                <Icon name="edit" size={13} className="text-ink-3" /> Custom… <span className="text-12 text-ink-4">type another {noun}</span>
              </button>
            ) : (
              <span className="px-2.5 py-1.5 text-12 text-ink-3">Press Enter to add it.</span>
            )}
            {footer && <div className="px-2.5 pb-1 pt-1.5 text-11 text-ink-4">{footer}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
