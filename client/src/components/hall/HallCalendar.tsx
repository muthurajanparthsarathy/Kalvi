'use client';

/**
 * Hall booking → Calendar: one month at a glance — the institution's holidays, vacations and events (Academic calendar)
 * and every hall's bookings, booked and waiting. View only: click a day to see it, then "Book a hall on this date".
 * Others' booking titles show only to people who can view all bookings (like the Schedule).
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button, CloseButton, ErrorState, Select, SkeletonLines } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { calType, CAL_TYPES, rangeLabel } from '@/lib/calendar';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { monthGrid, monthRange, type MonthBooking, type MonthData } from '@/lib/hall';
import { useMe } from '@/lib/session';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LOCK = 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z';
type Show = 'all' | 'bookings' | 'HOLIDAY' | 'VACATION' | 'EVENT';
const SHOW: Array<{ v: Show; label: string }> = [
  { v: 'all', label: 'Everything' },
  { v: 'bookings', label: 'Hall bookings' },
  ...CAL_TYPES.map((t) => ({ v: t.value as Show, label: `${t.label}s` })),
];
/** Booked = green, waiting for approval = amber. */
export const BOOKING_TONE: Record<string, { dot: string; chip: string; label: string }> = {
  CONFIRMED: { dot: 'bg-ok', chip: 'bg-accent-row text-accent-ink', label: 'Booked' },
  PENDING: { dot: 'bg-warn', chip: 'bg-warn-wash text-warn-text', label: 'Waiting for approval' },
};
const tone = (s: string) => BOOKING_TONE[s] ?? BOOKING_TONE.CONFIRMED!;
/** "Tue, 21 Oct 2026" */
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function HallCalendar() {
  const [ym, setYm] = useState<{ y: number; m: number } | null>(null);
  const [hallId, setHallId] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [picked, setPicked] = useState<string | null>(null);
  // The month shown: today's until one is picked.
  const { data: me } = useMe();
  const now = me?.now?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const cur = ym ?? { y: +now.slice(0, 4), m: +now.slice(5, 7) - 1 };
  const range = monthRange(cur.y, cur.m);
  const q = useQuery({ queryKey: ['hall', 'month', range.from, range.to], queryFn: () => api.get<MonthData>('/hall/month', range), placeholderData: (prev) => prev });
  const d = q.data;
  // The college's today (its time zone), once the month has loaded.
  const today = d?.today ?? now;
  const cells = monthGrid(cur.y, cur.m);
  const hallName = useMemo(() => new Map((d?.halls ?? []).map((h) => [h.id, h.name])), [d]);

  const entriesOn = (iso: string) =>
    (d?.entries ?? []).filter((e) => e.fromDate <= iso && e.toDate >= iso && (show === 'all' || show === e.type) && (!hallId || !e.blocks || !e.hallIds.length || e.hallIds.includes(hallId) || e.type === 'EVENT'));
  const bookingsOn = (iso: string) => (show === 'all' || show === 'bookings' ? (d?.bookings ?? []).filter((b) => b.date === iso && (!hallId || b.hallId === hallId)) : []);
  const move = (by: number) => {
    const t = new Date(Date.UTC(cur.y, cur.m + by, 1));
    setYm({ y: t.getUTCFullYear(), m: t.getUTCMonth() });
    setPicked(null);
  };
  const monthBookings = (d?.bookings ?? []).filter((b) => b.date.slice(0, 7) === `${cur.y}-${String(cur.m + 1).padStart(2, '0')}` && (!hallId || b.hallId === hallId));

  return (
    <>
      <PageBar
        crumbs={['Hall booking', 'Calendar']}
        actions={
          d?.canBook ? (
            <Link href="/hall">
              <Button size="sm" icon="plus">
                Book a hall
              </Button>
            </Link>
          ) : null
        }
      />
      <div className="w-full px-4 py-5 sm:px-6">
        <div className="mb-4 flex flex-col gap-1">
          <h1 className="text-22 font-semibold tracking-[-.012em]">Calendar</h1>
          <p className="text-13 text-ink-3">
            Every hall’s bookings and the college’s holidays and events, day by day. Click a day to see what’s on{d?.canBook ? ' — and book a hall for it' : ''}.
          </p>
        </div>

        {/* Month, hall and what to show */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-8 border border-line bg-white">
            <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => move(-1)}>
              <Icon name="chevLeft" size={15} />
            </Button>
            <span className="min-w-[150px] px-1 text-center text-14 font-semibold text-ink">
              {MONTHS[cur.m]} {cur.y}
            </span>
            <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => move(1)}>
              <Icon name="chevRight" size={15} />
            </Button>
          </div>
          <Button size="sm" variant="ghost" onClick={() => (setYm(null), setPicked(today))}>
            Today
          </Button>
          <Select value={hallId} onChange={(e) => setHallId(e.target.value)} aria-label="Hall" className="w-[200px]!">
            <option value="">All halls</option>
            {(d?.halls ?? []).map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
                {h.active ? '' : ' (paused)'}
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-1">
            {SHOW.map((f) => (
              <button
                key={f.v}
                type="button"
                aria-pressed={show === f.v}
                onClick={() => setShow(f.v)}
                className={cx('h-7 rounded-full border px-2.5 text-115 transition-colors', show === f.v ? 'border-accent bg-accent-row font-medium text-accent-ink' : 'border-line bg-white text-ink-2 hover:border-control-hover')}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="num ml-auto text-12 text-ink-3">{d ? `${monthBookings.length} booking${monthBookings.length === 1 ? '' : 's'} this month` : ''}</span>
        </div>

        {/* Legend */}
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-12 text-ink-3">
          {Object.entries(BOOKING_TONE).map(([k, t]) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={cx('h-2 w-2 rounded-full', t.dot)} />
              {t.label}
            </span>
          ))}
          {CAL_TYPES.map((t) => (
            <span key={t.value} className="inline-flex items-center gap-1.5">
              <span className={cx('h-3 w-5 rounded', t.cls)} />
              {t.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <Icon d={LOCK} size={11} />
            Blocks booking (ask request)
          </span>
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={10} />
        ) : (
          <div className="flex gap-4 max-[1100px]:flex-col">
            <div className="min-w-0 flex-1 overflow-hidden rounded-12 border border-line bg-white">
              <div className="grid grid-cols-7 border-b border-line-soft bg-subtle/50">
                {WD.map((w) => (
                  <div key={w} className="px-2 py-1.5 text-center text-11 font-semibold uppercase tracking-wide text-ink-4">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((c) => {
                  const ents = entriesOn(c.iso);
                  const bks = bookingsOn(c.iso);
                  const shown = 3;
                  const extra = Math.max(0, ents.length + bks.length - shown);
                  const isToday = c.iso === today;
                  const on = picked === c.iso;
                  return (
                    <button
                      key={c.iso}
                      type="button"
                      onClick={() => setPicked(on ? null : c.iso)}
                      aria-pressed={on}
                      aria-label={`${longDay(c.iso)}: ${bks.length} bookings, ${ents.length} calendar entries`}
                      className={cx(
                        'flex min-h-[104px] flex-col items-stretch gap-1 border-b border-r border-line-soft p-1.5 text-left align-top transition-colors [&:nth-child(7n)]:border-r-0',
                        c.inMonth ? 'bg-white hover:bg-hover' : 'bg-subtle/30 text-ink-4',
                        on && 'bg-accent-row/50 ring-2 ring-inset ring-accent',
                      )}
                    >
                      <span className="flex items-center justify-between">
                        {bks.length > 0 ? <span className="num rounded-full bg-subtle px-1.5 text-10 font-semibold text-ink-3">{bks.length}</span> : <span />}
                        <span className={cx('inline-flex h-5 w-5 items-center justify-center rounded-full text-12', isToday ? 'bg-accent font-semibold text-white' : c.inMonth ? 'text-ink-2' : 'text-ink-4')}>{c.day}</span>
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        {ents.slice(0, shown).map((e) => (
                          <span key={e.id} title={`${calType(e.type).label}: ${e.title}`} className={cx('flex items-center gap-1 truncate rounded px-1 py-0.5 text-11 font-medium', calType(e.type).cls)}>
                            {e.blocks && <Icon d={LOCK} size={9} />}
                            <span className="truncate">{e.title}</span>
                          </span>
                        ))}
                        {bks.slice(0, Math.max(0, shown - ents.length)).map((b) => (
                          <span key={b.id} title={`${b.startsAt}–${b.endsAt} ${hallName.get(b.hallId) ?? ''} · ${b.title} · ${tone(b.status).label}`} className="flex min-w-0 items-center gap-1 text-11 text-ink-2">
                            <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', tone(b.status).dot)} />
                            <span className="num shrink-0 text-ink-4">{b.startsAt}</span>
                            <span className="truncate">{hallId ? b.title : hallName.get(b.hallId)}</span>
                          </span>
                        ))}
                        {extra > 0 && <span className="px-1 text-10 text-ink-4">+{extra} more</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <DayPanel
              date={picked}
              today={today}
              canBook={d.canBook}
              entries={picked ? entriesOn(picked) : []}
              bookings={picked ? bookingsOn(picked) : []}
              hallName={hallName}
              hallId={hallId}
              onClose={() => setPicked(null)}
            />
          </div>
        )}
      </div>
    </>
  );
}

/** One day: the college's entries, then the bookings hall by hall — and the way to book a hall that day. */
function DayPanel({
  date,
  today,
  canBook,
  entries,
  bookings,
  hallName,
  hallId,
  onClose,
}: {
  date: string | null;
  today: string;
  canBook: boolean;
  entries: MonthData['entries'];
  bookings: MonthBooking[];
  hallName: Map<string, string>;
  hallId: string;
  onClose: () => void;
}) {
  if (!date)
    return (
      <aside className="flex w-[320px] shrink-0 flex-col items-center justify-center gap-2 rounded-12 border border-dashed border-line bg-white p-6 text-center max-[1100px]:w-full">
        <Icon name="calendar" size={22} className="text-ink-4" />
        <span className="text-13 font-medium text-ink-2">Pick a day</span>
        <span className="text-12 text-ink-4">See its holidays, events and hall bookings{canBook ? ', and book a hall for it' : ''}.</span>
      </aside>
    );
  const past = date < today;
  const byHall = new Map<string, MonthBooking[]>();
  for (const b of bookings) byHall.set(b.hallId, [...(byHall.get(b.hallId) ?? []), b]);
  const blocking = entries.filter((e) => e.blocks);
  return (
    <aside className="flex w-[320px] shrink-0 flex-col gap-3 self-start rounded-12 border border-line bg-white p-4 max-[1100px]:w-full" aria-label={`What’s on ${longDay(date)}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col">
          <b className="text-15 font-semibold text-ink">{longDay(date)}</b>
          <span className="text-12 text-ink-3">
            {bookings.length} booking{bookings.length === 1 ? '' : 's'}
            {entries.length ? ` · ${entries.length} on the college calendar` : ''}
          </span>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      {canBook &&
        (past ? (
          <span className="rounded-8 bg-subtle px-3 py-2 text-12 text-ink-3">This day has passed — pick today or later to book.</span>
        ) : (
          <Link href={`/hall?date=${date}${hallId ? `&hall=${hallId}` : ''}`} className="block">
            <Button variant="primary" icon="plus" className="w-full">
              Book a hall on this date
            </Button>
          </Link>
        ))}
      {!past && blocking.length > 0 && (
        <span className="flex items-start gap-1.5 rounded-8 bg-warn-wash px-3 py-2 text-12 text-warn-text">
          <Icon d={LOCK} size={12} className="mt-0.5 shrink-0" />
          {blocking.map((e) => e.title).join(', ')} — {blocking.some((e) => !e.hallIds.length) ? 'halls are' : 'some halls are'} blocked, so a booking is an ask request.
        </span>
      )}

      {entries.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-115 font-semibold uppercase tracking-[.04em] text-ink-4">College calendar</h3>
          {entries.map((e) => (
            <div key={e.id} className={cx('flex flex-col gap-0.5 rounded-8 px-2.5 py-1.5', calType(e.type).cls)}>
              <span className="flex items-center gap-1 text-13 font-medium">
                {e.blocks && <Icon d={LOCK} size={11} />}
                {e.title}
              </span>
              <span className="text-115 opacity-80">
                {calType(e.type).label} · {rangeLabel(e.fromDate, e.toDate)}
              </span>
              {e.note && <span className="text-12 opacity-90">{e.note}</span>}
            </div>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-115 font-semibold uppercase tracking-[.04em] text-ink-4">Hall bookings</h3>
        {!bookings.length ? (
          <span className="text-12 text-ink-4">No hall is booked this day{canBook && !past ? ' — every hall is free to request' : ''}.</span>
        ) : (
          [...byHall.entries()].map(([hId, list]) => (
            <div key={hId} className="flex flex-col gap-1">
              <b className="text-13 font-semibold text-ink">{hallName.get(hId) ?? 'Hall'}</b>
              <ul className="flex flex-col divide-y divide-line-soft rounded-8 border border-line">
                {list.map((b) => (
                  <li key={b.id} className="flex flex-col gap-0.5 px-2.5 py-1.5">
                    <span className="flex items-center gap-2">
                      <span className="num text-12 font-medium text-ink-2">
                        {b.startsAt}–{b.endsAt}
                      </span>
                      <span className={cx('ml-auto inline-flex h-5 items-center rounded-full px-2 text-11 font-medium', tone(b.status).chip)}>{tone(b.status).label}</span>
                    </span>
                    <span className="text-13 text-ink">
                      {b.title}
                      {b.mine && <span className="ml-1.5 text-11 font-medium text-accent-ink">· Yours</span>}
                    </span>
                    {(b.by || b.attendees) && (
                      <span className="text-115 text-ink-4">{[b.by && `${b.by}${b.dept ? ` · ${b.dept}` : ''}`, b.attendees && `${b.attendees} people`].filter(Boolean).join(' · ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </aside>
  );
}
