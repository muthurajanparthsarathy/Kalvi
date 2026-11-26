'use client';

/**
 * Hall booking → Analytics: the bookings as charts, at three levels picked at the top, over one row of filters
 * (Period · Hall type · Degree · Department of the person who booked) that every level shares:
 *   All halls  — how full the halls are, how the bookings went, hall types, bookings over time, departments, the
 *                busiest weekdays and times, halls compared, seats used, and every hall and the people who book most —
 *                click one to open it.
 *   One hall   — one hall (picked, or opened from a table): how full, how its bookings went, seats used, over time,
 *                departments, its busiest times, who books it, its team and every booking.
 *   One person — everything one person booked: how it went, the halls, weekdays, over time, hours by hall, each booking.
 * Built from GET /hall/report — the same data as Reports and the Dashboard.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { ErrorState, Input, MultiSelect, Status, type MultiOption } from '@/components/ui';
import { ChartCard, ChartEmpty, ChartLoading, Columns, HBars, RowTable, SERIES, type ChartBar, type ChartColumn, type SharePart } from '@/components/ui/charts';
import { Gauge, Heatmap, LineChart, NEUTRAL, Picker, Pie, StackedBars, type LinePoint } from '@/components/ui/viz';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { keepPicked, optionsFrom } from '@/components/reports/facets';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, span, tShort } from '@/lib/hall';
import { todayIn } from './BookHall';
import type { HallReportHall as HallInfo, HallReportPayload as Payload, HallReportRow as Row } from './Reports';

type Period = 'week' | 'month' | 'lastMonth' | 'year' | 'all' | 'custom';
type Filters = { period: Period; from: string; to: string; type: string[]; degree: string[]; dept: string[] };
const EMPTY: Filters = { period: 'month', from: '', to: '', type: [], degree: [], dept: [] };
const PERIODS: Array<[Period, string]> = [
  ['week', 'This week'],
  ['month', 'This month'],
  ['lastMonth', 'Last month'],
  ['year', 'This year'],
  ['all', 'All time'],
  ['custom', 'Pick dates…'],
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const nextMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
};
const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const longDay = (iso: string) => `${WEEKDAYS[weekdayOf(iso)]} ${shortDay(iso)} ${iso.slice(0, 4)}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const hours = (min: number) => Math.round((min / 60) * 10) / 10;
const initials = (v: string) =>
  v
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 2) || '—';
function rangeOf(f: Pick<Filters, 'period' | 'from' | 'to'>, today: string): { from?: string; to?: string } {
  const wd = weekdayOf(today);
  const month = today.slice(0, 7);
  switch (f.period) {
    case 'week':
      return { from: addDays(today, -wd), to: addDays(today, 6 - wd) };
    case 'month':
      return { from: `${month}-01`, to: monthEnd(month) };
    case 'lastMonth': {
      const prev = addDays(`${month}-01`, -1).slice(0, 7);
      return { from: `${prev}-01`, to: monthEnd(prev) };
    }
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case 'custom':
      return { from: f.from || undefined, to: f.to || undefined };
    default:
      return {};
  }
}

const isLive = (r: Row) => r.status === 'CONFIRMED';
const GONE = ['CANCELLED', 'REJECTED', 'EXPIRED', 'DECLINED'];
/** How the bookings went — fixed colours (checked as a set), always with labels and counts. */
const outcomeParts = (rows: Row[]): SharePart[] => [
  { key: 'held', label: 'Held', color: SERIES[0], value: rows.filter((r) => isLive(r) && r.over).length },
  { key: 'coming', label: 'Coming up', color: SERIES[2], value: rows.filter((r) => isLive(r) && !r.over).length },
  { key: 'waiting', label: 'Waiting for approval', color: SERIES[3], value: rows.filter((r) => r.status === 'PENDING').length },
  { key: 'gone', label: 'Cancelled or not approved', color: SERIES[4], value: rows.filter((r) => GONE.includes(r.status)).length },
];
const STATUS: Record<string, { label: string; tone: 'ok' | 'neutral' | 'warn' | 'danger' | 'progress' }> = {
  PENDING: { label: 'Waiting for approval', tone: 'warn' },
  REJECTED: { label: 'Not approved', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  ASKING: { label: 'Asked to move', tone: 'progress' },
  DECLINED: { label: 'Couldn’t move', tone: 'neutral' },
};
const statusOf = (r: Row) => (isLive(r) ? (r.over ? { label: 'Completed', tone: 'neutral' as const } : { label: 'Booked', tone: 'ok' as const }) : (STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const }));
/** Who approved it: each step's approver in turn — or that it needed none. */
const approverOf = (r: Row) => {
  if (!isLive(r)) return '—';
  if (r.instant) return 'No approval needed';
  const by = [...new Set((r.steps ?? []).filter((x) => x.state === 'APPROVED' && x.by).map((x) => x.by!))];
  return by.length ? by.join(' → ') : (r.decidedBy ?? '—');
};

