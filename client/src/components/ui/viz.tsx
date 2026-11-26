'use client';

/**
 * The charts Placement → Analytics and Hall booking → Analytics draw, in SVG and plain HTML: a pie (or donut) with its
 * legend, a funnel of stages, a line over time, bars split into parts, a CGPA dot plot, a gauge, benchmark rows, a
 * heatmap — and the picker that chooses the one drive, student, hall or person to analyse. Colours are the fixed SERIES
 * (checked as a set) plus a neutral grey; text stays in the ink colours, and every value shows in a legend or label as
 * well as on hover.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ACCENT, ChartEmpty, Legend, niceMax, SERIES, type SharePart } from './charts';
import { Button } from './Button';
import { SearchSelect, type SearchOption } from './SearchSelect';
import { cx, fmt } from '@/lib/format';

/** Parts that aren't a result (not interested, not yet). */
export const NEUTRAL = '#b5bac2';
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** The width an element is drawn at (for SVG that must not stretch its text). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

// ───────────── Pie ─────────────

const arc = (cx0: number, cy0: number, r: number, a0: number, a1: number) => {
  const p = (a: number) => [cx0 + r * Math.sin(a), cy0 - r * Math.cos(a)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return { x0, y0, x1, y1, large: a1 - a0 > Math.PI ? 1 : 0 };
};

/**
 * A pie (or a donut, the total in the middle) of the parts of a whole, the legend beside it with each count and share.
 * `onPick` makes slices and legend names clickable; `noun` names what's counted, so a legend row reads "524 students · 41%".
 */
export function Pie({ parts, unit = 'in all', empty, size = 170, donut = true, onPick, noun }: { parts: SharePart[]; unit?: string; empty: string; size?: number; donut?: boolean; onPick?: (key: string) => void; noun?: [string, string] }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = parts.reduce((n, o) => n + o.value, 0);
  if (!total) return <ChartEmpty>{empty}</ChartEmpty>;
  const shown = parts.filter((o) => o.value);
  const R = 50;
  const r = donut ? 31 : 0;
  let at = 0;
  const slices = shown.map((o) => {
    const a0 = (at / total) * Math.PI * 2;
    at += o.value;
    const a1 = (at / total) * Math.PI * 2;
    return { o, a0, a1 };
  });
  const path = (a0: number, a1: number, grow: number) => {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
    const o = arc(50, 50, R + grow, a0, a1);
    if (!r) return `M50 50 L${o.x0} ${o.y0} A${R + grow} ${R + grow} 0 ${o.large} 1 ${o.x1} ${o.y1} Z`;
    const i = arc(50, 50, r, a0, a1);
    return `M${o.x0} ${o.y0} A${R + grow} ${R + grow} 0 ${o.large} 1 ${o.x1} ${o.y1} L${i.x1} ${i.y1} A${r} ${r} 0 ${i.large} 0 ${i.x0} ${i.y0} Z`;
  };
  const on = shown.find((o) => o.key === hover);
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }} onMouseLeave={() => setHover(null)}>
        <svg viewBox="-4 -4 108 108" width={size} height={size} role="img" aria-label={shown.map((o) => `${o.label} ${o.value}`).join(', ')}>
          {slices.map(({ o, a0, a1 }) => (
            <path
              key={o.key}
              d={path(a0, a1, hover === o.key ? 3 : 0)}
              fill={o.color}
              stroke="#fff"
              strokeWidth={shown.length > 1 ? 1.2 : 0}
              strokeLinejoin="round"
              className={cx('transition-opacity duration-150', onPick && 'cursor-pointer', hover && hover !== o.key && 'opacity-35')}
              onMouseEnter={() => setHover(o.key)}
              onClick={onPick && (() => onPick(o.key))}
            >
              <title>{`${o.label}: ${o.value} (${pct(o.value, total)}%)`}</title>
            </path>
          ))}
        </svg>
        {donut && (
          <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <b className="text-[24px] font-semibold leading-none text-ink">{fmt.int(on ? on.value : total)}</b>
            <span className="mt-1 max-w-[62%] truncate text-11 text-ink-3">{on ? `${pct(on.value, total)}% · ${on.label}` : unit}</span>
          </span>
        )}
      </div>
      <ul className="flex min-w-[150px] flex-1 flex-col gap-2">
        {parts.map((o) => {
          const name = onPick ? (
            <button type="button" onClick={() => onPick(o.key)} className="min-w-0 text-left leading-tight text-ink-2 hover:underline hover:underline-offset-2">{o.label}</button>
          ) : (
            <span className="min-w-0 leading-tight text-ink-2">{o.label}</span>
          );
          return (
            <li
              key={o.key}
              className={cx('flex gap-2 text-13 transition-opacity', noun ? 'items-start' : 'items-center', hover && hover !== o.key && 'opacity-45')}
              onMouseEnter={() => o.value && setHover(o.key)}
              onMouseLeave={() => setHover(null)}
            >
              <span className={cx('h-2.5 w-2.5 shrink-0 rounded-full', noun && 'mt-1')} style={{ background: o.color }} aria-hidden="true" />
              {noun ? (
                <span className="flex min-w-0 flex-1 flex-col items-start gap-px">
                  {name}
                  <span className="num text-12 text-ink-3"><b className="font-semibold text-ink">{fmt.int(o.value)} {o.value === 1 ? noun[0] : noun[1]}</b> · {pct(o.value, total)}%</span>
                </span>
              ) : (
                <>
                  <span className="flex min-w-0 flex-1">{name}</span>
                  <span className="num font-semibold text-ink">{fmt.int(o.value)}</span>
                  <span className="num w-10 text-right text-12 text-ink-4">{pct(o.value, total)}%</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────── Funnel ─────────────

export type Stage = { key: string; label: string; value: number; sub?: string };
/** Stages narrowing to a result: each a centred bar sized to the first, with how many moved on from the one before. */
export function Funnel({ stages, empty }: { stages: Stage[]; empty: string }) {
  const first = stages[0]?.value ?? 0;
  if (!first) return <ChartEmpty>{empty}</ChartEmpty>;
  return (
    <ol className="flex flex-col">
      {stages.map((s, i) => {
        const prev = stages[i - 1];
        return (
          <li key={s.key} className="flex flex-col">
            {prev && (
              <span className="flex h-5 items-center justify-center gap-1 text-11 text-ink-4" aria-hidden="true">
                <svg width="9" height="9" viewBox="0 0 10 10">
                  <path d="M5 1v7M2 5.5 5 8.5 8 5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                </svg>
                {pct(s.value, prev.value)}% moved on
              </span>
            )}
            <div className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_64px] items-center gap-3" title={`${s.label}: ${s.value} — ${pct(s.value, first)}% of ${stages[0]!.label.toLowerCase()}`}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-13 font-medium text-ink">{s.label}</span>
                {s.sub && <span className="truncate text-11 text-ink-4">{s.sub}</span>}
              </span>
              <span className="flex h-7 justify-center">
                <span
                  className="flex h-full items-center justify-center rounded-[5px] transition-[width] duration-300"
                  style={{ width: `${Math.max(s.value ? 3 : 0, (s.value / first) * 100)}%`, background: ACCENT, opacity: 1 - (i / Math.max(1, stages.length - 1)) * 0.45 }}
                >
                  {s.value / first > 0.18 && <b className="num text-12 font-semibold text-white">{fmt.int(s.value)}</b>}
                </span>
              </span>
              <span className="flex flex-col items-end">
                <span className="num text-13 font-semibold text-ink">{s.value / first > 0.18 ? `${pct(s.value, first)}%` : fmt.int(s.value)}</span>
                {s.value / first <= 0.18 && <span className="num text-11 text-ink-4">{pct(s.value, first)}%</span>}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ───────────── Line over time ─────────────

export type LinePoint = { key: string; label: string; sub?: string; values: number[] };
/** One or more series over time on one axis: lines with an area under the first, a crosshair and every value on hover. */
export function LineChart({ series, points, empty, height = 220 }: { series: Array<{ key: string; label: string; color: string }>; points: LinePoint[]; empty: string; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  if (!points.length || !points.some((p) => p.values.some(Boolean))) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = niceMax(Math.max(...points.flatMap((p) => p.values)));
  const L = 34;
  const B = 34;
  const T = 10;
  const R = 14;
  const iw = Math.max(10, w - L - R);
  const ih = height - T - B;
  const x = (i: number) => L + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => T + ih - (v / max) * ih;
  const every = Math.ceil(points.length / Math.max(1, Math.floor(iw / 70)));
  const near = (px: number) => Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / iw) * (points.length - 1))));
  const h = hover != null ? points[hover]! : null;
  return (
    <div className="flex flex-col gap-3">
      {series.length > 1 && <Legend items={series} />}
      <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {w > 0 && (
          <svg
            width={w}
            height={height}
            role="img"
            aria-label={points.map((p) => `${p.label}: ${series.map((s, i) => `${s.label} ${p.values[i] ?? 0}`).join(', ')}`).join('; ')}
            onMouseMove={(e) => setHover(near(e.clientX - e.currentTarget.getBoundingClientRect().left))}
          >
            {[0, 0.5, 1].map((g) => (
              <g key={g}>
                <line x1={L} x2={L + iw} y1={T + ih * g} y2={T + ih * g} stroke="var(--color-line)" />
                <text x={L - 6} y={T + ih * g + 4} textAnchor="end" className="fill-ink-4 text-[11px]">
                  {fmt.int(max * (1 - g))}
                </text>
              </g>
            ))}
            {series.map((s, si) => {
              const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.values[si] ?? 0)}`).join(' ');
              return (
                <g key={s.key}>
                  {si === 0 && <path d={`${d} L${x(points.length - 1)} ${T + ih} L${x(0)} ${T + ih} Z`} fill={s.color} opacity={0.1} />}
                  <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {points.map((p, i) => (
                    <circle key={p.key} cx={x(i)} cy={y(p.values[si] ?? 0)} r={hover === i ? 5 : 3.5} fill={s.color} stroke="#fff" strokeWidth={2} />
                  ))}
                </g>
              );
            })}
            {points.map((p, i) =>
              i % every === 0 || i === points.length - 1 ? (
                <text key={p.key} x={x(i)} y={T + ih + 18} textAnchor="middle" className={cx('text-[11px]', hover === i ? 'fill-ink' : 'fill-ink-4')}>
                  {p.label}
                </text>
              ) : null,
            )}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ih} stroke="var(--color-ink-4)" strokeWidth={1} />}
          </svg>
        )}
        {h && hover != null && (
          <span
            className="pointer-events-none absolute top-1 z-10 whitespace-pre rounded-7 bg-ink px-2.5 py-1.5 text-12 font-medium text-white shadow-toast"
            style={{ left: Math.min(Math.max(x(hover), 90), w - 90), transform: 'translateX(-50%)' }}
          >
            {[[h.label, h.sub].filter(Boolean).join(' · '), ...series.map((s, i) => `${s.label}: ${fmt.int(h.values[i] ?? 0)}`)].join('\n')}
          </span>
        )}
      </div>
    </div>
  );
}

// ───────────── Bars split into parts ─────────────

export type StackRow = { key: string; label: string; sub?: string; values: number[]; onClick?: () => void };
/** A row per group, its bar split into the series (as shares of the row, or sized to the biggest row), the legend on top. */
export function StackedBars({ series, rows, empty, share = false, total = 'total' }: { series: Array<{ key: string; label: string; color: string }>; rows: StackRow[]; empty: string; share?: boolean; total?: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const sums = rows.map((r) => r.values.reduce((a, b) => a + b, 0));
  if (!sums.some(Boolean)) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = Math.max(...sums);
  return (
    <div className="flex flex-col gap-3">
      <Legend items={series} />
      <ul className="flex flex-col gap-2.5">
        {rows.map((r, ri) => {
          const sum = sums[ri]!;
          const Row = r.onClick ? 'button' : 'div';
          return (
            <li key={r.key}>
              <Row
                {...(r.onClick ? { type: 'button' as const, onClick: r.onClick } : {})}
                className={cx('grid w-full grid-cols-[minmax(0,150px)_minmax(0,1fr)_76px] items-center gap-3 text-left', r.onClick && 'rounded-6 hover:bg-hover')}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-13 font-medium text-ink">{r.label}</span>
                  {r.sub && <span className="truncate text-11 text-ink-4">{r.sub}</span>}
                </span>
                <span className="flex h-3.5 gap-[2px]" style={{ width: share ? '100%' : `${(sum / max) * 100}%` }}>
                  {r.values.map((v, i) =>
                    v ? (
                      <span
                        key={series[i]!.key}
                        title={`${r.label} · ${series[i]!.label}: ${v} (${pct(v, sum)}%)`}
                        onMouseEnter={() => setHover(series[i]!.key)}
                        onMouseLeave={() => setHover(null)}
                        className={cx('h-full first:rounded-l-[4px] last:rounded-r-[4px] transition-opacity', hover && hover !== series[i]!.key && 'opacity-35')}
                        style={{ flex: `${v} 1 0`, minWidth: 3, background: series[i]!.color }}
                      />
                    ) : null,
                  )}
                </span>
                <span className="flex flex-col items-end">
                  <span className="num text-13 font-semibold text-ink">{share ? `${pct(r.values[0] ?? 0, sum)}%` : fmt.int(sum)}</span>
                  <span className="num text-11 text-ink-4">{share ? `${fmt.int(sum)} ${total}` : total}</span>
                </span>
              </Row>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────── CGPA dot plot ─────────────

export type Dot = { key: string; value: number; group: string; label: string; mark?: boolean };
/** Every student a dot along the CGPA axis, coloured by how they did; `mark` rings one (the student open). */
export function DotPlot({ dots, groups, empty, from = 5, to = 10, axis = 'CGPA' }: { dots: Dot[]; groups: Array<{ key: string; label: string; color: string }>; empty: string; from?: number; to?: number; axis?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  if (!dots.length) return <ChartEmpty>{empty}</ChartEmpty>;
  const lo = Math.min(from, Math.floor(Math.min(...dots.map((d) => d.value))));
  const L = 10;
  const iw = Math.max(10, w - 2 * L);
  const x = (v: number) => L + ((v - lo) / (to - lo)) * iw;
  const color = new Map(groups.map((g) => [g.key, g.color]));
  const lanes = groups.map((g) => g.key);
  const laneH = 34;
  const height = lanes.length * laneH + 44;
  // Spread dots in the same spot a little up and down (the same every render).
  const jitter = (k: string) => ((([...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 1000) / 1000) - 0.5) * 16;
  const on = dots.find((d) => d.key === hover);
  return (
    <div className="flex flex-col gap-3">
      <Legend items={groups.map((g) => ({ label: `${g.label} · ${dots.filter((d) => d.group === g.key).length}`, color: g.color }))} />
      <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {w > 0 && (
          <svg width={w} height={height} role="img" aria-label={`CGPA of ${dots.length} students by result`}>
            {lanes.map((g, i) => (
              <line key={g} x1={L} x2={L + iw} y1={i * laneH + laneH / 2} y2={i * laneH + laneH / 2} stroke="var(--color-line-soft)" />
            ))}
            {Array.from({ length: to - lo + 1 }, (_, i) => lo + i).map((v) => (
              <g key={v}>
                <line x1={x(v)} x2={x(v)} y1={0} y2={lanes.length * laneH} stroke="var(--color-line)" />
                <text x={x(v)} y={lanes.length * laneH + 16} textAnchor="middle" className="fill-ink-4 text-[11px]">
                  {v}
                </text>
              </g>
            ))}
            <text x={L + iw / 2} y={lanes.length * laneH + 36} textAnchor="middle" className="fill-ink-3 text-[11.5px] font-medium">
              {axis} →
            </text>
            {dots.map((d) => {
              const lane = lanes.indexOf(d.group);
              const cy = lane * laneH + laneH / 2 + (d.mark ? 0 : jitter(d.key));
              return (
                <circle
                  key={d.key}
                  cx={x(d.value)}
                  cy={cy}
                  r={d.mark ? 7 : 4.5}
                  fill={color.get(d.group)}
                  stroke={d.mark ? 'var(--color-ink)' : '#fff'}
                  strokeWidth={d.mark ? 2.5 : 1.5}
                  opacity={hover && hover !== d.key ? 0.4 : 0.9}
                  onMouseEnter={() => setHover(d.key)}
                >
                  <title>{`${d.label} — CGPA ${d.value.toFixed(2)}`}</title>
                </circle>
              );
            })}
          </svg>
        )}
        {on && (
          <span className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-7 bg-ink px-2 py-1 text-12 font-medium text-white shadow-toast" style={{ left: x(on.value), top: lanes.indexOf(on.group) * laneH + 6 }}>
            {on.label} · {on.value.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}

// ───────────── Gauge ─────────────

/** One share as a ring: the percentage in the middle, what it is under it. */
export function Gauge({ value, of, label, color = ACCENT, size = 150, children }: { value: number; of: number; label: string; color?: string; size?: number; children?: ReactNode }) {
  const p = of ? value / of : 0;
  const R = 15.9155;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 42 42" width={size} height={size} role="img" aria-label={`${label}: ${Math.round(p * 100)}% (${value} of ${of})`}>
          <circle cx="21" cy="21" r={R} fill="none" stroke="var(--color-shell)" strokeWidth="4.2" />
          <circle cx="21" cy="21" r={R} fill="none" stroke={color} strokeWidth="4.2" strokeLinecap="round" strokeDasharray={`${p * 100} ${100 - p * 100}`} strokeDashoffset="25" className="transition-[stroke-dasharray] duration-500" />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <b className="text-[28px] font-semibold leading-none text-ink">{Math.round(p * 100)}%</b>
          <span className="mt-1 text-11 text-ink-3">
            {fmt.int(value)} of {fmt.int(of)}
          </span>
        </span>
      </div>
      <span className="text-center text-13 font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}

// ───────────── Benchmark ─────────────

export type Benchmark = { key: string; label: string; value: number; peers: number; all: number; max: number; format?: (v: number) => string };
/** One student against their department and the college, a metric a row, each on its own scale. */
export function Benchmarks({ rows, peers = 'Department average', all = 'College average' }: { rows: Benchmark[]; peers?: string; all?: string }) {
  const f = (b: Benchmark, v: number) => (b.format ? b.format(v) : fmt.int(Math.round(v * 10) / 10));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12 text-ink-3">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SERIES[0] }} />
          This student
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-[3px] rounded-full" style={{ background: SERIES[1] }} />
          {peers}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-[3px] rounded-full bg-ink-3" />
          {all}
        </li>
      </ul>
      <ul className="flex flex-col gap-3.5">
        {rows.map((b) => {
          const at = (v: number) => `${Math.min(100, (v / (b.max || 1)) * 100)}%`;
          return (
            <li key={b.key} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_92px] items-center gap-3" title={`${b.label}: ${f(b, b.value)} · ${peers.toLowerCase()} ${f(b, b.peers)} · ${all.toLowerCase()} ${f(b, b.all)}`}>
              <span className="truncate text-13 font-medium text-ink">{b.label}</span>
              <span className="relative h-3.5 rounded-[4px] bg-shell">
                <span className="absolute inset-y-0 left-0 rounded-[4px]" style={{ width: at(b.value), minWidth: b.value ? 3 : 0, background: SERIES[0] }} />
                <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full" style={{ left: at(b.peers), background: SERIES[1] }} />
                <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-ink-3" style={{ left: at(b.all) }} />
              </span>
              <span className="flex flex-col items-end">
                <b className="num text-13 font-semibold text-ink">{f(b, b.value)}</b>
                <span className="num text-11 text-ink-4">
                  {f(b, b.peers)} · {f(b, b.all)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ───────────── Heatmap ─────────────

/** A grid (weekday × time of day, say): each cell shaded by its count in one hue, the count in it, a scale under it. */
export function Heatmap({ rows, cols, value, empty, unit = 'bookings', one = 'booking' }: { rows: Array<{ key: string; label: string }>; cols: Array<{ key: string; label: string; tip?: string }>; value: (row: string, col: string) => number; empty: string; unit?: string; one?: string }) {
  const grid = rows.map((r) => cols.map((c) => value(r.key, c.key)));
  const max = Math.max(0, ...grid.flat());
  if (!max) return <ChartEmpty>{empty}</ChartEmpty>;
  const shade = (n: number) => (n ? 0.12 + (n / max) * 0.88 : 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-[3px]" style={{ minWidth: cols.length * 44 + 60 }}>
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c.key} className="px-0.5 text-center text-[10.5px] font-medium text-ink-4" title={c.tip}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={r.key}>
                <th className="pr-2 text-left text-12 font-medium text-ink-3">{r.label}</th>
                {cols.map((c, ci) => {
                  const n = grid[ri]![ci]!;
                  return (
                    <td key={c.key} title={`${r.label} · ${c.tip ?? c.label}: ${n} ${n === 1 ? one : unit}`} className="h-8 rounded-[5px] p-0 text-center" style={{ background: n ? `rgb(29 93 82 / ${shade(n)})` : 'var(--color-shell)' }}>
                      {n > 0 && <span className={cx('num text-11 font-semibold', shade(n) > 0.55 ? 'text-white' : 'text-ink-2')}>{n}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 text-11 text-ink-4" aria-hidden="true">
        Fewer
        <span className="h-2.5 w-28 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(29 93 82 / .12), rgb(29 93 82))' }} />
        More · busiest {max} {max === 1 ? one : unit}
      </div>
    </div>
  );
}

// ───────────── Picker ─────────────

/** Pick the drive or student to analyse: search, or step through with the arrows. */
export function Picker({ label, value, options, groups, onChange, prev, next, position }: { label: string; value: string; options: SearchOption[]; groups: string[]; onChange: (v: string) => void; prev?: () => void; next?: () => void; position: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-12 border border-card bg-white p-3">
      <span className="text-13 font-medium text-ink-2">{label}</span>
      <div className="w-[380px] max-w-full">
        <SearchSelect label={label} value={value} options={options} groups={groups} onChange={onChange} />
      </div>
      <Button size="sm" variant="ghost" icon="chevLeft" onClick={prev} disabled={!prev} aria-label={`Previous ${label.toLowerCase()}`}>
        Previous
      </Button>
      <Button size="sm" variant="ghost" icon="chevRight" onClick={next} disabled={!next} aria-label={`Next ${label.toLowerCase()}`}>
        Next
      </Button>
      <span className="ml-auto text-12 text-ink-4">{position}</span>
    </div>
  );
}
