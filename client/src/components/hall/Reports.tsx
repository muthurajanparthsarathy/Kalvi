'use client';

/**
 * Hall booking → Reports. "Report on" lists the reports under headings — Halls (every hall: type, seats, in-charge and
 * team, added on / by; hall-wise bookings: how many times each hall was booked and every date, who booked and who
 * approved; occupancy; the hall team & in-charge: who looks after each hall and their tasks), Bookings (all bookings,
 * a daily summary, busy times, needs & equipment), People (person-wise bookings: each person, the halls they booked
 * and every booking; bookings per person; departments) and Approvals (approvals, cancelled & turned down). The
 * filters — period (this week / month / year or picked dates), hall, hall type, degree, department, status, person —
 * each list only what goes with the others, counted; Group by last. Generate builds it from GET /hall/report; Preview
 * prints it and exports PDF / Excel with the chosen columns and layout, as every other Reports tab.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, Input, MultiSelect, Segmented, Select, Skeleton, Tabs, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { facetCounts, keepPicked, narrow, optionsFrom } from '@/components/reports/facets';
import type { Cell, ReportData, ReportSpec } from '@/components/reports/model';
import styles from '@/components/reports/report.module.css';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, dayLabel, span, tShort, useHallVocab, type BookingStatus, type HallMe } from '@/lib/hall';
import { todayIn } from './BookHall';

// ───────────── What the server sends ─────────────
type Row = {
  id: string;
  code: string;
  hallId: string;
  date: string;
  startsAt: string;
  endsAt: string;
  slotCount: number;
  minutes: number;
  title: string;
  purpose: string | null;
  contact: string | null;
  attendees: number;
  needs: string[];
  status: BookingStatus;
  over: boolean;
  started: boolean;
  instant: boolean;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelNote: string | null;
  askOutcome: string | null;
  ask: boolean;
  bookedBy: { id: string; name: string; designation: string | null; department: string | null; departmentName: string | null; degree: string | null; degreeName: string | null };
  steps: Array<{ label: string; state: string; by: string | null }> | null;
  duties: Array<{ role: string; label: string; people: string[]; who: Array<{ id: string; name: string }>; readyAt: string | null; readyBy: string | null; onTime: boolean | null; done: boolean }>;
};
/** A hall's in-charge or team member, with their job. */
type Member = { id: string; name: string; designation: string | null; department: string | null; role: string; job: string };
type HallInfo = {
  id: string;
  name: string;
  kind: string;
  kindLabel: string;
  capacity: number;
  building: string | null;
  floor: string | null;
  department: string | null;
  departmentName: string | null;
  active: boolean;
  pauseNote: string | null;
  approval: string;
  createdAt: string;
  createdBy: string | null;
  team: Member[];
};
type Payload = {
  from: string | null;
  to: string | null;
  today: string;
  now: string;
  slots: Array<{ startsAt: string; endsAt: string; minutes: number }>;
  halls: HallInfo[];
  closures: Array<{ hallId: string | null; from: string; to: string; reason: string }>;
  needs: Array<{ code: string; label: string; group: 'ready' | 'equipment' }>;
  rows: Row[];
};

/** A team as "Name (job, job)" — each person once, with all their jobs. */
export const teamText = (team: Array<{ id: string; name: string; job: string }>) =>
  [...team.reduce((m, x) => m.set(x.id, { name: x.name, jobs: [...(m.get(x.id)?.jobs ?? []), x.job] }), new Map<string, { name: string; jobs: string[] }>()).values()]
    .map((x) => `${x.name} (${x.jobs.join(', ')})`)
    .join(', ');
/** The same data feeds the Dashboard. */
export type { Row as HallReportRow, HallInfo as HallReportHall, Payload as HallReportPayload };

// ───────────── Reports, filters, grouping ─────────────
type Kind = 'hallList' | 'hallWise' | 'halls' | 'team' | 'bookings' | 'days' | 'peak' | 'needs' | 'personWise' | 'bookers' | 'departments' | 'approvals' | 'cancellations';
/** `booker` = the Person filter: who booked — or, on Hall team & in-charge, the team member. */
type FilterKey = 'hall' | 'type' | 'degree' | 'dept' | 'status' | 'booker';
type Period = 'all' | 'today' | 'week' | 'month' | 'year' | 'lastMonth' | 'next7' | 'last30' | 'custom';
type Filters = { kind: Kind; period: Period; from: string; to: string; hall: string[]; type: string[]; degree: string[]; dept: string[]; status: string[]; booker: string[] };

/** Every report, in the order "Report on" lists them, under its headings. */
const ALL: FilterKey[] = ['hall', 'type', 'degree', 'dept', 'status', 'booker'];
const NO_STATUS: FilterKey[] = ['hall', 'type', 'degree', 'dept', 'booker'];
const REPORTS: Array<{ value: Kind; section: string; label: string; what: string; filters: FilterKey[]; groupBy: Array<[string, string]> }> = [
  {
    value: 'hallList',
    section: 'Halls',
    label: 'Halls',
    what: 'every hall — its type, seats and place, its in-charge and team, when it was added and by whom, and how many times it was booked in the period',
    filters: ['hall', 'type'],
    groupBy: [
      ['none', 'No grouping'],
      ['type', 'Group by hall type'],
      ['owner', 'Group by hall’s department'],
    ],
  },
  {
    value: 'hallWise',
    section: 'Halls',
    label: 'Hall-wise bookings',
    what: 'each hall — how many times it was booked in the period, and every date: the event, who booked it and who approved it',
    filters: ALL,
    groupBy: [['hall', 'Group by hall']],
  },
  {
    value: 'halls',
    section: 'Halls',
    label: 'Hall occupancy',
    what: 'each hall’s open and booked slots, occupancy, hours, people and busiest day',
    filters: NO_STATUS,
    groupBy: [
      ['type', 'Group by hall type'],
      ['owner', 'Group by hall’s department'],
      ['none', 'No grouping'],
    ],
  },
  {
    value: 'team',
    section: 'Halls',
    label: 'Hall team & in-charge',
    what: 'who looks after each hall — the in-charge and the team, their jobs, and the tasks they had for its bookings (ready on time, late or not marked)',
    filters: ['hall', 'type', 'booker'],
    groupBy: [
      ['hall', 'Group by hall'],
      ['person', 'Group by person'],
      ['none', 'No grouping'],
    ],
  },
  {
    value: 'bookings',
    section: 'Bookings',
    label: 'All bookings',
    what: 'every booking — when, where, who booked it, who approved it and how it went',
    filters: ALL,
    groupBy: [
      ['date', 'Group by date'],
      ['hall', 'Group by hall'],
      ['dept', 'Group by department'],
      ['status', 'Group by status'],
      ['none', 'No grouping'],
    ],
  },
  {
    value: 'days',
    section: 'Bookings',
    label: 'Daily summary',
    what: 'every day across the halls — bookings, occupancy, halls booked out and the busiest hall',
    filters: NO_STATUS,
    groupBy: [
      ['week', 'Group by week'],
      ['month', 'Group by month'],
      ['none', 'No grouping'],
    ],
  },
  { value: 'peak', section: 'Bookings', label: 'Busy times', what: 'each slot of the day by weekday — when the halls are busiest', filters: NO_STATUS, groupBy: [['none', 'No grouping']] },
  {
    value: 'needs',
    section: 'Bookings',
    label: 'Needs & equipment',
    what: 'how often each need was asked for, and where',
    filters: NO_STATUS,
    groupBy: [
      ['group', 'Group by kind'],
      ['none', 'No grouping'],
    ],
  },
  {
    value: 'personWise',
    section: 'People',
    label: 'Person-wise bookings',
    what: 'each person who booked — how many times, which halls, and every booking: the date, hall, event and who approved it',
    filters: ALL,
    groupBy: [['person', 'Group by person']],
  },
  {
    value: 'bookers',
    section: 'People',
    label: 'Bookings per person',
    what: 'one line per person who booked — bookings, coming up, completed, hours and cancellations',
    filters: NO_STATUS,
    groupBy: [
      ['dept', 'Group by department'],
      ['none', 'No grouping'],
    ],
  },
  { value: 'departments', section: 'People', label: 'Departments', what: 'how much each department uses the halls', filters: ['hall', 'type', 'degree', 'dept'], groupBy: [['none', 'No grouping']] },
  {
    value: 'approvals',
    section: 'Approvals',
    label: 'Approvals',
    what: 'requests that needed approval — the steps, the outcome, who decided and how long it took',
    filters: NO_STATUS,
    groupBy: [
      ['outcome', 'Group by outcome'],
      ['hall', 'Group by hall'],
      ['none', 'No grouping'],
    ],
  },
  {
    value: 'cancellations',
    section: 'Approvals',
    label: 'Cancelled & turned down',
    what: 'bookings cancelled, turned down or expired — by whom and why',
    filters: NO_STATUS,
    groupBy: [
      ['outcome', 'Group by outcome'],
      ['hall', 'Group by hall'],
      ['dept', 'Group by department'],
      ['none', 'No grouping'],
    ],
  },
];
/** The categories "Report on" splits the reports into: first a category, then one of its reports. */
const SECTIONS: Array<{ name: string; icon: 'building' | 'calendar' | 'person' | 'check'; sub: string }> = [
  { name: 'Halls', icon: 'building', sub: 'Each hall, its bookings, occupancy and team' },
  { name: 'Bookings', icon: 'calendar', sub: 'Every booking, by day, busy times and needs' },
  { name: 'People', icon: 'person', sub: 'Who booked, how often, and departments' },
  { name: 'Approvals', icon: 'check', sub: 'Approvals, cancellations and turn-downs' },
];
const reportOf = (k: Kind) => REPORTS.find((r) => r.value === k)!;

const PERIODS: Array<[Period, string]> = [
  ['all', 'All dates'],
  ['today', 'Today'],
  ['week', 'This week'],
  ['next7', 'Next 7 days'],
  ['month', 'This month'],
  ['year', 'This year'],
  ['lastMonth', 'Last month'],
  ['last30', 'Last 30 days'],
  ['custom', 'Pick dates…'],
];
/** The period's first and last day (none = all of time). */
function rangeOf(f: Pick<Filters, 'period' | 'from' | 'to'>, today: string): { from?: string; to?: string } {
  const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const month = today.slice(0, 7);
  const end = (ym: string) => {
    const [y, m] = ym.split('-').map(Number) as [number, number];
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  };
  switch (f.period) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: addDays(today, -wd), to: addDays(today, 6 - wd) };
    case 'next7':
      return { from: today, to: addDays(today, 6) };
    case 'month':
      return { from: `${month}-01`, to: end(month) };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case 'lastMonth': {
      const prev = addDays(`${month}-01`, -1).slice(0, 7);
      return { from: `${prev}-01`, to: end(prev) };
    }
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'custom':
      return { from: f.from || undefined, to: f.to || undefined };
    default:
      return {};
  }
}

