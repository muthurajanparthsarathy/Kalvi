'use client';

/**
 * Small charts for dashboards (Hall booking → Dashboard, Placement → Analytics), drawn in plain HTML: a card to hold
 * one; columns over time; ranked bars; one bar split into parts (with its legend and counts); grouped columns that
 * compare a few series. One series wears the accent; several wear the fixed, colour-blind-checked SERIES colours in
 * order, always with a legend and the numbers on hover — text stays in the ink colours. And a plain table whose rows
 * can open something.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Icon } from '@/lib/icons';
import { Tabs } from './Nav';
import { Skeleton } from './Feedback';
import { cx, fmt } from '@/lib/format';

/** One series. */
export const ACCENT = '#1d5d52';
/** Several series, always in this order (checked for colour-blind safety as a set; the first three in any pairing). */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e34948'] as const;
/** 4 → 4, 7 → 10, 23 → 25, 140 → 200: a clean top for an axis. */
export const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const k = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * k).find((x) => x >= v) ?? 10 * k;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function ChartCard({ title, sub, action, className, children }: { title: string; sub?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cx('flex min-w-0 flex-col gap-4 rounded-12 border border-card bg-white p-4', className)} aria-label={title}>
      <header className="flex items-center gap-2">
        <h2 className="text-14 font-semibold text-ink">{title}</h2>
        {sub && <span className="truncate text-12 text-ink-4">{sub}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </header>
      {children}
    </section>
  );
}
export const ChartLoading = () => (
  <div className="flex flex-col gap-2.5 py-2">
    {Array.from({ length: 5 }, (_, i) => (
      <Skeleton key={i} h={12} w={['72%', '54%', '64%'][i % 3]} />
    ))}
  </div>
);
export const ChartEmpty = ({ children }: { children: ReactNode }) => <p className="py-10 text-center text-13 text-ink-4">{children}</p>;
/** The hover note over a mark. */
export const ChartTip = ({ left, bottom, children }: { left: string; bottom: string; children: ReactNode }) => (
  <span className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-pre rounded-7 bg-ink px-2 py-1 text-12 font-medium text-white shadow-toast" style={{ left, bottom: `calc(${bottom} + 8px)` }}>
    {children}
  </span>
);
/** Which colour is which. */
export function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((x) => (
        <li key={x.label} className="flex items-center gap-1.5 text-12 text-ink-3">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: x.color }} aria-hidden="true" />
          {x.label}
        </li>
      ))}
    </ul>
  );
}

/** The value axis: the top, half and zero. */
function YAxis({ max, height }: { max: number; height: number }) {
  return (
    <div className="relative w-7 shrink-0 text-11 text-ink-4" style={{ height }} aria-hidden="true">
      {[max, max / 2, 0].map((t, i) => (
        <span key={i} className="num absolute right-0 -translate-y-1/2" style={{ top: `${i * 50}%` }}>
          {fmt.int(t)}
        </span>
      ))}
    </div>
  );
}
const Grid = () => (
  <>
    {[0, 50, 100].map((g) => (
      <span key={g} className="absolute inset-x-0 h-px bg-line" style={{ top: `${g}%` }} aria-hidden="true" />
    ))}
  </>
);

