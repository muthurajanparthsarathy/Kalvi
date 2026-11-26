'use client';

/**
 * Hall booking → Dashboard (Reports → View): how the halls are used, for this week, month or year or all time, and
 * for the halls, hall types, degrees and departments picked in the one row of filters. Tiles (halls, bookings, slots
 * booked with occupancy, waiting for approval, hours); bookings over time; how they went (held, coming up, waiting,
 * cancelled); bookings by hall and by department; busy times (weekday × slot); who books most; an events calendar (a
 * month — click a day for its events); what's coming up; and every hall's in-charge and team. Built from
 * GET /hall/report — the same data as Reports, which has every table to print or download.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { ButtonLink, ErrorState, MultiSelect, Skeleton, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ACCENT, ChartCard as Card, ChartEmpty as Nothing, ChartLoading as Loading, Columns, HBars, ShareBar, type ChartBar as Bar, type ChartColumn as Column } from '@/components/ui/charts';
import { facetCounts, keepPicked, optionsFrom } from '@/components/reports/facets';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, span, tShort } from '@/lib/hall';
import { todayIn } from './BookHall';
import { teamText, type HallReportHall as HallInfo, type HallReportPayload as Payload, type HallReportRow as Row } from './Reports';

type Period = 'week' | 'month' | 'year' | 'all';
const PERIODS: Array<[Period, string]> = [
  ['week', 'This week'],
  ['month', 'This month'],
  ['year', 'This year'],
  ['all', 'All time'],
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const initials = (v: string) =>
  v
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 2) || '—';
/** The period's first and last day (none = all time). */
function rangeOf(p: Period, today: string): { from?: string; to?: string } {
  const wd = weekdayOf(today);
  if (p === 'week') return { from: addDays(today, -wd), to: addDays(today, 6 - wd) };
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: monthEnd(today.slice(0, 7)) };
  if (p === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  return {};
}
const GONE = ['CANCELLED', 'REJECTED', 'EXPIRED', 'DECLINED'];
/** How the bookings went: fixed colours, checked for colour-blind safety, always shown with their labels and counts. */
const OUTCOME = [
  { key: 'held', label: 'Held', color: '#2a78d6' },
  { key: 'coming', label: 'Coming up', color: '#1baf7a' },
  { key: 'waiting', label: 'Waiting for approval', color: '#eda100' },
  { key: 'gone', label: 'Cancelled or not approved', color: '#e34948' },
] as const;
type OutKey = (typeof OUTCOME)[number]['key'];

/** Which bookings the filters keep. */
type Pick = { hall: string[]; type: string[]; degree: string[]; dept: string[] };
const hallKept = (f: Pick, h: HallInfo) => (!f.hall.length || f.hall.includes(h.id)) && (!f.type.length || f.type.includes(h.kind));
const rowKept = (f: Pick, r: Row, halls: Set<string>) =>
  halls.has(r.hallId) && (!f.degree.length || f.degree.includes(r.bookedBy.degree ?? '—')) && (!f.dept.length || f.dept.includes(r.bookedBy.department ?? '—'));

