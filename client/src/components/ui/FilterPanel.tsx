'use client';

/**
 * “Filter” button → a panel of dropdowns (one per field), plus removable tokens for what's active.
 * Values are a plain record: field key → chosen value ('' = all).
 * Counts are faceted: each option counts the rows that match every OTHER active filter, so the numbers
 * move as filters are picked; options that would give no rows show (0) and can't be picked.
 */
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Select } from './Input';
import { FilterToken, Menu } from './Nav';

/** `count` (how many rows have this value) shows in the dropdown, not in the token. */
export type FilterDef = { key: string; label: string; options: Array<{ value: string; label: string; count?: number }> };
export type FilterValue = Record<string, string>;

export function activeFilters(v: FilterValue) {
  return Object.values(v).filter(Boolean).length;
}

export function FilterButton({ defs, value, onChange, align = 'right', className }: { defs: FilterDef[]; value: FilterValue; onChange: (v: FilterValue) => void; align?: 'left' | 'right'; className?: string }) {
  const n = activeFilters(value);
  const shown = defs.filter((d) => d.options.length > 0);
  return (
    <Menu
      align={align}
      className="w-[300px] p-0"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className={cx('inline-flex h-8 items-center gap-1.5 rounded-7 border bg-white px-3 text-13 font-medium hover:bg-hover', n ? 'border-ink text-ink' : 'border-control text-ink-2', className)}
        >
          <Icon name="filter" size={14} />
          Filter
          {n > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ink px-1 font-mono text-11 text-white">{n}</span>}
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className="flex flex-col gap-3 p-3.5">
            {shown.map((d) => (
              <label key={d.key} className="flex flex-col gap-1">
                <span className="text-12 font-medium text-ink-2">{d.label}</span>
                <Select value={value[d.key] ?? ''} onChange={(e) => onChange({ ...value, [d.key]: e.target.value })} className="h-8">
                  <option value="">All</option>
                  {d.options.map((o) => (
                    <option key={o.value} value={o.value} disabled={o.count === 0 && value[d.key] !== o.value}>
                      {o.count != null ? `${o.label} (${o.count})` : o.label}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
            {!shown.length && <span className="text-13 text-ink-3">Nothing to filter yet.</span>}
          </div>
          <div className="flex items-center justify-between border-t border-line-soft px-3.5 py-2.5">
            <button type="button" disabled={!n} onClick={() => onChange(Object.fromEntries(defs.map((d) => [d.key, ''])))} className="text-13 text-ink-3 hover:text-ink disabled:opacity-40">
              Clear all
            </button>
            <button type="button" onClick={close} className="h-7 rounded-7 bg-ink px-3 text-13 font-medium text-white">
              Done
            </button>
          </div>
        </div>
      )}
    </Menu>
  );
}

/** “Filter” button that shows / hides an inline FilterGrid (instead of a dropdown). */
export function FilterToggle({ open, count, onClick, className }: { open: boolean; count: number; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cx('inline-flex h-8 items-center gap-1.5 rounded-7 border px-3 text-13 font-medium hover:bg-hover', open || count ? 'border-ink text-ink' : 'border-control bg-white text-ink-2', open ? 'bg-subtle' : 'bg-white', className)}
    >
      <Icon name="filter" size={14} />
      Filter
      {count > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ink px-1 font-mono text-11 text-white">{count}</span>}
      <Icon name="chevDown" size={12} className={cx('text-ink-4 transition-transform', open && 'rotate-180')} />
    </button>
  );
}

/** Every filter laid out on the page — one labelled dropdown per field, in a responsive grid. */
export function FilterGrid({ defs, value, onChange, onHide, className }: { defs: FilterDef[]; value: FilterValue; onChange: (v: FilterValue) => void; onHide?: () => void; className?: string }) {
  const n = activeFilters(value);
  const shown = defs.filter((d) => d.options.length > 0 || value[d.key]);
  return (
    <section aria-label="Filters" className={cx('flex flex-col gap-3 rounded-12 border border-card bg-white p-4', className)}>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-x-3 gap-y-2.5">
        {shown.map((d) => (
          <label key={d.key} className="flex min-w-0 flex-col gap-1">
            <span className={cx('text-12 font-medium', value[d.key] ? 'text-ink' : 'text-ink-3')}>{d.label}</span>
            <Select value={value[d.key] ?? ''} onChange={(e) => onChange({ ...value, [d.key]: e.target.value })} className={cx('h-8', value[d.key] && '[&>select]:border-ink')}>
              <option value="">All</option>
              {d.options.map((o) => (
                <option key={o.value} value={o.value} disabled={o.count === 0 && value[d.key] !== o.value}>
                  {o.count != null ? `${o.label} (${o.count})` : o.label}
                </option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3 border-t border-line-soft pt-3 text-13">
        <span className="text-ink-3">{n ? `${n} filter${n === 1 ? '' : 's'} applied` : 'No filters applied'}</span>
        <span className="flex-1" />
        <button type="button" disabled={!n} onClick={() => onChange(Object.fromEntries(defs.map((d) => [d.key, ''])))} className="text-link hover:underline disabled:text-ink-4 disabled:no-underline">
          Clear all
        </button>
        {onHide && (
          <button type="button" onClick={onHide} className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
            Hide filters
            <Icon name="chevDown" size={12} className="rotate-180" />
          </button>
        )}
      </div>
    </section>
  );
}

/** The active filters as removable tokens ("Degree is B.E. ×"). */
export function FilterTokens({ defs, value, onChange }: { defs: FilterDef[]; value: FilterValue; onChange: (v: FilterValue) => void }) {
  return (
    <>
      {defs
        .filter((d) => value[d.key])
        .map((d) => (
          <FilterToken key={d.key} field={d.label} value={d.options.find((o) => o.value === value[d.key])?.label ?? value[d.key]} onRemove={() => onChange({ ...value, [d.key]: '' })} />
        ))}
    </>
  );
}

// ───────────────────────────── Faceted filtering (client-side lists) ─────────────────────────────

type Getter<T> = (r: T) => string | string[] | null | undefined;
/** One filter field: how to read its value(s) from a row, its option labels and (optionally) a fixed order. */
export type FacetSpec<T> = { key: string; label: string; get: Getter<T>; labelOf?: (value: string, row: T) => string; order?: string[] };
const valuesOf = (v: string | string[] | null | undefined) => (v == null || v === '' || v === '—' ? [] : Array.isArray(v) ? v : [v]);
function passes<T>(r: T, value: FilterValue, specs: FacetSpec<T>[], skip?: string) {
  return specs.every((s) => s.key === skip || !value[s.key] || valuesOf(s.get(r)).includes(value[s.key]!));
}
/** Rows matching every active filter (a field may hold several values, e.g. the companies a student attended). */
export function facetFilter<T>(rows: T[], value: FilterValue, specs: FacetSpec<T>[]) {
  return rows.filter((r) => passes(r, value, specs));
}
/** Filter definitions whose counts follow the other active filters (options come from all rows, so they stay put). */
export function facetDefs<T>(rows: T[], value: FilterValue, specs: FacetSpec<T>[]): FilterDef[] {
  return specs.map((s) => {
    const labels = new Map<string, string>();
    for (const r of rows) for (const v of valuesOf(s.get(r))) if (!labels.has(v)) labels.set(v, s.labelOf ? s.labelOf(v, r) : v);
    const counts = new Map<string, number>();
    for (const r of rows) if (passes(r, value, specs, s.key)) for (const v of new Set(valuesOf(s.get(r)))) counts.set(v, (counts.get(v) ?? 0) + 1);
    const keys = s.order ? s.order.filter((k) => labels.has(k)) : [...labels.keys()].sort((a, b) => labels.get(a)!.localeCompare(labels.get(b)!, undefined, { numeric: true }));
    return { key: s.key, label: s.label, options: keys.map((k) => ({ value: k, label: labels.get(k)!, count: counts.get(k) ?? 0 })) };
  });
}

/** Rows matching every active filter; `get` reads each field's value from a row. */
export function applyFilters<T>(rows: T[], v: FilterValue, get: Record<string, (r: T) => string | null | undefined>) {
  const on = Object.entries(v).filter(([k, x]) => x && get[k]);
  return on.length ? rows.filter((r) => on.every(([k, x]) => get[k]!(r) === x)) : rows;
}

/** Options from the values present in a list ("B.E.", "M.E." …) with how many rows have each, sorted. */
export function distinct<T>(rows: T[], pick: (r: T) => string | null | undefined) {
  const n = new Map<string, number>();
  for (const r of rows) {
    const v = pick(r);
    if (v && v !== '—') n.set(v, (n.get(v) ?? 0) + 1);
  }
  return [...n.keys()].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v, count: n.get(v)! }));
}
