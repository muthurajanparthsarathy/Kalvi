'use client';

/**
 * Picking a day in Hall booking. The strip shows the days ahead like show dates (free slots on each, your own bookings
 * dotted); its "All dates" tile opens a big two-month calendar — free slots per day with a fill bar, closed days,
 * days not open for booking yet, your bookings — plus quick jumps and your coming bookings to jump to.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { addDays, dayLabel, dayParts, span, type Booking, type DayCount } from '@/lib/hall';
import { StatusPill } from './Visuals';

/** The days ahead, like show dates: weekday, date, and how many slots are free (or why it's closed). */
export function DateStrip({ today, from, value, days, onChange }: { today: string; from?: string; value: string; days?: DayCount[]; onChange: (d: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cal, setCal] = useState(false);
  const start = from ?? today;
  const list: DayCount[] = days ?? Array.from({ length: 28 }, (_, i) => ({ date: addDays(start, i), closed: null, free: -1, total: 0 }));
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * 420, behavior: 'smooth' });
  useEffect(() => {
    ref.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [value, days]);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label="Earlier days"
        onClick={() => scroll(-1)}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink-3 hover:text-ink max-[700px]:hidden"
      >
        <Icon name="chevLeft" size={15} />
      </button>
      <div ref={ref} className="flex flex-1 gap-2 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none]">
        {list.map((d) => {
          const p = dayParts(d.date);
          const on = d.date === value;
          const label = d.date === today ? 'Today' : d.date === addDays(today, 1) ? 'Tomorrow' : p.wd;
          return (
            <button
              key={d.date}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(d.date)}
              title={[
                d.closed ? `Closed — ${d.closed}` : d.later ? 'Not open for booking yet' : d.free >= 0 ? `${d.free} free slots` : null,
                d.mine ? `You have ${d.mine} booking${d.mine === 1 ? '' : 's'}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              className={cx(
                'relative flex w-[78px] shrink-0 flex-col items-center gap-0.5 rounded-12 border px-2 py-2 transition-all',
                on
                  ? 'border-ink bg-ink text-white shadow-[0_8px_20px_-12px_rgba(23,24,27,.7)]'
                  : d.closed || d.later
                    ? 'border-line bg-subtle text-ink-4'
                    : 'border-line bg-white text-ink hover:border-control-hover',
              )}
            >
              {!!d.mine && <span aria-hidden="true" className={cx('absolute right-2 top-2 h-1.5 w-1.5 rounded-full', on ? 'bg-white' : 'bg-accent')} />}
              <span className={cx('text-[11px] font-medium', on ? 'text-white/70' : p.weekend ? 'text-warn-text' : 'text-ink-3')}>{label}</span>
              <span className="num text-[19px] font-semibold leading-tight tracking-[-.02em]">{p.day}</span>
              <span className={cx('text-[10.5px]', on ? 'text-white/70' : 'text-ink-4')}>{p.mon}</span>
              <span
                className={cx(
                  'num mt-0.5 rounded-full px-1.5 text-[10.5px] font-medium',
                  on ? 'bg-white/15 text-white' : d.closed || d.later ? 'text-ink-4' : d.free === 0 ? 'bg-danger-wash text-danger' : 'bg-accent-row text-accent-ink',
                )}
              >
                {d.closed ? 'Closed' : d.later ? 'Not open' : d.free < 0 ? '·' : d.free === 0 ? 'Full' : `${d.free} free`}
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="Later days"
        onClick={() => scroll(1)}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink-3 hover:text-ink max-[700px]:hidden"
      >
        <Icon name="chevRight" size={15} />
      </button>
      <button
        type="button"
        onClick={() => setCal(true)}
        aria-haspopup="dialog"
        className="flex w-[84px] shrink-0 flex-col items-center justify-center gap-1 self-stretch rounded-12 border border-dashed border-control bg-white text-ink-2 transition-colors hover:border-ink hover:text-ink"
      >
        <Icon name="calendar" size={18} />
        <span className="text-[11.5px] font-medium leading-tight">All dates</span>
      </button>
      {cal && (
        <CalendarDialog
          today={today}
          value={value}
          onClose={() => setCal(false)}
          onPick={(d) => {
            setCal(false);
            onChange(d);
          }}
        />
      )}
    </div>
  );
}

// ───────────── The calendar ─────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** "2026-10" ± n months. */
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const daysInMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const AHEAD = 12; // months you can page forward

/** A big calendar of the months ahead: tap a day to open it. */
export function CalendarDialog({ today, value, onPick, onClose, title = 'Pick a day' }: { today: string; value: string; onPick: (d: string) => void; onClose: () => void; title?: string }) {
  const first = today.slice(0, 7);
  const [month, setMonth] = useState(value.slice(0, 7) < first ? first : value.slice(0, 7));
  const [two, setTwo] = useState(true);
  useEffect(() => {
    const fit = () => setTwo(window.innerWidth >= 900);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const last = shiftMonth(first, AHEAD - 1);
  const shown = two ? [month, shiftMonth(month, 1)] : [month];
  const mine = useQuery({ queryKey: ['hall', 'mine', 'upcoming'], queryFn: () => api.get<{ items: Booking[] }>('/hall/bookings/mine', { view: 'upcoming' }) });
  const coming = (mine.data?.items ?? []).slice(0, 6);
  const nextMonday = (() => {
    const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    return addDays(today, 7 - wd);
  })();
  const jump = (d: string) => onPick(d);
  return (
    <Dialog open onClose={onClose} width={two ? 940 : 480} title={title} description="Free slots across the halls you can book. Tap a day to see its halls.">
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          ['Today', today],
          ['Tomorrow', addDays(today, 1)],
          ['Next Monday', nextMonday],
          ['In 2 weeks', addDays(today, 14)],
        ].map(([label, d]) => (
          <button
            key={label}
            type="button"
            onClick={() => jump(d!)}
            className={cx(
              'h-8 rounded-full border px-3 text-12 transition-colors',
              d === value ? 'border-ink bg-ink font-medium text-white' : 'border-control bg-white text-ink-2 hover:border-control-hover hover:text-ink',
            )}
          >
            {label}
            <span className={cx('num ml-1.5', d === value ? 'text-white/70' : 'text-ink-4')}>{dayLabel(d!).split(' ').slice(1).join(' ')}</span>
          </button>
        ))}
      </div>

      <div className="relative">
        <div className={cx('grid gap-8', two ? 'grid-cols-2' : 'grid-cols-1')}>
          {shown.map((m, i) => (
            <Month
              key={m}
              month={m}
              today={today}
              value={value}
              onPick={jump}
              prev={i === 0 ? (m > first ? () => setMonth(shiftMonth(month, -1)) : null) : undefined}
              next={i === shown.length - 1 ? (shiftMonth(m, 1) <= last ? () => setMonth(shiftMonth(month, 1)) : null) : undefined}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-soft pt-3 text-12 text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1 w-5 rounded-full bg-accent" aria-hidden="true" />
          Free slots
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1 w-5 rounded-full bg-[#D98B2B]" aria-hidden="true" />
          Filling up
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          Your booking
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-4" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #E9E9EC 0 3px, #F8F8F9 3px 6px)' }} aria-hidden="true" />
          Closed
        </span>
      </div>

      {coming.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Your coming bookings">
          <h3 className="text-125 font-medium text-ink-2">Coming up for you</h3>
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {coming.map((b) => {
              const p = dayParts(b.date);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => jump(b.date)}
                  className="flex min-w-[220px] max-w-[260px] shrink-0 items-center gap-3 rounded-10 border border-line bg-white p-2 text-left hover:border-control-hover"
                >
                  <span className="flex w-10 shrink-0 flex-col items-center rounded-8 bg-shell py-1 leading-none">
                    <span className="text-[10px] font-semibold uppercase tracking-[.06em] text-ink-4">{p.mon}</span>
                    <span className="num text-[16px] font-semibold text-ink">{p.day}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <b className="truncate text-12 font-semibold text-ink">{b.hall.name}</b>
                    <span className="num truncate text-115 text-ink-3">{span(b.startsAt, b.endsAt)}</span>
                  </span>
                  <StatusPill status={b.status} className="h-5! px-2! text-[10.5px]!" />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </Dialog>
  );
}

function Month({ month, today, value, onPick, prev, next }: { month: string; today: string; value: string; onPick: (d: string) => void; prev?: (() => void) | null; next?: (() => void) | null }) {
  const n = daysInMonth(month);
  const from = `${month}-01`;
  const q = useQuery({ queryKey: ['hall', 'days', 'month', month], queryFn: () => api.get<{ items: DayCount[] }>('/hall/days', { from, count: n }) });
  const byDate = new Map((q.data?.items ?? []).map((d) => [d.date, d]));
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const arrow = (dir: 'prev' | 'next', go: (() => void) | null | undefined) =>
    go === undefined ? (
      <span className="h-8 w-8" />
    ) : (
      <button
        type="button"
        onClick={go ?? undefined}
        disabled={!go}
        aria-label={dir === 'prev' ? 'Earlier month' : 'Later month'}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-ink-3 hover:text-ink disabled:opacity-35"
      >
        <Icon name={dir === 'prev' ? 'chevLeft' : 'chevRight'} size={14} />
      </button>
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        {arrow('prev', prev)}
        <h3 className="text-14 font-semibold text-ink">
          {MONTHS[m - 1]} <span className="num font-normal text-ink-3">{y}</span>
        </h3>
        {arrow('next', next)}
      </div>
      <div className="grid grid-cols-7 gap-1" role="grid" aria-label={`${MONTHS[m - 1]} ${y}`}>
        {WEEK.map((w, i) => (
          <span key={w} className={cx('pb-1 text-center text-[11px] font-medium', i >= 5 ? 'text-warn-text' : 'text-ink-4')}>
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const d = byDate.get(date);
          const past = date < today;
          const on = date === value;
          const share = d && d.total ? d.free / d.total : 0;
          const label = past ? '' : !d ? '·' : d.closed ? 'Closed' : d.later ? 'Not open' : d.free === 0 ? 'Full' : `${d.free} free`;
          return (
            <button
              key={date}
              type="button"
              disabled={past}
              onClick={() => onPick(date)}
              aria-pressed={on}
              title={
                past
                  ? undefined
                  : [
                      dayLabel(date),
                      d?.closed ? `Closed — ${d.closed}` : d?.later ? 'Not open for booking yet' : d ? `${d.free} free slots` : null,
                      d?.mine ? `You have ${d.mine} booking${d.mine === 1 ? '' : 's'}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
              }
              style={d?.closed && !on ? { backgroundImage: 'repeating-linear-gradient(135deg, #F1F1F3 0 6px, #F8F8F9 6px 12px)' } : undefined}
              className={cx(
                'relative flex h-[52px] flex-col items-center justify-center gap-0.5 overflow-hidden rounded-9 border text-center transition-all',
                on
                  ? 'border-ink bg-ink text-white shadow-[0_8px_18px_-12px_rgba(23,24,27,.8)]'
                  : past
                    ? 'border-transparent text-ink-5'
                    : d?.closed || d?.later
                      ? 'border-line-soft bg-subtle text-ink-4 hover:border-control'
                      : 'border-line bg-white text-ink hover:-translate-y-px hover:border-control-hover hover:shadow-[0_6px_16px_-12px_rgba(23,24,27,.5)]',
                date === today && !on && 'ring-1 ring-ink/50',
              )}
            >
              {!!d?.mine && !past && <span aria-hidden="true" className={cx('absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full', on ? 'bg-white' : 'bg-accent')} />}
              <span className={cx('num text-[15px] font-semibold leading-none', date === today && !on && 'text-accent-ink')}>{i + 1}</span>
              <span className={cx('num text-[10px] leading-none', on ? 'text-white/75' : d && !d.closed && !d.later && d.free === 0 ? 'font-medium text-danger' : 'text-ink-4')}>
                {date === today && !on ? 'Today' : label}
              </span>
              {!past && d && !d.closed && !d.later && d.total > 0 && (
                <span aria-hidden="true" className={cx('absolute inset-x-2 bottom-1.5 h-[3px] overflow-hidden rounded-full', on ? 'bg-white/20' : 'bg-shell')}>
                  <span className={cx('block h-full rounded-full', on ? 'bg-white' : share > 0.25 ? 'bg-accent' : 'bg-[#D98B2B]')} style={{ width: `${Math.round(share * 100)}%` }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