export function HallDashboard() {
  const { data: me } = useMe();
  const today = todayIn(me?.college?.timezone, me?.now);
  const [period, setPeriod] = useState<Period>('month');
  const [f, setF] = useState<Pick>({ hall: [], type: [], degree: [], dept: [] });
  const set = (k: keyof Pick) => (v: string[]) => setF((cur) => ({ ...cur, [k]: v }));
  const range = rangeOf(period, today);
  const q = useQuery({ queryKey: ['hall', 'report', range.from ?? '', range.to ?? ''], queryFn: () => api.get<Payload>('/hall/report', range), staleTime: 30_000 });
  // What's coming up: the next 60 days.
  const soonTo = addDays(today, 60);
  const soon = useQuery({ queryKey: ['hall', 'report', today, soonTo], queryFn: () => api.get<Payload>('/hall/report', { from: today, to: soonTo }), staleTime: 30_000 });
  const p = q.data;

  const v = useMemo(() => (p ? figures(p, f, period, range, today) : null), [p, f, period, range.from, range.to, today]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Filters: each lists only what goes with the others (counted in bookings) — pick one and the rest narrow ──
  const allHalls = p?.halls ?? [];
  const kindOf = useMemo(() => new Map(allHalls.map((h) => [h.id, h.kind])), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const facets = useMemo(
    () =>
      p
        ? facetCounts(
            p.rows.filter((r) => r.status === 'CONFIRMED'),
            { hall: (r) => r.hallId, type: (r) => kindOf.get(r.hallId), degree: (r) => r.bookedBy.degree ?? '—', dept: (r) => r.bookedBy.department ?? '—' },
            f,
          )
        : undefined,
    [p, f, kindOf],
  );
  // Only halls and types with bookings in the period that the other filters leave (a ticked one stays, uncounted).
  const hallOptions: MultiOption[] = allHalls
    .filter((h) => f.hall.includes(h.id) || ((!f.type.length || f.type.includes(h.kind)) && (facets?.hall?.get(h.id) ?? 0) > 0))
    .map((h) => ({ value: h.id, label: h.name, hint: `${h.kindLabel} · ${h.capacity} seats${h.active ? '' : ' · paused'}`, count: facets?.hall?.get(h.id) || undefined }));
  const typeOptions: MultiOption[] = [...new Map(allHalls.map((h) => [h.kind, h.kindLabel])).entries()]
    .filter(([value]) => f.type.includes(value) || (facets?.type?.get(value) ?? 0) > 0)
    .map(([value, label]) => ({ value, label, count: facets?.type?.get(value) || undefined }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const names = useMemo(() => new Map((p?.rows ?? []).flatMap((r) => [[`g:${r.bookedBy.degree ?? '—'}`, r.bookedBy.degreeName ?? ''], [`d:${r.bookedBy.department ?? '—'}`, r.bookedBy.departmentName ?? '']])), [p]);
  const noneLabel = (v: string) => (v === '—' ? 'None' : v);
  const degreeOptions = keepPicked(optionsFrom(facets?.degree, noneLabel, (v) => names.get(`g:${v}`) || undefined), f.degree, noneLabel);
  const deptOptions = keepPicked(optionsFrom(facets?.dept, noneLabel, (v) => names.get(`d:${v}`) || undefined), f.dept, noneLabel);
  const filtered = f.hall.length + f.type.length + f.degree.length + f.dept.length > 0;
  const keepHall = (h: HallInfo) => hallKept(f, h);
  const hallIds = new Set(allHalls.filter(keepHall).map((h) => h.id));
  const keepRow = (r: Row) => rowKept(f, r, hallIds);

  return (
    <>
      <PageBar crumbs={['Hall booking', 'Dashboard']} />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Dashboard</h1>
            <p className="text-13 text-ink-3">How the halls are used, who books them, and what’s on — for the period and halls you pick.</p>
          </div>
          <ButtonLink href="/hall/reports" size="sm" icon="chart" className="ml-auto">
            All reports
          </ButtonLink>
        </header>

        {/* The filters, in one row above everything they change. */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dashboard filters">
          <div role="radiogroup" aria-label="Period" className="inline-flex h-[30px] items-center gap-0.5 rounded-8 border border-hairline bg-white p-0.5">
            {PERIODS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={period === value}
                onClick={() => setPeriod(value)}
                className={cx('h-full rounded-6 px-2.5 text-12 font-medium transition-colors', period === value ? 'bg-ink text-white' : 'text-ink-3 hover:bg-shell hover:text-ink')}
              >
                {label}
              </button>
            ))}
          </div>
          <MultiSelect icon="building" label="Hall" allLabel="All halls" options={hallOptions} value={f.hall} onChange={set('hall')} searchable panelWidth={300} className="w-[190px]!" />
          <MultiSelect icon="tag" label="Hall type" allLabel="All hall types" options={typeOptions} value={f.type} onChange={set('type')} panelWidth={240} className="w-[170px]!" />
          <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={f.degree} onChange={set('degree')} panelWidth={240} className="w-[160px]!" empty="No bookings yet" />
          <MultiSelect icon="tree" label="Department" allLabel="All departments" options={deptOptions} value={f.dept} onChange={set('dept')} searchable panelWidth={260} className="w-[180px]!" empty="No bookings yet" />
          {filtered && (
            <button type="button" onClick={() => setF({ hall: [], type: [], degree: [], dept: [] })} className="inline-flex h-[30px] items-center gap-1 rounded-8 px-2 text-12 font-medium text-ink-3 hover:bg-shell hover:text-ink">
              <Icon name="x" size={12} />
              Clear
            </button>
          )}
          <span className="ml-auto text-12 text-ink-4">{range.from && range.to ? `${shortDay(range.from)} – ${shortDay(range.to)} ${range.to.slice(0, 4)}` : 'Every booking so far'}</span>
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : (
          <>
            <StatTiles label="At a glance">
              <StatTile index={0} tone="teal" icon="building" label="Halls" value={v?.halls.length} meta={v ? `${v.halls.filter((h) => h.active).length} open · ${v.halls.filter((h) => !h.active).length} paused` : undefined} />
              <StatTile index={1} tone="indigo" icon="calendar" label="Bookings" value={v?.live.length} meta={v ? `${v.held} held · ${v.coming} coming up` : undefined} />
              <StatTile
                index={2}
                tone="cyan"
                icon="chart"
                label="Slots booked"
                value={v?.booked}
                ratio={v ? v.occupancy / 100 : undefined}
                ratioLabel={v ? `${v.occupancy}% of the open slots` : undefined}
                meta={v ? `of ${fmt.int(v.open)} open` : undefined}
              />
              <StatTile index={3} tone="orange" icon="clock" label="Waiting for approval" value={v?.waiting} meta={v?.waiting ? 'to decide' : 'none'} />
              <StatTile index={4} tone="green" icon="history" label="Hours booked" value={v ? Math.round(v.hours) : undefined} meta={v ? `${fmt.int(v.people)} people` : undefined} />
            </StatTiles>

            <div className="grid grid-cols-3 gap-4 max-[1000px]:grid-cols-1">
              <Card title="Bookings over time" sub={v ? plural(v.live.length, 'booking', 'bookings') : undefined} className="col-span-2 max-[1000px]:col-span-1">
                {v ? <Columns items={v.series} empty="No bookings in this period." /> : <Loading />}
              </Card>
              <Card title="How they went" sub="bookings and requests">
                {v ? <ShareBar parts={OUTCOME.map((o) => ({ ...o, value: v.outcomes[o.key] }))} empty="No bookings in this period." /> : <Loading />}
              </Card>
            </div>

            <div className="grid grid-cols-2 gap-4 max-[1000px]:grid-cols-1">
              <Card title="Bookings by hall" sub="times booked · how full">
                {v ? <HBars items={v.perHall} empty="No halls for these filters" /> : <Loading />}
              </Card>
              <Card title="By department" sub="of the person who booked">
                {v ? <HBars items={v.perDept} empty="No bookings in this period" /> : <Loading />}
              </Card>
            </div>

            <div className="grid grid-cols-3 gap-4 max-[1000px]:grid-cols-1">
              <Card title="Busy times" sub="bookings in each slot, by weekday" className="col-span-2 max-[1000px]:col-span-1">
                {v ? <BusyTimes heat={v.heat} /> : <Loading />}
              </Card>
              <Card title="Who books most">{v ? <Bookers items={v.bookers} /> : <Loading />}</Card>
            </div>

            <div className="grid grid-cols-3 gap-4 max-[1000px]:grid-cols-1">
              <Card title="Events calendar" className="col-span-2 max-[1000px]:col-span-1">
                <EventsCalendar today={today} keepHall={keepHall} keepRow={keepRow} filterKey={JSON.stringify(f)} />
              </Card>
              <Card title="Coming up" sub="the next 60 days" action={<ButtonLink href="/hall/calendar" size="sm" variant="ghost">Calendar</ButtonLink>}>
                {soon.data ? <Upcoming rows={soon.data.rows.filter((r) => (r.status === 'CONFIRMED' || r.status === 'PENDING') && !r.over).filter((r) => rowKept(f, r, new Set(soon.data!.halls.filter(keepHall).map((h) => h.id))))} halls={soon.data.halls} today={today} /> : <Loading />}
              </Card>
            </div>

            <Card title="Halls, in-charges and teams" sub={v ? plural(v.halls.length, 'hall', 'halls') : undefined}>
              {v ? <HallTeams halls={v.halls} counts={v.hallCounts} next={soon.data?.rows ?? []} /> : <Loading />}
            </Card>
          </>
        )}
      </div>
    </>
  );
}

// ───────────── The figures ─────────────
type Heat = { slots: Array<{ startsAt: string; endsAt: string }>; days: number[]; cells: number[][]; max: number };

function figures(p: Payload, f: Pick, period: Period, range: { from?: string; to?: string }, today: string) {
  const halls = p.halls.filter((h) => hallKept(f, h));
  const ids = new Set(halls.map((h) => h.id));
  const rows = p.rows.filter((r) => rowKept(f, r, ids));
  const live = rows.filter((r) => r.status === 'CONFIRMED');
  const held = live.filter((r) => r.over).length;
  const dates = rows.map((r) => r.date).sort();
  const from = range.from ?? dates[0] ?? today;
  const to = range.to ?? dates[dates.length - 1] ?? today;
  // Open slots: every day but Sunday (unless something was booked on it), less the halls' closed days.
  const sundays = new Set(live.filter((r) => weekdayOf(r.date) === 6).map((r) => r.date));
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 800; d = addDays(d, 1)) if (weekdayOf(d) !== 6 || sundays.has(d)) days.push(d);
  const closed = (hallId: string, d: string) => p.closures.some((c) => (!c.hallId || c.hallId === hallId) && c.from <= d && c.to >= d);
  const openOf = (h: HallInfo) => days.filter((d) => !closed(h.id, d)).length * p.slots.length;
  const open = halls.reduce((n, h) => n + openOf(h), 0);
  const booked = live.reduce((n, r) => n + r.slotCount, 0);

  // Over time: each day (a week or a month), else each month.
  const series: Column[] = [];
  if (period === 'week' || period === 'month') {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const n = live.filter((r) => r.date === d).length;
      const w = rows.filter((r) => r.date === d && r.status === 'PENDING').length;
      series.push({
        key: d,
        label: period === 'week' ? WEEKDAYS[weekdayOf(d)]! : String(Number(d.slice(8, 10))),
        value: n,
        tip: `${WEEKDAYS[weekdayOf(d)]} ${shortDay(d)} — ${plural(n, 'booking', 'bookings')}${w ? ` · ${w} waiting` : ''}`,
        now: d === today,
      });
    }
  } else {
    const months: string[] = [];
    for (let m = from.slice(0, 7); m <= to.slice(0, 7) && months.length < 120; m = shiftMonth(m, 1)) months.push(m);
    const shown = months.slice(-24);
    const years = new Set(shown.map((m) => m.slice(0, 4))).size > 1;
    for (const m of shown) {
      const n = live.filter((r) => r.date.startsWith(m)).length;
      const w = rows.filter((r) => r.date.startsWith(m) && r.status === 'PENDING').length;
      series.push({
        key: m,
        label: `${MONTHS[Number(m.slice(5, 7)) - 1]}${years ? ` ’${m.slice(2, 4)}` : ''}`,
        value: n,
        tip: `${monthName(m)} — ${plural(n, 'booking', 'bookings')}${w ? ` · ${w} waiting` : ''}`,
        now: m === today.slice(0, 7),
      });
    }
  }

  const outcomes: Record<OutKey, number> = {
    held,
    coming: live.length - held,
    waiting: rows.filter((r) => r.status === 'PENDING').length,
    gone: rows.filter((r) => GONE.includes(r.status)).length,
  };

  const hallCounts = new Map<string, number>();
  for (const r of live) hallCounts.set(r.hallId, (hallCounts.get(r.hallId) ?? 0) + 1);
  const perHall: Bar[] = halls
    .map((h) => {
      const n = hallCounts.get(h.id) ?? 0;
      const slots = live.filter((r) => r.hallId === h.id).reduce((k, r) => k + r.slotCount, 0);
      const full = pct(slots, openOf(h));
      return { key: h.id, label: h.name, sub: `${h.kindLabel} · ${h.capacity} seats${h.active ? '' : ' · paused'}`, value: n, note: `${full}% full`, tip: `${h.name}: ${plural(n, 'booking', 'bookings')} · ${slots} of ${openOf(h)} slots (${full}%)` };
    })
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

  const depts = new Map<string, { name: string | null; n: number; people: Set<string> }>();
  for (const r of live) {
    const k = r.bookedBy.department ?? '—';
    const cur = depts.get(k) ?? { name: r.bookedBy.departmentName, n: 0, people: new Set<string>() };
    cur.n++;
    cur.people.add(r.bookedBy.id);
    depts.set(k, cur);
  }
  const perDept: Bar[] = [...depts.entries()]
    .map(([code, x]) => ({ key: code, label: code === '—' ? 'No department' : code, sub: x.name ?? undefined, value: x.n, note: plural(x.people.size, 'person', 'people'), tip: `${x.name ?? code}: ${plural(x.n, 'booking', 'bookings')} by ${plural(x.people.size, 'person', 'people')}` }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  // Busy times: Monday–Saturday (and Sunday if anything was on one), each slot of the day.
  const dayIdx = [0, 1, 2, 3, 4, 5, ...(live.some((r) => weekdayOf(r.date) === 6) ? [6] : [])];
  const cells = p.slots.map((s) => dayIdx.map((wd) => live.filter((r) => weekdayOf(r.date) === wd && r.startsAt <= s.startsAt && r.endsAt >= s.endsAt).length));
  const heat: Heat = { slots: p.slots, days: dayIdx, cells, max: Math.max(0, ...cells.flat()) };

  const who = new Map<string, { row: Row['bookedBy']; n: number; halls: Set<string> }>();
  for (const r of live) {
    const cur = who.get(r.bookedBy.id) ?? { row: r.bookedBy, n: 0, halls: new Set<string>() };
    cur.n++;
    cur.halls.add(r.hallId);
    who.set(r.bookedBy.id, cur);
  }
  const bookers = [...who.values()].sort((a, b) => b.n - a.n || a.row.name.localeCompare(b.row.name)).slice(0, 6);

  return {
    halls,
    live,
    held,
    coming: live.length - held,
    waiting: outcomes.waiting,
    open,
    booked,
    occupancy: pct(booked, open),
    hours: live.reduce((n, r) => n + r.minutes, 0) / 60,
    people: live.filter((r) => r.over).reduce((n, r) => n + r.attendees, 0),
    series,
    outcomes,
    perHall,
    perDept,
    heat,
    bookers,
    hallCounts,
  };
}

// ───────────── Pieces ─────────────
/** Weekday × slot, one hue from light to dark: the darker, the more bookings. */
function BusyTimes({ heat }: { heat: Heat }) {
  if (!heat.max) return <Nothing>No bookings in this period.</Nothing>;
  const level = (n: number) => (n ? Math.max(1, Math.ceil((n / heat.max) * 4)) : 0);
  const SHADE = ['var(--color-shell)', 'rgba(29,93,82,.18)', 'rgba(29,93,82,.4)', 'rgba(29,93,82,.68)', ACCENT];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-1" style={{ gridTemplateColumns: `76px repeat(${heat.days.length}, minmax(0, 1fr))` }}>
        <span />
        {heat.days.map((d) => (
          <span key={d} className="text-center text-11 font-medium text-ink-3">
            {WEEKDAYS[d]}
          </span>
        ))}
        {heat.slots.map((s, si) => (
          <div key={s.startsAt} className="contents">
            <span className="num flex items-center text-11 text-ink-3">{tShort(s.startsAt)}</span>
            {heat.days.map((d, di) => {
              const n = heat.cells[si]![di]!;
              const l = level(n);
              return (
                <span
                  key={d}
                  title={`${WEEKDAYS[d]} · ${span(s.startsAt, s.endsAt)} — ${plural(n, 'booking', 'bookings')}`}
                  className={cx('num flex h-8 items-center justify-center rounded-[4px] text-11 font-medium', l >= 3 ? 'text-white' : 'text-ink-2')}
                  style={{ background: SHADE[l] }}
                >
                  {n || ''}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 self-end text-11 text-ink-4" aria-hidden="true">
        Fewer
        {SHADE.map((c, i) => (
          <span key={i} className="h-3 w-5 rounded-[3px]" style={{ background: c }} />
        ))}
        More
      </div>
    </div>
  );
}

function Bookers({ items }: { items: Array<{ row: Row['bookedBy']; n: number; halls: Set<string> }> }) {
  if (!items.length) return <Nothing>Nobody booked in this period.</Nothing>;
  const max = items[0]!.n;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((x) => (
        <li key={x.row.id} className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-row text-12 font-semibold text-accent-ink" aria-hidden="true">
            {initials(x.row.name)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-baseline gap-2">
              <b className="truncate text-13 font-medium text-ink">{x.row.name}</b>
              <span className="num ml-auto shrink-0 text-12 font-semibold text-ink-2">{plural(x.n, 'booking', 'bookings')}</span>
            </span>
            <span className="h-1.5 rounded-full bg-shell">
              <span className="block h-full rounded-full" style={{ width: `${(x.n / max) * 100}%`, background: ACCENT }} />
            </span>
            <span className="truncate text-11 text-ink-4">{[x.row.designation, x.row.department, plural(x.halls.size, 'hall', 'halls')].filter(Boolean).join(' · ')}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A month of bookings (booked and waiting) — click a day for its events. */
function EventsCalendar({ today, keepHall, keepRow, filterKey }: { today: string; keepHall: (h: HallInfo) => boolean; keepRow: (r: Row) => boolean; filterKey: string }) {
  const [ym, setYm] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(today);
  const from = `${ym}-01`;
  const to = monthEnd(ym);
  const q = useQuery({ queryKey: ['hall', 'report', from, to], queryFn: () => api.get<Payload>('/hall/report', { from, to }), staleTime: 30_000 });
  const hallName = new Map((q.data?.halls ?? []).map((h) => [h.id, h.name]));
  const byDay = useMemo(() => {
    const m = new Map<string, Row[]>();
    const ids = new Set((q.data?.halls ?? []).filter(keepHall).map((h) => h.id));
    for (const r of q.data?.rows ?? [])
      if ((r.status === 'CONFIRMED' || r.status === 'PENDING') && ids.has(r.hallId) && keepRow(r)) m.set(r.date, [...(m.get(r.date) ?? []), r].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
    return m;
  }, [q.data, filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const lead = weekdayOf(from);
  const count = Number(to.slice(8, 10));
  const cells: Array<string | null> = [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const day = picked && picked.startsWith(ym) ? picked : null;
  const list = day ? (byDay.get(day) ?? []) : [];
  const go = (n: number) => (setYm(shiftMonth(ym, n)), setPicked(null));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Previous month" onClick={() => go(-1)} className="inline-flex h-7 w-7 items-center justify-center rounded-7 border border-hairline text-ink-3 hover:bg-shell hover:text-ink">
          <Icon name="chevLeft" size={14} />
        </button>
        <b className="min-w-[140px] text-center text-13 font-semibold text-ink">{monthName(ym)}</b>
        <button type="button" aria-label="Next month" onClick={() => go(1)} className="inline-flex h-7 w-7 items-center justify-center rounded-7 border border-hairline text-ink-3 hover:bg-shell hover:text-ink">
          <Icon name="chevRight" size={14} />
        </button>
        {ym !== today.slice(0, 7) && (
          <button type="button" onClick={() => (setYm(today.slice(0, 7)), setPicked(today))} className="text-12 font-medium text-link hover:underline">
            Today
          </button>
        )}
        <span className="ml-auto flex items-center gap-3 text-11 text-ink-3">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />
            Booked
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
            Waiting
          </span>
        </span>
      </div>
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : (
        <div className={cx('grid grid-cols-7 gap-1 transition-opacity', q.isFetching && !q.data && 'opacity-50')}>
          {WEEKDAYS.map((d) => (
            <span key={d} className="pb-1 text-center text-11 font-medium text-ink-4">
              {d}
            </span>
          ))}
          {cells.map((d, i) =>
            d ? (
              <button
                key={d}
                type="button"
                onClick={() => setPicked(d)}
                aria-pressed={day === d}
                aria-label={`${shortDay(d)}: ${plural(byDay.get(d)?.length ?? 0, 'event', 'events')}`}
                className={cx(
                  'flex min-h-[78px] min-w-0 flex-col gap-0.5 rounded-8 border p-1 text-left transition-colors',
                  day === d ? 'border-accent bg-accent-row' : 'border-line-soft hover:border-hairline hover:bg-subtle',
                  weekdayOf(d) === 6 && day !== d && 'bg-subtle',
                )}
              >
                <span className={cx('num flex h-5 w-5 items-center justify-center rounded-full text-11 font-semibold', d === today ? 'bg-ink text-white' : 'text-ink-2')}>{Number(d.slice(8, 10))}</span>
                {(byDay.get(d) ?? []).slice(0, 2).map((r) => (
                  <span key={r.id} className={cx('truncate rounded-[4px] px-1 text-[10.5px] leading-[16px]', r.status === 'PENDING' ? 'bg-warn-wash text-warn-text' : 'bg-accent-row text-accent-ink')}>
                    {tShort(r.startsAt)} {r.title}
                  </span>
                ))}
                {(byDay.get(d)?.length ?? 0) > 2 && <span className="px-1 text-[10.5px] text-ink-3">+{(byDay.get(d)?.length ?? 0) - 2} more</span>}
              </button>
            ) : (
              <span key={`x${i}`} />
            ),
          )}
        </div>
      )}
      {day && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <b className="text-13 font-semibold text-ink">
            {WEEKDAYS[weekdayOf(day)]} {shortDay(day)} · {plural(list.length, 'event', 'events')}
          </b>
          {list.length ? (
            <ul className="flex flex-col divide-y divide-line-soft">
              {list.map((r) => (
                <EventLine key={r.id} r={r} hall={hallName.get(r.hallId) ?? '—'} />
              ))}
            </ul>
          ) : (
            <span className="text-13 text-ink-4">Nothing booked this day.</span>
          )}
        </div>
      )}
    </div>
  );
}

function EventLine({ r, hall, when }: { r: Row; hall: string; when?: string }) {
  return (
    <li className="flex items-start gap-3 py-2">
      <span className="num w-[86px] shrink-0 pt-0.5 text-12 text-ink-3">{when ?? span(r.startsAt, r.endsAt)}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="truncate text-13 font-medium text-ink">{r.title}</b>
        <span className="truncate text-12 text-ink-3">
          {hall} · {r.bookedBy.name}
          {r.bookedBy.department ? ` (${r.bookedBy.department})` : ''} · {plural(r.attendees, 'person', 'people')}
        </span>
      </span>
      {r.status === 'PENDING' && <span className="shrink-0 rounded-full bg-warn-wash px-2 py-0.5 text-11 font-medium text-warn-text">Waiting</span>}
    </li>
  );
}

/** The next bookings and requests, soonest first. */
function Upcoming({ rows, halls, today }: { rows: Row[]; halls: HallInfo[]; today: string }) {
  if (!rows.length) return <Nothing>Nothing booked in the next 60 days.</Nothing>;
  const name = new Map(halls.map((h) => [h.id, h.name]));
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt)).slice(0, 8);
  const rel = (d: string) => (d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : `${WEEKDAYS[weekdayOf(d)]} ${shortDay(d)}`);
  return (
    <ul className="flex flex-col gap-1">
      {sorted.map((r) => (
        <li key={r.id} className="flex items-start gap-3 rounded-8 px-1 py-1.5">
          <span className="flex w-11 shrink-0 flex-col items-center rounded-8 border border-line bg-subtle py-1">
            <b className="num text-15 font-semibold leading-none text-ink">{Number(r.date.slice(8, 10))}</b>
            <span className="text-[10px] font-medium uppercase tracking-[.04em] text-ink-4">{MONTHS[Number(r.date.slice(5, 7)) - 1]}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate text-13 font-medium text-ink">{r.title}</b>
            <span className="truncate text-12 text-ink-3">
              {rel(r.date)} · {tShort(r.startsAt)} · {name.get(r.hallId) ?? '—'}
            </span>
            <span className="truncate text-11 text-ink-4">by {r.bookedBy.name}</span>
          </span>
          {r.status === 'PENDING' && <span className="shrink-0 rounded-full bg-warn-wash px-2 py-0.5 text-11 font-medium text-warn-text">Waiting</span>}
        </li>
      ))}
    </ul>
  );
}

/** Every hall: its in-charge and team, whether it's open, how often it was booked, and its next booking. */
function HallTeams({ halls, counts, next }: { halls: HallInfo[]; counts: Map<string, number>; next: Row[] }) {
  if (!halls.length) return <Nothing>No halls for these filters.</Nothing>;
  const upcoming = (id: string) => next.filter((r) => r.hallId === id && r.status === 'CONFIRMED' && !r.over).sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt))[0];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-13">
        <thead className="text-left text-12 text-ink-3">
          <tr className="border-b border-line">
            <th className="py-2 pr-3 font-medium">Hall</th>
            <th className="px-3 py-2 font-medium">In-charge</th>
            <th className="px-3 py-2 font-medium">Team</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Booked</th>
            <th className="py-2 pl-3 font-medium">Next booking</th>
          </tr>
        </thead>
        <tbody>
          {[...halls]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((h) => {
              const inCharge = h.team.filter((m) => m.role === 'INCHARGE');
              const team = h.team.filter((m) => m.role !== 'INCHARGE');
              const n = upcoming(h.id);
              return (
                <tr key={h.id} className="border-b border-line-soft last:border-0">
                  <td className="py-2.5 pr-3">
                    <span className="flex flex-col">
                      <b className="font-medium text-ink">{h.name}</b>
                      <span className="text-12 text-ink-4">
                        {h.kindLabel} · {h.capacity} seats{h.building ? ` · ${h.building}` : ''}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-ink-2">{inCharge.map((m) => m.name).join(', ') || <span className="text-ink-4">Not set</span>}</td>
                  <td className="px-3 py-2.5 text-ink-2">
                    {team.length ? (
                      <span className="line-clamp-2" title={teamText(team)}>
                        {teamText(team)}
                      </span>
                    ) : (
                      <span className="text-ink-4">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', h.active ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-3')} title={h.pauseNote ?? undefined}>
                      {h.active ? 'Open' : 'Paused'}
                    </span>
                  </td>
                  <td className="num px-3 py-2.5 text-right text-ink-2">{plural(counts.get(h.id) ?? 0, 'time', 'times')}</td>
                  <td className="py-2.5 pl-3 text-ink-2">{n ? `${shortDay(n.date)} · ${tShort(n.startsAt)} — ${n.title}` : <span className="text-ink-4">None in the next 60 days</span>}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}
