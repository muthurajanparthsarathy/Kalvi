'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { cx, fmt } from '@/lib/format';
import type { CollegeOverview } from '@/lib/platform';
import s from './OverviewCharts.module.css';

/**
 * `onExpand`: shows the diagonal-arrows button that opens the chart large, handed the card's box (the platform Overview).
 * `title`: the card's heading — "Platform engagement" in the console; the College Admin's Home names it for the college.
 */
type Props = { daily: CollegeOverview['daily']; modules: CollegeOverview['modules']; onExpand?: (from: DOMRect) => void; title?: string };
const EXPAND = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7';
const RANGES = [7, 14, 30] as const;
const W = 760;
const H = 220;
const LEFT = 0;
const RIGHT = 0;
const TOP = 12;
const BOTTOM = 12;

/** Daily sign-ins are distinct within each day, never a distinct monthly audience. */
export function OverviewCharts({ daily, modules, onExpand, title = 'Platform engagement' }: Props) {
  const id = useId().replace(/:/g, '');
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);
  const [selected, setSelected] = useState<number | null>(null);
  const reporting = modules.filter((m) => m.insights && (m.status !== 'off' || m.insights.activity.points.some((v) => v > 0)));
  const [moduleKey, setModuleKey] = useState('');
  const chosenModule = reporting.find((m) => m.key === moduleKey) ?? reporting[0];
  const points = daily.slice(-range);
  const values = points.map((p) => p.signIns);
  const peak = Math.max(0, ...values);
  const average = values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0;
  const latest = points.at(-1);
  const selectedIndex = Math.min(Math.max(selected ?? points.length - 1, 0), points.length - 1);
  const current = points[selectedIndex];
  const topValue = niceCeiling(peak);
  const chartWidth = W - LEFT - RIGHT;
  const base = H - BOTTOM;
  const x = (i: number) => LEFT + (points.length > 1 ? (i / (points.length - 1)) * chartWidth : chartWidth / 2);
  const y = (value: number) => base - (value / topValue) * (base - TOP);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(p.signIns).toFixed(2)}`).join(' ');
  const area = points.length ? `${line} L${x(points.length - 1)},${base} L${x(0)},${base} Z` : '';
  const tickIndices = [...new Set([0, Math.floor((points.length - 1) / 3), Math.floor((points.length - 1) * 2 / 3), points.length - 1])].filter((i) => i >= 0);
  const modulePoints = chosenModule?.insights?.activity.points.slice(-range) ?? [];
  const moduleTotal = modulePoints.reduce((sum, n) => sum + n, 0);
  const modulePeak = Math.max(1, ...modulePoints);
  const moduleActivity = chosenModule?.insights?.activity;

  function chartKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !points.length) return;
    e.preventDefault();
    setSelected(e.key === 'Home' ? 0 : e.key === 'End' ? points.length - 1 : Math.max(0, Math.min(points.length - 1, selectedIndex + (e.key === 'ArrowLeft' ? -1 : 1))));
  }

  return (
    <section className={s.card} aria-labelledby={`${id}-heading`}>
      <header className={s.header}>
        <div>
          <h3 id={`${id}-heading`}>{title}</h3>
          <p>Unique people signing in each day</p>
        </div>
        <div className={s.headerTools}>
          <div className={s.ranges} role="group" aria-label="Engagement date range">
            {RANGES.map((days) => <button type="button" key={days} aria-pressed={range === days} onClick={() => { setRange(days); setSelected(null); }}>{days} days</button>)}
          </div>
          {onExpand && (
            <button type="button" className={s.expand} aria-label={`Open ${title} large`} title="Expand" onClick={(e) => onExpand((e.currentTarget.closest('section') ?? e.currentTarget).getBoundingClientRect())}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={EXPAND} /></svg>
            </button>
          )}
        </div>
      </header>

      <div className={s.summary}>
        <div className={s.mainStat}><span>{latest ? fmt.int(latest.signIns) : '—'}</span><span>Latest day{latest ? ` · ${fmt.day(latest.date)}` : ''}</span></div>
        <div className={s.secondaryStat}><b>{points.length ? fmt.int(average) : '—'}</b><span>Daily average</span></div>
        <div className={s.secondaryStat}><b>{points.length ? fmt.int(peak) : '—'}</b><span>Peak day</span></div>
      </div>

      {points.length ? (
        <>
          <div className={s.chartReadout} aria-live="polite" aria-atomic="true">
            <span className={s.legend}><i /> Daily sign-ins</span>
            <span>{current && <><b>{fmt.day(current.date)}</b><span className={s.readoutDivider}>/</span>{fmt.int(current.signIns)} {current.signIns === 1 ? 'person' : 'people'}</>}</span>
          </div>
          <div className={s.chart} tabIndex={0} role="group" aria-label="Daily sign-ins chart" aria-describedby={`${id}-instructions`} onKeyDown={chartKey} onMouseLeave={() => setSelected(null)}>
            <span className={s.srOnly} id={`${id}-instructions`}>Use Left and Right arrow keys to explore each day. Home selects the first day and End selects the last day. A data table is available below.</span>
            <div className={s.yAxis} aria-hidden="true">{[4, 3, 2, 1, 0].map((i) => <span key={i} style={{ top: `${y((topValue / 4) * i) / H * 100}%` }}>{fmt.int((topValue / 4) * i)}</span>)}</div>
            <div className={s.plot}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <defs><linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10a583" stopOpacity=".18" /><stop offset="100%" stopColor="#10a583" stopOpacity=".015" /></linearGradient></defs>
              {[0, 1, 2, 3, 4].map((i) => {
                const val = (topValue / 4) * i;
                return <line key={i} x1={LEFT} x2={W - RIGHT} y1={y(val)} y2={y(val)} stroke="#e9edf2" strokeDasharray={i ? '3 5' : undefined} vectorEffect="non-scaling-stroke" />;
              })}
              <path d={area} fill={`url(#${id}-fill)`} />
              <path d={line} fill="none" stroke="#079879" strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              {current && <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={TOP} y2={base} stroke="#05977a" strokeOpacity=".28" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
              {points.map((p, i) => {
                const half = chartWidth / Math.max(points.length - 1, 1) / 2;
                const start = Math.max(LEFT, x(i) - half);
                return <rect key={p.date} x={start} y={TOP - 7} width={Math.min(W - RIGHT, x(i) + half) - start} height={base - TOP + 14} fill="transparent" onPointerEnter={() => setSelected(i)} onClick={() => setSelected(i)} />;
              })}
            </svg>
            {current && <span aria-hidden="true" className={s.selectedPoint} style={{ left: `${x(selectedIndex) / W * 100}%`, top: `${y(current.signIns) / H * 100}%` }} />}
            </div>
            <div className={s.xAxis} aria-hidden="true">{tickIndices.map((i) => <span key={i} style={{ left: `${x(i) / W * 100}%`, transform: points.length === 1 ? 'translateX(-50%)' : i === 0 ? 'none' : i === points.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{fmt.day(points[i]?.date)}</span>)}</div>
          </div>
          {peak === 0 && <p className={s.noSignIns}>No sign-ins recorded in this period.</p>}
          <details className={s.dataDetails}>
            <summary>View daily data</summary>
            <div className={s.tableScroll}><table><caption className={s.srOnly}>Daily unique sign-ins over the selected period</caption><thead><tr><th scope="col">Date</th><th scope="col">People signed in</th></tr></thead><tbody>{points.map((p) => <tr key={p.date}><th scope="row">{fmt.date(p.date)}</th><td>{fmt.int(p.signIns)}</td></tr>)}</tbody></table></div>
          </details>
        </>
      ) : <div className={s.empty}>Engagement data will appear when people start signing in.</div>}

      {chosenModule && moduleActivity && (
        <div className={s.moduleSection}>
          <div className={s.moduleHeader}>
            <div><span className={s.moduleEyebrow}>Module activity</span><p>{moduleActivity.label}</p></div>
            <label className={s.modulePicker}><span className={s.srOnly}>Module activity to display</span><select value={chosenModule.key} onChange={(e) => setModuleKey(e.target.value)}>{reporting.map((m) => <option key={m.key} value={m.key}>{m.shortName || m.name}</option>)}</select><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg></label>
          </div>
          <div className={s.moduleBody}>
            <div className={s.moduleValue}><b>{fmt.int(moduleTotal)}</b><span>{moduleActivity.unit[moduleTotal === 1 ? 0 : 1]}<small>over {Math.min(range, modulePoints.length)} days</small></span></div>
            <div className={s.bars} role="img" aria-label={`${chosenModule.name}: ${fmt.int(moduleTotal)} ${moduleActivity.unit[moduleTotal === 1 ? 0 : 1]} over ${modulePoints.length} days`}>
              {modulePoints.map((value, i) => {
                const date = daily[daily.length - modulePoints.length + i]?.date;
                return <div key={i} className={cx(s.bar, value === 0 && s.barEmpty)} style={{ height: `${Math.max(5, (value / modulePeak) * 100)}%` }} title={`${date ? fmt.day(date) : `Day ${i + 1}`}: ${fmt.int(value)} ${moduleActivity.unit[value === 1 ? 0 : 1]}`} />;
              })}
            </div>
          </div>
          <p className={s.moduleNote}>Activity is measured separately for each module.</p>
        </div>
      )}
    </section>
  );
}

function niceCeiling(value: number) {
  if (value <= 4) return 4;
  const step = Math.max(1, 10 ** Math.floor(Math.log10(value / 4)));
  return Math.ceil(value / (step * 4)) * step * 4;
}