/** The period's days that count for occupancy: all but Sundays (unless something was booked on one). */
function daysOf(range: { from?: string; to?: string }, rows: Row[], today: string) {
  const dates = rows.map((r) => r.date).sort();
  const from = range.from ?? dates[0] ?? today;
  const to = range.to ?? dates[dates.length - 1] ?? today;
  const sundays = new Set(rows.filter((r) => isLive(r) && weekdayOf(r.date) === 6).map((r) => r.date));
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 800; d = addDays(d, 1)) if (weekdayOf(d) !== 6 || sundays.has(d)) days.push(d);
  return { from, to, days };
}
const openSlots = (p: Payload, h: HallInfo, days: string[]) => days.filter((d) => !p.closures.some((c) => (!c.hallId || c.hallId === h.id) && c.from <= d && c.to >= d)).length * p.slots.length;
/** Bookings over time: each day (up to two months), else each month. */
function overTime(rows: Row[], from: string, to: string, today: string): ChartColumn[] {
  const live = rows.filter(isLive);
  const daysLong = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  const out: ChartColumn[] = [];
  if (daysLong <= 62) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const n = live.filter((r) => r.date === d).length;
      out.push({ key: d, label: daysLong <= 7 ? WEEKDAYS[weekdayOf(d)]! : String(Number(d.slice(8, 10))), value: n, tip: `${WEEKDAYS[weekdayOf(d)]} ${shortDay(d)} — ${plural(n, 'booking', 'bookings')}`, now: d === today });
    }
    return out;
  }
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7) && months.length < 120; m = nextMonth(m)) months.push(m);
  const shown = months.slice(-24);
  const years = new Set(shown.map((m) => m.slice(0, 4))).size > 1;
  for (const m of shown) {
    const n = live.filter((r) => r.date.startsWith(m)).length;
    out.push({ key: m, label: `${MONTHS[Number(m.slice(5, 7)) - 1]}${years ? ` ’${m.slice(2, 4)}` : ''}`, value: n, tip: `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)} — ${plural(n, 'booking', 'bookings')}`, now: m === today.slice(0, 7) });
  }
  return out;
}
/** Rows grouped by a key. */
function groupBy<T>(rows: T[], keyOf: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
  return m;
}

type Level = 'overall' | 'hall' | 'person';
const LEVELS: Array<[Level, string, IconName, string]> = [
  ['overall', 'All halls', 'building', 'Every hall and every booking'],
  ['hall', 'One hall', 'pin', 'A hall’s use, day by day'],
  ['person', 'One person', 'person', 'Everything they booked'],
];
/** Halls by how they're used: one colour each. */
const OUTCOME_SERIES = [
  { key: 'held', label: 'Held', color: SERIES[0] },
  { key: 'coming', label: 'Coming up', color: SERIES[2] },
  { key: 'waiting', label: 'Waiting for approval', color: SERIES[3] },
  { key: 'gone', label: 'Cancelled or not approved', color: SERIES[4] },
];
const outcomeValues = (rs: Row[]) => outcomeParts(rs).map((o) => o.value);

/** Bookings over time as a line. */
const lineOf = (rows: Row[], from: string, to: string, today: string): LinePoint[] => overTime(rows, from, to, today).map((c) => ({ key: c.key, label: c.label, sub: c.tip.split(' — ')[0], values: [c.value] }));
/** Weekday × time slot: bookings holding each slot on each weekday (Sunday only if something was booked on one). */
function WeekGrid({ p, rows }: { p: Payload; rows: Row[] }) {
  const live = rows.filter(isLive);
  const days = WEEKDAYS.map((d, i) => ({ key: String(i), label: d })).filter((d) => d.key !== '6' || live.some((r) => weekdayOf(r.date) === 6));
  return (
    <Heatmap
      rows={days}
      cols={p.slots.map((s) => ({ key: s.startsAt, label: tShort(s.startsAt), tip: span(s.startsAt, s.endsAt) }))}
      value={(d, slot) => {
        const s = p.slots.find((x) => x.startsAt === slot)!;
        return live.filter((r) => String(weekdayOf(r.date)) === d && r.startsAt <= s.startsAt && r.endsAt >= s.endsAt).length;
      }}
      empty="No bookings in this period."
    />
  );
}
/** Parts of the whole from groups: the biggest four, the rest as Other (grey). */
function partsOf<T>(rows: T[], keyOf: (r: T) => string, labelOf: (k: string) => string = (k) => k): SharePart[] {
  const g = [...groupBy(rows, keyOf).entries()].map(([k, rs]) => ({ key: k, label: labelOf(k), value: rs.length })).sort((a, b) => b.value - a.value);
  const kept = g.length > 5 ? [...g.slice(0, 4), { key: 'other', label: `Other (${g.length - 4})`, value: g.slice(4).reduce((n, x) => n + x.value, 0) }] : g;
  return kept.map((x, i) => ({ ...x, color: x.key === 'other' ? NEUTRAL : SERIES[i]! }));
}

