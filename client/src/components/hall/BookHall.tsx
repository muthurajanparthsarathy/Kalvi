'use client';

/**
 * Hall booking → Book a hall, movie-ticket style: a strip of days (free slots on each), a few filters, then every hall
 * as a card with its slots as seats. Tap a free slot, then another to take the ones between (only free, back-to-back
 * slots of one hall); the dark bar at the bottom says what's picked → Continue opens the hall (BookingPanel).
 * Someone else's booked slots can be picked too (one booking at a time): the bar turns into "Ask to move" and the
 * panel sends its booker an ask with your reason. "All dates" on the strip opens the big calendar.
 * Filters are dropdowns (size, type, facilities — each with its count); every card has "View details" (HallDetail) —
 * where several sessions, on any days, can be picked and booked together (one booking each, same details).
 * Opened from the schedule with ?date=&hall=&slots= to start on that hall (scrolled to) with those slots picked.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonLink, EmptyState, ErrorState, Input, MultiSelect, Select, SkeletonLines } from '@/components/ui';
import { useClickOutside } from '@/components/ui/overlay';
import { PageBar } from '@/components/shell/PageBar';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, facility, heldSlot, kindLabel, openSlot, PAUSE, pausedLine, relDay, ruleText, sessionName, span, SWAP, useHallVocab, type Cell, type Day, type DayCount, type DayHall, type HallMe, type MonthData } from '@/lib/hall';
import { sessionsLabel } from '@/lib/calendar';
import { BookingPanel, DayNotes, type SessionRun } from './BookingPanel';
import { HallDetail } from './HallDetail';
import { askable, Facilities, HallCover, SeatLegend, SlotSeats, stockPhoto } from './Visuals';

// Your own calendar hold is yours already — not booked again.
const pickable = (c: Cell) => (c.state === 'free' && !c.event?.mine) || askable(c);
/** A session Custom can tick: free, not started, not held for someone else on the academic calendar. */
const tickable = (c: Cell) => c.state === 'free' && !c.over && !c.event?.mine && (!c.event || !!c.event.yours);
/** Ticked sessions (indexes) as back-to-back runs [from, to]. */
export const runsOf = (ix: number[]) =>
  [...ix].sort((a, b) => a - b).reduce<Array<[number, number]>>((out, i) => {
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
    return out;
  }, []);
