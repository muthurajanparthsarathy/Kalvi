'use client';

/**
 * A name from a Settings → Dynamic fields list (Role names, Degrees, Departments, Hall names), searchable. Names already in use show
 * with their hint ("Already a role") and can't be picked again; a name typed that isn't in the list can still be used —
 * the server adds it to the list when the role / degree / department / hall is saved, so every name lives in Dynamic fields.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Popover } from './Popover';
import { SearchInput } from './Input';
import styles from './NamePicker.module.css';

export type NameKind = 'role_name' | 'degree_name' | 'department_name' | 'hall_name';
const LIST: Record<NameKind, string> = { role_name: 'Role names', degree_name: 'Degrees', department_name: 'Departments', hall_name: 'Hall names' };
/** Where the list lives in Settings → Dynamic fields, when it's not a tab of its own. */
const WHERE: Partial<Record<NameKind, string>> = { hall_name: 'Hall → Hall names' };
const key = (s: string) => s.trim().toLowerCase();

export function NamePicker({
  id,
  labelId,
  kind,
  noun,
  value,
  onChange,
  taken,
  placeholder,
  invalid,
  className,
  category,
}: {
  id?: string;
  /** The field label's id, for screen readers. */
  labelId?: string;
  kind: NameKind;
  /** "role name", "degree", "department" — used in "Use “X” as a new …". */
  noun: string;
  value: string;
  onChange: (v: string) => void;
  /** Names already in use (lower-case) → why they can't be picked, e.g. "Already a role". */
  taken?: Map<string, string>;
  placeholder: string;
  invalid?: boolean;
  className?: string;
  /** Role names: only this category's (module's) names. */
  category?: string;
}) {
  const names = useQuery({
    queryKey: ['fields', 'options', kind, category ?? ''],
    queryFn: () => api.get<{ items: string[] }>('/fields/options', category ? { kind, category } : { kind }),
    staleTime: 30_000,
  });
  const [search, setSearch] = useState('');
  const all = names.data?.items ?? [];
  const t = key(search);
  const shown = t ? all.filter((n) => key(n).includes(t)) : all;
  const exact = all.some((n) => key(n) === t);
  const fresh = !!value && !!names.data && !all.some((n) => key(n) === key(value));
  const blocked = (n: string) => taken?.get(key(n));
  // Free names first, then the ones already in use.
  const ordered = [...shown.filter((n) => !blocked(n)), ...shown.filter((n) => blocked(n))];
  return (
    <Popover
      label={LIST[kind]}
      role="listbox"
      trigger={({ open, toggle, ref }) => (
        <button
          ref={ref}
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-labelledby={labelId}
          onClick={toggle}
          className={cx(styles.picker, open && styles.open, invalid && styles.invalid, className)}
        >
          {value ? <span className={styles.value}>{value}</span> : <span className={cx(styles.value, styles.placeholder)}>{placeholder}</span>}
          {fresh && <span className={styles.tag}>New name</span>}
          <Icon name="chevDown" size={14} className="text-ink-4" />
        </button>
      )}
    >
      {(close) => {
        const choose = (v: string) => {
          onChange(v.trim());
          setSearch('');
          close();
        };
        return (
          <div className={styles.panel}>
            {/* Enter takes what was typed (or the list's name it matches). */}
            <div
              className={styles.search}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && t.length >= 2 && !taken?.has(t)) {
                  e.preventDefault();
                  choose(exact ? all.find((n) => key(n) === t)! : search);
                }
              }}
            >
              <SearchInput autoFocus value={search} onChange={setSearch} label={`Search or type a ${noun}`} placeholder={`Search, or type a new ${noun}`} className="h-8" />
            </div>
            <div className={styles.list}>
              {t.length >= 2 && !exact && !taken?.has(t) && (
                <button type="button" role="option" aria-selected={false} className={cx(styles.option, styles.optionNew)} onClick={() => choose(search)}>
                  <Icon name="plus" size={14} />
                  Use “{search.trim()}” as a new {noun}
                </button>
              )}
              {t.length >= 2 && taken?.has(t) && <div className={styles.empty}>“{search.trim()}” — {taken.get(t)!.toLowerCase()}.</div>}
              {!names.data ? (
                <div className={styles.empty}>Loading {LIST[kind].toLowerCase()}…</div>
              ) : !ordered.length && !t ? (
                <div className={styles.empty}>Nothing in the list yet — type a name above, or add them in Settings → Dynamic fields.</div>
              ) : (
                ordered.map((n) => {
                  const why = blocked(n);
                  const on = key(n) === key(value);
                  return (
                    <button key={n} type="button" role="option" aria-selected={on} aria-disabled={(!!why && !on) || undefined} className={cx(styles.option, on && styles.optionOn)} onClick={() => (!why || on) && choose(n)}>
                      <Icon name="check" size={13} className={on ? 'text-accent' : 'opacity-0'} />
                      <span className={styles.optionText}>{n}</span>
                      {why && !on && <span className={styles.optionHint}>{why}</span>}
                    </button>
                  );
                })
              )}
            </div>
            <div className={styles.foot}>From Settings → Dynamic fields → {WHERE[kind] ?? LIST[kind]}</div>
          </div>
        );
      }}
    </Popover>
  );
}