export type ChartColumn = { key: string; label: string; value: number; tip: string; now?: boolean };
/** Columns from one baseline (one series — the title names it), the highest labelled, a note on hover. */
export function Columns({ items, empty = 'Nothing in this period.', height = 180 }: { items: ChartColumn[]; empty?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!items.some((x) => x.value)) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = niceMax(Math.max(...items.map((x) => x.value)));
  const top = items.reduce((b, x, i) => (x.value > items[b]!.value ? i : b), 0);
  const every = Math.ceil(items.length / 14);
  const at = (i: number) => `${((i + 0.5) / items.length) * 100}%`;
  const h = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="flex gap-2">
      <YAxis max={max} height={height} />
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
          <Grid />
          <div className="absolute inset-0 flex items-end">
            {items.map((x, i) => (
              <div
                key={x.key}
                role="img"
                aria-label={x.tip}
                tabIndex={0}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none"
              >
                <span
                  className={cx('block w-full max-w-[24px] rounded-t-[4px] transition-opacity', hover !== null && hover !== i && 'opacity-40')}
                  style={{ height: h(x.value), minHeight: x.value ? 3 : 0, background: ACCENT }}
                />
              </div>
            ))}
          </div>
          {hover === null ? (
            <span className="num pointer-events-none absolute -translate-x-1/2 text-11 font-semibold text-ink-2" style={{ left: at(top), bottom: `calc(${h(items[top]!.value)} + 4px)` }}>
              {items[top]!.value}
            </span>
          ) : (
            <ChartTip left={at(hover)} bottom={h(items[hover]!.value)}>
              {items[hover]!.tip}
            </ChartTip>
          )}
        </div>
        <div className="mt-1.5 flex" aria-hidden="true">
          {items.map((x, i) => (
            <span key={x.key} className={cx('min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-11', x.now ? 'font-semibold text-ink' : 'text-ink-4')}>
              {i % every === 0 || x.now ? x.label : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export type GroupSeries = { key: string; label: string };
export type ChartGroup = { key: string; label: string; sub?: string; values: number[] };
/** A few series side by side for each group (drives, rounds, bands): the legend on top, all the numbers on hover. */
export function GroupedColumns({ series, groups, empty = 'Nothing to compare.', height = 200 }: { series: GroupSeries[]; groups: ChartGroup[]; empty?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!groups.some((g) => g.values.some(Boolean))) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = niceMax(Math.max(...groups.flatMap((g) => g.values)));
  const h = (n: number) => `${(n / max) * 100}%`;
  const at = (i: number) => `${((i + 0.5) / groups.length) * 100}%`;
  const color = (i: number) => SERIES[i % SERIES.length]!;
  return (
    <div className="flex flex-col gap-3">
      <Legend items={series.map((s, i) => ({ label: s.label, color: color(i) }))} />
      <div className="flex gap-2">
        <YAxis max={max} height={height} />
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
            <Grid />
            <div className="absolute inset-0 flex items-end">
              {groups.map((g, gi) => (
                <div
                  key={g.key}
                  role="img"
                  aria-label={`${g.label}: ${series.map((s, i) => `${s.label} ${g.values[i] ?? 0}`).join(', ')}`}
                  tabIndex={0}
                  onMouseEnter={() => setHover(gi)}
                  onFocus={() => setHover(gi)}
                  onBlur={() => setHover(null)}
                  className={cx('flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] px-1 outline-none transition-opacity', hover !== null && hover !== gi && 'opacity-40')}
                >
                  {series.map((s, i) => (
                    <span key={s.key} className="block w-full max-w-[16px] rounded-t-[4px]" style={{ height: h(g.values[i] ?? 0), minHeight: g.values[i] ? 3 : 0, background: color(i) }} />
                  ))}
                </div>
              ))}
            </div>
            {hover !== null && (
              <ChartTip left={at(hover)} bottom={h(Math.max(...groups[hover]!.values))}>
                {[groups[hover]!.label, ...series.map((s, i) => `${s.label}: ${fmt.int(groups[hover]!.values[i] ?? 0)}`)].join('\n')}
              </ChartTip>
            )}
          </div>
          <div className="mt-1.5 flex" aria-hidden="true">
            {groups.map((g) => (
              <span key={g.key} className="flex min-w-0 flex-1 flex-col items-center px-0.5 text-center" title={[g.label, g.sub].filter(Boolean).join(' · ')}>
                <span className="w-full truncate text-11 text-ink-3">{g.label}</span>
                {g.sub && <span className="w-full truncate text-[10.5px] text-ink-4">{g.sub}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type ChartBar = { key: string; label: string; sub?: string; value: number; note?: string; tip: string };
/** A ranked list: each a bar from the same start, its number at the tip, a note on the right. */
export function HBars({ items, empty }: { items: ChartBar[]; empty: string }) {
  if (!items.length) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = Math.max(1, ...items.map((x) => x.value));
  return (
    <ul className="flex flex-col gap-3">
      {items.map((x) => (
        <li key={x.key} className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_76px] items-center gap-3" title={x.tip}>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-13 font-medium text-ink">{x.label}</span>
            {x.sub && <span className="truncate text-11 text-ink-4">{x.sub}</span>}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 shrink-0 rounded-r-[4px]" style={{ width: `calc(${(x.value / max) * 100}% - 28px)`, minWidth: x.value ? 3 : 0, background: ACCENT }} />
            <span className="num text-12 font-semibold text-ink-2">{fmt.int(x.value)}</span>
          </span>
          <span className="num truncate text-right text-12 text-ink-3">{x.note}</span>
        </li>
      ))}
    </ul>
  );
}

export type SharePart = { key: string; label: string; color: string; value: number };
/** Part of the whole: one bar split into its parts, then each with its count and share. */
export function ShareBar({ parts, unit = 'in all', empty }: { parts: SharePart[]; unit?: string; empty: string }) {
  const total = parts.reduce((n, o) => n + o.value, 0);
  if (!total) return <ChartEmpty>{empty}</ChartEmpty>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline gap-2">
        <b className="num text-[28px] font-semibold leading-none text-ink">{fmt.int(total)}</b>
        <span className="text-13 text-ink-3">{unit}</span>
      </div>
      <div className="flex h-3 w-full gap-[2px]" role="img" aria-label={parts.map((o) => `${o.label} ${o.value}`).join(', ')}>
        {parts
          .filter((o) => o.value)
          .map((o, i, all) => (
            <span
              key={o.key}
              title={`${o.label}: ${o.value} (${pct(o.value, total)}%)`}
              className={cx(i === 0 && 'rounded-l-[4px]', i === all.length - 1 && 'rounded-r-[4px]')}
              style={{ flex: `${o.value} 1 0`, minWidth: 4, background: o.color }}
            />
          ))}
      </div>
      <ul className="flex flex-col gap-2.5">
        {parts.map((o) => (
          <li key={o.key} className="flex items-center gap-2 text-13">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: o.color }} aria-hidden="true" />
            <span className="text-ink-2">{o.label}</span>
            <span className="num ml-auto font-semibold text-ink">{fmt.int(o.value)}</span>
            <span className="num w-10 text-right text-12 text-ink-4">{pct(o.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A plain table for a dashboard; rows with `onClick` open something (a drive, a student, a hall, a person) — `active` marks the one open. */
export function RowTable({ heads, nums = [], rows, minWidth = 860 }: { heads: string[]; nums?: number[]; rows: Array<{ key: string; onClick?: () => void; active?: boolean; cells: ReactNode[] }>; minWidth?: number }) {
  if (!rows.length) return <ChartEmpty>Nothing to show.</ChartEmpty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-13" style={{ minWidth }}>
        <thead className="text-left text-12 text-ink-3">
          <tr className="border-b border-line">
            {heads.map((h, i) => (
              <th key={h} className={cx('px-3 py-2 font-medium first:pl-0', nums.includes(i) && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.key}
              tabIndex={r.onClick ? 0 : undefined}
              aria-current={r.active || undefined}
              onClick={r.onClick}
              onKeyDown={r.onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), r.onClick!()) : undefined}
              className={cx(
                'border-b border-line-soft text-ink-2 transition-colors last:border-0',
                r.onClick && 'cursor-pointer hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
                r.active && 'bg-accent-row! shadow-[inset_3px_0_0_var(--color-accent)]',
              )}
            >
              {r.cells.map((c, i) => (
                <td key={i} className={cx('px-3 py-2.5 first:pl-0', nums.includes(i) && 'num text-right')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A circle (donut) of the parts of a whole — five parts at most (fold the rest with `foldParts`): the total in the
 * middle (or the part you point at), a gap between parts, and the legend with each count and share beside it.
 */
export function Donut({ parts, unit = 'in all', empty, size = 160 }: { parts: SharePart[]; unit?: string; empty: string; size?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = parts.reduce((n, o) => n + o.value, 0);
  if (!total) return <ChartEmpty>{empty}</ChartEmpty>;
  const shown = parts.filter((o) => o.value);
  // A ring of circumference 100 (r = 100 / 2π), drawn from 12 o'clock; a small gap between parts.
  const R = 15.9155;
  const gap = shown.length > 1 ? 0.8 : 0;
  let at = 0;
  const arcs = shown.map((o) => {
    const len = (o.value / total) * 100;
    const arc = { o, dash: `${Math.max(0.3, len - gap)} ${100 - Math.max(0.3, len - gap)}`, offset: 25 - at };
    at += len;
    return arc;
  });
  const on = shown.find((o) => o.key === hover);
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }} onMouseLeave={() => setHover(null)}>
        <svg viewBox="0 0 42 42" width={size} height={size} role="img" aria-label={shown.map((o) => `${o.label} ${o.value}`).join(', ')}>
          <circle cx="21" cy="21" r={R} fill="none" stroke="var(--color-shell)" strokeWidth="5" />
          {arcs.map(({ o, dash, offset }) => (
            <circle
              key={o.key}
              cx="21"
              cy="21"
              r={R}
              fill="none"
              stroke={o.color}
              strokeWidth={hover === o.key ? 6.2 : 5}
              strokeDasharray={dash}
              strokeDashoffset={offset}
              className={cx('cursor-default transition-[stroke-width,opacity] duration-150', hover && hover !== o.key && 'opacity-35')}
              onMouseEnter={() => setHover(o.key)}
            >
              <title>{`${o.label}: ${o.value} (${pct(o.value, total)}%)`}</title>
            </circle>
          ))}
        </svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <b className="num text-[24px] font-semibold leading-none text-ink">{fmt.int(on ? on.value : total)}</b>
          <span className="mt-1 max-w-[70%] truncate text-11 text-ink-3">{on ? `${on.label} · ${pct(on.value, total)}%` : unit}</span>
        </span>
      </div>
      <ul className="flex min-w-[160px] flex-1 flex-col gap-2">
        {parts.map((o) => (
          <li key={o.key} className={cx('flex items-center gap-2 text-13 transition-opacity', hover && hover !== o.key && 'opacity-50')} onMouseEnter={() => o.value && setHover(o.key)} onMouseLeave={() => setHover(null)}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.color }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-ink-2">{o.label}</span>
            <span className="num font-semibold text-ink">{fmt.int(o.value)}</span>
            <span className="num w-9 text-right text-12 text-ink-4">{pct(o.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Parts for a donut: the biggest first, past `max` folded into "Other"; coloured in the fixed order. */
export function foldParts(items: Array<{ key: string; label: string; value: number }>, max = 5): SharePart[] {
  const sorted = items.filter((x) => x.value).sort((a, b) => b.value - a.value);
  const kept = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const rest = sorted.slice(kept.length);
  const all = rest.length ? [...kept, { key: 'other', label: `Other (${rest.length})`, value: rest.reduce((n, x) => n + x.value, 0) }] : kept;
  return all.map((x, i) => ({ ...x, color: SERIES[i % SERIES.length]! }));
}

// ───────────── Circle or bar ─────────────

/** How a page draws its parts-of-a-whole charts — its Circle charts / Bar charts tab (the page holds it). */
export type ChartMode = 'circle' | 'bar';
const ModeContext = createContext<{ mode: ChartMode; setMode: (m: ChartMode) => void }>({ mode: 'bar', setMode: () => undefined });
export const ChartModeProvider = ModeContext.Provider;

/** The Bar charts / Circle charts tabs — under a view's cards, over its charts. */
export function ChartModeTabs() {
  const { mode, setMode } = useContext(ModeContext);
  const item = (icon: ReactNode, label: string) => (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      {label}
    </span>
  );
  return (
    <Tabs<ChartMode>
      label="Chart style"
      value={mode}
      onChange={setMode}
      className="px-0!"
      items={[
        { value: 'bar', label: item(<Icon name="chart" size={14} />, 'Bar charts') },
        { value: 'circle', label: item(<Icon d="M12 3a9 9 0 1 0 9 9h-9z M14 2.5A8 8 0 0 1 21.5 10H14z" size={14} />, 'Circle charts') },
      ]}
    />
  );
}

/** Parts as bars, each in its colour, with the count and share. */
export function PartBars({ parts, unit = 'in all', empty }: { parts: SharePart[]; unit?: string; empty: string }) {
  const total = parts.reduce((n, o) => n + o.value, 0);
  if (!total) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = Math.max(...parts.map((o) => o.value));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline gap-2">
        <b className="num text-[24px] font-semibold leading-none text-ink">{fmt.int(total)}</b>
        <span className="text-13 text-ink-3">{unit}</span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {parts.map((o) => (
          <li key={o.key} className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_auto] items-center gap-3 text-13" title={`${o.label}: ${o.value} (${pct(o.value, total)}%)`}>
            <span className="truncate text-ink-2">{o.label}</span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 shrink-0 rounded-r-[4px]" style={{ width: `calc(${(o.value / max) * 100}% - 28px)`, minWidth: o.value ? 3 : 0, background: o.color }} />
              <span className="num text-12 font-semibold text-ink-2">{fmt.int(o.value)}</span>
            </span>
            <span className="num w-9 text-right text-12 text-ink-4">{pct(o.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Parts of a whole: a circle, or bars — whichever tab the page is on. */
export function PartsChart({ parts, unit, empty, size }: { parts: SharePart[]; unit?: string; empty: string; size?: number }) {
  return useContext(ModeContext).mode === 'circle' ? <Donut parts={parts} unit={unit} empty={empty} size={size} /> : <PartBars parts={parts} unit={unit} empty={empty} />;
}

/** A ranked list that is also the parts of a whole: bars — or, on the Circle tab, a circle of the biggest (the rest as Other). */
export function RankChart({ items, unit, empty }: { items: ChartBar[]; unit?: string; empty: string }) {
  return useContext(ModeContext).mode === 'circle' ? <Donut parts={foldParts(items.map((x) => ({ key: x.key, label: x.label, value: x.value })))} unit={unit} empty={empty} /> : <HBars items={items} empty={empty} />;
}
