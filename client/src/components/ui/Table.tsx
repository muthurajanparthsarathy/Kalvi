'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Checkbox } from './Controls';
import { Skeleton } from './Feedback';

export type Column<T> = {
  key: string;
  header: ReactNode;
  /** CSS grid track, e.g. "minmax(0,1.6fr)" or "90px" */
  width: string;
  render: (row: T, ctx: { focused: boolean; selected: boolean; open: () => void }) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right';
  /** Hidden when the table is too narrow to show every column. */
  hideOnMobile?: boolean;
  className?: string;
};

export type TableProps<T> = {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  label: string;
  loading?: boolean;
  skeletonRows?: number;
  rowHeight?: number;
  /** Multi-select */
  selected?: Set<string>;
  onSelectedChange?: (next: Set<string>) => void;
  /** Row inspector: focused row */
  focusedKey?: string | null;
  onFocusRow?: (row: T) => void;
  /** A plain click — when set, clicking a row does this instead of focusing it (keys still focus). */
  onRowClick?: (row: T) => void;
  onOpenRow?: (row: T) => void;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (key: string) => void;
  empty?: ReactNode;
  className?: string;
  rowClassName?: (row: T) => string | undefined;
  stickyTop?: number;
};

/** 40/48px rows · hairlines · sticky header · selection · focused row for an inspector · J/K/X keys. */
export function Table<T>({
  columns,
  rows,
  rowKey,
  label,
  loading,
  skeletonRows = 8,
  rowHeight = 48,
  selected,
  onSelectedChange,
  focusedKey,
  onFocusRow,
  onRowClick,
  onOpenRow,
  sort,
  onSort,
  empty,
  className,
  rowClassName,
  stickyTop = 0,
}: TableProps<T>) {
  const selectable = !!selected && !!onSelectedChange;
  const containerRef = useRef<HTMLDivElement>(null);
  // Fit the table to its own width (not the window): drop optional columns when the full set
  // doesn't fit, and scroll sideways only if even the compact set doesn't.
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Also re-measure after renders (e.g. a side panel opening), in case the observer hasn't fired yet.
  useEffect(() => {
    const w = containerRef.current?.clientWidth;
    if (w != null && w !== width) setWidth(w);
  });
  let shown = columns;
  if (width != null) {
    // Drop optional columns right-to-left until the rest fit.
    for (let i = columns.length - 1; i >= 0 && minWidthOf(shown, selectable) > width; i--) {
      if (columns[i]!.hideOnMobile) shown = shown.filter((c) => c !== columns[i]);
    }
  }
  const minCompact = minWidthOf(shown, selectable);
  const tight = width != null && width < minCompact;
  const gridStyle = { gridTemplateColumns: (selectable ? '34px ' : '') + shown.map((c) => c.width).join(' ') } as CSSProperties;
  const grid = 'grid items-center gap-2.5';

  const keys = rows.map(rowKey);
  const allOn = selectable && rows.length > 0 && keys.every((k) => selected!.has(k));
  const someOn = selectable && keys.some((k) => selected!.has(k));

  const toggle = useCallback(
    (k: string) => {
      if (!selected || !onSelectedChange) return;
      const next = new Set(selected);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      onSelectedChange(next);
    },
    [selected, onSelectedChange],
  );

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('input,textarea,select')) return;
    if (!rows.length) return;
    const idx = focusedKey ? keys.indexOf(focusedKey) : -1;
    const move = (d: number) => {
      const n = Math.max(0, Math.min(rows.length - 1, idx + d));
      onFocusRow?.(rows[n]!);
      e.preventDefault();
    };
    if (e.key === 'j' || e.key === 'ArrowDown') move(1);
    else if (e.key === 'k' || e.key === 'ArrowUp') move(-1);
    else if (e.key === 'x' && focusedKey) {
      toggle(focusedKey);
      e.preventDefault();
    } else if (e.key === 'Enter' && focusedKey && idx >= 0) {
      onOpenRow?.(rows[idx]!);
    }
  };

  // Keep the focused row in view.
  useEffect(() => {
    if (!focusedKey || !containerRef.current) return;
    const el = containerRef.current.querySelector<HTMLElement>(`[data-row="${CSS.escape(focusedKey)}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [focusedKey]);

  return (
    <div ref={containerRef} role="grid" aria-label={label} aria-busy={loading || undefined} aria-rowcount={rows.length} tabIndex={0} onKeyDown={onKey} className={cx('outline-none', tight && 'overflow-x-auto', className)}>
      <div style={tight ? { minWidth: minCompact } : undefined}>
      <div
        role="row"
        style={{ ...gridStyle, top: stickyTop }}
        className={cx(grid, 'sticky z-[1] h-[34px] border-b border-hairline bg-white pl-3.5 pr-5 text-12 font-medium text-ink-3')}
      >
        {selectable && (
          <span role="columnheader">
            <Checkbox
              label="Select all"
              checked={allOn}
              indeterminate={!allOn && someOn}
              onChange={() => {
                const next = new Set(selected);
                if (allOn) keys.forEach((k) => next.delete(k));
                else keys.forEach((k) => next.add(k));
                onSelectedChange!(next);
              }}
            />
          </span>
        )}
        {shown.map((c) => {
          const active = sort?.key === c.key;
          return (
            <span
              key={c.key}
              role="columnheader"
              aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
              className={cx(c.align === 'right' && 'text-right', 'min-w-0 truncate')}
            >
              {c.sortable && onSort ? (
                <button type="button" onClick={() => onSort(c.key)} className={cx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}>
                  {c.header}
                  {active && <Icon name={sort!.dir === 'asc' ? 'chevDown' : 'chevDown'} size={12} style={{ transform: sort!.dir === 'asc' ? 'rotate(180deg)' : undefined }} />}
                </button>
              ) : (
                c.header
              )}
            </span>
          );
        })}
      </div>

      {loading
        ? Array.from({ length: skeletonRows }, (_, i) => (
            <div key={i} style={{ ...gridStyle, height: rowHeight }} className={cx(grid, 'border-b border-line-soft pl-3.5 pr-5')}>
              {selectable && <span className="h-4 w-4 rounded-4 border-[1.5px] border-check opacity-40" />}
              {shown.map((c, ci) => (
                <span key={c.key} className="flex items-center gap-2.5">
                  {ci === 0 && <Skeleton w={24} h={24} round />}
                  <Skeleton w={ci === 0 ? 140 - (i % 3) * 20 : 60 + ((i + ci) % 3) * 20} />
                </span>
              ))}
            </div>
          ))
        : rows.map((row) => {
            const k = rowKey(row);
            const isSel = !!selected?.has(k);
            const isFoc = focusedKey === k;
            const open = () => onFocusRow?.(row);
            return (
              <div
                key={k}
                role="row"
                data-row={k}
                aria-selected={isSel || isFoc}
                onClick={() => (onRowClick ? onRowClick(row) : onFocusRow?.(row))}
                onDoubleClick={() => onOpenRow?.(row)}
                style={{ ...gridStyle, height: rowHeight }}
                className={cx(
                  grid,
                  'border-b border-line-soft pl-3.5 pr-5 text-13 transition-colors duration-100',
                  (onFocusRow || onRowClick) && 'cursor-pointer',
                  isFoc ? 'bg-accent-row shadow-[inset_2px_0_0_#1D5D52]' : isSel ? 'bg-accent-sel' : 'hover:bg-subtle',
                  rowClassName?.(row),
                )}
              >
                {selectable && (
                  <span role="gridcell">
                    <Checkbox label="Select row" checked={isSel} onChange={() => toggle(k)} />
                  </span>
                )}
                {shown.map((c) => (
                  <span key={c.key} role="gridcell" className={cx('min-w-0 [&>.truncate]:block', c.align === 'right' && 'text-right', c.className)}>
                    {c.render(row, { focused: isFoc, selected: isSel, open })}
                  </span>
                ))}
              </div>
            );
          })}

      </div>
      {!loading && rows.length === 0 && empty}
    </div>
  );
}

/**
 * Smallest width a column set needs: fixed tracks, plus enough room that every flexible
 * (fr) track gets its minmax() minimum (100px when it has none, so text stays readable),
 * plus gaps and row padding.
 */
function minWidthOf(cols: Array<{ width: string }>, selectable: boolean) {
  let fixed = selectable ? 34 : 0;
  let frTotal = 0;
  let unit = 0; // smallest 1fr size that satisfies every flexible track
  for (const c of cols) {
    const w = c.width.replace(/\s+/g, '');
    const px = /^(\d+(?:\.\d+)?)px$/.exec(w);
    const flex = /^(?:minmax\((\d+(?:\.\d+)?)(?:px)?,)?(\d*\.?\d+)fr\)?$/.exec(w);
    if (px) fixed += Number(px[1]);
    else if (flex) {
      const fr = Number(flex[2]);
      frTotal += fr;
      unit = Math.max(unit, (Number(flex[1] ?? 0) || 100) / fr);
    } else fixed += 100;
  }
  const n = cols.length + (selectable ? 1 : 0);
  return fixed + unit * frTotal + Math.max(0, n - 1) * 10 + 34;
}

/** Person cell: avatar + name + mono sub line, as a real button. */
export function PersonCell({ initials, name, sub, onOpen, focused }: { initials: string; name: ReactNode; sub?: ReactNode; onOpen?: () => void; focused?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.();
      }}
      className="flex h-full min-w-0 items-center gap-2.5 rounded-6 text-left"
      aria-label={typeof name === 'string' ? `Open ${name}` : undefined}
    >
      <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-10 font-semibold', focused ? 'bg-accent-soft text-accent' : 'bg-shell text-ink-2')}>{initials}</span>
      <span className="flex min-w-0 flex-col leading-[1.3]">
        <span className="truncate font-medium">{name}</span>
        {sub && <span className="mono truncate text-115 text-ink-3">{sub}</span>}
      </span>
    </button>
  );
}

/** Pagination footer. */
export function Pager({
  page,
  pageCount,
  total,
  shown,
  from,
  onPage,
  hint,
}: {
  page: number;
  pageCount: number;
  total: number;
  shown: number;
  /** The first row's number on this page — then it reads "6–10 of 24". */
  from?: number;
  onPage: (p: number) => void;
  hint?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3 text-12 font-medium text-ink-3">
      <span className="num">
        {from !== undefined && shown > 0 ? `${from.toLocaleString('en-IN')}–${(from + shown - 1).toLocaleString('en-IN')}` : shown.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
      </span>
      {hint && <span className="max-[900px]:hidden">{hint}</span>}
      <span className="flex items-center gap-1">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="inline-flex h-7 w-7 items-center justify-center rounded-7 hover:bg-shell disabled:opacity-35">
          <Icon name="chevLeft" size={14} />
        </button>
        <span className="num px-1">
          {page} / {pageCount}
        </span>
        <button type="button" disabled={page >= pageCount} onClick={() => onPage(page + 1)} aria-label="Next page" className="inline-flex h-7 w-7 items-center justify-center rounded-7 hover:bg-shell disabled:opacity-35">
          <Icon name="chevRight" size={14} />
        </button>
      </span>
    </div>
  );
}