/** The day's FN (before 12), AN (12 on) and Full day (when it has both), as slot ranges [from, to]. */
function sessionGroups(slots: Day['slots']) {
  const fn = slots.flatMap((x, i) => (x.startsAt < '12:00' ? [i] : []));
  const an = slots.flatMap((x, i) => (x.startsAt >= '12:00' ? [i] : []));
  const mk = (key: string, label: string, ix: number[]) => (ix.length ? [{ key, label, from: ix[0]!, to: ix[ix.length - 1]!, time: span(slots[ix[0]!]!.startsAt, slots[ix[ix.length - 1]!]!.endsAt) }] : []);
  return [...mk('fn', 'FN', fn), ...mk('an', 'AN', an), ...(fn.length && an.length ? mk('all', 'Full day', [...fn, ...an]) : [])];
}
/** How free a hall is on the day: every slot left free, some, none (booked out), or closed / paused. */
type Availability = 'free' | 'some' | 'full' | 'closed';
const AVAILABILITY: Array<{ value: Availability; label: string }> = [
  { value: 'free', label: 'Free all day' },
  { value: 'some', label: 'Some slots free' },
  { value: 'full', label: 'Fully booked' },
  { value: 'closed', label: 'Closed or paused' },
];
// Free = open to book (slots an academic-calendar event holds are taken, though a special request can still ask).
const freeOf = (h: DayHall) => h.cells.filter(openSlot).length;
const VIEWS = [
  ['grid', 'Grid', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  ['list', 'List', 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'],
] as const;
function availabilityOf(h: DayHall): Availability {
  if (h.closed) return 'closed';
  const left = h.cells.filter((c) => c.state !== 'past');
  const free = left.filter(openSlot).length;
  return !left.length || !free ? 'full' : free === left.length ? 'free' : 'some';
}

/** Seats needed, as a range of hall capacity (min – max). */
const SEATS = [
  { value: '1-20', label: 'Up to 20', min: 1, max: 20 },
  { value: '20-50', label: '20 – 50', min: 20, max: 50 },
  { value: '50-100', label: '50 – 100', min: 50, max: 100 },
  { value: '100-200', label: '100 – 200', min: 100, max: 200 },
  { value: '200-9999', label: '200+', min: 200, max: Infinity },
];

const SIZES = [
  { value: 's', label: 'Up to 50 seats', test: (c: number) => c <= 50 },
  { value: 'm', label: '51 – 150 seats', test: (c: number) => c > 50 && c <= 150 },
  { value: 'l', label: 'More than 150 seats', test: (c: number) => c > 150 },
];

export function todayIn(tz: string | undefined, nowIso: string | undefined) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Kolkata' }).format(nowIso ? new Date(nowIso) : new Date());
}

export function BookHall() {
  const { data: me } = useMe();
  const params = useSearchParams();
  const router = useRouter();
  const today = todayIn(me?.college?.timezone, me?.now);
  const [date, setDate] = useState<string>(params.get('date') ?? '');
  // A day gone by can't be booked — it shows today instead.
  const day = date && date >= today ? date : today;
  const perms = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me') });
  const vocab = useHallVocab();
  const q = useQuery({ queryKey: ['hall', 'day', day], queryFn: () => api.get<Day>('/hall/day', { date: day }), enabled: !!me, refetchInterval: 60_000 });
  // What's on the Academic calendar that day (holidays, vacations, events).
  const cal = useQuery({ queryKey: ['hall', 'month', day, day], queryFn: () => api.get<MonthData>('/hall/month', { from: day, to: day }), enabled: !!me });
  const dayEntries = (cal.data?.entries ?? []).map((e) => ({ ...e, type: e.type as 'HOLIDAY' | 'VACATION' | 'EVENT' }));

  const [sizes, setSizes] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [facs, setFacs] = useState<string[]>([]);
  const [avail, setAvail] = useState<string[]>([]);
  const [seats, setSeats] = useState('');
  // List first: each hall with its sessions (FN / AN / Full day / Custom).
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [sort, setSort] = useState('best');
  // Nothing shows until the first search (or when opened from the schedule with a date / hall).
  const [searched, setSearched] = useState(() => !!(params.get('date') || params.get('hall')));
  const [find, setFind] = useState('');
  // A hall picked from Find a hall's dropdown: only it shows (typing again lets it go).
  const [onlyHall, setOnlyHall] = useState<string | null>(null);
  // The pick: one hall, back-to-back slots [from, to].
  const [pick, setPick] = useState<{ hallId: string; from: number; to: number } | null>(null);
  const [open, setOpen] = useState(false);
  // The sessions picked when the booking form opened — an ask can be narrowed to some of them there.
  const [openSpan, setOpenSpan] = useState<{ from: number; to: number } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  // Several sessions picked in a hall's week (its details): booked together.
  const [many, setMany] = useState<{ hall: DayHall; runs: SessionRun[] } | null>(null);
  // Custom: the hall whose session checkboxes are open, and the sessions ticked there (none until you tick).
  const [customHall, setCustomHall] = useState<string | null>(null);
  const [ticks, setTicks] = useState<{ hallId: string; slots: number[] } | null>(null);
  // Another day: the pick, ticks and Custom let go (not on the first render — a pick seeded from a link stays).
  const shownDay = useRef(day);
  useEffect(() => {
    if (shownDay.current === day) return;
    shownDay.current = day;
    setPick(null);
    setTicks(null);
    setCustomHall(null);
  }, [day]);
  // Picked from a hall's week (details panel): select it once that day has loaded, and bring its card into view.
  const seedPick = useRef<{ date: string; hallId: string; slot: number } | null>(null);
  useEffect(() => {
    const sp = seedPick.current;
    if (!sp || !q.data || q.data.date !== sp.date) return;
    seedPick.current = null;
    setPick({ hallId: sp.hallId, from: sp.slot, to: sp.slot });
    requestAnimationFrame(() => document.getElementById(`hall-${sp.hallId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [q.data]);

  // From the schedule: start on that hall, scrolled to, with the slots picked there (?slots=a,b — or one ?slot=) — as
  // FN, AN or Full day when they're just that, else Custom with them ticked. Or, from someone else's booking (Special
  // request), on its slots as an ask request to its booker.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !q.data) return;
    seeded.current = true;
    const hallId = params.get('hall');
    const h = q.data.halls.find((x) => x.id === hallId);
    const ids = (params.get('slots') ?? params.get('slot') ?? '').split(',').filter(Boolean);
    const chosen = h ? q.data.slots.flatMap((s, i) => (ids.includes(s.id) && h.cells[i] && tickable(h.cells[i]!) ? [i] : [])) : [];
    if (h && chosen.length) {
      const runs = runsOf(chosen);
      const group = runs.length === 1 && sessionGroups(q.data.slots).some((g) => g.from === runs[0]![0] && g.to === runs[0]![1]);
      if (!group) {
        setCustomHall(h.id);
        setTicks({ hallId: h.id, slots: chosen });
      }
      setPick(runs.length === 1 ? { hallId: h.id, from: runs[0]![0], to: runs[0]![1] } : null);
    }
    const askFor = params.get('ask');
    const theirs = h && askFor ? h.cells.flatMap((c, i) => (c.booking?.id === askFor && askable(c) ? [i] : [])) : [];
    if (h && theirs.length) setPick({ hallId: h.id, from: theirs[0]!, to: theirs[theirs.length - 1]! });
    if (h) requestAnimationFrame(() => document.getElementById(`hall-${h.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    if (params.get('date') || hallId) router.replace('/hall', { scroll: false });
  }, [q.data, params, router]);

  // Filters, each option counted against the other filters (related filters).
  const { halls, all, sizeOpts, kindOpts, facOpts, availOpts } = useMemo(() => {
    const all = q.data?.halls ?? [];
    const needle = find.trim().toLowerCase();
    const range = SEATS.find((x) => x.value === seats);
    const match = (h: DayHall, skip?: 'size' | 'kind' | 'fac' | 'avail') =>
      (skip === 'size' || !sizes.length || sizes.some((v) => SIZES.find((x) => x.value === v)!.test(h.capacity))) &&
      (skip === 'kind' || !kinds.length || kinds.includes(h.kind)) &&
      (skip === 'fac' || facs.every((f) => h.facilities.includes(f))) &&
      (skip === 'avail' || !avail.length || avail.includes(availabilityOf(h))) &&
      (!range || (h.capacity >= range.min && h.capacity <= range.max)) &&
      (onlyHall ? h.id === onlyHall : !needle || `${h.name} ${h.building ?? ''} ${h.department?.code ?? ''}`.toLowerCase().includes(needle));
    return {
      all,
      halls: all
        .filter((h) => match(h))
        .sort((a, b) => (sort === 'seats' ? a.capacity - b.capacity : sort === 'free' ? freeOf(b) - freeOf(a) : 0)),
      sizeOpts: SIZES.map((x) => ({ value: x.value, label: x.label, count: all.filter((h) => match(h, 'size') && x.test(h.capacity)).length })),
      kindOpts: [...new Set(all.map((h) => h.kind))]
        .map((k) => ({ value: k, label: kindLabel(k), count: all.filter((h) => match(h, 'kind') && h.kind === k).length }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      facOpts: [...new Set(all.flatMap((h) => h.facilities))]
        .map((f) => ({
          value: f,
          label: facility(f)?.label ?? f,
          count: all.filter((h) => match(h, 'fac') && [...facs, f].every((x) => h.facilities.includes(x))).length,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      availOpts: AVAILABILITY.map((x) => ({ value: x.value, label: x.label, count: all.filter((h) => match(h, 'avail') && availabilityOf(h) === x.value).length })),
    };
  }, [q.data, sizes, kinds, facs, avail, seats, find, onlyHall, sort, vocab]);
  const reset = () => (setKinds([]), setFacs([]), setAvail([]), setSeats(''), setFind(''), setOnlyHall(null));

  const onPick = (h: DayHall, i: number) => {
    if (!h.canBook) return;
    setPick((cur) => {
      if (!cur || cur.hallId !== h.id) return { hallId: h.id, from: i, to: i };
      // Tapping a picked slot lets go of it: the last or first just that one; one in the middle ends the pick before it.
      if (i >= cur.from && i <= cur.to) {
        if (cur.from === cur.to) return null;
        if (i === cur.to) return { ...cur, to: i - 1 };
        if (i === cur.from) return { ...cur, from: i + 1 };
        return { ...cur, to: i - 1 };
      }
      const from = Math.min(cur.from, i);
      const to = Math.max(cur.to, i);
      // Back-to-back slots that are free — or held by one other booking you'd ask to move. Otherwise start again here.
      const range = h.cells.slice(from, to + 1);
      const owners = new Set(range.filter(askable).map((c) => c.booking!.id));
      return range.every(pickable) && owners.size <= 1 ? { hallId: h.id, from, to } : { hallId: h.id, from: i, to: i };
    });
  };
  // "Book now" on a card only works once its sessions are chosen.
  const pickRange = (h: DayHall, from: number, to: number) => {
    if (!h.canBook || h.cells.slice(from, to + 1).some((c) => c.event?.mine)) return;
    setCustomHall(null);
    setTicks(null);
    setPick((cur) => (cur && cur.hallId === h.id && cur.from === from && cur.to === to ? null : { hallId: h.id, from, to }));
  };
  // Custom on (nothing ticked yet) or off (its ticks let go).
  const toggleCustom = (h: DayHall) => {
    setTicks(null);
    setPick(null);
    setCustomHall((cur) => (cur === h.id ? null : h.id));
  };
  // Tick or untick a session: back-to-back ticks are one pick; ticks apart are booked together as several runs.
  const tick = (h: DayHall, i: number) => {
    const cur = ticks?.hallId === h.id ? ticks.slots : [];
    if (!cur.includes(i) && !(h.cells[i] && tickable(h.cells[i]!))) return;
    const next = cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i];
    const runs = runsOf(next);
    setTicks(next.length ? { hallId: h.id, slots: next } : null);
    setPick(runs.length === 1 ? { hallId: h.id, from: runs[0]![0], to: runs[0]![1] } : null);
  };
  const tickRuns = ticks ? runsOf(ticks.slots) : [];
  const tickedHall = ticks ? q.data?.halls.find((h) => h.id === ticks.hallId) : undefined;
  // Several runs ticked: one booking form for all of them.
  const bookTicks = () => {
    if (!tickedHall || !q.data || tickRuns.length < 2) return;
    const slots = q.data.slots;
    setMany({ hall: tickedHall, runs: tickRuns.map(([a, b]) => ({ date: day, startsAt: slots[a]!.startsAt, endsAt: slots[b]!.endsAt, lastStartsAt: slots[b]!.startsAt, slotCount: b - a + 1 })) });
  };
  const clearAll = () => (setPick(null), setTicks(null));
  const openForm = () => pick && (setOpenSpan({ from: pick.from, to: pick.to }), setOpen(true));
  const bookNow = (h: DayHall) => (pick?.hallId === h.id ? openForm() : ticks?.hallId === h.id && tickRuns.length > 1 ? bookTicks() : undefined);
  const pickedHall = pick ? q.data?.halls.find((h) => h.id === pick.hallId) : undefined;
  // A picked slot that has started meanwhile can't be booked — let the pick go.
  useEffect(() => {
    if (pick && pickedHall?.cells.slice(pick.from, pick.to + 1).some((c) => c.over)) setPick(null);
  }, [pick, pickedHall]);
  // Picked someone else's slots: it's an ask to move.
  const asking = pick && pickedHall ? pickedHall.cells.slice(pick.from, pick.to + 1).find(askable) : undefined;
  // Picked slots the academic calendar holds for someone else: an ask request to whoever added the entry.
  const held = !asking && pick && pickedHall ? pickedHall.cells.slice(pick.from, pick.to + 1).find(heldSlot)?.event : undefined;
  const filtering = kinds.length > 0 || facs.length > 0 || avail.length > 0 || !!seats || !!find.trim() || !!onlyHall;

  return (
    <>
      <PageBar
        crumbs={['Hall booking', 'Book a hall']}
        actions={
          <span className="flex items-center gap-2">
            <ButtonLink href="/hall/calendar" size="sm" icon="calendar">
              Calendar
            </ButtonLink>
            <ButtonLink href="/hall/bookings" size="sm" icon="calendar">
              My bookings
            </ButtonLink>
          </span>
        }
      />
      <div className={cx('mx-auto flex w-full max-w-[1320px] flex-col px-7 pb-32 max-[900px]:px-4', searched ? 'gap-4 pt-5' : 'gap-6 pt-6')}>
        {!searched ? (
          <>
            {/* Hero */}
            <section className="relative grid grid-cols-[1.05fr_1fr] items-stretch overflow-hidden rounded-20 bg-gradient-to-br from-accent-row via-white to-shell ring-1 ring-hairline max-[900px]:grid-cols-1">
              <div className="flex flex-col justify-center gap-5 px-9 py-10 max-[900px]:px-6 max-[900px]:py-8">
                <div className="flex flex-col gap-2.5">
                  <h1 className="text-[34px] font-semibold leading-[1.1] tracking-[-.025em] text-ink max-[600px]:text-[27px]">
                    Find the <span className="text-accent">perfect hall</span>
                  </h1>
                  <p className="max-w-[420px] text-14 leading-relaxed text-ink-3">Tell us when you need it and how many people are coming. We’ll show only the halls that fit.</p>
                </div>
                <ul className="flex flex-wrap gap-5">
                  {[
                    ['Check availability', 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1z'],
                    ['Every event size', 'M7 9a3 3 0 1 0 0-.01M17 9a3 3 0 1 0 0-.01M2 20a5 5 0 0 1 10 0M12 20a5 5 0 0 1 10 0'],
                    ['Filter by facilities', 'M4 6h16M7 12h10M10 18h4'],
                    ['Instant results', 'M13 2 4 14h7l-1 8 9-12h-7z'],
                  ].map(([label, d]) => (
                    <li key={label} className="flex w-[82px] flex-col items-center gap-1.5 text-center text-11 leading-tight text-ink-3">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-accent shadow-sm ring-1 ring-hairline">
                        <Icon d={d!} size={18} />
                      </span>
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="relative min-h-[240px] max-[900px]:order-first max-[900px]:h-[200px]">
                <img src={stockPhoto('AUDITORIUM', 'hero', 1200)} alt="" className="absolute inset-0 h-full w-full object-cover" />
                <span className="absolute inset-0 bg-gradient-to-r from-white/70 via-transparent to-transparent max-[900px]:hidden" />
              </div>
            </section>

            {/* Search card */}
            <form
              role="search"
              aria-label="Search halls"
              onSubmit={(e) => {
                e.preventDefault();
                setSearched(true);
              }}
              className="flex flex-col gap-4 rounded-16 border border-hairline bg-white p-5 shadow-[0_18px_44px_-30px_rgba(23,24,27,.5)]"
            >
              <div className="flex items-center justify-between">
                <h2 className="inline-flex items-center gap-2 text-15 font-semibold text-ink">
                  <Icon name="search" size={16} className="text-accent" />
                  Search for a hall
                </h2>
                <button type="button" onClick={() => (reset(), setDate(''))} className="text-12 font-medium text-link underline-offset-2 hover:underline">
                  Clear all
                </button>
              </div>
              <div className="grid grid-cols-3 gap-3 max-[1000px]:grid-cols-2 max-[560px]:grid-cols-1">
                <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  Date
                  <Input type="date" min={today} value={day} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-[38px]! text-13!" />
                </label>
                <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  Seats needed
                  <Select value={seats} onChange={(e) => setSeats(e.target.value)} aria-label="Seats needed">
                    <option value="">Any number of seats</option>
                    {SEATS.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label} seats
                      </option>
                    ))}
                  </Select>
                </label>
                <div className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  <span>
                    Facilities <span className="font-normal text-ink-4">· optional</span>
                  </span>
                  <MultiSelect label="Facilities" allLabel="Any facilities" prefix="Has" size="lg" options={facOpts} value={facs} onChange={setFacs} />
                </div>
              </div>
              {dayEntries.length > 0 && <DayNotes entries={dayEntries} />}
              <Button type="submit" variant="primary" icon="search" size="lg" className="w-full">
                Search halls
              </Button>
            </form>

            {/* Popular facilities — tap to include in the search */}
            {facOpts.length > 0 && (
              <section className="flex flex-col gap-3 rounded-16 border border-hairline bg-white p-5">
                <h2 className="text-14 font-semibold text-ink">Popular facilities</h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2.5">
                  {facOpts.slice(0, 8).map((f) => {
                    const on = facs.includes(f.value);
                    return (
                      <li key={f.value}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => setFacs(on ? facs.filter((x) => x !== f.value) : [...facs, f.value])}
                          className={cx(
                            'flex w-full flex-col items-center gap-2 rounded-12 border px-2 py-3 text-12 font-medium transition-all hover:-translate-y-0.5',
                            on ? 'border-accent bg-accent-row text-accent-ink shadow-sm' : 'border-hairline bg-white text-ink-2 hover:border-line hover:shadow-sm',
                          )}
                        >
                          <span className={cx('inline-flex h-9 w-9 items-center justify-center rounded-full', on ? 'bg-white text-accent' : 'bg-shell text-ink-3')}>
                            <Icon d={facility(f.value)?.icon ?? ''} size={16} />
                          </span>
                          {f.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        ) : (
          <>
            {/* The search and its filters — date, seats, facilities, hall type and availability, all in one place */}
            <section className="flex flex-col gap-3 rounded-14 bg-shell px-4 py-3.5 ring-1 ring-hairline" aria-label="Search">
              <div className="grid grid-cols-[160px_190px_minmax(180px,1fr)_160px_170px] items-end gap-3 max-[1200px]:grid-cols-3 max-[700px]:grid-cols-2 max-[480px]:grid-cols-1">
                <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  Date
                  <Input type="date" min={today} value={day} onChange={(e) => e.target.value && setDate(e.target.value)} className="bg-white text-13!" />
                </label>
                <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  Seats needed
                  <Select value={seats} onChange={(e) => setSeats(e.target.value)} aria-label="Seats needed">
                    <option value="">Any number of seats</option>
                    {SEATS.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label} seats
                      </option>
                    ))}
                  </Select>
                </label>
                <div className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  <span>
                    Facilities <span className="font-normal text-ink-4">· optional</span>
                  </span>
                  <MultiSelect label="Facilities" allLabel="Any facilities" prefix="Has" size="lg" commitOnDone options={facOpts} value={facs} onChange={setFacs} />
                </div>
                <div className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  <span>Hall type</span>
                  <MultiSelect label="Type" allLabel="All types" size="lg" commitOnDone options={kindOpts} value={kinds} onChange={setKinds} />
                </div>
                <div className="flex flex-col gap-1 text-12 font-medium text-ink-3">
                  <span>Availability</span>
                  <MultiSelect label="Availability" allLabel="All availability" size="lg" commitOnDone options={availOpts} value={avail} onChange={setAvail} />
                </div>
              </div>
              {dayEntries.length > 0 && <DayNotes entries={dayEntries} />}
            </section>

            {/* Fixed bar: count, find a hall, view, sort */}
            <div className="sticky top-0 z-30 -mx-7 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-hairline bg-white/95 px-7 py-2.5 backdrop-blur max-[900px]:-mx-4 max-[900px]:px-4">
              <div className="flex min-w-0 flex-col leading-tight">
                <h1 className="text-15 font-semibold tracking-[-.01em] text-ink">{q.data ? `${halls.length} hall${halls.length === 1 ? '' : 's'} found` : 'Searching…'}</h1>
                <span className="text-12 text-ink-3">for {relDay(day, today)}</span>
              </div>
              {/* Find a hall takes all the room between the count and view / sort. */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <HallFinder
                  halls={all}
                  value={find}
                  picked={onlyHall}
                  onType={(v) => (setFind(v), setOnlyHall(null))}
                  onPick={(h) => (setFind(h?.name ?? ''), setOnlyHall(h?.id ?? null))}
                />
                {filtering && (
                  <button type="button" onClick={reset} className="h-[30px] px-1.5 text-12 font-medium text-link underline-offset-2 hover:underline">
                    Reset
                  </button>
                )}
                <div role="radiogroup" aria-label="View" className="flex h-[30px] items-center rounded-9 bg-subtle p-[2px]">
                  {VIEWS.map(([v, label, d]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={view === v}
                      onClick={() => setView(v)}
                      className={cx('inline-flex h-full items-center gap-1 rounded-7 px-2.5 text-12 font-medium transition-colors', view === v ? 'bg-white text-ink shadow-sm' : 'text-ink-3 hover:text-ink')}
                    >
                      <Icon d={d} size={13} />
                      {label}
                    </button>
                  ))}
                </div>
                <div className="w-[190px]">
                  <ToolbarSelect icon="filter" label="Sort by" value={sort} onChange={setSort}>
                    <option value="best">Sort: Best match</option>
                    <option value="seats">Sort: Seats, low to high</option>
                    <option value="free">Sort: Most sessions free</option>
                  </ToolbarSelect>
                </div>
              </div>
            </div>

            <SeatLegend hint compact />

            {q.isError ? (
              <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
            ) : !q.data ? (
              <SkeletonLines rows={8} />
            ) : !q.data.halls.length ? (
              <EmptyState
                title="No halls yet"
                actions={
                  perms.data?.manage ? (
                    <ButtonLink href="/hall/manage" variant="primary" icon="plus">
                      Add halls
                    </ButtonLink>
                  ) : undefined
                }
              >
                {perms.data?.manage ? 'Add the halls and labs people can book.' : 'Halls appear here once they’re set up.'}
              </EmptyState>
            ) : !halls.length ? (
              <EmptyState title="No hall matches" compact actions={<Button onClick={reset}>Clear the filters</Button>}>
                Nothing fits this search on this day — try a bigger seat range, fewer facilities or another day above.
              </EmptyState>
            ) : (
              <ul className={view === 'grid' ? 'grid grid-cols-2 gap-4 max-[1000px]:grid-cols-1' : 'flex flex-col gap-3'}>
                {halls.map((h) =>
                  view === 'grid' ? (
                    <HallCard
                      key={h.id}
                      h={h}
                      slots={q.data!.slots}
                      picked={pick?.hallId === h.id ? [pick.from, pick.to] : null}
                      asking={pick?.hallId === h.id && (!!asking || !!held)}
                      onPick={(i) => onPick(h, i)}
                      onDetails={() => setDetail(h.id)}
                      onBook={() => bookNow(h)}
                      onRange={(from, to) => pickRange(h, from, to)}
                      custom={customHall === h.id}
                      ticked={ticks?.hallId === h.id ? ticks.slots : []}
                      onCustom={() => toggleCustom(h)}
                      onTick={(i) => tick(h, i)}
                    />
                  ) : (
                    <HallRow
                      key={h.id}
                      h={h}
                      slots={q.data!.slots}
                      picked={pick?.hallId === h.id ? [pick.from, pick.to] : null}
                      asking={pick?.hallId === h.id && (!!asking || !!held)}
                      onPick={(i) => onPick(h, i)}
                      onDetails={() => setDetail(h.id)}
                      onRange={(from, to) => pickRange(h, from, to)}
                      custom={customHall === h.id}
                      ticked={ticks?.hallId === h.id ? ticks.slots : []}
                      onCustom={() => toggleCustom(h)}
                      onTick={(i) => tick(h, i)}
                    />
                  ),
                )}
              </ul>
            )}
          </>
        )}
      </div>

      {/* What's picked — like the seats bar of a movie booking */}
      {pick && pickedHall && q.data && (
        <div
          role="region"
          aria-label="Your pick"
          className="fixed bottom-5 left-1/2 z-40 flex w-[min(760px,calc(100%-24px))] -translate-x-1/2 animate-up items-center gap-3 rounded-14 bg-ink py-2.5 pl-2.5 pr-3 text-white shadow-bulk"
        >
          <span className="h-11 w-14 shrink-0 overflow-hidden rounded-9">
            <HallCover name={pickedHall.name} kind={pickedHall.kind} photoUrl={pickedHall.photoUrl} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <b className="truncate text-14 font-semibold">{pickedHall.name}</b>
            <span className="num truncate text-12 text-white/70">
              {relDay(day, today)} · {sessionName(q.data.slots[pick.from]!.startsAt, q.data.slots[pick.to]!.endsAt, q.data.slots[pick.to]!.startsAt)} · {span(q.data.slots[pick.from]!.startsAt, q.data.slots[pick.to]!.endsAt)} · {pick.to - pick.from + 1} slot{pick.to === pick.from ? '' : 's'}
            </span>
            {asking && (
              <span className="mt-0.5 inline-flex items-center gap-1 truncate text-12 text-[#D9C9F2]">
                <Icon d={SWAP} size={12} />
                Booked by {asking.booking!.by || 'someone'}
                {asking.booking!.dept ? ` (${asking.booking!.dept})` : ''} — send them an ask request to move it
              </span>
            )}
            {held && (
              <span className="mt-0.5 inline-flex items-center gap-1 truncate text-12 text-[#D9C9F2]">
                <Icon d={SWAP} size={12} />
                Held for “{held.title}”{held.by ? ` by ${held.by}` : ''} on the academic calendar — send {held.by ? 'them' : 'its approver'} an ask request
              </span>
            )}
          </span>
          <button type="button" onClick={clearAll} className="h-9 rounded-8 px-3 text-13 text-white/75 hover:bg-white/10 hover:text-white">
            Clear
          </button>
          <button
            type="button"
            onClick={openForm}
            className={cx(
              'inline-flex h-10 items-center gap-2 rounded-9 px-5 text-14 font-semibold text-white shadow-[0_0_0_3px_rgba(255,255,255,.18),0_8px_20px_-8px_rgba(0,0,0,.6)] transition-all hover:-translate-y-px active:translate-y-0',
              asking || held ? 'bg-ask hover:brightness-110' : 'bg-accent hover:brightness-110',
            )}
          >
            {asking || held ? <Icon d={SWAP} size={15} /> : <Icon name="calendar" size={15} />}
            {asking || held ? 'Send ask request' : 'Book now'}
            <Icon name="chevRight" size={14} />
          </button>
        </div>
      )}

      {/* Sessions ticked apart (Custom): booked together, one form. */}
      {!pick && tickedHall && q.data && tickRuns.length > 1 && (
        <div role="region" aria-label="Your pick" className="fixed bottom-5 left-1/2 z-40 flex w-[min(760px,calc(100%-24px))] -translate-x-1/2 animate-up items-center gap-3 rounded-14 bg-ink py-2.5 pl-2.5 pr-3 text-white shadow-bulk">
          <span className="h-11 w-14 shrink-0 overflow-hidden rounded-9">
            <HallCover name={tickedHall.name} kind={tickedHall.kind} photoUrl={tickedHall.photoUrl} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <b className="truncate text-14 font-semibold">{tickedHall.name}</b>
            <span className="num truncate text-12 text-white/70">
              {relDay(day, today)} · {tickRuns.map(([a, b]) => span(q.data!.slots[a]!.startsAt, q.data!.slots[b]!.endsAt)).join(', ')} · {ticks!.slots.length} sessions
            </span>
          </span>
          <button type="button" onClick={clearAll} className="h-9 rounded-8 px-3 text-13 text-white/75 hover:bg-white/10 hover:text-white">
            Clear
          </button>
          <button type="button" onClick={bookTicks} className="inline-flex h-10 items-center gap-2 rounded-9 bg-accent px-5 text-14 font-semibold text-white shadow-[0_0_0_3px_rgba(255,255,255,.18),0_8px_20px_-8px_rgba(0,0,0,.6)] transition-all hover:-translate-y-px hover:brightness-110 active:translate-y-0">
            <Icon name="calendar" size={15} />
            Book now
            <Icon name="chevRight" size={14} />
          </button>
        </div>
      )}

      {detail && (
        <HallDetail
          id={detail}
          today={today}
          onClose={() => setDetail(null)}
          onBook={() => {
            const id = detail;
            setDetail(null);
            requestAnimationFrame(() => document.getElementById(`hall-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
          }}
          onBookMany={(hall, runs) => {
            setDetail(null);
            setMany({ hall, runs });
          }}
          onPick={(date, slot) => {
            const id = detail;
            setDetail(null);
            if (date === day && q.data) {
              setPick({ hallId: id, from: slot, to: slot });
              requestAnimationFrame(() => document.getElementById(`hall-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
            } else {
              seedPick.current = { date, hallId: id, slot };
              setDate(date);
            }
          }}
        />
      )}

      {many && (
        <BookingPanel
          hall={many.hall}
          date={many.runs[0]!.date}
          today={today}
          startsAt={many.runs[0]!.startsAt}
          endsAt={many.runs[0]!.endsAt}
          lastStartsAt={many.runs[0]!.lastStartsAt}
          slotCount={many.runs[0]!.slotCount}
          more={many.runs.slice(1)}
          onClose={() => setMany(null)}
          onBooked={() => (setMany(null), clearAll(), setCustomHall(null))}
        />
      )}

      {open && pick && pickedHall && q.data && (
        <BookingPanel
          hall={pickedHall}
          date={day}
          today={today}
          startsAt={q.data.slots[pick.from]!.startsAt}
          endsAt={q.data.slots[pick.to]!.endsAt}
          lastStartsAt={q.data.slots[pick.to]!.startsAt}
          slotCount={pick.to - pick.from + 1}
          sessions={
            openSpan && openSpan.to > openSpan.from && pickedHall.cells.slice(openSpan.from, openSpan.to + 1).some(askable)
              ? {
                  slots: q.data.slots.slice(openSpan.from, openSpan.to + 1),
                  from: pick.from - openSpan.from,
                  to: pick.to - openSpan.from,
                  onChange: (from, to) => setPick({ hallId: pickedHall.id, from: openSpan.from + from, to: openSpan.from + to }),
                }
              : undefined
          }
          onClose={() => setOpen(false)}
          onBooked={() => {
            setOpen(false);
            clearAll();
            setCustomHall(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Find a hall: a search box whose dropdown lists every hall of the college (A–Z — type, seats, building, sessions free
 * that day). Typing narrows the list (and the results, as before); picking one shows only that hall. ↑ ↓ / Enter work.
 */
function HallFinder({ halls, value, picked, onType, onPick }: { halls: DayHall[]; value: string; picked: string | null; onType: (v: string) => void; onPick: (h: DayHall | null) => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(box, open, close);
  const t = picked ? '' : value.trim().toLowerCase();
  const list = [...halls]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((h) => !t || `${h.name} ${kindLabel(h.kind)} ${h.building ?? ''} ${h.department?.code ?? ''}`.toLowerCase().includes(t));
  const choose = (h: DayHall) => (onPick(h), setOpen(false));
  return (
    <div ref={box} className="relative min-w-[200px] flex-1">
      <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
      <Input
        value={value}
        onFocus={() => (setOpen(true), setAt(0))}
        onClick={() => setOpen(true)}
        onChange={(e) => (onType(e.target.value), setOpen(true), setAt(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setOpen(true), setAt((i) => Math.min(i + 1, list.length - 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setAt((i) => Math.max(i - 1, 0)));
          else if (e.key === 'Enter' && open && list[at]) (e.preventDefault(), choose(list[at]!));
          else if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Find a hall"
        aria-label="Find a hall"
        role="combobox"
        aria-expanded={open}
        aria-controls="hall-finder-list"
        autoComplete="off"
        className="h-[30px]! pl-8! pr-8! text-13!"
      />
      {(value || picked) && (
        <button
          type="button"
          onClick={() => (onPick(null), setOpen(false))}
          aria-label="Clear the hall search"
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink-4 hover:bg-shell hover:text-ink"
        >
          <Icon name="x" size={13} />
        </button>
      )}
      {open && (
        <ul
          id="hall-finder-list"
          role="listbox"
          aria-label="Halls"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-[340px] overflow-y-auto rounded-10 border border-hairline bg-white p-1 shadow-[0_18px_40px_-20px_rgba(23,24,27,.45)]"
        >
          {list.length ? (
            list.map((h, i) => (
              <li
                key={h.id}
                role="option"
                aria-selected={picked === h.id}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setAt(i)}
                onClick={() => choose(h)}
                className={cx('flex cursor-pointer items-center gap-2.5 rounded-7 px-2 py-1.5', i === at ? 'bg-shell' : '')}
              >
                <span className="h-8 w-11 shrink-0 overflow-hidden rounded-6">
                  <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className={cx('truncate text-13', picked === h.id ? 'font-semibold text-accent-ink' : 'font-medium text-ink')}>{h.name}</span>
                  <span className="truncate text-115 text-ink-4">{[kindLabel(h.kind), `${h.capacity} seats`, h.building].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="num shrink-0 text-115 text-ink-4">{h.closed ? 'Closed' : `${freeOf(h)} of ${h.cells.length} free`}</span>
                {picked === h.id && <Icon name="check" size={13} strokeWidth={2.6} className="shrink-0 text-accent" />}
              </li>
            ))
          ) : (
            <li className="px-2.5 py-5 text-center text-12 text-ink-4">No hall matches “{value.trim()}”</li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * A hall's session choice: FN (before 12), AN (12 on) and Full day each pick that whole run in one tap; Custom opens a
 * checkbox on every session tile (none ticked) to tick just the ones you need. The same chip again lets go.
 */
function SessionChoice({ h, slots, picked, custom, onRange, onCustom }: { h: DayHall; slots: Day['slots']; picked: [number, number] | null; custom: boolean; onRange: (from: number, to: number) => void; onCustom: () => void }) {
  const groups = sessionGroups(slots);
  if (!h.canBook || !groups.length) return null;
  const chip = (on: boolean) =>
    cx(
      'num inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-12 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
      on ? 'bg-accent text-white' : 'bg-white text-ink-2 ring-1 ring-hairline hover:bg-accent-row hover:text-accent-ink',
    );
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Sessions to book in ${h.name}`}>
      {groups.map((g) => {
        const on = !custom && !!picked && picked[0] === g.from && picked[1] === g.to;
        const ok = h.cells.slice(g.from, g.to + 1).every((c) => c.state === 'free' && !c.over && !c.event?.mine);
        return (
          <button key={g.key} type="button" disabled={!ok} aria-pressed={on} onClick={() => onRange(g.from, g.to)} title={ok ? `Book ${g.label} (${g.time})` : `${g.label} isn’t free all through`} className={chip(on)}>
            {g.label}
            <span className={cx('font-normal', on ? 'text-white/80' : 'text-ink-4')}>{g.time}</span>
          </button>
        );
      })}
      <button type="button" aria-pressed={custom} aria-expanded={custom} onClick={onCustom} title="Tick the sessions you need" className={chip(custom)}>
        Custom
      </button>
      {!picked && !custom && <span className="text-12 text-ink-4">Pick FN, AN, Full day — or Custom to tick sessions</span>}
      {custom && <span className="text-12 text-accent-ink">Tick the sessions you need below</span>}
    </div>
  );
}

/** One hall as a card: cover, what it is and has, how it's confirmed, and its slots. */
function HallRow({
  h,
  slots,
  picked,
  asking,
  onPick,
  onDetails,
  onRange,
  custom,
  ticked,
  onCustom,
  onTick,
}: {
  h: DayHall;
  slots: Day['slots'];
  picked: [number, number] | null;
  asking: boolean;
  onPick: (i: number) => void;
  onDetails: () => void;
  onRange: (from: number, to: number) => void;
  custom: boolean;
  ticked: number[];
  onCustom: () => void;
  onTick: (i: number) => void;
}) {
  const free = h.cells.filter(openSlot).length;
  return (
    <li
      id={`hall-${h.id}`}
      className={cx(
        'flex scroll-mt-24 gap-5 rounded-16 border bg-white p-3.5 transition-shadow max-[760px]:flex-col',
        picked
          ? asking
            ? 'border-ask shadow-[0_0_0_1px_var(--color-ask),0_14px_32px_-24px_rgba(91,63,140,.6)]'
            : 'border-accent shadow-[0_0_0_1px_var(--color-accent),0_14px_32px_-24px_rgba(29,93,82,.6)]'
          : 'border-hairline hover:shadow-[0_10px_28px_-22px_rgba(23,24,27,.45)]',
      )}
    >
      <button
        type="button"
        onClick={onDetails}
        aria-label={`View details of ${h.name}`}
        className="group relative h-[176px] w-[248px] shrink-0 overflow-hidden rounded-12 max-[760px]:h-[170px] max-[760px]:w-full"
      >
        <span className="block h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
          <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} />
        </span>
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent" />
        {!h.active && (
          <span className="absolute left-2 top-2 inline-flex h-6 items-center gap-1 rounded-full bg-white/95 px-2 text-12 font-semibold text-warn-text shadow-sm">
            <Icon d={PAUSE} size={11} strokeWidth={2.6} />
            Paused
          </span>
        )}
        <span className="num absolute bottom-2.5 left-2.5 inline-flex h-6 items-center gap-1 rounded-full bg-white/95 px-2.5 text-12 font-semibold text-ink shadow-sm">
          <Icon d="M7 9a3 3 0 1 0 0-.01M17 9a3 3 0 1 0 0-.01M2 20a5 5 0 0 1 10 0M12 20a5 5 0 0 1 10 0" size={12} />
          {h.capacity} seats
        </span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-col gap-0.5">
            <b className="truncate text-15 font-semibold text-ink">{h.name}</b>
            <span className="truncate text-12 text-ink-3">{[kindLabel(h.kind), h.building, h.floor, h.department ? `${h.department.code}’s` : null].filter(Boolean).join(' · ')}</span>
          </div>
          <span className="flex shrink-0 items-center gap-2">
            {!h.active ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-warn-wash px-2.5 text-12 font-medium text-warn-text">
                <Icon d={PAUSE} size={12} strokeWidth={2.6} />
                Paused
              </span>
            ) : (
              <span
                className={cx(
                  'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-12 font-medium',
                  h.approval === 'INSTANT' || h.instantForYou ? 'bg-accent-row text-accent-ink' : h.approval === 'RULES' ? 'bg-subtle text-ink-2' : 'bg-warn-wash text-warn-text',
                )}
              >
                <Icon d={h.approval === 'INSTANT' || h.instantForYou ? 'M13 2 4 14h7l-1 8 9-12h-7z' : 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z'} size={12} />
                {h.instantForYou ? 'Instant for you' : ruleText(h)}
              </span>
            )}
            <span className={cx('num text-12', h.event && !h.closed ? (h.event.mine ? 'font-medium text-[#1D4ED8]' : 'font-medium text-[#A42D22]') : 'text-ink-4')}>
              {h.closed
                ? ''
                : h.event
                  ? `Held ${h.event.slots?.length ? `${sessionsLabel(h.event.slots)} ` : ''}for “${h.event.title}”${h.event.mine ? ' by you' : h.event.by ? ` by ${h.event.by}` : ''} · ${
                      h.event.yours || h.event.slots?.length ? `${free} of ${h.cells.length} sessions free` : 'ask request'
                    }`
                  : `${free} of ${h.cells.length} sessions free`}
            </span>
            <Button size="sm" icon="eye" onClick={onDetails}>
              View details
            </Button>
          </span>
        </div>
        <Facilities list={h.facilities} />
        {h.closed ? (
          <div className="flex items-center gap-2 rounded-9 bg-subtle px-3 py-2.5 text-13 text-ink-3" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #F1F1F3 0 6px, #F8F8F9 6px 12px)' }}>
            {h.active ? <Icon name="lock" size={14} /> : <Icon d={PAUSE} size={14} strokeWidth={2.4} />}
            {h.active ? `Closed — ${h.closed}` : pausedLine(h)}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5 rounded-12 bg-shell/60 p-2.5">
              <span className="text-11 font-semibold uppercase tracking-[.06em] text-ink-4">Sessions</span>
              <SessionChoice h={h} slots={slots} picked={picked} custom={custom} onRange={onRange} onCustom={onCustom} />
              <SlotSeats cells={h.cells} slots={slots} picked={picked} onPick={onPick} onPickRange={onRange} disabled={!h.canBook} canAsk={h.canBook} pickable={(c) => askable(c)} group ticks={custom ? { on: ticked, can: tickable, onTick } : undefined} />
            </div>
            {!h.canBook && <span className="text-12 text-ink-4">{h.bookableBy === 'DEPARTMENT' ? `Booked by ${h.department?.code ?? 'its department'} staff only` : 'You can’t book halls'}</span>}
          </>
        )}
      </div>
    </li>
  );
}

/** One hall as a photo card (grid view): what it is, what it has, its sessions, View details / Book now. */
function HallCard({
  h,
  slots,
  picked,
  asking,
  onPick,
  onDetails,
  onBook,
  onRange,
  custom,
  ticked,
  onCustom,
  onTick,
}: {
  h: DayHall;
  slots: Day['slots'];
  picked: [number, number] | null;
  asking: boolean;
  onPick: (i: number) => void;
  onDetails: () => void;
  onBook: () => void;
  /** Pick sessions [from, to] in one tap (FN / AN / full day); the same range again lets go. */
  onRange: (from: number, to: number) => void;
  custom: boolean;
  ticked: number[];
  onCustom: () => void;
  onTick: (i: number) => void;
}) {
  const free = freeOf(h);
  const shown = picked;
  const instant = h.approval === 'INSTANT' || h.instantForYou;
  const facs = h.facilities.map((f) => facility(f)).filter((x): x is NonNullable<ReturnType<typeof facility>> => !!x);
  return (
    <li
      id={`hall-${h.id}`}
      className={cx(
        'group/card flex scroll-mt-24 flex-col overflow-hidden rounded-16 border bg-white transition-all duration-200 hover:-translate-y-0.5',
        picked
          ? asking
            ? 'border-ask shadow-[0_0_0_1px_var(--color-ask),0_14px_32px_-24px_rgba(91,63,140,.6)]'
            : 'border-accent shadow-[0_0_0_1px_var(--color-accent),0_14px_32px_-24px_rgba(29,93,82,.6)]'
          : 'border-hairline hover:shadow-[0_16px_36px_-24px_rgba(23,24,27,.5)]',
      )}
    >
      <button type="button" onClick={onDetails} aria-label={`View details of ${h.name}`} className="relative block h-[172px] w-full overflow-hidden">
        <span className="block h-full w-full transition-transform duration-500 group-hover/card:scale-[1.05]">
          <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} />
        </span>
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />
        <span className="absolute left-3 top-3 inline-flex h-6 items-center rounded-full bg-white/95 px-2.5 text-12 font-semibold text-ink shadow-sm">{kindLabel(h.kind)}</span>
        {!h.active ? (
          <span className="absolute right-3 top-3 inline-flex h-6 items-center gap-1 rounded-full bg-white/95 px-2.5 text-12 font-semibold text-warn-text shadow-sm">
            <Icon d={PAUSE} size={11} strokeWidth={2.6} />
            Paused
          </span>
        ) : (
          <span className={cx('absolute right-3 top-3 inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-12 font-semibold shadow-sm', instant ? 'bg-accent text-white' : 'bg-white/95 text-ink-2')}>
            <Icon d={instant ? 'M13 2 4 14h7l-1 8 9-12h-7z' : 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z'} size={11} />
            {h.instantForYou ? 'Instant for you' : ruleText(h)}
          </span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <b className="truncate text-16 font-semibold tracking-[-.01em] text-ink">{h.name}</b>
          <span className="flex items-center gap-1.5 truncate text-12 text-ink-3">
            <Icon d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-.01" size={13} className="shrink-0 text-accent" />
            {[h.building, h.floor, h.department ? `${h.department.code}’s` : null].filter(Boolean).join(' · ') || 'Whole college'}
          </span>
          <span className="num inline-flex items-center gap-1.5 text-13 font-semibold text-ink-2">
            <Icon d="M7 9a3 3 0 1 0 0-.01M17 9a3 3 0 1 0 0-.01M2 20a5 5 0 0 1 10 0M12 20a5 5 0 0 1 10 0" size={14} className="text-ink-3" />
            {h.capacity} seats
          </span>
        </div>
        {facs.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {facs.slice(0, 4).map((f) => (
              <li key={f.value} className="inline-flex h-6 items-center gap-1 rounded-full bg-shell px-2 text-11 font-medium text-ink-2">
                <Icon d={f.icon} size={12} className="text-ink-3" />
                {f.label}
              </li>
            ))}
            {facs.length > 4 && <li className="inline-flex h-6 items-center rounded-full bg-shell px-2 text-11 font-medium text-ink-3">+{facs.length - 4}</li>}
          </ul>
        )}
        {h.closed ? (
          <div className="flex items-center gap-2 rounded-10 bg-subtle px-3 py-2.5 text-13 text-ink-3" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #F1F1F3 0 6px, #F8F8F9 6px 12px)' }}>
            {h.active ? <Icon name="lock" size={14} /> : <Icon d={PAUSE} size={14} strokeWidth={2.4} />}
            {h.active ? `Closed — ${h.closed}` : pausedLine(h)}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 rounded-12 bg-shell/60 p-2.5">
            <span className="flex items-center justify-between text-12">
              <b className="font-semibold text-ink-2">Sessions</b>
              <span className="num text-ink-4">
                {free} of {h.cells.length} free
              </span>
            </span>
            <SessionChoice h={h} slots={slots} picked={picked} custom={custom} onRange={onRange} onCustom={onCustom} />
            <SlotSeats cells={h.cells} slots={slots} picked={picked} onPick={onPick} onPickRange={onRange} disabled={!h.canBook} canAsk={h.canBook} pickable={(c) => askable(c)} group ticks={custom ? { on: ticked, can: tickable, onTick } : undefined} />
            {!h.canBook && <span className="text-12 text-ink-4">{h.bookableBy === 'DEPARTMENT' ? `Booked by ${h.department?.code ?? 'its department'} staff only` : 'You can’t book halls'}</span>}
          </div>
        )}
        {!shown && ticked.length > 1 && (
          <span className="num flex items-center gap-1.5 text-12 font-medium text-accent-ink">
            <Icon name="check" size={13} />
            <b>{ticked.length} sessions</b> ticked · booked together
          </span>
        )}
        {shown && (
          <span className={cx('num flex items-center gap-1.5 text-12 font-medium', asking ? 'text-ask' : 'text-accent-ink')}>
            <Icon name="check" size={13} />
            <b>{sessionName(slots[shown[0]]!.startsAt, slots[shown[1]]!.endsAt, slots[shown[1]]!.startsAt)}</b> · {span(slots[shown[0]]!.startsAt, slots[shown[1]]!.endsAt)} · {shown[1] - shown[0] + 1} session{shown[1] === shown[0] ? '' : 's'}{' '}
            chosen
          </span>
        )}
        <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
          <Button icon="eye" onClick={onDetails}>
            View details
          </Button>
          <Button variant="primary" icon={picked ? 'calendar' : 'clock'} className={picked ? 'shadow-[0_0_0_3px_var(--color-accent-row),0_8px_18px_-8px_rgba(29,93,82,.7)]' : undefined} onClick={onBook} disabled={(!shown && ticked.length < 2) || !!h.closed || !h.canBook}>
            {shown ? (asking ? 'Send ask request' : 'Book now') : ticked.length > 1 ? 'Book now' : 'Choose a session'}
          </Button>
        </div>
      </div>
    </li>
  );
}
