'use client';

/**
 * A hall in full (Book a hall → View details, and the Schedule's hall names): its photo, what it is and has, how it's
 * booked, who looks after it — and its week as seats in the same colours as everywhere else. Tap free seats to pick
 * them — several, on any days (the weeks either side too) — then "Book n sessions": one booking per back-to-back run,
 * all with the same details. A seat the academic calendar holds for someone else is picked on Book a hall instead (an
 * ask request); "Book this hall" goes to its card.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Drawer, ErrorState, SkeletonLines } from '@/components/ui';
import { cx } from '@/lib/format';
import { api } from '@/lib/api';
import { Icon } from '@/lib/icons';
import { addDays, dayLabel, facility, kindLabel, openSlot, PAUSE, pausedLine, relDay, roleLabel, ruleText, span, thingOf, tintOfThing, tShort, useHallVocab, type Cell, type DayHall, type HallWeek } from '@/lib/hall';
import type { SessionRun } from './BookingPanel';
import { HallCover, HATCH, SeatLegend, SeatMap, TONE, toneOf } from './Visuals';

type Picked = { date: string; i: number; startsAt: string; endsAt: string };
const keyOf = (date: string, i: number) => `${date}|${i}`;

/** Picked seats → bookings: by day, back-to-back seats together (a gap starts another booking). */
function runsOf(picked: Picked[]): SessionRun[] {
  const sorted = [...picked].sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i);
  const runs: Array<Picked[]> = [];
  for (const p of sorted) {
    const last = runs.at(-1)?.at(-1);
    if (last && last.date === p.date && last.i === p.i - 1) runs.at(-1)!.push(p);
    else runs.push([p]);
  }
  return runs.map((r) => ({ date: r[0]!.date, startsAt: r[0]!.startsAt, endsAt: r.at(-1)!.endsAt, lastStartsAt: r.at(-1)!.startsAt, slotCount: r.length }));
}

const WORD: Record<string, string> = {
  free: 'Free',
  mine: 'You booked',
  booked: 'Booked',
  pending: 'Waiting for approval',
  asking: 'Asked to move',
  done: 'Completed',
  past: 'Over',
  later: 'Not open yet',
  closed: 'Closed',
};

