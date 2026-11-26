'use client';

/**
 * The pieces both super admin overviews are built from — the platform Overview (/platform) and one college's Overview
 * tab: titled panels, the 7 / 14 / 30-day range menu, a day-by-day chart (line or columns) with its hover / arrow-key
 * readout, the module activity card (pick the module), a module card (its numbers and 30 days of activity) and a
 * module's top list. The numbers come from each module itself (server `platformInsights`), so every module shows up.
 * A card can open large (ExpandWindow): the window grows out of the card; a chart card's window (TrendWindow) adds
 * its range, line or columns, values on the chart, and the total, busiest day and average a day.
 * Styles: overview.module.css (wrap the page in `s.scope`).
 */
import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Menu } from '@/components/ui';
import { useOverlay, useOverlayHost } from '@/components/ui/overlay';
import { pageZoom } from '@/lib/zoom';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { ModuleInsights } from '@/lib/platform';
import s from './overview.module.css';

/* ---------- palette (the slate-blue scale) ---------- */
export const C1 = '#354c70';
export const C3 = '#dce6f7';
export const TRACK = '#eef0f3';
const GRID = '#e5e7eb';

/* ---------- outline icons used only on the overviews (24×24, drawn with the app's .ico stroke) ---------- */
export const P = {
  college: 'M4 21V9.5L12 4l8 5.5V21M2.5 21h19M10 21v-4h4v4M8 11.5h2v2H8zM14 11.5h2v2h-2z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  user: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM20 21a8 8 0 0 0-16 0',
  calendar: 'M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01',
  pie: 'M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z',
  pulse: 'M22 12h-4l-3 9L9 3l-3 9H2',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z',
  signIn: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  wallet: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  layers: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  book: 'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z',
  // course subjects
  code: 'm18 16 4-4-4-4M6 8l-4 4 4 4M14.5 4l-5 16',
  atom: 'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5ZM15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z',
  flask: 'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2M6.453 15h11.094M8.5 2h7',
  sigma: 'M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2',
  bulb: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4',
  wifi: 'M12 20h.01M2 8.82a15 15 0 0 1 20 0M5 12.86a10 10 0 0 1 14 0M8.5 16.43a5 5 0 0 1 7 0',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  database: 'M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3zM3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3',
  cpu: 'M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 9h6v6H9z',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  compass: 'M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12.99 6.74l1.93 3.44M19.14 12a10 10 0 0 1-14.27 0M21 21l-2.16-3.84M3 21l8.02-14.26',
  leaf: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10ZM2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12',
  bars: 'M3 3v18h18M8 17v-5M13 17V8M18 17v-9',
  wrench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  // hall types
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  laptop: 'M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16',
  board: 'M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3M7 21l5-5 5 5',
  // a card's "open large" button
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
} as const;

/** A course's subject, read from its title, picks its icon (the book when nothing matches). */
const SUBJECTS: Array<[RegExp, string]> = [
  [/program|python|java|coding|\bcode|software|web|app dev|algorithm|data struct|c\+\+/i, P.code],
  [/physic|quantum|optic/i, P.atom],
  [/chemi/i, P.flask],
  [/math|calculus|algebra|statistic|probabilit|discrete|numerical/i, P.sigma],
  [/aptitude|reasoning|logic|puzzle/i, P.bulb],
  [/english|language|tamil|hindi|soft skill|communication skill|writing|literature/i, P.chat],
  [/wireless|communication|network|signal|antenna|telecom/i, P.wifi],
  [/database|dbms|sql/i, P.database],
  [/electronic|digital|micro|embedded|vlsi|processor|computer architecture/i, P.cpu],
  [/electric|circuit|power system/i, P.zap],
  [/mechanic|thermo|fluid|manufactur|automobile|machine/i, P.gear],
  [/civil|concrete|structur|design|drawing|graphic|survey|architect/i, P.compass],
  [/environment|biolog|ecolog|botany|zoology|life science/i, P.leaf],
  [/management|econom|business|account|financ|marketing|entrepreneur/i, P.bars],
  [/skill|workshop|\blab\b|practical|training/i, P.wrench],
];
const courseIcon = (title: string) => SUBJECTS.find(([re]) => re.test(title))?.[1] ?? P.book;
const HALL_ICON: Record<string, string> = { AUDITORIUM: P.mic, LAB: P.laptop, CONFERENCE: P.users };