/** One status per booking for reports: a booked one that's over is Completed. */
type St = 'BOOKED' | 'COMPLETED' | 'PENDING' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'ASKING' | 'DECLINED';
const ST: Record<St, { label: string; cls: string }> = {
  BOOKED: { label: 'Booked', cls: 'bg-accent-row text-accent-ink' },
  COMPLETED: { label: 'Completed', cls: 'bg-[#EEF0F3] text-[#4A5160]' },
  PENDING: { label: 'Waiting for approval', cls: 'bg-warn-wash text-warn-text' },
  REJECTED: { label: 'Not approved', cls: 'bg-danger-wash text-danger' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-shell text-ink-3' },
  EXPIRED: { label: 'Expired', cls: 'bg-shell text-ink-3' },
  ASKING: { label: 'Asked to move', cls: 'bg-ask-wash text-ask' },
  DECLINED: { label: 'Couldn’t move', cls: 'bg-shell text-ink-3' },
};
const stOf = (r: Row): St => (r.status === 'CONFIRMED' ? (r.over ? 'COMPLETED' : 'BOOKED') : (r.status as St));
/** Takes slots: booked (coming or done). */
const isLive = (r: Row) => r.status === 'CONFIRMED';
/** Reports built only from live bookings — their filters list only what live bookings carry (no booker with nothing to show). */
const LIVE_ONLY: ReadonlySet<Kind> = new Set<Kind>(['bookers', 'needs', 'peak']);
/** Didn't happen: cancelled, turned down, expired or couldn't move. */
const GONE = ['CANCELLED', 'REJECTED', 'EXPIRED', 'DECLINED'];
/** How a hall is booked. */
const APPROVAL: Record<string, string> = { INSTANT: 'Instant', APPROVAL: 'Needs approval', RULES: 'Instant within the rules' };
/** Who approved a booking: each step's approver in turn — or that it needed none, or is still waiting. */
const approverOf = (r: Row) => {
  if (r.status === 'PENDING') return `Waiting${r.steps?.find((x) => x.state === 'WAITING') ? ` — ${r.steps.find((x) => x.state === 'WAITING')!.label}` : ''}`;
  if (r.status !== 'CONFIRMED') return null;
  if (r.instant) return 'No approval needed';
  const by = [...new Set((r.steps ?? []).filter((x) => x.state === 'APPROVED' && x.by).map((x) => x.by!))];
  return by.length ? by.join(' → ') : r.decidedBy;
};

const empty = (kind: Kind, period: Period = 'all'): Filters => ({ kind, period, from: '', to: '', hall: [], type: [], degree: [], dept: [], status: [], booker: [] });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const hours = (min: number) => Math.round((min / 60) * 10) / 10;
const dateLong = (iso: string) => `${dayLabel(iso)} ${iso.slice(0, 4)}`;
const at = (iso: string | null) => (iso ? fmt.dayTime(iso) : null);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
const summaryOf = (values: string[], labelOf: (v: string) => string) => {
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
};
/** 1,234 — or 12.5 (hours). */
const numText = (v: number) => (Number.isInteger(v) ? fmt.int(v) : v.toLocaleString('en-IN', { maximumFractionDigits: 1 }));
/** Shown as a small bar on the page (the value is a percentage). */
const BARS = new Set(['occupancy', 'seatUse', 'share', 'onTime']);

// ───────────── Columns of each report ─────────────
type F = ReportSpec['fields'][number];
/** Where a column sits in the print preview's field list. */
const SECTION: Record<string, string> = {
  date: 'Booking',
  time: 'Booking',
  title: 'Booking',
  status: 'Booking',
  code: 'Booking',
  bookedOn: 'Booking',
  slots: 'Booking',
  needs: 'Booking',
  approvedBy: 'Booking',
  steps: 'Booking',
  decidedBy: 'Booking',
  asked: 'Booking',
  decided: 'Booking',
  took: 'Booking',
  note: 'Booking',
  by: 'Booking',
  when: 'Booking',
  reason: 'Booking',
  events: 'Booking',
  free: 'Booking',
  hall: 'Hall',
  type: 'Hall',
  place: 'Hall',
  owner: 'Hall',
  approval: 'Hall',
  incharge: 'Hall',
  team: 'Hall',
  job: 'Hall',
  lastBooked: 'Hall',
  createdOn: 'Hall',
  createdBy: 'Hall',
  seats: 'Hall',
  state: 'Hall',
  thing: 'Hall',
  need: 'Hall',
  topHall: 'Hall',
  topHalls: 'Hall',
  busiest: 'Hall',
  bookedBy: 'People',
  dept: 'People',
  deptName: 'People',
  name: 'People',
  designation: 'People',
  bookers: 'People',
  last: 'People',
};
const line = (key: string, label: string, opts: Partial<F> = {}): F => ({ key, label, section: opts.section ?? SECTION[key] ?? 'Figures', level: 'line', on: true, ...opts });
function specOf(kind: Kind, by: string): ReportSpec {
  const r = reportOf(kind);
  const g = r.groupBy.find(([v]) => v === by)?.[1].replace('Group by ', '') ?? '';
  const groupTitle = g ? g.charAt(0).toUpperCase() + g.slice(1) : '';
  const grouped = by !== 'none';
  const sno = line('sno', 'S.No', { num: true });
  const group: F = { key: 'group', label: groupTitle, section: 'Group', level: 'group', on: true };
  const f: Record<Kind, F[]> = {
    hallList: [
      line('hall', 'Hall'),
      line('type', 'Type', { on: by !== 'type' }),
      line('seats', 'Seats', { num: true }),
      line('place', 'Building / floor'),
      line('owner', 'Department', { on: false }),
      line('approval', 'Booking', { on: false }),
      line('incharge', 'In-charge'),
      line('team', 'Team', { on: false }),
      line('bookings', 'Times booked', { num: true }),
      line('lastBooked', 'Last booked', { on: false }),
      line('state', 'Status'),
      line('createdOn', 'Added on'),
      line('createdBy', 'Added by'),
    ],
    hallWise: [
      line('date', 'Date'),
      line('time', 'Time'),
      line('title', 'Event'),
      line('purpose', 'About the event', { on: false }),
      line('bookedBy', 'Booked by'),
      line('dept', 'Department'),
      line('people', 'People', { num: true }),
      line('needs', 'Needs', { on: false }),
      line('contact', 'Contact', { on: false }),
      line('status', 'Status'),
      line('approvedBy', 'Approved by'),
      line('bookedOn', 'Booked on', { on: false }),
      line('code', 'Booking', { on: false }),
    ],
    bookings: [
      line('date', 'Date', { on: by !== 'date' }),
      line('time', 'Time'),
      line('hall', 'Hall', { on: by !== 'hall' }),
      line('title', 'Event'),
      line('bookedBy', 'Booked by'),
      line('dept', 'Department', { on: by !== 'dept' }),
      line('people', 'People', { num: true }),
      line('slots', 'Slots', { num: true, on: false }),
      line('needs', 'Needs', { on: false }),
      line('status', 'Status', { on: by !== 'status' }),
      line('approvedBy', 'Approved by'),
      line('bookedOn', 'Booked on', { on: false }),
      line('code', 'Booking', { on: false }),
    ],
    halls: [
      line('hall', 'Hall'),
      line('seats', 'Seats', { num: true }),
      line('open', 'Open slots', { num: true, on: false }),
      line('booked', 'Booked slots', { num: true }),
      line('occupancy', 'Occupancy'),
      line('bookings', 'Bookings', { num: true }),
      line('hours', 'Hours', { num: true }),
      line('people', 'People', { num: true, on: false }),
      line('avgPeople', 'Avg people', { num: true }),
      line('seatUse', 'Seats used'),
      line('busiest', 'Busiest day', { on: false }),
      line('waiting', 'Waiting', { num: true, on: false }),
      line('cancelled', 'Cancelled', { num: true, on: false }),
      line('state', 'Status', { on: false }),
    ],
    days: [
      line('date', 'Date'),
      line('bookings', 'Bookings', { num: true }),
      line('booked', 'Booked slots', { num: true }),
      line('open', 'Open slots', { num: true, on: false }),
      line('occupancy', 'Occupancy'),
      line('hallsUsed', 'Halls used', { num: true }),
      line('full', 'Booked out', { num: true }),
      line('busiest', 'Busiest hall'),
      line('people', 'People', { num: true }),
      line('waiting', 'Waiting', { num: true, on: false }),
    ],
    departments: [
      line('dept', 'Department'),
      line('deptName', 'Name', { on: false }),
      line('bookings', 'Bookings', { num: true }),
      line('slots', 'Slots', { num: true }),
      line('hours', 'Hours', { num: true }),
      line('people', 'People', { num: true }),
      line('bookers', 'Booked by', { num: true }),
      line('halls', 'Halls used', { num: true }),
      line('topHall', 'Most used hall'),
      line('waiting', 'Waiting', { num: true, on: false }),
      line('cancelled', 'Cancelled', { num: true }),
    ],
    personWise: [
      line('date', 'Date'),
      line('time', 'Time'),
      line('hall', 'Hall'),
      line('title', 'Event'),
      line('people', 'People', { num: true, on: false }),
      line('status', 'Status'),
      line('approvedBy', 'Approved by'),
      line('needs', 'Needs', { on: false }),
      line('bookedOn', 'Booked on', { on: false }),
      line('code', 'Booking', { on: false }),
    ],
    bookers: [
      line('name', 'Name'),
      line('designation', 'Designation', { on: false }),
      line('dept', 'Department', { on: by !== 'dept' }),
      line('bookings', 'Bookings', { num: true }),
      line('upcoming', 'Coming up', { num: true }),
      line('completed', 'Completed', { num: true }),
      line('hours', 'Hours', { num: true }),
      line('people', 'People', { num: true, on: false }),
      line('cancelled', 'Cancelled', { num: true }),
      line('last', 'Last booking', { on: false }),
    ],
    approvals: [
      line('date', 'Date'),
      line('time', 'Time', { on: false }),
      line('hall', 'Hall', { on: by !== 'hall' }),
      line('title', 'Event'),
      line('bookedBy', 'Booked by'),
      line('steps', 'Steps'),
      line('status', 'Outcome', { on: by !== 'outcome' }),
      line('decidedBy', 'Decided by'),
      line('asked', 'Asked', { on: false }),
      line('decided', 'Decided', { on: false }),
      line('took', 'Took'),
      line('note', 'Note', { on: false }),
    ],
    cancellations: [
      line('date', 'Date'),
      line('time', 'Time', { on: false }),
      line('hall', 'Hall', { on: by !== 'hall' }),
      line('title', 'Event'),
      line('bookedBy', 'Booked by'),
      line('dept', 'Department', { on: by !== 'dept' }),
      line('status', 'Outcome', { on: by !== 'outcome' }),
      line('by', 'By'),
      line('when', 'When', { on: false }),
      line('reason', 'Reason'),
    ],
    team: [
      line('hall', 'Hall', { on: by !== 'hall' }),
      line('name', 'Person', { on: by !== 'person' }),
      line('job', 'Jobs'),
      line('designation', 'Designation', { on: false }),
      line('dept', 'Department', { on: false }),
      line('tasks', 'Tasks', { num: true }),
      line('onTimeN', 'Ready on time', { num: true }),
      line('late', 'Late', { num: true }),
      line('notMarked', 'Not marked', { num: true }),
      line('marked', 'Marked ready by them', { num: true, on: false }),
      line('onTime', 'On time %'),
    ],
    needs: [line('need', 'Need'), line('bookings', 'Bookings', { num: true }), line('share', 'Of all bookings'), line('hours', 'Hours', { num: true, on: false }), line('topHalls', 'Most in')],
    peak: [line('time', 'Slot'), ...WEEKDAYS.map((d) => line(d.toLowerCase(), d, { num: true })), line('total', 'Total', { num: true }), line('busiest', 'Busiest on')],
  };
  const title = `${r.label} report`.replace('Bookings report', 'Hall bookings report');
  return {
    id: `hall.${kind}${grouped ? `.${by}` : '.list'}`,
    filename: `hall-${kind.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}-report`,
    groupNoun: [g || 'group', `${g || 'group'}s`],
    lineNoun: ['row', 'rows'],
    empty: 'Nothing matches these filters.',
    nameKey: grouped ? 'group' : undefined,
    statusKey: 'status',
    fields: [sno, ...(grouped ? [group] : []), ...f[kind]],
    layout: { title, signatory: 'Principal' },
  };
}

// ───────────── Building a report ─────────────
type Line = Record<string, Cell>;
type Group = { key: string; label: string; sub: string; badge: string; lines: Line[]; stats?: string };
type Built = { groups: Group[]; summary: Array<[string, Cell]>; totals: Line; nouns: [string, string] };

function build(kind: Kind, by: string, p: Payload, rows: Row[], halls: HallInfo[], range: { from?: string; to?: string }, people: string[] = []): Built {
  const hallOf = new Map(p.halls.map((h) => [h.id, h]));
  const slots = p.slots;
  // The period's days: its range, or (all dates) from the first booking to the last.
  const dates = rows.map((r) => r.date).sort();
  const from = range.from ?? dates[0] ?? p.today;
  const to = range.to ?? dates[dates.length - 1] ?? p.today;
  const sundays = new Set(rows.filter((r) => isLive(r) && weekdayOf(r.date) === 6).map((r) => r.date));
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 800; d = addDays(d, 1)) if (weekdayOf(d) !== 6 || sundays.has(d)) days.push(d);
  const closedOn = (hallId: string, d: string) => p.closures.find((c) => (!c.hallId || c.hallId === hallId) && c.from <= d && c.to >= d);
  const openSlots = (h: HallInfo, onDays = days) => onDays.filter((d) => !closedOn(h.id, d)).length * slots.length;
  const live = rows.filter(isLive);
  const groupsBy = <T,>(items: T[], keyOf: (x: T) => { key: string; label: string; sub?: string; badge?: string; order?: string | number }, lineOf: (x: T) => Line): Group[] => {
    const map = new Map<string, Group & { order: string | number }>();
    for (const x of items) {
      const k = keyOf(x);
      const cur = map.get(k.key) ?? { key: k.key, label: k.label, sub: k.sub ?? '', badge: k.badge ?? initials(k.label), lines: [], order: k.order ?? k.label };
      cur.lines.push(lineOf(x));
      map.set(k.key, cur);
    }
    return [...map.values()]
      .sort((a, b) => (typeof a.order === 'number' && typeof b.order === 'number' ? a.order - b.order : String(a.order).localeCompare(String(b.order), undefined, { numeric: true })))
      .map(({ order: _o, ...g }) => g);
  };
  const one = (label = '') => ({ key: 'all', label, order: 0 });
  const hallKey = (h: HallInfo | undefined) => ({
    key: h?.id ?? '—',
    label: h?.name ?? 'Hall removed',
    sub: h ? `${h.kindLabel} · ${h.capacity} seats` : '',
    badge: initials(h?.name ?? '—'),
    order: h?.name ?? '~',
  });
  const deptKey = (code: string | null, name?: string | null) => ({ key: code ?? '—', label: code ?? 'No department', sub: name ?? '', badge: code ? code.slice(0, 4) : '—', order: code ?? '~~' });
  const dateKey = (d: string) => ({ key: d, label: dateLong(d), sub: '', badge: d.slice(8, 10), order: d });
  const stKey = (r: Row) => {
    const s = stOf(r);
    return { key: s, label: ST[s].label, sub: '', badge: ST[s].label.slice(0, 2), order: Object.keys(ST).indexOf(s) };
  };
  const bookingLine = (r: Row): Line => {
    const h = hallOf.get(r.hallId);
    const s = stOf(r);
    return {
      date: dateLong(r.date),
      time: span(r.startsAt, r.endsAt),
      hall: h?.name ?? '—',
      title: r.title,
      bookedBy: r.bookedBy.name,
      dept: r.bookedBy.department,
      people: r.attendees,
      slots: r.slotCount,
      needs: r.needs.map((n) => p.needs.find((x) => x.code === n)?.label ?? n).join(', ') || null,
      status: ST[s].label,
      _status: s,
      approvedBy: approverOf(r),
      bookedOn: at(r.createdAt),
      code: r.code,
      purpose: r.purpose,
      contact: r.contact,
    };
  };

  switch (kind) {
    case 'hallList': {
      // Every hall (of the filters), with how many times it was booked in the period.
      const items = halls.map((h) => {
        const mine = live.filter((r) => r.hallId === h.id);
        return { h, n: mine.length, last: mine.map((r) => r.date).sort().slice(-1)[0] };
      });
      const keyOf = (x: (typeof items)[number]) =>
        by === 'type'
          ? { key: x.h.kind, label: x.h.kindLabel, order: x.h.kindLabel }
          : by === 'owner'
            ? { key: x.h.department ?? '—', label: x.h.departmentName ?? x.h.department ?? 'The whole college', badge: x.h.department?.slice(0, 4) ?? 'ALL', order: x.h.department ?? '~' }
            : one();
      const seats = items.reduce((n, x) => n + x.h.capacity, 0);
      const times = items.reduce((n, x) => n + x.n, 0);
      return {
        groups: groupsBy(
          [...items].sort((a, b) => a.h.name.localeCompare(b.h.name)),
          keyOf,
          (x) => ({
            hall: x.h.name,
            type: x.h.kindLabel,
            seats: x.h.capacity,
            place: [x.h.building, x.h.floor && `Floor ${x.h.floor}`].filter(Boolean).join(' · ') || null,
            owner: x.h.departmentName ?? x.h.department ?? 'Whole college',
            approval: APPROVAL[x.h.approval] ?? x.h.approval,
            incharge: x.h.team.filter((m) => m.role === 'INCHARGE').map((m) => m.name).join(', ') || 'Not set',
            team: teamText(x.h.team.filter((m) => m.role !== 'INCHARGE')) || null,
            bookings: x.n,
            lastBooked: x.last ? dateLong(x.last) : null,
            state: x.h.active ? 'Open' : `Paused${x.h.pauseNote ? ` — ${x.h.pauseNote}` : ''}`,
            createdOn: fmt.date(x.h.createdAt),
            createdBy: x.h.createdBy,
          }),
        ),
        summary: [
          ['Halls', items.length],
          ['Open', items.filter((x) => x.h.active).length],
          ['Paused', items.filter((x) => !x.h.active).length],
          ['Seats in all', seats],
          ['Times booked', times],
          ['Not booked', items.filter((x) => !x.n).length],
        ],
        totals: { seats, bookings: times },
        nouns: ['hall', 'halls'],
      };
    }
    case 'personWise': {
      // Each person who booked: how often and which halls, then every booking in date order — most bookings first.
      const map = new Map<string, Row[]>();
      for (const r of rows) map.set(r.bookedBy.id, [...(map.get(r.bookedBy.id) ?? []), r]);
      const items = [...map.values()].map((rs) => {
        const booked = rs.filter(isLive);
        const perHall = new Map<string, number>();
        for (const r of booked) perHall.set(r.hallId, (perHall.get(r.hallId) ?? 0) + 1);
        return {
          who: rs[0]!.bookedBy,
          sorted: [...rs].sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt)),
          booked,
          held: booked.filter((r) => r.over).length,
          perHall,
          top: [...perHall.entries()].sort((a, b) => b[1] - a[1])[0],
          waiting: rs.filter((r) => r.status === 'PENDING').length,
          gone: rs.filter((r) => GONE.includes(r.status)).length,
        };
      });
      return {
        groups: items
          .sort((a, b) => b.booked.length - a.booked.length || a.who.name.localeCompare(b.who.name))
          .map((x) => ({
            key: x.who.id,
            label: x.who.name,
            sub: [x.who.designation, x.who.department, x.who.degree].filter(Boolean).join(' · '),
            badge: initials(x.who.name),
            stats: [
              `Booked ${plural(x.booked.length, 'time', 'times')}`,
              `${x.held} held`,
              `${x.booked.length - x.held} coming up`,
              plural(x.perHall.size, 'hall', 'halls'),
              x.top && x.perHall.size > 1 ? `most in ${hallOf.get(x.top[0])?.name ?? '—'} (${x.top[1]})` : '',
              x.waiting ? `${x.waiting} waiting` : '',
              x.gone ? `${x.gone} cancelled or turned down` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            lines: x.sorted.map(bookingLine),
          })),
        summary: [
          ['People', items.length],
          ['Times booked', live.length],
          ['Held', live.filter((r) => r.over).length],
          ['Coming up', live.filter((r) => !r.over).length],
          ['Waiting', rows.filter((r) => r.status === 'PENDING').length],
          ['Halls used', new Set(live.map((r) => r.hallId)).size],
        ],
        totals: { people: rows.reduce((n, r) => n + r.attendees, 0) },
        nouns: ['booking', 'bookings'],
      };
    }
    case 'hallWise': {
      // Each hall: every booking in date order, with how often it was booked and by whom; most booked first.
      const items = halls.map((h) => {
        const mine = rows.filter((r) => r.hallId === h.id).sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt));
        const booked = mine.filter(isLive);
        const byWho = new Map<string, { name: string; n: number }>();
        for (const r of booked) byWho.set(r.bookedBy.id, { name: r.bookedBy.name, n: (byWho.get(r.bookedBy.id)?.n ?? 0) + 1 });
        const top = [...byWho.values()].sort((a, b) => b.n - a.n)[0];
        return {
          h,
          mine,
          booked,
          held: booked.filter((r) => r.over).length,
          gone: mine.filter((r) => GONE.includes(r.status)).length,
          waiting: mine.filter((r) => r.status === 'PENDING').length,
          bookers: byWho.size,
          top,
        };
      });
      const sum = (k: 'held' | 'gone' | 'waiting') => items.reduce((n, x) => n + x[k], 0);
      const times = items.reduce((n, x) => n + x.booked.length, 0);
      return {
        groups: items
          .sort((a, b) => b.booked.length - a.booked.length || a.h.name.localeCompare(b.h.name))
          .map((x) => ({
            key: x.h.id,
            label: x.h.name,
            sub: `${x.h.kindLabel} · ${x.h.capacity} seats${x.h.building ? ` · ${x.h.building}` : ''}`,
            badge: initials(x.h.name),
            stats: x.mine.length
              ? [
                  `Booked ${x.booked.length} time${x.booked.length === 1 ? '' : 's'}`,
                  `${x.held} held`,
                  `${x.booked.length - x.held} coming up`,
                  x.waiting ? `${x.waiting} waiting` : '',
                  x.gone ? `${x.gone} cancelled or turned down` : '',
                  `${x.bookers} booker${x.bookers === 1 ? '' : 's'}`,
                  x.top && x.bookers > 1 ? `most by ${x.top.name} (${x.top.n})` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Not booked in this period',
            lines: x.mine.length ? x.mine.map(bookingLine) : [{ title: 'Not booked in this period' }],
          })),
        summary: [
          ['Halls', items.length],
          ['Times booked', times],
          ['Held', sum('held')],
          ['Coming up', times - sum('held')],
          ['Cancelled or turned down', sum('gone')],
          ['Not booked', items.filter((x) => !x.booked.length).length],
        ],
        totals: { people: items.reduce((n, x) => n + x.booked.reduce((k, r) => k + r.attendees, 0), 0) },
        // Rows, not bookings: a hall not booked in the period still has its one line.
        nouns: ['row', 'rows'],
      };
    }
    case 'bookings': {
      const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt));
      const keyOf = (r: Row) =>
        by === 'hall'
          ? hallKey(hallOf.get(r.hallId))
          : by === 'date'
            ? dateKey(r.date)
            : by === 'dept'
              ? deptKey(r.bookedBy.department, r.bookedBy.departmentName)
              : by === 'status'
                ? stKey(r)
                : one();
      const count = (s: St) => rows.filter((r) => stOf(r) === s).length;
      return {
        groups: groupsBy(sorted, keyOf, bookingLine),
        summary: [
          ['Bookings', rows.length],
          ['Booked', count('BOOKED')],
          ['Completed', count('COMPLETED')],
          ['Waiting', count('PENDING')],
          ['Cancelled', count('CANCELLED') + count('REJECTED') + count('EXPIRED')],
          ['Hours booked', hours(live.reduce((n, r) => n + r.minutes, 0))],
        ],
        totals: { people: rows.reduce((n, r) => n + r.attendees, 0), slots: rows.reduce((n, r) => n + r.slotCount, 0) },
        nouns: ['booking', 'bookings'],
      };
    }
    case 'halls': {
      const items = halls.map((h) => {
        const mine = live.filter((r) => r.hallId === h.id);
        const booked = mine.reduce((n, r) => n + r.slotCount, 0);
        const open = openSlots(h);
        const byDay = new Map<string, number>();
        for (const r of mine) byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.slotCount);
        const top = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
        const people = mine.reduce((n, r) => n + r.attendees, 0);
        const avg = mine.length ? Math.round(people / mine.length) : 0;
        return {
          h,
          booked,
          open,
          bookings: mine.length,
          minutes: mine.reduce((n, r) => n + r.minutes, 0),
          people,
          avg,
          top,
          waiting: rows.filter((r) => r.hallId === h.id && r.status === 'PENDING').length,
          cancelled: rows.filter((r) => r.hallId === h.id && ['CANCELLED', 'REJECTED', 'EXPIRED'].includes(r.status)).length,
        };
      });
      const keyOf = (x: (typeof items)[number]) =>
        by === 'type'
          ? { key: x.h.kind, label: x.h.kindLabel, order: x.h.kindLabel }
          : by === 'owner'
            ? { key: x.h.department ?? '—', label: x.h.department ?? 'The whole college', order: x.h.department ?? '~' }
            : one();
      const totalOpen = items.reduce((n, x) => n + x.open, 0);
      const totalBooked = items.reduce((n, x) => n + x.booked, 0);
      return {
        groups: groupsBy(
          [...items].sort((a, b) => pct(b.booked, b.open) - pct(a.booked, a.open) || a.h.name.localeCompare(b.h.name)),
          keyOf,
          (x) => ({
            hall: x.h.name,
            seats: x.h.capacity,
            open: x.open,
            booked: x.booked,
            occupancy: `${pct(x.booked, x.open)}%`,
            _occupancy: pct(x.booked, x.open),
            bookings: x.bookings,
            hours: hours(x.minutes),
            people: x.people,
            avgPeople: x.avg,
            seatUse: `${pct(x.avg, x.h.capacity)}%`,
            _seatUse: pct(x.avg, x.h.capacity),
            busiest: x.top ? `${dayLabel(x.top[0])} (${x.top[1]} slots)` : null,
            waiting: x.waiting,
            cancelled: x.cancelled,
            state: x.h.active ? 'Open' : 'Paused',
          }),
        ),
        summary: [
          ['Halls', items.length],
          ['Open slots', totalOpen],
          ['Booked slots', totalBooked],
          ['Occupancy', `${pct(totalBooked, totalOpen)}%`],
          ['Bookings', items.reduce((n, x) => n + x.bookings, 0)],
          ['Hours booked', hours(items.reduce((n, x) => n + x.minutes, 0))],
        ],
        totals: {
          open: totalOpen,
          booked: totalBooked,
          occupancy: `${pct(totalBooked, totalOpen)}%`,
          bookings: items.reduce((n, x) => n + x.bookings, 0),
          hours: hours(items.reduce((n, x) => n + x.minutes, 0)),
          people: items.reduce((n, x) => n + x.people, 0),
        },
        nouns: ['hall', 'halls'],
      };
    }
    case 'days': {
      const ids = new Set(halls.map((h) => h.id));
      const items = days.map((d) => {
        const mine = live.filter((r) => r.date === d && ids.has(r.hallId));
        const open = halls.reduce((n, h) => n + (closedOn(h.id, d) ? 0 : slots.length), 0);
        const perHall = new Map<string, number>();
        for (const r of mine) perHall.set(r.hallId, (perHall.get(r.hallId) ?? 0) + r.slotCount);
        const top = [...perHall.entries()].sort((a, b) => b[1] - a[1])[0];
        return {
          d,
          mine,
          open,
          booked: [...perHall.values()].reduce((n, v) => n + v, 0),
          perHall,
          top,
          waiting: rows.filter((r) => r.date === d && r.status === 'PENDING' && ids.has(r.hallId)).length,
        };
      });
      const monday = (d: string) => addDays(d, -weekdayOf(d));
      const keyOf = (x: (typeof items)[number]) =>
        by === 'week'
          ? { key: monday(x.d), label: `Week of ${dayLabel(monday(x.d))}`, badge: `W${weekOfYear(x.d)}`, order: monday(x.d) }
          : by === 'month'
            ? {
                key: x.d.slice(0, 7),
                label: new Date(`${x.d}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
                badge: x.d.slice(5, 7),
                order: x.d.slice(0, 7),
              }
            : one();
      const booked = items.reduce((n, x) => n + x.booked, 0);
      const open = items.reduce((n, x) => n + x.open, 0);
      return {
        groups: groupsBy(items, keyOf, (x) => ({
          date: dateLong(x.d),
          bookings: x.mine.length,
          booked: x.booked,
          open: x.open,
          occupancy: `${pct(x.booked, x.open)}%`,
          _occupancy: pct(x.booked, x.open),
          hallsUsed: x.perHall.size,
          full: [...x.perHall.values()].filter((v) => v >= slots.length).length,
          busiest: x.top ? `${hallOf.get(x.top[0])?.name ?? '—'} (${x.top[1]})` : null,
          people: x.mine.reduce((n, r) => n + r.attendees, 0),
          waiting: x.waiting,
        })),
        summary: [
          ['Days', items.length],
          ['Bookings', items.reduce((n, x) => n + x.mine.length, 0)],
          ['Booked slots', booked],
          ['Occupancy', `${pct(booked, open)}%`],
          ['Busiest day', items.length ? dayLabel([...items].sort((a, b) => b.booked - a.booked)[0]!.d) : '—'],
        ],
        totals: {
          bookings: items.reduce((n, x) => n + x.mine.length, 0),
          booked,
          open,
          occupancy: `${pct(booked, open)}%`,
          people: items.reduce((n, x) => n + x.mine.reduce((k, r) => k + r.attendees, 0), 0),
        },
        nouns: ['day', 'days'],
      };
    }
    case 'departments': {
      const map = new Map<string, Row[]>();
      for (const r of rows) map.set(r.bookedBy.department ?? '—', [...(map.get(r.bookedBy.department ?? '—') ?? []), r]);
      const items = [...map.entries()].map(([code, rs]) => {
        const l = rs.filter(isLive);
        const perHall = new Map<string, number>();
        for (const r of l) perHall.set(r.hallId, (perHall.get(r.hallId) ?? 0) + 1);
        const top = [...perHall.entries()].sort((a, b) => b[1] - a[1])[0];
        return { code, name: rs[0]!.bookedBy.departmentName, rs, l, perHall, top };
      });
      return {
        groups: groupsBy(
          items.sort((a, b) => b.l.length - a.l.length),
          () => one(),
          (x) => ({
            dept: x.code === '—' ? 'No department' : x.code,
            deptName: x.name,
            bookings: x.l.length,
            slots: x.l.reduce((n, r) => n + r.slotCount, 0),
            hours: hours(x.l.reduce((n, r) => n + r.minutes, 0)),
            people: x.l.reduce((n, r) => n + r.attendees, 0),
            bookers: new Set(x.rs.map((r) => r.bookedBy.id)).size,
            halls: x.perHall.size,
            topHall: x.top ? `${hallOf.get(x.top[0])?.name ?? '—'} (${x.top[1]})` : null,
            waiting: x.rs.filter((r) => r.status === 'PENDING').length,
            cancelled: x.rs.filter((r) => ['CANCELLED', 'REJECTED', 'EXPIRED'].includes(r.status)).length,
          }),
        ),
        summary: [
          ['Departments', items.length],
          ['Bookings', live.length],
          ['Hours booked', hours(live.reduce((n, r) => n + r.minutes, 0))],
        ],
        totals: { bookings: live.length, slots: live.reduce((n, r) => n + r.slotCount, 0), hours: hours(live.reduce((n, r) => n + r.minutes, 0)), people: live.reduce((n, r) => n + r.attendees, 0) },
        nouns: ['department', 'departments'],
      };
    }
    case 'bookers': {
      const map = new Map<string, Row[]>();
      for (const r of rows) map.set(r.bookedBy.id, [...(map.get(r.bookedBy.id) ?? []), r]);
      // Only the people who booked (booked or waiting) — nobody with nothing to show.
      const items = [...map.values()].map((rs) => ({ who: rs[0]!.bookedBy, rs, l: rs.filter(isLive) })).filter((x) => x.l.length > 0);
      return {
        groups: groupsBy(
          items.sort((a, b) => b.l.length - a.l.length || a.who.name.localeCompare(b.who.name)),
          (x) => (by === 'dept' ? deptKey(x.who.department, x.who.departmentName) : one()),
          (x) => ({
            name: x.who.name,
            designation: x.who.designation,
            dept: x.who.department,
            bookings: x.l.length,
            upcoming: x.l.filter((r) => !r.over).length,
            completed: x.l.filter((r) => r.over).length,
            hours: hours(x.l.reduce((n, r) => n + r.minutes, 0)),
            people: x.l.reduce((n, r) => n + r.attendees, 0),
            cancelled: x.rs.filter((r) => ['CANCELLED', 'REJECTED', 'EXPIRED'].includes(r.status)).length,
            last: x.l.length
              ? dateLong(
                  x.l
                    .map((r) => r.date)
                    .sort()
                    .slice(-1)[0]!,
                )
              : null,
          }),
        ),
        summary: [
          ['People', items.length],
          ['Bookings', live.length],
          ['Hours booked', hours(live.reduce((n, r) => n + r.minutes, 0))],
        ],
        totals: { bookings: live.length, upcoming: live.filter((r) => !r.over).length, completed: live.filter((r) => r.over).length, hours: hours(live.reduce((n, r) => n + r.minutes, 0)) },
        nouns: ['person', 'people'],
      };
    }
    case 'approvals': {
      const asked = rows
        .filter((r) => !r.instant && !r.ask && ['CONFIRMED', 'PENDING', 'REJECTED', 'EXPIRED', 'CANCELLED'].includes(r.status))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt));
      const outcome = (r: Row) =>
        r.status === 'CONFIRMED' ? 'Approved' : r.status === 'PENDING' ? 'Waiting' : r.status === 'REJECTED' ? 'Turned down' : r.status === 'EXPIRED' ? 'Expired' : 'Cancelled';
      const took = (r: Row) => (r.decidedAt ? new Date(r.decidedAt).getTime() - new Date(r.createdAt).getTime() : null);
      const decided = asked.filter((r) => r.decidedAt && took(r)! > 0);
      const avg = decided.length ? decided.reduce((n, r) => n + took(r)!, 0) / decided.length : 0;
      const ORDER = ['Waiting', 'Approved', 'Turned down', 'Expired', 'Cancelled'];
      return {
        groups: groupsBy(
          asked,
          (r) => (by === 'outcome' ? { key: outcome(r), label: outcome(r), order: ORDER.indexOf(outcome(r)) } : by === 'hall' ? hallKey(hallOf.get(r.hallId)) : one()),
          (r) => ({
            date: dateLong(r.date),
            time: span(r.startsAt, r.endsAt),
            hall: hallOf.get(r.hallId)?.name ?? '—',
            title: r.title,
            bookedBy: `${r.bookedBy.name}${r.bookedBy.department ? ` (${r.bookedBy.department})` : ''}`,
            steps: r.steps
              ? r.steps
                  .filter((s) => s.state !== 'SKIPPED')
                  .map((s) => `${s.label}${s.state === 'APPROVED' ? ' ✓' : s.state === 'REJECTED' ? ' ✗' : ''}`)
                  .join(' → ')
              : 'One step',
            status: r.status === 'PENDING' && r.steps ? `Waiting — ${r.steps.find((s) => s.state === 'WAITING')?.label ?? ''}` : outcome(r),
            _status: r.status === 'CONFIRMED' ? 'APPROVED' : r.status,
            decidedBy: r.status === 'CANCELLED' ? r.cancelledBy : r.decidedBy,
            asked: at(r.createdAt),
            decided: at(r.decidedAt),
            took: took(r) ? duration(took(r)!) : null,
            note: r.decisionNote ?? r.cancelNote,
          }),
        ),
        summary: [
          ['Requests', asked.length],
          ['Approved', asked.filter((r) => r.status === 'CONFIRMED').length],
          ['Turned down', asked.filter((r) => r.status === 'REJECTED').length],
          ['Expired', asked.filter((r) => r.status === 'EXPIRED').length],
          ['Waiting', asked.filter((r) => r.status === 'PENDING').length],
          ['Average time to decide', decided.length ? duration(avg) : '—'],
        ],
        totals: {},
        nouns: ['request', 'requests'],
      };
    }
    case 'cancellations': {
      const gone = rows.filter((r) => ['CANCELLED', 'REJECTED', 'EXPIRED', 'DECLINED'].includes(r.status)).sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt));
      const word = (r: Row) =>
        r.status === 'CANCELLED'
          ? r.askOutcome === 'WITHDRAWN'
            ? 'Ask taken back'
            : 'Cancelled'
          : r.status === 'REJECTED'
            ? 'Turned down'
            : r.status === 'EXPIRED'
              ? r.ask
                ? 'Ask lapsed'
                : 'Expired — not decided in time'
              : 'Couldn’t move';
      return {
        groups: groupsBy(
          gone,
          (r) =>
            by === 'outcome' ? { key: word(r), label: word(r) } : by === 'hall' ? hallKey(hallOf.get(r.hallId)) : by === 'dept' ? deptKey(r.bookedBy.department, r.bookedBy.departmentName) : one(),
          (r) => ({
            date: dateLong(r.date),
            time: span(r.startsAt, r.endsAt),
            hall: hallOf.get(r.hallId)?.name ?? '—',
            title: r.title,
            bookedBy: r.bookedBy.name,
            dept: r.bookedBy.department,
            status: word(r),
            _status: r.status,
            by: r.status === 'CANCELLED' ? r.cancelledBy : r.status === 'REJECTED' ? r.decidedBy : r.status === 'DECLINED' ? 'The booker asked' : 'Nobody decided',
            when: at(r.status === 'CANCELLED' ? r.cancelledAt : r.decidedAt),
            reason: r.cancelNote ?? r.decisionNote ?? null,
          }),
        ),
        summary: [
          ['Total', gone.length],
          ['Cancelled', gone.filter((r) => r.status === 'CANCELLED').length],
          ['Turned down', gone.filter((r) => r.status === 'REJECTED').length],
          ['Expired', gone.filter((r) => r.status === 'EXPIRED').length],
        ],
        totals: {},
        nouns: ['booking', 'bookings'],
      };
    }
    case 'team': {
      // Each hall's in-charge and team — one line per person, with all their jobs there — and their tasks for the
      // bookings that started.
      type T = { h: HallInfo; m: Member; jobs: string[]; lead: boolean; tasks: number; onTime: number; late: number; notMarked: number; marked: number };
      const map = new Map<string, T>();
      const keyT = (hallId: string, who: string) => `${hallId}|${who}`;
      for (const h of halls)
        for (const m of h.team) {
          const cur = map.get(keyT(h.id, m.id));
          if (cur) (cur.jobs.push(m.job), (cur.lead ||= m.role === 'INCHARGE'));
          else map.set(keyT(h.id, m.id), { h, m, jobs: [m.job], lead: m.role === 'INCHARGE', tasks: 0, onTime: 0, late: 0, notMarked: 0, marked: 0 });
        }
      for (const r of live.filter((x) => x.started))
        for (const d of r.duties)
          for (const w of d.who) {
            const cur = map.get(keyT(r.hallId, w.id));
            if (!cur) continue; // no longer on the hall's team
            cur.tasks++;
            if (d.onTime === true) cur.onTime++;
            else if (d.onTime === false) cur.late++;
            else cur.notMarked++;
            if (d.readyBy === w.name) cur.marked++;
          }
      const items = [...map.values()].filter((x) => !people.length || people.includes(x.m.id));
      // Halls with nobody on their team still show (no person picked).
      const bare = people.length || by === 'person' ? [] : halls.filter((h) => !h.team.length);
      type L = T | { h: HallInfo; m: null };
      const all: L[] = [...items, ...bare.map((h) => ({ h, m: null }))].sort(
        (a, b) => a.h.name.localeCompare(b.h.name) || Number(b.m ? (b as T).lead : false) - Number(a.m ? (a as T).lead : false) || (a.m?.name ?? '').localeCompare(b.m?.name ?? ''),
      );
      const sum = (k: 'tasks' | 'onTime' | 'late' | 'notMarked') => items.reduce((n, x) => n + x[k], 0);
      return {
        groups: groupsBy(
          all,
          (x) =>
            by === 'hall'
              ? hallKey(x.h)
              : by === 'person' && x.m
                ? { key: x.m.id, label: x.m.name, sub: [x.m.designation, x.m.department].filter(Boolean).join(' · '), order: x.m.name }
                : one(),
          (x): Line =>
            x.m
              ? {
                  hall: x.h.name,
                  name: x.m.name,
                  job: (x as T).jobs.join(', '),
                  designation: x.m.designation,
                  dept: x.m.department,
                  tasks: (x as T).tasks,
                  onTimeN: (x as T).onTime,
                  late: (x as T).late,
                  notMarked: (x as T).notMarked,
                  marked: (x as T).marked,
                  onTime: (x as T).tasks ? `${pct((x as T).onTime, (x as T).tasks)}%` : null,
                  _onTime: (x as T).tasks ? pct((x as T).onTime, (x as T).tasks) : -1,
                }
              : { hall: x.h.name, name: null, job: 'No in-charge or team yet' },
        ),
        summary: [
          ['Halls', new Set(all.map((x) => x.h.id)).size],
          ['People', new Set(items.map((x) => x.m.id)).size],
          ['In-charges', new Set(items.filter((x) => x.lead).map((x) => x.m.id)).size],
          ['Tasks', sum('tasks')],
          ['Ready on time', sum('onTime')],
          ['On time', `${pct(sum('onTime'), sum('tasks'))}%`],
        ],
        totals: { tasks: sum('tasks'), onTimeN: sum('onTime'), late: sum('late'), notMarked: sum('notMarked'), onTime: `${pct(sum('onTime'), sum('tasks'))}%` },
        nouns: ['person', 'people'],
      };
    }
    case 'needs': {
      const codes = [...p.needs.map((n) => n.code), ...new Set(live.flatMap((r) => r.needs).filter((c) => !p.needs.some((n) => n.code === c)))];
      const items = codes
        .map((code) => {
          const n = p.needs.find((x) => x.code === code);
          const rs = live.filter((r) => r.needs.includes(code));
          const perHall = new Map<string, number>();
          for (const r of rs) perHall.set(r.hallId, (perHall.get(r.hallId) ?? 0) + 1);
          return { code, label: n?.label ?? code, group: code === 'cleaning' ? 'Cleaning' : n?.group === 'equipment' ? 'Equipment' : 'Getting it ready', rs, perHall };
        })
        .filter((x) => x.rs.length || p.needs.some((n) => n.code === x.code));
      return {
        groups: groupsBy(
          items.sort((a, b) => b.rs.length - a.rs.length),
          (x) => (by === 'group' ? { key: x.group, label: x.group, order: ['Getting it ready', 'Equipment', 'Cleaning'].indexOf(x.group) } : one()),
          (x) => ({
            need: x.label,
            bookings: x.rs.length,
            share: `${pct(x.rs.length, live.length)}%`,
            _share: pct(x.rs.length, live.length),
            hours: hours(x.rs.reduce((n, r) => n + r.minutes, 0)),
            topHalls:
              [...x.perHall.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3)
                .map(([id, n]) => `${hallOf.get(id)?.name ?? '—'} (${n})`)
                .join(', ') || null,
          }),
        ),
        summary: [
          ['Bookings', live.length],
          ['Asked for something', live.filter((r) => r.needs.length).length],
        ],
        totals: {},
        nouns: ['need', 'needs'],
      };
    }
    case 'peak': {
      const ids = new Set(halls.map((h) => h.id));
      const mine = live.filter((r) => ids.has(r.hallId));
      return {
        groups: groupsBy(
          slots,
          () => one(),
          (s) => {
            const per = WEEKDAYS.map((_, wd) => mine.filter((r) => weekdayOf(r.date) === wd && r.startsAt <= s.startsAt && r.endsAt >= s.endsAt).length);
            const top = per.indexOf(Math.max(...per));
            return {
              time: span(s.startsAt, s.endsAt),
              ...Object.fromEntries(WEEKDAYS.map((d, i) => [d.toLowerCase(), per[i]!])),
              total: per.reduce((n, v) => n + v, 0),
              busiest: per[top] ? WEEKDAYS[top]! : null,
            };
          },
        ),
        summary: [
          ['Bookings', mine.length],
          ['Slots of the day', slots.length],
        ],
        totals: Object.fromEntries([
          ...WEEKDAYS.map((d, wd) => [d.toLowerCase(), mine.filter((r) => weekdayOf(r.date) === wd).reduce((n, r) => n + r.slotCount, 0)]),
          ['total', mine.reduce((n, r) => n + r.slotCount, 0)],
        ]),
        nouns: ['slot', 'slots'],
      };
    }
  }
}
const initials = (v: string) =>
  v
    .split(/[\s&·]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 3) || '—';
const weekOfYear = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - start) / 86_400_000 + new Date(start).getUTCDay() + 1) / 7);
};
/** "3 h", "2 days 4 h", "25 min". */
const duration = (ms: number) => {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'}${h % 24 ? ` ${h % 24} h` : ''}`;
};

// ───────────── The page ─────────────
const PAGE_SIZES = [25, 50, 100];

export function HallReports() {
  const { data: me } = useMe();
  useHallVocab();
  const today = todayIn(me?.college?.timezone, me?.now);
  // Draft filters (`f`) take effect when the report is generated (`applied`).
  const [f, setF] = useState<Filters>(() => empty('hallList'));
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [groupBy, setGroupBy] = useState<Record<Kind, string>>(() => Object.fromEntries(REPORTS.map((r) => [r.value, r.groupBy[0]![0]])) as Record<Kind, string>);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  const hallMe = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me') });
  const canExport = !!hallMe.data?.exportReports;
  const set =
    <K extends keyof Filters>(key: K) =>
    (v: Filters[K]) =>
      setF((cur) => ({ ...cur, [key]: v }));

  // The period's bookings load as the filters change (so each filter lists what goes with the others); the report waits for Generate.
  const draftRange = rangeOf(f, today);
  const draft = useQuery({
    queryKey: ['hall', 'report', draftRange.from ?? '', draftRange.to ?? ''],
    queryFn: () => api.get<Payload>('/hall/report', draftRange),
    staleTime: 30_000,
    enabled: f.period !== 'custom' || (!!f.from && !!f.to),
  });
  const appliedRange = applied ? rangeOf(applied, today) : {};
  const data = useQuery({
    queryKey: ['hall', 'report', appliedRange.from ?? '', appliedRange.to ?? ''],
    queryFn: () => api.get<Payload>('/hall/report', appliedRange),
    enabled: applied !== null,
    staleTime: 30_000,
  });
  const generate = () => {
    if (applied && JSON.stringify(applied) === JSON.stringify(f)) void data.refetch();
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const a = applied ?? f;
  const by = groupBy[a.kind];
  const spec = useMemo(() => specOf(a.kind, by), [a.kind, by]);
  useEffect(() => setPage(1), [applied, pageSize, by]);

  // ── Filters: each lists only what goes with the others — pick one and the rest narrow to match ──
  const p = draft.data;
  const hallOf = useMemo(() => new Map((p?.halls ?? []).map((h) => [h.id, h])), [p]);
  const uses = reportOf(f.kind).filters;
  const facets = useMemo(
    () =>
      p
        ? facetCounts(
            LIVE_ONLY.has(f.kind) ? p.rows.filter(isLive) : p.rows,
            {
              hall: (r) => r.hallId,
              type: (r) => hallOf.get(r.hallId)?.kind,
              degree: (r) => r.bookedBy.degree ?? '—',
              dept: (r) => r.bookedBy.department ?? '—',
              status: (r) => stOf(r),
              booker: (r) => r.bookedBy.id,
            },
            {
              hall: f.hall,
              type: uses.includes('type') ? f.type : [],
              degree: uses.includes('degree') ? f.degree : [],
              dept: uses.includes('dept') ? f.dept : [],
              status: uses.includes('status') ? f.status : [],
              booker: uses.includes('booker') && f.kind !== 'team' ? f.booker : [],
            },
          )
        : undefined,
    [p, f, hallOf, uses],
  );
  // Halls and hall types follow the others too: a degree, department, status or person picked → only the halls (and
  // types) their bookings were in; on Hall team & in-charge, a team member picked → only the halls they look after.
  // With none of those picked every hall is listed (one with no bookings still has a line in the hall reports).
  const allHalls = p?.halls ?? [];
  const rowPicked = (['degree', 'dept', 'status', 'booker'] as const).some((k) => uses.includes(k) && f[k].length > 0 && !(k === 'booker' && f.kind === 'team'));
  const onTeam = (h: HallInfo) => f.kind !== 'team' || !f.booker.length || h.team.some((m) => f.booker.includes(m.id));
  // Only what has data — no option with nothing behind it (a ticked one stays, uncounted, so it can be unticked):
  // Halls lists every hall (the hall is its data); Hall team & in-charge the halls with a team (counted in people);
  // every other report the halls with bookings the other filters leave (counted in bookings).
  const teamSize = (h: HallInfo) => new Set(h.team.map((m) => m.id)).size;
  const hallCount = (h: HallInfo) => (f.kind === 'team' ? teamSize(h) : (facets?.hall?.get(h.id) ?? 0));
  const hasData = (h: HallInfo) => (f.kind === 'hallList' && !rowPicked) || hallCount(h) > 0;
  const hallOptions: MultiOption[] = allHalls
    .filter((h) => f.hall.includes(h.id) || ((!f.type.length || f.type.includes(h.kind)) && onTeam(h) && hasData(h)))
    .map((h) => ({ value: h.id, label: h.name, hint: `${h.kindLabel} · ${h.capacity} seats${h.active ? '' : ' · paused'}`, count: hallCount(h) || undefined }));
  const kinds = [...new Map(allHalls.map((h) => [h.kind, h.kindLabel])).entries()];
  const hallsOfType = (kind: string) => allHalls.filter((h) => h.kind === kind && (!f.hall.length || f.hall.includes(h.id)) && onTeam(h) && (f.kind !== 'team' || teamSize(h) > 0));
  // A type's count: its halls (Halls, Hall team) or its bookings the other filters leave (the rest).
  const typeCount = (kind: string) => (f.kind === 'hallList' || f.kind === 'team' ? hallsOfType(kind).length : (facets?.type?.get(kind) ?? 0));
  const typeOptions: MultiOption[] = kinds
    .filter(([value]) => f.type.includes(value) || (hallsOfType(value).length > 0 && typeCount(value) > 0 && (!rowPicked || !!facets?.type?.has(value))))
    .map(([value, label]) => ({ value, label, count: typeCount(value) || undefined }))
    .sort((x, y) => x.label.localeCompare(y.label));
  const deptName = useMemo(() => new Map((p?.rows ?? []).map((r) => [r.bookedBy.department ?? '—', r.bookedBy.departmentName ?? ''])), [p]);
  const degreeName = useMemo(() => new Map((p?.rows ?? []).map((r) => [r.bookedBy.degree ?? '—', r.bookedBy.degreeName ?? ''])), [p]);
  const degreeOptions = keepPicked(
    optionsFrom(
      facets?.degree,
      (v) => (v === '—' ? 'No degree' : v),
      (v) => degreeName.get(v) || undefined,
    ),
    f.degree,
    (v) => (v === '—' ? 'No degree' : v),
  );
  const deptOptions = keepPicked(
    optionsFrom(
      facets?.dept,
      (v) => (v === '—' ? 'No department' : v),
      (v) => deptName.get(v) || undefined,
    ),
    f.dept,
    (v) => (v === '—' ? 'No department' : v),
  );
  const statusOptions = narrow(
    (Object.keys(ST) as St[]).map((s) => ({ value: s, label: ST[s].label })),
    facets?.status,
    f.status,
  ).map((o) => ({ ...o, count: o.count || undefined }));
  const bookerName = useMemo(() => new Map((p?.rows ?? []).map((r) => [r.bookedBy.id, r.bookedBy])), [p]);
  const bookerOptions = optionsFrom(
    facets?.booker,
    (v) => bookerName.get(v)?.name ?? '…',
    (v) => [bookerName.get(v)?.designation, bookerName.get(v)?.department].filter(Boolean).join(' · ') || undefined,
  );
  // Hall team & in-charge: the Person filter lists the team members of the picked halls (counted by halls).
  const teamPeople = useMemo(() => {
    const m = new Map<string, { name: string; hint: string; n: number }>();
    for (const h of p?.halls ?? [])
      if ((!f.hall.length || f.hall.includes(h.id)) && (!f.type.length || f.type.includes(h.kind)))
        for (const x of h.team) m.set(x.id, { name: x.name, hint: [x.designation, x.department].filter(Boolean).join(' · '), n: (m.get(x.id)?.n ?? 0) + 1 });
    return m;
  }, [p, f.hall, f.type]);
  const personName = (v: string) => bookerName.get(v)?.name ?? allHalls.flatMap((h) => h.team).find((m) => m.id === v)?.name ?? '…';
  const personOptions: MultiOption[] = keepPicked(
    f.kind === 'team'
      ? [...teamPeople.entries()].map(([value, x]) => ({ value, label: x.name, hint: x.hint || undefined, count: x.n })).sort((x, y) => x.label.localeCompare(y.label))
      : bookerOptions,
    f.booker,
    personName,
  );
  const activeFilters = [f.hall, f.type, f.degree, f.dept, f.status, f.booker].filter((v) => v.length).length + (f.period !== 'all' ? 1 : 0);
  const pickKind = (k: string) => setF((cur) => ({ ...cur, kind: k as Kind, booker: (k === 'team') === (cur.kind === 'team') ? cur.booker : [] }));

  // ── The report ──
  const built = useMemo<Built | null>(() => {
    const d = data.data;
    if (!applied || !d) return null;
    const use = reportOf(applied.kind).filters;
    const halls = d.halls.filter((h) => (!applied.hall.length || applied.hall.includes(h.id)) && (!use.includes('type') || !applied.type.length || applied.type.includes(h.kind)));
    const ids = new Set(halls.map((h) => h.id));
    const rows = d.rows.filter(
      (r) =>
        ids.has(r.hallId) &&
        (!use.includes('degree') || !applied.degree.length || applied.degree.includes(r.bookedBy.degree ?? '—')) &&
        (!use.includes('dept') || !applied.dept.length || applied.dept.includes(r.bookedBy.department ?? '—')) &&
        (!use.includes('status') || !applied.status.length || applied.status.includes(stOf(r))) &&
        (applied.kind === 'team' || !use.includes('booker') || !applied.booker.length || applied.booker.includes(r.bookedBy.id)),
    );
    return build(applied.kind, by, d, rows, halls, rangeOf(applied, today), applied.kind === 'team' ? applied.booker : []);
  }, [data.data, applied, by, today]);
  const grouped = by !== 'none';
  const cols = spec.fields.filter((x) => x.on && x.key !== 'sno' && x.key !== 'group');
  const groups = built?.groups ?? [];
  const total = groups.reduce((n, g) => n + g.lines.length, 0);
  const nouns = built?.nouns ?? ['row', 'rows'];

  // Rows on this page; a group that runs across pages repeats its cell with "contd.".
  const flat = groups.flatMap((g, gi) => g.lines.map((l, i) => ({ gi, i, l })));
  const pages = Math.max(1, Math.ceil(flat.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const chunks: Array<{ gi: number; contd: boolean; rows: typeof flat }> = [];
  for (const row of flat.slice(first, first + pageSize)) {
    const last = chunks[chunks.length - 1];
    if (last && last.gi === row.gi) last.rows.push(row);
    else chunks.push({ gi: row.gi, contd: row.i > 0, rows: [row] });
  }

  // The printed Filters line: only what was applied.
  const periodText = (x: Filters) => {
    const r = rangeOf(x, today);
    return x.period === 'all' ? 'All dates' : r.from && r.to ? (r.from === r.to ? dateLong(r.from) : `${dateLong(r.from)} – ${dateLong(r.to)}`) : (PERIODS.find(([v]) => v === x.period)?.[1] ?? '');
  };
  const reportData = useMemo<ReportData>(() => {
    const college = me?.college;
    let n = 0;
    const use = applied ? reportOf(applied.kind).filters : [];
    const d = data.data;
    const chips = applied
      ? [
          periodText(applied),
          applied.hall.length ? summaryOf(applied.hall, (v) => d?.halls.find((h) => h.id === v)?.name ?? '…') : '',
          use.includes('type') && applied.type.length ? summaryOf(applied.type, (v) => d?.halls.find((h) => h.kind === v)?.kindLabel ?? v) : '',
          use.includes('degree') && applied.degree.length ? summaryOf(applied.degree, (v) => (v === '—' ? 'No degree' : v)) : '',
          use.includes('dept') && applied.dept.length ? summaryOf(applied.dept, (v) => (v === '—' ? 'No department' : v)) : '',
          use.includes('status') && applied.status.length ? summaryOf(applied.status, (v) => ST[v as St]?.label ?? v) : '',
          use.includes('booker') && applied.booker.length
            ? `${applied.kind === 'team' ? 'Team' : 'Booked by'} ${summaryOf(applied.booker, (v) => d?.rows.find((r) => r.bookedBy.id === v)?.bookedBy.name ?? d?.halls.flatMap((h) => h.team).find((m) => m.id === v)?.name ?? '…')}`
            : '',
        ].filter(Boolean)
      : [];
    return {
      title: spec.layout.title,
      filters: chips.join(' · '),
      counts: grouped ? `${plural(total, nouns[0], nouns[1])} · ${plural(groups.length, spec.groupNoun[0], spec.groupNoun[1])}` : plural(total, nouns[0], nouns[1]),
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: {
        name: college?.name ?? 'Kalvi',
        initials: college?.initials ?? 'K',
        brandColor: college?.brandColor ?? '#17181b',
        code: college?.code ?? '',
        meta: ['Hall booking', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: built?.summary ?? [],
      groups: groups.map((g) => ({
        key: g.key,
        head: (grouped ? { group: [g.sub ? `${g.label} — ${g.sub}` : g.label, g.stats].filter(Boolean).join(' · ') } : {}) as Record<string, Cell>,
        lines: g.lines.map((l) => ({ ...l, sno: ++n })),
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, me, applied, generatedAt, spec, grouped]);

  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const ready = applied !== null && !data.isLoading && !!built;
  const r = reportOf(f.kind);
  // Each filter fills its cell in the four-to-a-row grid.
  const fc = cx(styles.filter, 'w-full! min-w-0');

  return (
    <>
      <PageBar crumbs={['Hall booking', 'Reports']} />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Reports</h1>
          <p className="text-13 text-ink-3">The halls, how often each was booked and by whom, each person’s bookings, the hall teams and in-charges, approvals and cancellations — pick a report, filter it, then print or download it.</p>
        </header>
        <section className={styles.card} aria-label="Hall booking report">
          {/* Report on: pick a category, then one of its reports. */}
          <Tabs
            label="Report category"
            className="px-0!"
            value={r.section}
            onChange={(sec) => sec !== r.section && pickKind(REPORTS.find((x) => x.section === sec)!.value)}
            items={SECTIONS.map((sec) => ({
              value: sec.name,
              label: (
                <span className="inline-flex items-center gap-1.5" title={sec.sub}>
                  <Icon name={sec.icon} size={14} />
                  {sec.name}
                </span>
              ),
              count: REPORTS.filter((x) => x.section === sec.name).length,
            }))}
          />
          <div className={styles.toolbar}>
            <div className={cx(styles.filters, 'flex-col items-start! gap-1.5!')} role="group" aria-label="Report on">
              <Segmented<Kind>
                label={`${r.section} reports`}
                value={f.kind}
                onChange={pickKind}
                options={REPORTS.filter((x) => x.section === r.section).map((x) => ({ value: x.value, label: x.label }))}
              />
              <p className="text-12 text-ink-3">
                <b className="font-medium text-ink-2">{r.label}:</b> {r.what}.
              </p>
            </div>
            <div className={styles.filters}>
              {activeFilters > 0 && (
                <button type="button" onClick={() => setF(empty(f.kind))} className={styles.reset}>
                  <Icon name="history" size={12} />
                  Reset filters
                </button>
              )}
            </div>
          </div>
          <div className={cx(styles.filters, 'grid! grid-cols-4 max-[1000px]:grid-cols-2 max-[560px]:grid-cols-1')} role="group" aria-label="Report filters">
            <ToolbarSelect icon="calendar" label="Period" value={f.period} onChange={(v) => set('period')(v as Period)} active={f.period !== 'all'} className={fc}>
              {PERIODS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </ToolbarSelect>
            {f.period === 'custom' && (
              <span className={cx(fc, 'flex items-center gap-1.5')}>
                <Input type="date" aria-label="From" value={f.from} max={f.to || undefined} onChange={(e) => set('from')(e.target.value)} className="h-[30px]! min-w-0 text-12!" />
                <span className="text-12 text-ink-4">to</span>
                <Input type="date" aria-label="To" value={f.to} min={f.from || undefined} onChange={(e) => set('to')(e.target.value)} className="h-[30px]! min-w-0 text-12!" />
              </span>
            )}
            <MultiSelect icon="building" label="Hall" allLabel="All halls" options={hallOptions} value={f.hall} onChange={set('hall')} searchable panelWidth={300} className={fc} />
            {r.filters.includes('type') && (
              <MultiSelect icon="tag" label="Hall type" allLabel="All hall types" options={typeOptions} value={f.type} onChange={set('type')} panelWidth={240} className={fc} />
            )}
            {r.filters.includes('degree') && (
              <MultiSelect
                icon="tree"
                label="Degree"
                allLabel="All degrees"
                options={degreeOptions}
                value={f.degree}
                onChange={set('degree')}
                panelWidth={260}
                className={fc}
                empty={p ? 'None for these filters' : 'Loading…'}
              />
            )}
            {r.filters.includes('dept') && (
              <MultiSelect
                icon="tree"
                label="Department"
                allLabel="All departments"
                options={deptOptions}
                value={f.dept}
                onChange={set('dept')}
                searchable
                panelWidth={280}
                className={fc}
                empty={p ? 'None for these filters' : 'Loading…'}
              />
            )}
            {r.filters.includes('status') && (
              <MultiSelect icon="check" label="Status" allLabel="All statuses" options={statusOptions} value={f.status} onChange={set('status')} panelWidth={240} className={fc} />
            )}
            {r.filters.includes('booker') && (
              <MultiSelect
                icon="person"
                label={f.kind === 'team' ? 'Team member' : 'Person who booked'}
                allLabel={f.kind === 'team' ? 'Whole team' : 'Everyone'}
                options={personOptions}
                value={f.booker}
                onChange={set('booker')}
                searchable
                panelWidth={300}
                className={fc}
                empty={p ? 'Nobody for these filters' : 'Loading…'}
              />
            )}
            <ToolbarSelect
              icon="arrange"
              label="Group by"
              value={groupBy[f.kind]}
              onChange={(v) => setGroupBy((cur) => ({ ...cur, [f.kind]: v }))}
              active={groupBy[f.kind] !== 'none'}
              className={fc}
            >
              {r.groupBy.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </ToolbarSelect>
          </div>

          {/* Under the filters: what changed (left), then Preview and Generate / Update report (right). */}
          <div className={styles.showing}>
            {changed && (
              <span className={cx(styles.stale, 'ml-0!')} role="status">
                <Icon name="info" size={12} />
                Filters changed. Click Update report to apply them.
              </span>
            )}
            <div className={cx(styles.actions, 'ml-auto')}>
              {/* Preview = print / download: Reports → Export. */}
              {ready && canExport && (
                <Button size="sm" icon="eye" onClick={() => setPreview(true)} className={styles.appear}>
                  Preview
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                icon="chart"
                loading={applied !== null && data.isFetching}
                disabled={f.period === 'custom' && (!f.from || !f.to)}
                onClick={generate}
                className={cx(changed && styles.pulseButton)}
              >
                {changed ? 'Update report' : 'Generate report'}
              </Button>
            </div>
          </div>

          {!applied ? (
            <div className={styles.prompt}>
              <span className={styles.promptIcon} aria-hidden="true">
                <Icon name="chart" size={22} />
              </span>
              <b>{r.label} report</b>
              <p>
                Shows {r.what}. Pick the period and filters above, or generate it for everything
                {p ? ` — ${plural(p.rows.length, 'booking', 'bookings')} in ${periodText(f).toLowerCase() === 'all dates' ? 'all' : periodText(f)}` : ''}.
              </p>
              <Button variant="primary" icon="chart" onClick={generate} disabled={f.period === 'custom' && (!f.from || !f.to)}>
                Generate report
              </Button>
            </div>
          ) : data.isError ? (
            <ErrorState message={(data.error as Error).message} onRetry={() => data.refetch()} />
          ) : !ready ? (
            <div className={styles.loading}>
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />
              ))}
            </div>
          ) : (
            <>
              {built && built.summary.length > 0 && (
                <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-px border-b border-line bg-line">
                  {built.summary.map(([k, v]) => (
                    <div key={k} className="flex flex-col gap-0.5 bg-white px-5 py-3">
                      <dt className="text-12 text-ink-3">{k}</dt>
                      <dd className="num text-[19px] font-semibold leading-tight text-ink">{typeof v === 'number' ? numText(v) : (v ?? '—')}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className={styles.scroll} role="region" aria-label={`${reportOf(a.kind).label} report table`} tabIndex={0}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className={styles.sno}>S.No</th>
                      {grouped && <th>{spec.fields.find((x) => x.key === 'group')?.label}</th>}
                      {cols.map((c) => (
                        <th key={c.key} className={cx(c.num && 'text-right')}>
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  {chunks.length ? (
                    chunks.map((chunk, ci) => {
                      const g = groups[chunk.gi]!;
                      const rowSpan = chunk.rows.length;
                      return (
                        <tbody key={`${g.key}-${chunk.rows[0]!.i}`} className={cx(styles.group, grouped && rowSpan > 1 && styles.merged)} style={{ animationDelay: `${Math.min(ci, 12) * 28}ms` }}>
                          {chunk.rows.map(({ l }, ri) => (
                            <tr key={ri}>
                              <td className={styles.sno}>{first + chunks.slice(0, ci).reduce((n, c) => n + c.rows.length, 0) + ri + 1}</td>
                              {grouped && ri === 0 && (
                                <td rowSpan={rowSpan} className={cx(g.stats && 'w-[250px] min-w-[230px]')} style={g.stats ? { verticalAlign: 'top' } : undefined}>
                                  <div className={cx(styles.company, g.stats && 'items-start pt-1')}>
                                    <span className={styles.deptBadge} aria-hidden="true">
                                      {g.badge}
                                    </span>
                                    <span className={styles.companyText}>
                                      <span className={styles.companyName}>{g.label}</span>
                                      <span>{chunk.contd ? 'contd.' : g.stats ? g.sub : [g.sub, plural(g.lines.length, nouns[0], nouns[1])].filter(Boolean).join(' · ')}</span>
                                      {!chunk.contd && g.stats && (
                                        <span className="mt-1.5 flex flex-col gap-0.5 whitespace-normal text-12">
                                          {g.stats.split(' · ').map((x, k) => (
                                            <span key={k} className={k === 0 ? 'font-semibold text-ink' : 'text-ink-3'}>
                                              {x}
                                            </span>
                                          ))}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                </td>
                              )}
                              {cols.map((c) => (
                                <td key={c.key} className={cx(c.num && 'num text-right')}>
                                  <CellView field={c.key} line={l} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      );
                    })
                  ) : (
                    <tbody>
                      <tr>
                        <td colSpan={cols.length + (grouped ? 2 : 1)} className={styles.empty}>
                          <b>Nothing matches these filters</b>
                          <span>Change the period or a filter, or reset them.</span>
                        </td>
                      </tr>
                    </tbody>
                  )}
                  {total > 0 && built && Object.keys(built.totals).length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={grouped ? 2 : 1}>Total</td>
                        {cols.map((c) => (
                          <td key={c.key} className={cx(c.num && 'num text-right')}>
                            {c.key in built.totals ? (typeof built.totals[c.key] === 'number' ? numText(built.totals[c.key] as number) : built.totals[c.key]) : ''}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </>
          )}
          {ready && !data.isError && (
            <footer className={styles.pager}>
              <label className={styles.perPage}>
                Rows per page
                <Select aria-label="Rows per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              </label>
              <span className={styles.range}>{total ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, total))} of ${plural(total, nouns[0], nouns[1])}` : `0 ${nouns[1]}`}</span>
              <span className={styles.pages}>
                <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}>
                  <Icon name="chevLeft" size={14} />
                </button>
                <span className={styles.pageOf}>
                  {current} / {pages}
                </span>
                <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}>
                  <Icon name="chevRight" size={14} />
                </button>
              </span>
            </footer>
          )}
          <PrintPreview open={preview} onClose={() => setPreview(false)} data={reportData} spec={spec} />
        </section>
      </div>
    </>
  );
}

/** One cell: a status as a pill, a percentage as a small bar, empty as a dash. */
function CellView({ field, line }: { field: string; line: Line }) {
  const v = line[field];
  if (v == null || v === '') return <span className={styles.none}>—</span>;
  if (field === 'status' && typeof line._status === 'string') {
    const s = ST[line._status as St];
    return (
      <span
        className={cx(
          'inline-flex h-6 items-center whitespace-nowrap rounded-full px-2 text-12 font-medium',
          s?.cls ?? (line._status === 'APPROVED' ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-3'),
        )}
      >
        {v}
      </span>
    );
  }
  const bar = line[`_${field}`];
  if (BARS.has(field) && typeof bar === 'number' && bar >= 0)
    return (
      <span className="flex min-w-[96px] items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-shell">
          <span className={cx('block h-full rounded-full', bar >= 85 ? 'bg-[#C2410C]' : bar >= 50 ? 'bg-accent' : 'bg-accent/60')} style={{ width: `${Math.min(100, bar)}%` }} />
        </span>
        <span className="num w-9 text-right text-12 font-medium text-ink-2">{v}</span>
      </span>
    );
  if (typeof v === 'number') return <>{numText(v)}</>;
  if (field === 'date' || field === 'time') return <span className="whitespace-nowrap">{v}</span>;
  // The event and what it's about get room to read on one or two lines.
  if (field === 'title' || field === 'purpose') return <span className={cx('inline-block', field === 'title' ? 'min-w-[200px] font-medium text-ink' : 'min-w-[180px] text-ink-2')}>{v}</span>;
  return (
    <span
      className={cx(
        field === 'title' || field === 'hall' || field === 'name' || field === 'need' ? 'font-medium text-ink' : 'text-ink-2',
        (field === 'events' || field === 'steps' || field === 'reason' || field === 'topHalls') && 'line-clamp-2',
      )}
    >
      {v}
    </span>
  );
}