export function HallAnalytics() {
  const { data: me } = useMe();
  const today = todayIn(me?.college?.timezone, me?.now);
  const [level, setLevel] = useState<Level>('overall');
  const [hallId, setHallId] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const toTop = () => requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const [f, setF] = useState<Filters>(EMPTY);
  const set =
    <K extends keyof Filters>(k: K) =>
    (v: Filters[K]) =>
      setF((cur) => ({ ...cur, [k]: v }));
  const range = rangeOf(f, today);
  const q = useQuery({ queryKey: ['hall', 'report', range.from ?? '', range.to ?? ''], queryFn: () => api.get<Payload>('/hall/report', range), enabled: f.period !== 'custom' || (!!f.from && !!f.to), staleTime: 30_000 });
  const p = q.data;

  // ── Filters: hall type, and the booker's degree and department ──
  const allHalls = p?.halls ?? [];
  const typeOptions: MultiOption[] = [...new Map(allHalls.map((h) => [h.kind, h.kindLabel])).entries()]
    .map(([value, label]) => ({ value, label, count: allHalls.filter((h) => h.kind === value).length }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of p?.rows ?? []) {
      m.set(`g:${r.bookedBy.degree ?? '—'}`, r.bookedBy.degreeName ?? '');
      m.set(`d:${r.bookedBy.department ?? '—'}`, r.bookedBy.departmentName ?? '');
    }
    return m;
  }, [p]);
  const none = (v: string) => (v === '—' ? 'None' : v);
  const countOf = (vs: string[]) => vs.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>());
  const rowsFor = (skip: 'degree' | 'dept') => (p?.rows ?? []).filter((r) => (skip === 'degree' || !f.degree.length || f.degree.includes(r.bookedBy.degree ?? '—')) && (skip === 'dept' || !f.dept.length || f.dept.includes(r.bookedBy.department ?? '—')));
  const degreeOptions = keepPicked(optionsFrom(countOf(rowsFor('degree').map((r) => r.bookedBy.degree ?? '—')), none, (v) => names.get(`g:${v}`) || undefined), f.degree, none);
  const deptOptions = keepPicked(optionsFrom(countOf(rowsFor('dept').map((r) => r.bookedBy.department ?? '—')), none, (v) => names.get(`d:${v}`) || undefined), f.dept, none);
  const filtering = f.period !== 'month' || f.type.length + f.degree.length + f.dept.length > 0;

  // ── What the filters leave ──
  const scope = useMemo(() => {
    if (!p) return null;
    const halls = p.halls.filter((h) => !f.type.length || f.type.includes(h.kind));
    const ids = new Set(halls.map((h) => h.id));
    const rows = p.rows.filter((r) => ids.has(r.hallId) && (!f.degree.length || f.degree.includes(r.bookedBy.degree ?? '—')) && (!f.dept.length || f.dept.includes(r.bookedBy.department ?? '—')));
    const narrowed = f.degree.length + f.dept.length > 0;
    const used = new Set(rows.map((r) => r.hallId));
    return { halls: narrowed ? halls.filter((h) => used.has(h.id)) : halls, rows, ...daysOf(range, rows, today) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, f, range.from, range.to, today]);

  const openHall = (id: string) => (setHallId(id), setLevel('hall'), toTop());
  const openPerson = (id: string) => (setPersonId(id), setLevel('person'), toTop());
  const people = useMemo(() => (scope ? peopleOf(scope.rows).sort((a, b) => b.live - a.live || a.who.name.localeCompare(b.who.name)) : []), [scope]);
  const hallList = useMemo(() => (scope && p ? scope.halls.map((h) => hallStats(p, h, scope.rows, scope.days)).sort((a, b) => b.live - a.live || a.h.name.localeCompare(b.h.name)) : []), [scope, p]);
  const hall = hallList.find((x) => x.h.id === hallId)?.h ?? hallList[0]?.h;
  const person = people.find((x) => x.who.id === personId) ?? people[0];
  const cell = 'w-full! min-w-0';

  return (
    <>
      <div ref={topRef} aria-hidden="true" />
      <PageBar crumbs={['Hall booking', 'Analytics']} />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Hall analytics</h1>
          <p className="text-13 text-ink-3">How the halls are used and who uses them — every hall, one hall or one person, as charts. Click any hall or person to open it.</p>
        </header>

        {/* What to analyse. */}
        <div role="tablist" aria-label="Analyse" className="grid grid-cols-3 gap-2 max-[900px]:grid-cols-1">
          {LEVELS.map(([v, label, icon, sub]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={level === v}
              onClick={() => setLevel(v)}
              className={cx('flex items-center gap-3 rounded-12 border px-3.5 py-3 text-left transition-colors', level === v ? 'border-ink bg-ink text-white' : 'border-card bg-white text-ink hover:border-hairline hover:bg-hover')}
            >
              <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-8', level === v ? 'bg-white/15' : 'bg-accent-row text-accent-ink')}>
                <Icon name={icon} size={16} />
              </span>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-14 font-semibold">{label}</b>
                <span className={cx('truncate text-12', level === v ? 'text-white/70' : 'text-ink-4')}>{sub}</span>
              </span>
            </button>
          ))}
        </div>

        {/* The filters, above everything they change. */}
        <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))_auto] items-center gap-2 max-[1000px]:grid-cols-2" role="group" aria-label="Filters">
          <span className="mr-1 inline-flex items-center gap-1.5 text-12 font-medium text-ink-3">
            <Icon name="filter" size={13} />
            Bookings in
          </span>
          <ToolbarSelect icon="calendar" label="Period" value={f.period} onChange={(v) => set('period')(v as Period)} active={f.period !== 'all'} className={cell}>
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </ToolbarSelect>
          <MultiSelect icon="tag" label="Hall type" allLabel="All hall types" options={typeOptions} value={f.type} onChange={set('type')} panelWidth={240} className={cell} />
          <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={f.degree} onChange={set('degree')} panelWidth={240} className={cell} empty="No bookings for these filters" />
          <MultiSelect icon="tree" label="Department" allLabel="All departments" options={deptOptions} value={f.dept} onChange={set('dept')} searchable panelWidth={260} className={cell} empty="No bookings for these filters" />
          <span className="flex items-center justify-end gap-2 whitespace-nowrap">
            {filtering && (
              <button type="button" onClick={() => setF(EMPTY)} className="inline-flex h-[30px] items-center gap-1 rounded-8 px-2 text-12 font-medium text-ink-3 hover:bg-shell hover:text-ink">
                <Icon name="x" size={12} />
                Clear
              </button>
            )}
            {scope && <span className="text-12 text-ink-4">{range.from && range.to ? `${shortDay(range.from)} – ${shortDay(range.to)} ${range.to.slice(0, 4)}` : 'Every booking so far'}</span>}
          </span>
          {f.period === 'custom' && (
            <span className="col-span-2 col-start-2 flex min-w-0 items-center gap-1.5">
              <Input type="date" aria-label="From" value={f.from} max={f.to || undefined} onChange={(e) => set('from')(e.target.value)} className="h-[30px]! min-w-0 text-12!" />
              <span className="text-12 text-ink-4">to</span>
              <Input type="date" aria-label="To" value={f.to} min={f.from || undefined} onChange={(e) => set('to')(e.target.value)} className="h-[30px]! min-w-0 text-12!" />
            </span>
          )}
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !scope || !p ? (
          <ChartCard title={f.period === 'custom' && (!f.from || !f.to) ? 'Pick the dates' : 'Loading'}>
            {f.period === 'custom' && (!f.from || !f.to) ? <ChartEmpty>Pick the first and last day above.</ChartEmpty> : <ChartLoading />}
          </ChartCard>
        ) : !scope.halls.length ? (
          <ChartCard title="No halls">
            <ChartEmpty>No halls for these filters — change or clear them.</ChartEmpty>
          </ChartCard>
        ) : level === 'overall' ? (
          <Overall p={p} stats={hallList} rows={scope.rows} people={people} from={scope.from} to={scope.to} today={today} onHall={openHall} onPerson={openPerson} />
        ) : level === 'hall' ? (
          hall ? <HallView p={p} h={hall} list={hallList} rows={scope.rows.filter((r) => r.hallId === hall.id)} days={scope.days} from={scope.from} to={scope.to} today={today} onHall={setHallId} onPerson={openPerson} /> : null
        ) : person ? (
          <PersonView p={p} x={person} people={people} from={scope.from} to={scope.to} today={today} onPerson={setPersonId} onHall={openHall} />
        ) : (
          <ChartCard title="Nobody booked">
            <ChartEmpty>No bookings for these filters — change or clear them.</ChartEmpty>
          </ChartCard>
        )}
      </div>
    </>
  );
}