export function HallDetail({
  id,
  today,
  onClose,
  onPick,
  onBook,
  onBookMany,
}: {
  id: string;
  today: string;
  onClose: () => void;
  onPick?: (date: string, slot: number) => void;
  onBook?: () => void;
  /** Book the picked seats: the hall (with the first day's seats) and one run per booking. */
  onBookMany?: (hall: DayHall, runs: SessionRun[]) => void;
}) {
  useHallVocab();
  const [from, setFrom] = useState(today);
  const [picks, setPicks] = useState<Map<string, Picked>>(new Map());
  const q = useQuery({ queryKey: ['hall', 'week', id, from], queryFn: () => api.get<HallWeek>(`/hall/halls/${id}/week`, { from, count: 7 }) });
  const w = q.data;
  const h = w?.hall;
  const place = h ? [kindLabel(h.kind), h.building, h.floor].filter(Boolean).join(' · ') : '';
  // A paused hall takes no bookings: nothing to pick, and "Book this hall" stays off (it says why).
  const bookable = !!h?.canBook && !!h?.active;
  // Free seats are ticked here (several at once); one the calendar holds for someone else goes to Book a hall (an ask).
  const tickable = (c: Cell) => !!onBookMany && bookable && openSlot(c) && !c.over;
  const pickable = (c: Cell) => tickable(c) || (!!onPick && bookable && c.state === 'free' && !c.event?.mine);
  const tap = (date: string, i: number, c: Cell) => {
    if (!tickable(c)) return onPick?.(date, i);
    setPicks((cur) => {
      const next = new Map(cur);
      const k = keyOf(date, i);
      if (next.has(k)) next.delete(k);
      else next.set(k, { date, i, startsAt: c.startsAt, endsAt: c.endsAt });
      return next;
    });
  };
  const runs = runsOf([...picks.values()]);
  const days = new Set([...picks.values()].map((p) => p.date)).size;
  const bookPicked = () => {
    if (!w || !h || !runs.length) return;
    const first = w.days.find((d) => d.date === runs[0]!.date);
    onBookMany?.({ ...h, closed: first?.closed ?? null, event: null, cells: first?.cells ?? [] }, runs);
  };
  return (
    <Drawer
      open
      onClose={onClose}
      width={1000}
      title={h?.name ?? 'Hall'}
      subtitle={h ? place : undefined}
      footer={
        picks.size > 0 ? (
          <>
            <span className="num mr-auto text-13 text-ink-2">
              <b className="font-semibold text-ink">
                {picks.size} session{picks.size === 1 ? '' : 's'}
              </b>{' '}
              picked on {days} day{days === 1 ? '' : 's'}
              {runs.length > 1 && <span className="text-ink-3"> · {runs.length} bookings</span>}
            </span>
            <Button onClick={() => setPicks(new Map())}>Clear</Button>
            <Button variant="primary" icon="calendar" onClick={bookPicked}>
              Book {picks.size} session{picks.size === 1 ? '' : 's'}
            </Button>
          </>
        ) : (
          <>
            {h && !h.active && h.canBook && (
              <span className="mr-auto inline-flex items-center gap-1.5 text-13 font-medium text-warn-text">
                <Icon d={PAUSE} size={13} strokeWidth={2.6} />
                {pausedLine(h)} — it can’t be booked until it’s opened again
              </span>
            )}
            <Button onClick={onClose}>Close</Button>
            {onBook && h?.canBook && (
              <Button variant="primary" icon="calendar" onClick={onBook} disabled={!h.active} title={!h.active ? pausedLine(h) : undefined}>
                Book this hall
              </Button>
            )}
          </>
        )
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isError ? (
          <div className="p-6">
            <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
          </div>
        ) : !w || !h ? (
          <div className="p-6">
            <SkeletonLines rows={10} />
          </div>
        ) : (
          <div className="flex flex-col gap-7 px-6 pb-10 pt-5 max-[700px]:px-4">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-7 max-[900px]:grid-cols-1">
              {/* The hall */}
              <section className="flex min-w-0 flex-col gap-4" aria-label="The hall">
                <div className="relative h-[210px] overflow-hidden rounded-12">
                  <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} big />
                  {!h.active && (
                    <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-12 font-semibold text-warn-text">
                      <Icon d={PAUSE} size={12} strokeWidth={2.6} />
                      Paused
                    </span>
                  )}
                </div>
                {h.description && <p className="text-13 leading-relaxed text-ink-2">{h.description}</p>}
                {h.facilities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {h.facilities.map((v) => {
                      const x = facility(v);
                      return x ? (
                        <span key={v} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-white px-2.5 text-12 text-ink-2">
                          <Icon d={x.icon} size={13} />
                          {x.label}
                        </span>
                      ) : null;
                    })}
                  </div>
                )}
                <div className="rounded-12 border border-hairline bg-white px-4 pb-3 pt-4">
                  <SeatMap capacity={h.capacity} people={0} kind={h.kind} />
                </div>
              </section>

              {/* How it's booked, and who looks after it */}
              <section className="flex min-w-0 flex-col gap-5" aria-label="About booking it">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 rounded-12 border border-hairline bg-white p-4 max-[560px]:grid-cols-1">
                  <Fact label="Status" value={h.active ? 'Open for bookings' : pausedLine(h)} tone={h.active ? 'ok' : 'warn'} />
                  <Fact label="Seats" value={String(h.capacity)} strong />
                  <Fact label="Type" value={kindLabel(h.kind)} />
                  <Fact label="Where" value={[h.building, h.floor].filter(Boolean).join(' · ') || '—'} />
                  <Fact label="Belongs to" value={h.department ? `${h.department.name} (${h.department.code})` : 'The college'} />
                  <Fact label="Who can book" value={h.bookableBy === 'DEPARTMENT' ? `${h.department?.code ?? 'Its department'} staff only` : 'All staff'} />
                  <Fact
                    label="How it’s confirmed"
                    value={h.instantForYou ? 'Instant for you — you approve it' : ruleText(h, true)}
                    tone={h.instantForYou || h.approval === 'INSTANT' ? 'ok' : h.approval === 'APPROVAL' ? 'warn' : undefined}
                  />
                  <Fact label="Book ahead" value={`Up to ${h.advanceDays} days`} />
                  <Fact label="Longest booking" value={h.maxSlots ? `${h.maxSlots} slot${h.maxSlots === 1 ? '' : 's'}` : 'Any length'} />
                  <Fact label="Coming up" value={`${h.upcoming} booking${h.upcoming === 1 ? '' : 's'}`} />
                </dl>
                <div className="flex flex-col gap-2">
                  <h3 className="text-135 font-semibold text-ink">Who looks after it</h3>
                  {h.team.length ? (
                    <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line">
                      {[...new Map(h.team.map((t) => [t.user.id, t.user])).values()].map((u) => (
                        <li key={u.id} className="flex flex-col gap-1.5 px-3.5 py-2.5">
                          <span className="flex min-w-0 items-baseline justify-between gap-3">
                            <b className="truncate text-13 font-medium text-ink">{u.name}</b>
                            {(u.designation || u.department) && <span className="truncate text-115 text-ink-4">{[u.designation, u.department].filter(Boolean).join(' · ')}</span>}
                          </span>
                          <span className="flex flex-wrap gap-1">
                            {h.team
                              .filter((t) => t.user.id === u.id)
                              .map((t) => {
                                const tint = tintOfThing(t.role);
                                return (
                                  <span key={t.role} className="inline-flex h-6 items-center gap-1 rounded-full pl-1.5 pr-2 text-12" style={{ background: tint.bg, color: tint.ink }}>
                                    {thingOf(t.role) && <Icon d={thingOf(t.role)!.icon} size={12} />}
                                    {roleLabel(t.role)}
                                  </span>
                                );
                              })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-12 text-ink-3">No team yet.</span>
                  )}
                  <span className="text-12 text-ink-3">
                    Each hears of the bookings that need what they look after, and is reminded the day before. Anything nobody looks after goes to the in-charge.
                  </span>
                </div>
              </section>
            </div>

            {/* The week, as seats */}
            <section className="flex flex-col gap-3" aria-label="Its week">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-135 font-semibold text-ink">Its week</h3>
                  <span className="text-12 text-ink-3">
                    {h.canBook && !h.active
                      ? `${pausedLine(h)} — no slots can be picked until it’s opened again.`
                      : onBookMany && bookable
                        ? 'Tap free slots to pick them — as many as you need, on any days. Tap again to let one go.'
                        : onPick && bookable
                          ? 'Tap a free slot to pick it.'
                          : 'Who has it, slot by slot.'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Earlier week"
                    disabled={from <= today}
                    onClick={() => setFrom(addDays(from, -7) < today ? today : addDays(from, -7))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-ink-3 hover:text-ink disabled:opacity-35"
                  >
                    <Icon name="chevLeft" size={14} />
                  </button>
                  <span className="num min-w-[150px] text-center text-13 font-medium text-ink">
                    {dayLabel(from)} – {dayLabel(addDays(from, 6))}
                  </span>
                  <button
                    type="button"
                    aria-label="Later week"
                    onClick={() => setFrom(addDays(from, 7))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-ink-3 hover:text-ink"
                  >
                    <Icon name="chevRight" size={14} />
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto rounded-12 border border-hairline bg-white [scrollbar-width:thin]">
                <div className="grid min-w-[680px]" style={{ gridTemplateColumns: `112px repeat(${w.slots.length}, minmax(64px, 1fr))` }}>
                  <span className="border-b border-line bg-subtle px-3 py-2 text-115 font-medium text-group">Day</span>
                  {w.slots.map((s) => (
                    <span key={s.id} className="num border-b border-l border-line bg-subtle px-1 py-2 text-center text-115 font-medium text-group">
                      {tShort(s.startsAt)}
                    </span>
                  ))}
                  {w.days.map((d) => (
                    <WeekRow key={d.date} d={d} today={today} pickable={pickable} picked={(i) => picks.has(keyOf(d.date, i))} onTap={(i, c) => tap(d.date, i, c)} />
                  ))}
                </div>
              </div>
              <SeatLegend />
            </section>
          </div>
        )}
      </div>
    </Drawer>
  );
}

function WeekRow({ d, today, pickable, picked, onTap }: { d: HallWeek['days'][number]; today: string; pickable: (c: Cell) => boolean; picked: (i: number) => boolean; onTap: (i: number, c: Cell) => void }) {
  return (
    <>
      <span className={cx('flex flex-col justify-center border-b border-line-soft px-3 py-1.5 leading-tight', d.date === today && 'bg-accent-row/40')}>
        <b className="text-12 font-semibold text-ink">{relDay(d.date, today)}</b>
        {d.closed && <span className="truncate text-[10.5px] text-ink-4">{d.closed}</span>}
      </span>
      {d.cells.map((c, i) => {
        const on = picked(i);
        const tone = on ? 'picked' : toneOf(c);
        const can = pickable(c);
        const tip = `${relDay(d.date, today)} · ${span(c.startsAt, c.endsAt)} · ${on ? 'Picked' : (WORD[tone] ?? '')}${c.booking && c.booking.title !== 'Booked' ? ` — ${c.booking.title}${c.booking.by ? ` · ${c.booking.by}` : ''}` : ''}`;
        return (
          <span key={c.slotId} className="border-b border-l border-line-soft p-1">
            <button
              type="button"
              disabled={!can}
              title={tip}
              aria-label={tip}
              aria-pressed={can ? on : undefined}
              onClick={() => can && onTap(i, c)}
              style={tone === 'closed' ? HATCH : undefined}
              className={cx(
                'flex h-8 w-full items-center justify-center rounded-7 border text-[10.5px] font-medium shadow-none! transition-colors disabled:cursor-default',
                TONE[tone],
                can && !on && 'cursor-pointer hover:border-accent hover:bg-accent-row/60',
                can && on && 'cursor-pointer',
              )}
            >
              {on ? '✓' : tone === 'free' ? '' : tone === 'mine' ? 'You' : tone === 'done' ? '✓' : tone === 'booked' ? (c.booking?.dept ?? '') : ''}
            </button>
          </span>
        );
      })}
    </>
  );
}

function Fact({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'ok' | 'warn' }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-12 text-ink-3">{label}</dt>
      <dd className={cx('text-13', strong ? 'num text-[20px] font-semibold leading-tight text-ink' : 'font-medium text-ink', tone === 'ok' && 'text-accent-ink', tone === 'warn' && 'text-warn-text')}>
        {value}
      </dd>
    </div>
  );
}