export type Range = 7 | 14 | 30;
const RANGES: Range[] = [7, 14, 30];
type Point = { date: string; value: number };
/** A module with its insights (the overviews only draw modules that have some). */
export type InsightModule = { key: string; name: string; icon: string; insights: ModuleInsights };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11-25" → "25 Nov". */
export const dm = (ymd: string) => {
  const [, m, d] = ymd.split('-').map(Number);
  return `${d} ${MON[(m ?? 1) - 1]}`;
};
/** 1 Dec 2026 → "01 Dec 2026", like the Colleges list. */
export const day = (iso: string) => {
  const d = fmt.date(iso);
  return /^\d\s/.test(d) ? `0${d}` : d;
};
/** A round top for the y-axis whose half is a whole number too: 2, 4, 10, 20, 50, 100, 400, 500 … */
const niceTop = (v: number) => {
  const half = Math.max(1, v) / 2;
  const p = 10 ** Math.floor(Math.log10(half));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= half && Number.isInteger(x)) ?? 10 * p;
  return Math.max(2, step * 2);
};
export const plural = (n: number, unit: [string, string]) => (n === 1 ? unit[0] : unit[1]);
export const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Whether a module's insights hold anything at all (a number, or a day with activity). */
export const anyData = (ins: ModuleInsights) => ins.stats.some((st) => !!st.value) || ins.activity.points.some((v) => v > 0);

/**
 * A titled white card: icon tile, heading, and an optional note or control on the right. With `onExpand`, the
 * diagonal-arrows button in its top-right corner opens it large — handed the card's own box, so the window grows out of it.
 */
export function Panel({ i, title, icon, right, className, flush, onExpand, children }: { i: number; title: string; icon: string; right?: ReactNode; className?: string; flush?: boolean; onExpand?: (from: DOMRect) => void; children: ReactNode }) {
  return (
    <section className={cx(s.card, s.panel, s.enter, className)} style={{ '--i': Math.min(i, 10) } as CSSProperties} aria-label={title}>
      <header className={s.panelHead}>
        <span className={s.headIcon}>
          <Icon d={icon} size={15} />
        </span>
        <h2 className={s.panelTitle}>{title}</h2>
        {right != null && <div className={s.panelRight}>{right}</div>}
        {onExpand && (
          <button type="button" className={s.expandBtn} aria-label={`Open ${title} large`} title="Expand" onClick={(e) => onExpand((e.currentTarget.closest('section') ?? e.currentTarget).getBoundingClientRect())}>
            <Icon d={P.expand} size={14} />
          </button>
        )}
      </header>
      <div className={cx(s.panelBody, flush && s.flushBody)}>{children}</div>
    </section>
  );
}