// ───────────────────────────── All halls ─────────────────────────────

type Stats = ReturnType<typeof hallStats>;
function Overall({ p, stats, rows, people, from, to, today, onHall, onPerson }: { p: Payload; stats: Stats[]; rows: Row[]; people: Person[]; from: string; to: string; today: string; onHall: (id: string) => void; onPerson: (id: string) => void }) {
  const halls = stats.map((s) => s.h);
  const live = rows.filter(isLive);
  const held = live.filter((r) => r.over);
  const open = stats.reduce((n, s) => n + s.open, 0);
  const booked = stats.reduce((n, s) => n + s.slots, 0);
  const kind = new Map(halls.map((h) => [h.id, h.kindLabel]));
  const full: ChartBar[] = [...stats].sort((a, b) => b.full - a.full).slice(0, 8).map((x) => ({ key: x.h.id, label: x.h.name, sub: `${x.slots} of ${x.open} slots`, value: x.slots, note: `${x.full}% full`, tip: `${x.h.name}: ${x.full}% of its open slots booked` }));
  const seats: ChartBar[] = stats
    .filter((x) => x.live)
    .sort((a, b) => pct(b.avg, b.h.capacity) - pct(a.avg, a.h.capacity))
    .slice(0, 8)
    .map((x) => ({ key: x.h.id, label: x.h.name, sub: `${x.h.capacity} seats`, value: x.avg, note: `${pct(x.avg, x.h.capacity)}% of seats`, tip: `${x.h.name}: ${x.avg} people a booking on average, of ${x.h.capacity} seats` }));

  return (
    <>
      <StatTiles label="Halls at a glance" className="grid-cols-6! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="building" label="Halls" value={halls.length} meta={`${halls.filter((h) => h.active).length} open · ${halls.filter((h) => !h.active).length} paused`} />
        <StatTile index={1} tone="indigo" icon="calendar" label="Bookings" value={live.length} meta={`${held.length} held · ${live.length - held.length} coming up`} />
        <StatTile index={2} tone="cyan" icon="chart" label="Slots booked" value={booked} ratio={open ? booked / open : 0} ratioLabel={`${pct(booked, open)}% of the open slots`} />
        <StatTile index={3} tone="green" icon="history" label="Hours booked" value={Math.round(hours(live.reduce((n, r) => n + r.minutes, 0)))} meta={`${fmt.int(held.reduce((n, r) => n + r.attendees, 0))} people came`} />
        <StatTile index={4} tone="slate" icon="person" label="People who booked" value={people.length} meta={`${new Set(people.map((x) => x.who.department ?? '—')).size} departments`} />
        <StatTile index={5} tone="orange" icon="clock" label="Waiting" value={rows.filter((r) => r.status === 'PENDING').length} meta={`${rows.filter((r) => GONE.includes(r.status)).length} cancelled or not approved`} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="How full the halls are" sub="slots booked of the open ones">
          <div className="flex flex-1 flex-col items-center justify-center gap-4 py-1">
            <Gauge value={booked} of={open} label="Booked" size={160} />
            <div className="grid w-full grid-cols-3 gap-2 text-center">
              <Fact label="Held" value={fmt.int(held.length)} />
              <Fact label="Coming up" value={fmt.int(live.length - held.length)} />
              <Fact label="Hours" value={fmt.int(Math.round(hours(live.reduce((n, r) => n + r.minutes, 0))))} />
            </div>
          </div>
        </ChartCard>
        <ChartCard title="How the bookings went" sub="bookings and requests">
          <Pie parts={outcomeParts(rows)} unit="requests" empty="No bookings in this period." size={150} />
        </ChartCard>
        <ChartCard title="By hall type" sub="bookings">
          <Pie parts={partsOf(live, (r) => kind.get(r.hallId) ?? 'Other')} unit="bookings" empty="No bookings in this period." size={150} donut={false} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Bookings over time" sub={plural(live.length, 'booking', 'bookings')} className="col-span-2 max-[1100px]:col-span-1">
          <LineChart series={[{ key: 'b', label: 'Bookings', color: SERIES[0] }]} points={lineOf(rows, from, to, today)} empty="No bookings in this period." />
        </ChartCard>
        <ChartCard title="By department" sub="of the person who booked">
          <Pie parts={partsOf(live, (r) => r.bookedBy.department ?? '—', (k) => (k === '—' ? 'No department' : k))} unit="bookings" empty="No bookings in this period." size={150} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Busiest times" sub="bookings holding each slot, by weekday" className="col-span-2 max-[1100px]:col-span-1">
          <WeekGrid p={p} rows={rows} />
        </ChartCard>
        <ChartCard title="Fullest halls" sub="slots booked of the open ones">
          <HBars items={full} empty="No halls." />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Halls compared" sub="click one to open it" className="col-span-2 max-[1100px]:col-span-1">
          <StackedBars
            series={OUTCOME_SERIES}
            rows={stats
              .map((x) => ({ key: x.h.id, label: x.h.name, sub: x.h.kindLabel, values: outcomeValues(rows.filter((r) => r.hallId === x.h.id)), onClick: () => onHall(x.h.id) }))
              .sort((a, b) => b.values.reduce((m, v) => m + v, 0) - a.values.reduce((m, v) => m + v, 0))
              .slice(0, 12)}
            total="requests"
            empty="No bookings in this period."
          />
        </ChartCard>
        <ChartCard title="Seats used" sub="people a booking, on average">
          <HBars items={seats} empty="No bookings in this period." />
        </ChartCard>
      </div>

      <ChartCard title="Every hall" sub="click one to open it">
        <HallTable stats={stats} onHall={onHall} />
      </ChartCard>
      <ChartCard title="Who books most" sub="click a person to open them">
        <PeopleTable people={people.slice(0, 15)} onPerson={onPerson} />
      </ChartCard>
    </>
  );
}

function HallTable({ stats, onHall }: { stats: Stats[]; onHall: (id: string) => void }) {
  return (
    <RowTable
      heads={['Hall', 'Booked', 'Waiting', 'Cancelled', 'How full', 'Hours', 'People a booking', 'Last booked']}
      nums={[1, 2, 3, 5, 6]}
      rows={stats.map((x) => ({
        key: x.h.id,
        onClick: () => onHall(x.h.id),
        cells: [
          <span key="h" className="flex flex-col">
            <b className="font-medium text-ink">{x.h.name}</b>
            <span className="text-12 text-ink-4">
              {x.h.kindLabel} · {x.h.capacity} seats{x.h.active ? '' : ' · paused'}
            </span>
          </span>,
          <b key="b" className={cx('font-semibold', x.live ? 'text-accent-ink' : 'text-ink-4')}>{fmt.int(x.live)}</b>,
          fmt.int(x.waiting),
          fmt.int(x.gone),
          <span key="f" className="flex min-w-[130px] items-center gap-2">
            <span className="h-2 flex-1 rounded-full bg-shell">
              <span className="block h-full rounded-full" style={{ width: `${Math.min(100, x.full)}%`, background: SERIES[0] }} />
            </span>
            <span className="num w-9 text-right text-12 text-ink-3">{x.full}%</span>
          </span>,
          String(x.hours),
          x.live ? String(x.avg) : '—',
          x.last ? shortDay(x.last) : '—',
        ],
      }))}
    />
  );
}

// ───────────────────────────── One hall ─────────────────────────────