export function RangeMenu({ value, onChange, label }: { value: Range; onChange: (r: Range) => void; label: string }) {
  return (
    <Menu
      align="right"
      className="min-w-[150px]!"
      trigger={({ open, toggle }) => (
        <button type="button" className={s.range} aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: last ${value} days. Change range`} onClick={toggle}>
          Last {value} days
          <Icon name="chevDown" size={12} className={s.rangeChev} />
        </button>
      )}
    >
      {(close) =>
        RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="menuitemradio"
            aria-checked={r === value}
            className={s.rangeItem}
            onClick={() => {
              onChange(r);
              close();
            }}
          >
            Last {r} days
            {r === value && <Icon name="check" size={13} className={s.rangeTick} />}
          </button>
        ))
      }
    </Menu>
  );
}

/* ---------- a card opened large ---------- */

/** The transform that lays `el` (where it ends up) over the box it grows from. Rects are screen pixels; the shift is
 * set in page pixels, so it is divided by the page zoom (lib/zoom). */
function boxTransform(el: HTMLElement, from: DOMRect) {
  const to = el.getBoundingClientRect();
  const z = pageZoom(el);
  const dx = (from.left + from.width / 2 - (to.left + to.width / 2)) / z;
  const dy = (from.top + from.height / 2 - (to.top + to.height / 2)) / z;
  return `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}
const stillMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const GROW_MS = 420;

/**
 * A card opened large: the window grows out of the card it came from (its spot and size) into the middle of the
 * screen, and shrinks back into it on close — ×, Esc or a click outside. `controls` sit in its header.
 */
export function ExpandWindow({ from, title, icon, controls, width = 1040, onClose, children }: { from: DOMRect; title: string; icon: string; controls?: ReactNode; width?: number; onClose: () => void; children: ReactNode }) {
  const host = useOverlayHost();
  const win = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'from' | 'open' | 'closing'>('from');
  const titleId = useId();
  const close = () => {
    const el = win.current;
    if (phase === 'closing') return;
    if (!el || stillMotion()) return onClose();
    setPhase('closing');
    el.style.transform = boxTransform(el, from);
    window.setTimeout(onClose, GROW_MS);
  };
  useOverlay(win, !!host, close, { autoFocus: false });
  // Focus the window itself (not its first choice, which would look picked); after useOverlay has noted the card's
  // button, so closing hands focus back to it.
  useEffect(() => {
    if (host) win.current?.focus({ preventScroll: true });
  }, [host]);
  // Start over the card (laid out there at once), then let it grow to its own place — no waiting on a frame, so it
  // opens the same in a tab the browser is holding back.
  useLayoutEffect(() => {
    const el = win.current;
    if (!el) return;
    if (!stillMotion()) {
      el.style.transition = 'none';
      el.style.transform = ''; // measured where it ends up, even when this runs again (React's dev double run)
      el.style.transform = boxTransform(el, from);
      void el.offsetWidth;
      el.style.transition = '';
      el.style.transform = '';
    }
    setPhase('open');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host]);
  if (!host) return null;
  return createPortal(
    <div className={cx(s.scope, s.xlayer)} data-phase={phase}>
      <div className={s.xback} aria-hidden="true" onClick={close} />
      <div ref={win} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={s.xwin} style={{ width: `min(${width}px, 100%)`, '--grow': `${GROW_MS}ms` } as CSSProperties}>
        <div className={s.xinner}>
          <header className={s.xhead}>
            <span className={s.headIcon}>
              <Icon d={icon} size={15} />
            </span>
            <h2 id={titleId} className={s.xtitle}>
              {title}
            </h2>
            {controls && <div className={s.xcontrols}>{controls}</div>}
            <button type="button" className={s.xclose} aria-label="Close" onClick={close}>
              <Icon name="x" size={16} />
            </button>
          </header>
          <div className={s.xbody}>{children}</div>
        </div>
      </div>
    </div>,
    host,
  );
}

/** A small either-or choice in a window's header (range, line or columns). */
function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className={s.xseg} role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** One day-by-day series a chart window can show — all 30 days; the window cuts the range. */
export type Series = { key: string; name: string; label: string; title: string; unit: [string, string]; points: Point[] };

/**
 * A chart card opened large: the series (when there are several), the range, line or columns, and values on the chart;
 * the total, the busiest day and the average a day for what is shown. Hover, touch or arrow keys read each day.
 */
export function TrendWindow({ from, title, icon, series, start, onClose }: { from: DOMRect; title: string; icon: string; series: Series[]; start: { key?: string; range: Range; kind: 'line' | 'bars' }; onClose: () => void }) {
  const [key, setKey] = useState(start.key ?? series[0]?.key);
  const [range, setRange] = useState<Range>(start.range);
  const [kind, setKind] = useState<'line' | 'bars'>(start.kind);
  const [values, setValues] = useState(false);
  const sr = series.find((x) => x.key === key) ?? series[0];
  const points = sr ? sr.points.slice(-range) : [];
  const sum = total(points.map((p) => p.value));
  const busiest = points.reduce<Point | null>((b, p) => (!b || p.value > b.value ? p : b), null);
  const avg = points.length ? sum / points.length : 0;
  return (
    <ExpandWindow
      from={from}
      title={title}
      icon={icon}
      onClose={onClose}
      controls={
        <>
          <Seg label="Range" value={range} onChange={setRange} options={RANGES.map((r) => [r, `${r} days`])} />
          <Seg label="Chart" value={kind} onChange={setKind} options={[['line', 'Line'], ['bars', 'Bars']]} />
          <button type="button" className={s.xtoggle} aria-pressed={values} onClick={() => setValues((v) => !v)}>
            Values
          </button>
        </>
      }
    >
      {series.length > 1 && sr && (
        <div className={s.tabs} role="tablist" aria-label="Module">
          {series.map((x) => (
            <button key={x.key} type="button" role="tab" aria-selected={x.key === sr.key} className={s.tab} onClick={() => setKey(x.key)}>
              {x.name}
            </button>
          ))}
        </div>
      )}
      <div className={s.xstats}>
        <div className={s.xstat}>
          <span>Total</span>
          <b>{fmt.int(sum)}</b>
        </div>
        <div className={s.xstat}>
          <span>Busiest day</span>
          <b>{busiest && busiest.value > 0 ? `${dm(busiest.date)} · ${fmt.int(busiest.value)}` : '—'}</b>
        </div>
        <div className={s.xstat}>
          <span>Average a day</span>
          <b>{avg >= 10 || avg === 0 ? fmt.int(avg) : avg.toFixed(1)}</b>
        </div>
      </div>
      {sr && (
        <>
          <div className={s.caption}>
            <span>{sr.label} per day</span>
            <span>Last {range} days</span>
          </div>
          <div className={s.xchart}>
            <Trend key={`${sr.key}-${range}-${kind}`} kind={kind} points={points} unit={sr.unit} title={sr.title} values={values} maxBar={34} />
          </div>
        </>
      )}
    </ExpandWindow>
  );
}

/** People signed in per day, with its own range. */
export function SignInsCard({ i, daily }: { i: number; daily: Array<{ date: string; signIns: number }> | undefined }) {
  const [range, setRange] = useState<Range>(14);
  const [big, setBig] = useState<DOMRect | null>(null);
  const points = daily?.slice(-range).map((x) => ({ date: x.date, value: x.signIns }));
  return (
    <Panel i={i} title="Sign-ins" icon={P.users} right={<RangeMenu value={range} onChange={setRange} label="Sign-ins" />} className={s.chartCard} onExpand={daily ? setBig : undefined}>
      {points ? <Trend key={range} kind="line" points={points} unit={['person', 'people']} title="People signed in" /> : <SkeletonBlock />}
      {big && daily && (
        <TrendWindow
          from={big}
          title="Sign-ins"
          icon={P.users}
          start={{ range, kind: 'line' }}
          onClose={() => setBig(null)}
          series={[{ key: 'sign-ins', name: 'Sign-ins', label: 'People signed in', title: 'People signed in', unit: ['person', 'people'], points: daily.map((x) => ({ date: x.date, value: x.signIns })) }]}
        />
      )}
    </Panel>
  );
}

function SkeletonBlock() {
  return <span aria-hidden="true" className="skel mt-3 block h-[160px] w-full" />;
}

/** Each module's activity per day — pick the module; the busiest one shows first. */
export function ActivityCard({ i, loading, modules, dates }: { i: number; loading: boolean; modules: InsightModule[]; dates: string[] }) {
  const [range, setRange] = useState<Range>(14);
  const [picked, setPicked] = useState<string | null>(null);
  const [big, setBig] = useState<DOMRect | null>(null);
  const busiest = [...modules].sort((a, b) => total(b.insights.activity.points) - total(a.insights.activity.points))[0];
  const m = modules.find((x) => x.key === picked) ?? busiest;
  const tabs = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!m || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    const at = modules.findIndex((x) => x.key === m.key);
    const next = modules[(at + (e.key === 'ArrowRight' ? 1 : modules.length - 1)) % modules.length];
    if (!next) return;
    e.preventDefault();
    setPicked(next.key);
    tabs.current?.querySelector<HTMLButtonElement>(`[data-key="${next.key}"]`)?.focus();
  };
  const points = m ? dates.map((date, k) => ({ date, value: m.insights.activity.points[k] ?? 0 })).slice(-range) : [];
  return (
    <Panel i={i} title="Module activity" icon={P.pulse} right={<RangeMenu value={range} onChange={setRange} label="Module activity" />} className={s.chartCard} onExpand={!loading && m ? setBig : undefined}>
      {loading ? (
        <SkeletonBlock />
      ) : !m ? (
        <p className={s.empty}>No module data yet</p>
      ) : (
        <>
          <div ref={tabs} className={s.tabs} role="tablist" aria-label="Module" onKeyDown={move}>
            {modules.map((x) => (
              <button key={x.key} type="button" role="tab" data-key={x.key} aria-selected={x.key === m.key} tabIndex={x.key === m.key ? 0 : -1} className={s.tab} onClick={() => setPicked(x.key)}>
                {x.name}
              </button>
            ))}
          </div>
          <div className={s.caption}>
            <span>{m.insights.activity.label} per day</span>
            <span className="num">{fmt.int(total(points.map((p) => p.value)))} in all</span>
          </div>
          <Trend key={`${m.key}-${range}`} kind="bars" points={points} unit={m.insights.activity.unit} title={`${m.name} ${m.insights.activity.label.toLowerCase()}`} />
        </>
      )}
      {big && m && (
        <TrendWindow
          from={big}
          title="Module activity"
          icon={P.pulse}
          start={{ key: m.key, range, kind: 'bars' }}
          onClose={() => setBig(null)}
          series={modules.map((x) => ({
            key: x.key,
            name: x.name,
            label: x.insights.activity.label,
            title: `${x.name} ${x.insights.activity.label.toLowerCase()}`,
            unit: x.insights.activity.unit,
            points: dates.map((date, k) => ({ date, value: x.insights.activity.points[k] ?? 0 })),
          }))}
        />
      )}
    </Panel>
  );
}

/** The element's size in px, kept current as it resizes (charts draw in real pixels so dots stay round). */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize((old) => (old.w === el.clientWidth && old.h === el.clientHeight ? old : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Rounded-top column (square at the baseline). */
const column = (x: number, y: number, w: number, h: number, r: number) => `M${x},${y + h}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`;

/** Where a readout sits over a point: centred, or kept inside near the edges. */
const tipShift = (x: number, w: number, left = 0) => (x > w - 60 ? 'calc(-100% + 14px)' : x < left + 44 ? '-14px' : '-50%');

/**
 * One series over days: a line with a soft area and dots, or columns. Dashed gridlines at half and the top, a solid
 * baseline; dates at the start, middle and end. Hover, touch or arrow keys show the day's value; the line also keeps
 * its latest value showing at its end. It fills the card's height. `values` writes each day's value over it (a
 * window's "Values"); `maxBar` lets columns grow wider where there is room.
 */
export function Trend({ kind, points, unit, title, values = false, maxBar = 14 }: { kind: 'line' | 'bars'; points: Point[]; unit: [string, string]; title: string; values?: boolean; maxBar?: number }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [hot, setHot] = useState<number | null>(null);
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const n = points.length;
  const H = Math.max(120, h);
  const TOP = values ? 26 : 10;
  const BASE = H - 26;
  const LEFT = 34;
  const W = Math.max(w, LEFT + 60);
  const max = niceTop(Math.max(0, ...points.map((p) => p.value)));
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const band = (W - LEFT) / Math.max(1, n);
  const xAt = kind === 'line' ? (i: number) => (n > 1 ? LEFT + 2 + (i * (W - LEFT - 12)) / (n - 1) : LEFT + (W - LEFT) / 2) : (i: number) => LEFT + band * (i + 0.5);
  const barW = Math.max(3, Math.min(maxBar, band * 0.62));
  const last = n - 1;
  const mid = Math.floor(last / 2);
  const showDots = n <= 14 || values;

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${xAt(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = n ? `${line}L${xAt(last).toFixed(1)},${BASE}L${xAt(0).toFixed(1)},${BASE}Z` : '';

  const nearest = (e: PointerEvent<HTMLDivElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x)) best = i;
    setHot(best);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = e.key === 'ArrowRight' ? Math.min(last, (hot ?? -1) + 1) : e.key === 'ArrowLeft' ? Math.max(0, (hot ?? n) - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (to == null) return;
    e.preventDefault();
    setHot(to);
  };

  // The readout: the hovered day, or (on the line, unless every value is written) the latest value.
  const at = hot ?? (kind === 'line' && n && !values ? last : null);
  const atValue = at == null ? 0 : points[at]!.value;
  const tipTop = kind === 'line' ? y(atValue) : BASE - (atValue > 0 ? Math.max(2, BASE - y(atValue)) : 2);
  const labels = n > 2 ? [0, mid, last] : n === 2 ? [0, 1] : n ? [0] : [];

  return (
    <>
      <div
        ref={box}
        className={s.chart}
        tabIndex={0}
        role="img"
        aria-label={`${title} per day, last ${n} days. Use the arrow keys to read each day.`}
        onPointerMove={nearest}
        onPointerDown={nearest}
        onPointerLeave={() => setHot(null)}
        onFocus={() => setHot(last)}
        onBlur={() => setHot(null)}
        onKeyDown={key}
      >
        {w > 0 && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            <defs>
              <linearGradient id={`a${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#8eafe4" stopOpacity="0.4" />
                <stop offset="1" stopColor="#8eafe4" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id={`b${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#56719f" />
                <stop offset="1" stopColor={C1} />
              </linearGradient>
            </defs>
            {[0, max / 2, max].map((t, k) => (
              <g key={k}>
                <line x1={LEFT} x2={W} y1={y(t)} y2={y(t)} stroke={GRID} strokeDasharray={k ? '3 4' : undefined} />
                <text x={LEFT - 10} y={y(t)} dy="0.35em" textAnchor="end" className={s.axisText}>
                  {fmt.int(t)}
                </text>
              </g>
            ))}
            <line x1={LEFT} x2={LEFT} y1={TOP} y2={BASE} stroke={GRID} />
            {labels.map((i) => (
              <text
                key={i}
                x={i === 0 ? Math.max(LEFT, xAt(0) - (kind === 'bars' ? barW / 2 : 0)) : i === last ? Math.min(W, xAt(last) + (kind === 'bars' ? barW / 2 : 5)) : xAt(i)}
                y={BASE + 18}
                textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
                className={s.axisText}
              >
                {dm(points[i]!.date)}
              </text>
            ))}
            {hot != null && <line x1={xAt(hot)} x2={xAt(hot)} y1={TOP} y2={BASE} stroke="#c3cee0" strokeDasharray="3 4" />}
            {kind === 'line' ? (
              <>
                <path d={area} fill={`url(#a${gid})`} className={s.fadeIn} />
                <path d={line} fill="none" stroke={C1} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" pathLength={1} className={s.draw} />
                {points.map((p, i) =>
                  showDots || i === hot || i === last ? (
                    <circle key={i} cx={xAt(i)} cy={y(p.value)} r={i === hot ? 4.75 : 3.25} fill={C1} stroke="#fff" strokeWidth={1.75} className={s.dot} style={{ '--k': n > 1 ? i / last : 0 } as CSSProperties} />
                  ) : null,
                )}
              </>
            ) : (
              points.map((p, i) => {
                const x0 = xAt(i) - barW / 2;
                if (p.value <= 0) return <rect key={i} x={x0} y={BASE - 2} width={barW} height={2} rx={1} fill={C3} />;
                const bh = Math.max(2, BASE - y(p.value));
                return <path key={i} d={column(x0, BASE - bh, barW, bh, Math.min(3, barW / 2, bh))} fill={`url(#b${gid})`} className={s.bar} style={{ '--k': n > 1 ? i / last : 0, opacity: hot == null || hot === i ? 1 : 0.42 } as CSSProperties} />;
              })
            )}
            {values &&
              points.map((p, i) =>
                p.value > 0 ? (
                  <text key={`v${i}`} x={xAt(i)} y={kind === 'line' ? y(p.value) - 10 : BASE - Math.max(2, BASE - y(p.value)) - 6} textAnchor="middle" className={s.valueText}>
                    {fmt.int(p.value)}
                  </text>
                ) : null,
              )}
          </svg>
        )}
        {at != null && w > 0 && (
          <div className={cx(s.tip, hot == null && s.tipNow)} style={{ left: xAt(at), top: tipTop, transform: `translate(${tipShift(xAt(at), W, LEFT)}, calc(-100% - 10px))` }}>
            <b>{fmt.int(atValue)}</b>
            {hot != null && (
              <span>
                {plural(atValue, unit)} · {dm(points[at]!.date)}
              </span>
            )}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>
          {title} per day, last {n} days
        </caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.date}>
              <th scope="row">{dm(p.date)}</th>
              <td>{p.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** A module: its headline numbers and its last 30 days of activity; `right` sits in the header (colleges, status …). */
export function ModuleCard({ i, m, dates, right }: { i: number; m: InsightModule; dates: string[]; right?: ReactNode }) {
  const a = m.insights.activity;
  return (
    <Panel i={i} title={m.name} icon={m.icon} right={right}>
      <div className={s.mstats}>
        {m.insights.stats.map((st) => (
          <div key={st.label} className={s.mstat}>
            <span className={s.mstatLabel} title={st.label}>
              {st.label}
            </span>
            <span className={s.mstatValue}>{st.value == null ? '—' : st.format === 'pct' ? `${st.value}%` : fmt.int(st.value)}</span>
          </div>
        ))}
      </div>
      <div className={s.caption}>
        <span>{a.label} per day</span>
        <span>Last {a.points.length} days</span>
      </div>
      <Spark points={a.points} dates={dates} unit={a.unit} label={`${m.name} ${a.label.toLowerCase()}`} />
    </Panel>
  );
}

/** Small columns for a module card: one per day, hover / arrow keys show the day. */
function Spark({ points, dates, unit, label }: { points: number[]; dates: string[]; unit: [string, string]; label: string }) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const [hot, setHot] = useState<number | null>(null);
  const n = points.length;
  const H = 40;
  const max = Math.max(1, ...points);
  const band = w / Math.max(1, n);
  const bw = Math.max(2, Math.min(9, band * 0.62));
  const xAt = (i: number) => band * (i + 0.5);
  const pick = (e: PointerEvent<HTMLDivElement>) => setHot(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / band))));
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = e.key === 'ArrowRight' ? Math.min(n - 1, (hot ?? -1) + 1) : e.key === 'ArrowLeft' ? Math.max(0, (hot ?? n) - 1) : null;
    if (to == null) return;
    e.preventDefault();
    setHot(to);
  };
  const v = hot == null ? 0 : (points[hot] ?? 0);
  return (
    <div
      ref={box}
      className={s.spark}
      tabIndex={0}
      role="img"
      aria-label={`${label} per day, last ${n} days: ${fmt.int(total(points))} in all, most in a day ${fmt.int(Math.max(0, ...points))}`}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={() => setHot(null)}
      onFocus={() => setHot(n - 1)}
      onBlur={() => setHot(null)}
      onKeyDown={key}
    >
      {w > 0 && (
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden="true">
          {points.map((p, i) => {
            const x0 = xAt(i) - bw / 2;
            if (p <= 0) return <rect key={i} x={x0} y={H - 2} width={bw} height={2} rx={1} fill={C3} />;
            const bh = Math.max(3, (p / max) * H);
            return <path key={i} d={column(x0, H - bh, bw, bh, Math.min(2, bw / 2, bh))} fill={C1} className={s.bar} style={{ '--k': n > 1 ? i / (n - 1) : 0, opacity: hot == null || hot === i ? 1 : 0.4 } as CSSProperties} />;
          })}
        </svg>
      )}
      {hot != null && w > 0 && (
        <div className={s.tip} style={{ left: xAt(hot), top: H - Math.max(3, (v / max) * H), transform: `translate(${tipShift(xAt(hot), w)}, calc(-100% - 8px))` }}>
          <b>{fmt.int(v)}</b>
          <span>
            {plural(v, unit)}
            {dates[hot] ? ` · ${dm(dates[hot])}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

/** A module's top list: rows with their icon, a line under the name, a bar against the first and the number. `linkCollege` links each row's line to its college. */
export function TopCard({ i = 10, m, linkCollege = false }: { i?: number; m: InsightModule; linkCollege?: boolean }) {
  const top = m.insights.top!;
  const max = Math.max(1, ...top.rows.map((r) => r.value));
  const icon = (r: (typeof top.rows)[number]) =>
    top.kind === 'company' ? null : top.kind === 'course' ? courseIcon(r.name) : top.kind === 'hall' ? (HALL_ICON[r.tag ?? ''] ?? P.board) : m.icon;
  return (
    <Panel i={i} title={top.title} icon={P.trophy} right={m.name}>
      <div className={s.rows}>
        {top.rows.map((r, k) => {
          const d = icon(r);
          return (
            <div key={r.id} className={s.row} title={`${r.name}: ${fmt.int(r.value)} ${plural(r.value, top.unit)}`}>
              <span className={s.rowIcon} aria-hidden="true">
                {d ? <Icon d={d} size={15} /> : r.name.trim().slice(0, 1).toUpperCase()}
              </span>
              <span className={s.rowText}>
                <span className={s.rowName}>{r.name}</span>
                {linkCollege ? (
                  <Link href={`/platform/colleges/${r.collegeId}`} className={s.rowSub}>
                    {r.sub}
                  </Link>
                ) : (
                  <span className={s.rowSub}>{r.sub}</span>
                )}
              </span>
              <span className={s.track} role="img" aria-label={`${fmt.int(r.value)} ${plural(r.value, top.unit)}`}>
                <span className={s.fill} style={{ width: `${(r.value / max) * 100}%`, '--i': k } as CSSProperties} />
              </span>
              <span className={s.rowValue}>{fmt.int(r.value)}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