function HallView({ p, h, list, rows, days, from, to, today, onHall, onPerson }: { p: Payload; h: HallInfo; list: Stats[]; rows: Row[]; days: string[]; from: string; to: string; today: string; onHall: (id: string) => void; onPerson: (id: string) => void }) {
  const s = hallStats(p, h, rows, days);
  const live = rows.filter(isLive);
  const held = live.filter((r) => r.over);
  const index = list.findIndex((x) => x.h.id === h.id);
  const bookers = peopleOf(rows).sort((a, b) => b.live - a.live);
  const top: ChartBar[] = bookers.slice(0, 8).map((x) => ({ key: x.who.id, label: x.who.name, sub: x.who.department ?? undefined, value: x.live, note: `${x.hours} h`, tip: `${x.who.name}: ${plural(x.live, 'booking', 'bookings')}` }));
  return (
    <>
      <Picker
        label="Hall"
        value={h.id}
        options={list.map((x) => ({ value: x.h.id, label: x.h.name, hint: `${x.h.kindLabel} · ${x.h.capacity} seats · ${plural(x.live, 'booking', 'bookings')}`, groups: [x.h.kindLabel] }))}
        groups={[...new Set(list.map((x) => x.h.kindLabel))].sort()}
        onChange={onHall}
        prev={index > 0 ? () => onHall(list[index - 1]!.h.id) : undefined}
        next={index < list.length - 1 ? () => onHall(list[index + 1]!.h.id) : undefined}
        position={`#${index + 1} of ${list.length} by bookings`}
      />
      <section className="flex flex-wrap items-center gap-4 rounded-12 border border-card bg-white p-4" aria-label="Hall">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-10 bg-accent-row text-15 font-semibold text-accent-ink" aria-hidden="true">
          {initials(h.name)}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[17px] font-semibold text-ink">{h.name}</b>
          <span className="text-13 text-ink-3">
            {h.kindLabel} · {h.capacity} seats{h.building ? ` · ${h.building}` : ''}
            {h.floor ? ` · Floor ${h.floor}` : ''}
          </span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-13">
          <Fact label="In-charge" value={h.team.filter((m) => m.role === 'INCHARGE').map((m) => m.name).join(', ') || 'Not set'} />
          <Fact label="Department" value={h.departmentName ?? h.department ?? 'Whole college'} />
          <Fact label="Added" value={`${fmt.date(h.createdAt)}${h.createdBy ? ` by ${h.createdBy}` : ''}`} />
          <Status tone={h.active ? 'ok' : 'neutral'} title={h.pauseNote ?? undefined}>
            {h.active ? 'Open for booking' : 'Paused'}
          </Status>
        </span>
      </section>

      <StatTiles label="The hall at a glance" className="grid-cols-5! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="calendar" label="Bookings" value={s.live} meta={`${held.length} held · ${s.live - held.length} coming up`} />
        <StatTile index={1} tone="cyan" icon="chart" label="Slots booked" value={s.slots} ratio={s.open ? s.slots / s.open : 0} ratioLabel={`${s.full}% of the open slots`} />
        <StatTile index={2} tone="green" icon="history" label="Hours booked" value={Math.round(s.hours)} meta={`${fmt.int(held.reduce((n, r) => n + r.attendees, 0))} people came`} />
        <StatTile index={3} tone="slate" icon="person" label="People who booked" value={bookers.length} />
        <StatTile index={4} tone="orange" icon="clock" label="Waiting" value={s.waiting} meta={`${s.gone} cancelled or not approved`} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="How full" sub="slots booked of the open ones">
          <div className="flex flex-1 items-center justify-center py-2">
            <Gauge value={s.slots} of={s.open} label="Booked" size={160} />
          </div>
        </ChartCard>
        <ChartCard title="How the bookings went">
          <Pie parts={outcomeParts(rows)} unit="requests" empty="No bookings in this period." size={150} />
        </ChartCard>
        <ChartCard title="Seats used" sub="people a booking, on average">
          <div className="flex flex-1 items-center justify-center py-2">
            <Gauge value={s.avg} of={h.capacity} label={`${s.avg} of ${h.capacity} seats`} color={SERIES[2]} size={160} />
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Bookings over time" sub={plural(live.length, 'booking', 'bookings')} className="col-span-2 max-[1100px]:col-span-1">
          <LineChart series={[{ key: 'b', label: 'Bookings', color: SERIES[0] }]} points={lineOf(rows, from, to, today)} empty="No bookings in this period." />
        </ChartCard>
        <ChartCard title="By department" sub="of the person who booked">
          <Pie parts={partsOf(live, (r) => r.bookedBy.department ?? '—', (k) => (k === '—' ? 'No department' : k))} unit="bookings" empty="No bookings in this period." size={140} donut={false} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Busiest times" sub="bookings holding each slot, by weekday" className="col-span-2 max-[1100px]:col-span-1">
          <WeekGrid p={p} rows={rows} />
        </ChartCard>
        <div className="flex min-w-0 flex-col gap-4">
          <ChartCard title="Who books it most">
            <HBars items={top} empty="Nobody booked it in this period." />
          </ChartCard>
          <ChartCard title="Its team" sub="who looks after it">
            {h.team.length ? (
              <ul className="flex flex-col gap-2.5">
                {[...new Map(h.team.map((m) => [m.id, m])).values()].map((m) => (
                  <li key={m.id} className="flex items-center gap-3">
                    <Avatar name={m.name} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-13 font-medium text-ink">{m.name}</b>
                      <span className="truncate text-11 text-ink-4">{[m.designation, m.department].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="max-w-[50%] text-right text-12 text-ink-3">{h.team.filter((x) => x.id === m.id).map((x) => x.job).join(', ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <ChartEmpty>No in-charge or team yet.</ChartEmpty>
            )}
          </ChartCard>
        </div>
      </div>

      <ChartCard title="Its bookings" sub={plural(rows.length, 'booking', 'bookings')}>
        <BookingTable rows={rows} p={p} withHall={false} onPerson={onPerson} />
      </ChartCard>
    </>
  );
}

// ───────────────────────────── One person ─────────────────────────────

/** Everyone who booked, with their numbers. */
function peopleOf(rows: Row[]) {
  return [...groupBy(rows, (r) => r.bookedBy.id).values()].map((rs) => {
    const l = rs.filter(isLive);
    return {
      who: rs[0]!.bookedBy,
      rs,
      live: l.length,
      held: l.filter((r) => r.over).length,
      waiting: rs.filter((r) => r.status === 'PENDING').length,
      gone: rs.filter((r) => GONE.includes(r.status)).length,
      hours: hours(l.reduce((n, r) => n + r.minutes, 0)),
      halls: new Set(l.map((r) => r.hallId)).size,
      last: l.map((r) => r.date).sort().slice(-1)[0],
    };
  });
}
type Person = ReturnType<typeof peopleOf>[number];

function PersonView({ p, x, people, from, to, today, onPerson, onHall }: { p: Payload; x: Person; people: Person[]; from: string; to: string; today: string; onPerson: (id: string) => void; onHall: (id: string) => void }) {
  const rows = x.rs;
  const live = rows.filter(isLive);
  const hallName = new Map(p.halls.map((h) => [h.id, h.name]));
  const index = people.findIndex((y) => y.who.id === x.who.id);
  const weekdays: ChartColumn[] = WEEKDAYS.map((d, i) => {
    const n = live.filter((r) => weekdayOf(r.date) === i).length;
    return { key: d, label: d, value: n, tip: `${d}: ${plural(n, 'booking', 'bookings')}` };
  });
  const byHall: ChartBar[] = [...groupBy(live, (r) => r.hallId).entries()]
    .map(([id, rs]) => ({ key: id, label: hallName.get(id) ?? 'Hall removed', value: rs.length, note: `${hours(rs.reduce((n, r) => n + r.minutes, 0))} h`, tip: `${hallName.get(id)}: ${plural(rs.length, 'booking', 'bookings')}` }))
    .sort((a, b) => b.value - a.value);
  const avgLive = people.length ? people.reduce((n, y) => n + y.live, 0) / people.length : 0;
  return (
    <>
      <Picker
        label="Person"
        value={x.who.id}
        options={people.map((y) => ({ value: y.who.id, label: y.who.name, hint: `${[y.who.designation, y.who.department].filter(Boolean).join(' · ') || '—'} · ${plural(y.live, 'booking', 'bookings')}`, groups: [y.who.departmentName ?? y.who.department ?? 'No department'] }))}
        groups={[...new Set(people.map((y) => y.who.departmentName ?? y.who.department ?? 'No department'))].sort()}
        onChange={onPerson}
        prev={index > 0 ? () => onPerson(people[index - 1]!.who.id) : undefined}
        next={index < people.length - 1 ? () => onPerson(people[index + 1]!.who.id) : undefined}
        position={`#${index + 1} of ${people.length} by bookings`}
      />
      <section className="flex flex-wrap items-center gap-4 rounded-12 border border-card bg-white p-4" aria-label="Person">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-row text-15 font-semibold text-accent-ink" aria-hidden="true">
          {initials(x.who.name)}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[17px] font-semibold text-ink">{x.who.name}</b>
          <span className="text-13 text-ink-3">{[x.who.designation, x.who.departmentName ?? x.who.department, x.who.degree].filter(Boolean).join(' · ') || '—'}</span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-13">
          <Fact label="Halls used" value={String(x.halls)} />
          <Fact label="Last booking" value={x.last ? longDay(x.last) : '—'} />
          <Fact label="Against others" value={avgLive ? `${Math.round((x.live / avgLive) * 10) / 10}× the average` : '—'} />
        </span>
      </section>
      <StatTiles label="Their bookings at a glance" className="grid-cols-5! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="calendar" label="Bookings" value={x.live} meta={`${x.held} held · ${x.live - x.held} coming up`} />
        <StatTile index={1} tone="indigo" icon="building" label="Halls used" value={x.halls} />
        <StatTile index={2} tone="green" icon="history" label="Hours booked" value={Math.round(x.hours)} meta={`${fmt.int(rows.filter((r) => isLive(r) && r.over).reduce((n, r) => n + r.attendees, 0))} people came`} />
        <StatTile index={3} tone="orange" icon="clock" label="Waiting" value={x.waiting} />
        <StatTile index={4} tone="slate" icon="x" label="Cancelled or not approved" value={x.gone} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="How their bookings went">
          <Pie parts={outcomeParts(rows)} unit="requests" empty="No bookings in this period." size={140} />
        </ChartCard>
        <ChartCard title="Halls they booked" sub="click one to open it">
          <Pie parts={partsOf(live, (r) => r.hallId, (id) => hallName.get(id) ?? 'Hall removed')} unit="bookings" empty="No bookings in this period." size={140} donut={false} />
          {byHall.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {byHall.map((b) => (
                <li key={b.key}>
                  <button type="button" onClick={() => onHall(b.key)} className="inline-flex h-[26px] items-center gap-1 rounded-7 border border-hairline px-2 text-12 font-medium text-ink-2 hover:bg-hover">
                    <Icon name="building" size={12} />
                    {b.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
        <ChartCard title="By weekday" sub="bookings">
          <Columns items={weekdays} empty="No bookings in this period." height={170} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Their bookings over time" className="col-span-2 max-[1100px]:col-span-1">
          <LineChart series={[{ key: 'b', label: 'Bookings', color: SERIES[0] }]} points={lineOf(rows, from, to, today)} empty="No bookings in this period." />
        </ChartCard>
        <ChartCard title="Hours by hall">
          <HBars items={byHall.map((b) => ({ ...b, value: hours(live.filter((r) => r.hallId === b.key).reduce((n, r) => n + r.minutes, 0)), note: plural(live.filter((r) => r.hallId === b.key).length, 'booking', 'bookings') }))} empty="No bookings in this period." />
        </ChartCard>
      </div>

      <ChartCard title="Their bookings" sub={plural(rows.length, 'booking', 'bookings')}>
        <BookingTable rows={rows} p={p} withHall />
      </ChartCard>
    </>
  );
}

/** A hall's numbers among these bookings. */
function hallStats(p: Payload, h: HallInfo, rows: Row[], days: string[]) {
  const mine = rows.filter((r) => r.hallId === h.id);
  const l = mine.filter(isLive);
  const slots = l.reduce((n, r) => n + r.slotCount, 0);
  const o = openSlots(p, h, days);
  const people = l.reduce((n, r) => n + r.attendees, 0);
  return {
    h,
    live: l.length,
    waiting: mine.filter((r) => r.status === 'PENDING').length,
    gone: mine.filter((r) => GONE.includes(r.status)).length,
    slots,
    open: o,
    full: pct(slots, o),
    hours: hours(l.reduce((n, r) => n + r.minutes, 0)),
    avg: l.length ? Math.round(people / l.length) : 0,
    last: l.map((r) => r.date).sort().slice(-1)[0],
  };
}

/** People who booked, one a row — click one to see them alone (`active` = the one open). */
function PeopleTable({ people, active, onPerson }: { people: ReturnType<typeof peopleOf>; active?: string; onPerson: (id: string) => void }) {
  return (
        <RowTable
          heads={['Person', 'Department', 'Booked', 'Held', 'Coming up', 'Waiting', 'Cancelled', 'Hours', 'Halls', 'Last booking']}
          nums={[2, 3, 4, 5, 6, 7, 8]}
          rows={[...people]
            .sort((a, b) => b.live - a.live || a.who.name.localeCompare(b.who.name))
            .map((x) => ({
              key: x.who.id,
              active: active === x.who.id,
              onClick: () => onPerson(x.who.id),
              cells: [
                <span key="n" className="flex items-center gap-2.5">
                  <Avatar name={x.who.name} />
                  <span className="flex flex-col">
                    <b className="font-medium text-ink">{x.who.name}</b>
                    <span className="text-12 text-ink-4">{x.who.designation ?? '—'}</span>
                  </span>
                </span>,
                x.who.departmentName ?? x.who.department ?? '—',
                <b key="b" className={cx('font-semibold', x.live ? 'text-accent-ink' : 'text-ink-4')}>{fmt.int(x.live)}</b>,
                fmt.int(x.held),
                fmt.int(x.live - x.held),
                fmt.int(x.waiting),
                fmt.int(x.gone),
                String(x.hours),
                fmt.int(x.halls),
                x.last ? shortDay(x.last) : '—',
              ],
            }))}
        />
  );
}

// ───────────────────────────── Pieces ─────────────────────────────

/** Bookings, newest first: when, (where), the event, who booked it, people, status, who approved. */
function BookingTable({ rows, p, withHall, onPerson }: { rows: Row[]; p: Payload; withHall: boolean; onPerson?: (id: string) => void }) {
  const hallName = new Map(p.halls.map((h) => [h.id, h.name]));
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.startsAt.localeCompare(a.startsAt)).slice(0, 100);
  return (
    <RowTable
      heads={['Date', 'Time', ...(withHall ? ['Hall'] : []), 'Event', 'Booked by', 'People', 'Status', 'Approved by']}
      nums={[withHall ? 6 : 5]}
      minWidth={withHall ? 980 : 900}
      rows={sorted.map((r) => {
        const st = statusOf(r);
        return {
          key: r.id,
          onClick: onPerson ? () => onPerson(r.bookedBy.id) : undefined,
          cells: [
            <span key="d" className="whitespace-nowrap">{longDay(r.date)}</span>,
            <span key="t" className="whitespace-nowrap">{span(r.startsAt, r.endsAt)}</span>,
            ...(withHall ? [hallName.get(r.hallId) ?? '—'] : []),
            <b key="e" className="font-medium text-ink">{r.title}</b>,
            <span key="b" className="flex flex-col">
              <span>{r.bookedBy.name}</span>
              <span className="text-12 text-ink-4">{r.bookedBy.department ?? ''}</span>
            </span>,
            fmt.int(r.attendees),
            <Status key="s" tone={st.tone}>{st.label}</Status>,
            approverOf(r),
          ],
        };
      })}
    />
  );
}

const Avatar = ({ name }: { name: string }) => (
  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-row text-12 font-semibold text-accent-ink" aria-hidden="true">
    {initials(name)}
  </span>
);
const Fact = ({ label, value }: { label: string; value: string }) => (
  <span className="flex flex-col">
    <span className="text-11 text-ink-4">{label}</span>
    <b className="font-medium text-ink">{value}</b>
  </span>
);
