/** Hall booking — shared types, words and small icons (Server: src/modules/hall). */
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export type Slot = { id: string; startsAt: string; endsAt: string; label: string | null };
export type TeamMember = { id: string; role: TeamRole; label: string | null; user: { id: string; name: string; designation: string | null; department: string | null } };
/** What a team member looks after: INCHARGE, CLEANING, SECURITY, OTHER, or a need's code upper-cased (PROJECTOR, X_GENERATOR …). */
export type TeamRole = string;
export type Approval = 'INSTANT' | 'APPROVAL' | 'RULES';
/** Who approves at a step: the hall's in-charge, the booker's head of department, or people chosen (Server: approval.ts). */
export type StepKind = 'INCHARGE' | 'HOD' | 'PEOPLE';
export type ApprovalStep = {
  kind: StepKind;
  people: Array<{ id: string; name: string; designation: string | null; department: string | null }>;
  /** People picked from a role (Principal …), if they were. */
  role?: { id: string; name: string } | null;
};
export type StepState = 'WAITING' | 'CURRENT' | 'APPROVED' | 'SKIPPED' | 'REJECTED';

/** GET /hall/month — the calendar: the college's entries and every hall's bookings (booked and waiting) in a range. */
export type MonthBooking = {
  id: string;
  code: string;
  hallId: string;
  date: string;
  startsAt: string;
  endsAt: string;
  /** "Booked" when you can't see others' bookings. */
  title: string;
  by: string;
  dept: string | null;
  attendees: number | null;
  status: 'CONFIRMED' | 'PENDING';
  mine: boolean;
};
export type MonthData = {
  from: string;
  to: string;
  today: string;
  canBook: boolean;
  halls: Array<{ id: string; name: string; kind: string; active: boolean }>;
  entries: Array<{ id: string; type: string; title: string; fromDate: string; toDate: string; note: string | null; blocks: boolean; hallIds: string[] }>;
  bookings: MonthBooking[];
};
/** A month as whole weeks (Sunday first): each cell its iso date, day number and whether it's in the month. */
export function monthGrid(year: number, month: number) {
  const start = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const inMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const weeks = Math.ceil((start + inMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(Date.UTC(year, month, 1 - start + i));
    return { iso: d.toISOString().slice(0, 10), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month };
  });
}
/** The dates a month's grid covers (for GET /hall/month). */
export function monthRange(year: number, month: number) {
  const cells = monthGrid(year, month);
  return { from: cells[0]!.iso, to: cells[cells.length - 1]!.iso };
}
/** A booking's approval in steps: each step, who's in it, and how it went. */
export type BookingApproval = {
  current: number | null;
  yourTurn: boolean;
  steps: Array<{ label: string; names: string[]; state: StepState; why: string | null; by: string | null; at: string | null; note: string | null }>;
};
export type Hall = {
  id: string;
  name: string;
  kind: string;
  building: string | null;
  floor: string | null;
  capacity: number;
  facilities: string[];
  /** How many of each facility it has (code → count). */
  facilityCounts?: Record<string, number>;
  description: string | null;
  photoUrl: string | null;
  department: { id: string; code: string; name: string } | null;
  bookableBy: 'ALL' | 'DEPARTMENT';
  approval: Approval;
  instantMaxSlots: number | null;
  instantOwnDept: boolean;
  advanceDays: number;
  maxSlots: number | null;
  /** Off = paused: no new bookings (its bookings stay). */
  active: boolean;
  /** Why it's paused — shown to people booking. */
  pauseNote: string | null;
  team: TeamMember[];
  /** Who approves, in order (when it needs approval). */
  approvalSteps: ApprovalStep[];
  youApprove: boolean;
  /** Your bookings here are confirmed straight away: you approve this hall (in-charge, Hall Manager, or in one of its approval steps). */
  instantForYou: boolean;
  canBook: boolean;
  createdAt: string;
  upcoming?: number;
};
export type CellState = 'free' | 'booked' | 'pending' | 'closed' | 'past' | 'later';
export type Cell = {
  slotId: string;
  startsAt: string;
  endsAt: string;
  state: CellState;
  /** `asked` = someone has asked its booker to move it. */
  booking?: { id: string; code: string; title: string; by: string; dept: string | null; status: string; mine: boolean; asked: boolean };
  /** An ask to move that wants this slot. */
  ask?: { id: string; by: string; mine: boolean };
  /** The slot has started — a booking here is done. */
  over?: boolean;
  /** Free, but the academic calendar holds this hall that day (an event, holiday …) — booked only by special request. */
  event?: HeldEvent;
};
/**
 * An academic-calendar entry holding the hall: `slots` the sessions it holds (empty = all day); `by` who added it — an
 * ask request to use it goes to them, who approve or reject; `mine` you hold this hall then — it's yours already (My
 * bookings), not booked again; `yours` you book it like any free slot (you may book held halls).
 */
export type HeldEvent = { title: string; type: string; slots?: string[]; by?: string | null; mine?: boolean; yours?: boolean };
/** A slot the calendar holds for someone else — picking it sends them an ask request. */
export const heldSlot = (c: Cell) => c.state === 'free' && !!c.event && !c.event.yours && !c.over;
/** Free, and not held by an academic-calendar entry. */
export const openSlot = (c: Cell) => c.state === 'free' && (!c.event || (!!c.event.yours && !c.event.mine));
/** Your own academic-calendar hold on a hall (My bookings → Held on the academic calendar). */
export type HallHold = { entryId: string; title: string; type: string; fromDate: string; toDate: string; slots: string[]; hall: { id: string; name: string; kind: string; photoUrl: string | null } };
/** event.slots: the sessions the calendar holds (empty = all day). */
export type DayHall = Hall & { closed: string | null; event?: HeldEvent | null; cells: Cell[] };
export type Day = { date: string; today: string; now: string; slots: Slot[]; halls: DayHall[] };
/** One hall over a few days (its details panel). */
export type HallWeek = { hall: Hall & { upcoming: number }; today: string; now: string; slots: Slot[]; days: Array<{ date: string; closed: string | null; cells: Cell[] }> };
/** A day's free slots across halls; `mine` = your bookings that day; `later` = not open for booking yet. */
export type DayCount = { date: string; closed: string | null; free: number; total: number; mine?: number; later?: boolean };
/** Slots someone else booked — ask them to move. */
export type AskTarget = { bookingId: string; by: string; dept: string | null; title: string | null; status: string; startsAt: string; endsAt: string };
export type Check = {
  ok: boolean;
  problem?: string;
  slotCount?: number;
  instant?: boolean;
  reasons?: string[];
  approvers?: string[];
  /** Approval in steps, worked out for you (skipped steps say why). */
  steps?: Array<{ label: string; names: string[]; state: StepState; why: string | null }> | null;
  team?: Array<{ role: TeamRole; name: string }>;
  ask?: AskTarget;
  /** What's on in the college that day (holidays/events) — shown to the person booking. */
  calendar?: HallDateEntry[];
};
/** An academic-calendar entry that covers a booking's day (Server: college/calendar.ts). */
export type HallDateEntry = { id: string; type: 'HOLIDAY' | 'VACATION' | 'EVENT'; title: string; fromDate: string; toDate: string; note: string | null };
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'ASKING' | 'DECLINED';
export type AskOutcome = 'MOVED' | 'GAVE_UP' | 'FREED' | 'AGREED' | 'DECLINED' | 'WITHDRAWN' | 'EXPIRED';
type Person = { id: string; name: string; designation: string | null; department: string | null };
/** An academic-calendar entry on a request's day (Approvals) — and whether it blocks this hall. */
export type DayEvent = { id: string; type: 'HOLIDAY' | 'VACATION' | 'EVENT' | string; title: string; note: string | null; fromDate: string; toDate: string; blocks: boolean; blocksThisHall: boolean; allHalls: boolean };

export type Booking = {
  /** Approvals only: what's on the academic calendar that day. */
  events?: DayEvent[];
  id: string;
  code: string;
  date: string;
  dateLabel: string;
  startsAt: string;
  endsAt: string;
  slotCount: number;
  title: string;
  purpose: string | null;
  attendees: number;
  needs: string[];
  needLabels: string[];
  notes: string | null;
  contactName: string | null;
  contactPhone: string | null;
  /** Contact people the team can call (the first is also contactName / contactPhone). */
  contacts: BookingContact[];
  status: BookingStatus;
  instant: boolean;
  over: boolean;
  hall: { id: string; name: string; kind: string; building: string | null; floor: string | null; capacity: number; photoUrl: string | null; department: string | null };
  bookedBy: { id: string; name: string; designation: string | null; department: string | null };
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  approval: BookingApproval | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  remindedAt: string | null;
  createdAt: string;
  told: Array<{ role: TeamRole; roleLabel: string; name: string }>;
  /** Holidays/events in the college on this booking's day — for the booker and whoever approves. */
  calendar: HallDateEntry[];
  /** This booking is an ask to move someone else's booking. */
  ask: { with: Person | null; theirCode: string | null; theirSpan: string | null; theirTitle: string | null; theirStatus: string | null; theirCancelledAt: string | null; reason: string | null; outcome: AskOutcome | null; reply: string | null; repliedAt: string | null } | null;
  /** Someone is asking this booking's booker to move. */
  askedBy: { id: string; code: string; by: Person; title: string; attendees: number; startsAt: string; endsAt: string; reason: string | null; special: boolean; createdAt: string } | null;
  /** It moved or was given up for someone's ask. */
  gaveTo: { by: Person; outcome: AskOutcome; status: string; title: string; reason: string | null; reply: string | null; startsAt: string; endsAt: string; at: string | null } | null;
  moved: { at: string; from: string; note: string | null } | null;
  /** Getting the hall ready: each job's task (booked halls only). */
  duties: Duty[];
  /** "09:30" — when the jobs should be ready. */
  readyTime: string;
  allReady: boolean;
  /** The in-charge or an approver: sees every job's progress (marks only their own). */
  oversees?: boolean;
  mine: boolean;
  can: { cancel: boolean; decide: boolean; move: boolean; reply: boolean; withdraw: boolean };
};
/** A team job's task for one booking: ready before it starts, and (for some jobs) done after. */
export type Duty = {
  role: TeamRole;
  label: string;
  before: string;
  after: string | null;
  afterLabel: string | null;
  people: string[];
  readyAt: string | null;
  readyBy: string | null;
  doneAt: string | null;
  doneBy: string | null;
  /** This person can mark it (its people, the in-charge, whoever approves the hall). */
  can: boolean;
  /** This person holds the job. */
  mine: boolean;
};
/** What this person can do in Hall booking — one flag per page and button (Roles & access → Hall booking). */
export type HallMe = {
  book: boolean;
  calendar: boolean;
  myBookings: boolean;
  changeTime: boolean;
  cancelBookings: boolean;
  approve: boolean;
  decideAll: boolean;
  reports: boolean;
  exportReports: boolean;
  duties: boolean;
  markDuties: boolean;
  people: boolean;
  manage: boolean;
  addHalls: boolean;
  editHalls: boolean;
  removeHalls: boolean;
  seeAll: boolean;
};
export type HallSettings = { reminderAt: string; email: boolean };
export type Closure = { id: string; hall: { id: string; name: string } | null; fromDate: string; toDate: string; reason: string; past: boolean };

// ── Words ──
// ── The college's hall lists (Settings → Dynamic fields → Hall): types, facilities, what a booking can ask for ──
/** `quantity`: hall facilities only — how many the college has in all (null = not counted). */
export type VocabItem = { code: string; label: string; archived: boolean; quantity?: number | null };
export type HallVocab = { types: VocabItem[]; facilities: VocabItem[]; ready: VocabItem[]; equipment: VocabItem[] };
/** The last lists loaded (useHallVocab keeps it fresh; the helpers below read it, falling back to the defaults). */
let VOCAB: HallVocab | null = null;
/** Load the college's hall lists — call it in each hall screen so its words follow Settings → Dynamic fields. Pass `enabled=false` to skip (e.g. for people without hall access). */
export function useHallVocab(enabled = true) {
  const q = useQuery({ queryKey: ['hall', 'vocab'], queryFn: () => api.get<HallVocab>('/hall/vocab'), staleTime: 60_000, enabled });
  if (q.data) VOCAB = q.data;
  return q.data;
}

// Defaults (and the icons of the values Kalvi knows).
const KIND_DEFAULTS: Array<{ value: string; label: string }> = [
  { value: 'SEMINAR', label: 'Seminar hall' },
  { value: 'AUDITORIUM', label: 'Auditorium' },
  { value: 'LAB', label: 'Lab' },
  { value: 'CONFERENCE', label: 'Conference room' },
  { value: 'CLASSROOM', label: 'Classroom' },
  { value: 'OTHER', label: 'Other space' },
];
/** Hall types to pick (active ones, plus `keep` if a hall already has it). */
export const kindsList = (keep?: string) => {
  const list = VOCAB ? VOCAB.types.filter((t) => !t.archived || t.code === keep).map((t) => ({ value: t.code, label: t.label })) : KIND_DEFAULTS;
  return keep && !list.some((x) => x.value === keep) ? [...list, { value: keep, label: kindLabel(keep) }] : list;
};
export const kindLabel = (k: string) => VOCAB?.types.find((x) => x.code === k)?.label ?? KIND_DEFAULTS.find((x) => x.value === k)?.label ?? k;
// Small line icons (24 × 24 paths) for facilities, needs and what a team looks after.
const P = {
  projector: 'M3 8h18v8H3zM7 16l-2 4M17 16l2 4M15 12a2 2 0 1 0 0-.01',
  smartboard: 'M3 4h18v12H3zM8 20h8M12 16v4M7 9l3 3 4-4 3 3',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  ac: 'M12 2v20M4.9 6.9l14.2 10.2M19.1 6.9 4.9 17.1M9 3l3 2 3-2M9 21l3-2 3 2',
  wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  stage: 'M3 18h18M5 18v-5h14v5M8 13V8l4-3 4 3v5',
  podium: 'M7 21h10M9 21V10h6v11M6 10h12l-1-4H7z',
  recording: 'M12 12m-3 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 12m-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0',
  video: 'M3 7h12v10H3zM15 10l6-3v10l-6-3',
  lights: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.4 1 2.5h6c0-1.1.4-1.9 1-2.5A6 6 0 0 0 12 3z',
  chairs: 'M6 10V4M6 10h10v4H6zM8 14v6M16 14v6M16 10V7',
  water: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',
  cleaning: 'M14 3l7 7M4 20l6-6M10 14l-3-3 4-4 6 6-4 4zM4 20h5',
  incharge: 'M9 11a4 4 0 1 0 0-.01M2 21a7 7 0 0 1 14 0M16 11l2 2 4-4',
  security: 'M12 2l7 4v6c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  informed: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  /** A value the college added — a small tag. */
  other: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01',
} as const;
const iconOf = (code: string) => (P as Record<string, string>)[code] ?? P.other;
const FACILITY_DEFAULTS = [
  ['projector', 'Projector'],
  ['smartboard', 'Smart board'],
  ['mic', 'Mic'],
  ['sound', 'Sound system'],
  ['ac', 'AC'],
  ['wifi', 'Wi-Fi'],
  ['stage', 'Stage'],
  ['podium', 'Podium'],
  ['recording', 'Recording'],
  ['video', 'Video call'],
] as const;
/** Facilities to tick (active ones, plus any in `keep`). */
export const facilitiesList = (keep: string[] = []): Array<{ value: string; label: string; icon: string; quantity: number | null }> => {
  const list = VOCAB
    ? VOCAB.facilities.filter((f) => !f.archived || keep.includes(f.code)).map((f) => ({ value: f.code, label: f.label, icon: iconOf(f.code), quantity: f.quantity ?? null }))
    : FACILITY_DEFAULTS.map(([value, label]) => ({ value, label, icon: iconOf(value), quantity: null }));
  return [...list, ...keep.filter((k) => !list.some((x) => x.value === k)).map((k) => ({ value: k, label: facility(k)?.label ?? k, icon: iconOf(k), quantity: null }))];
};
export const facility = (v: string) => {
  const label = VOCAB?.facilities.find((f) => f.code === v)?.label ?? FACILITY_DEFAULTS.find(([c]) => c === v)?.[1];
  return label ? { value: v, label, icon: iconOf(v) } : undefined;
};
const NEED_DEFAULTS: Array<{ value: string; label: string; group: 'ready' | 'equipment' }> = [
  { value: 'chairs', label: 'Extra chairs', group: 'ready' },
  { value: 'stage', label: 'Stage setup', group: 'ready' },
  { value: 'water', label: 'Drinking water', group: 'ready' },
  { value: 'projector', label: 'Projector', group: 'equipment' },
  { value: 'mic', label: 'Mic', group: 'equipment' },
  { value: 'sound', label: 'Sound system', group: 'equipment' },
  { value: 'lights', label: 'Stage lights', group: 'equipment' },
  { value: 'recording', label: 'Recording', group: 'equipment' },
  { value: 'ac', label: 'AC', group: 'equipment' },
];
type Need = { value: string; label: string; icon: string; thing: TeamRole; group: 'ready' | 'equipment' | 'cleaning'; archived: boolean };
/** Every need the college has (removed ones too) — what a booking can ask for, and what a team member can look after. */
const allNeeds = (): Need[] => {
  const own: Array<{ value: string; label: string; group: 'ready' | 'equipment'; archived: boolean }> = VOCAB
    ? [
        ...VOCAB.ready.map((x) => ({ value: x.code, label: x.label, group: 'ready' as const, archived: x.archived })),
        ...VOCAB.equipment.map((x) => ({ value: x.code, label: x.label, group: 'equipment' as const, archived: x.archived })),
      ]
    : NEED_DEFAULTS.map((x) => ({ ...x, archived: false }));
  return [
    ...own.map((x) => ({ ...x, icon: iconOf(x.value), thing: x.value.toUpperCase() })),
    { value: 'cleaning', label: 'Cleaning after', group: 'cleaning', icon: P.cleaning, thing: 'CLEANING', archived: false },
  ];
};
/** What a booking can ask for now: getting it ready, equipment, then cleaning after. */
export const needsList = () => allNeeds().filter((n) => !n.archived);
export const need = (v: string) => allNeeds().find((n) => n.value === v);
export const ELECTRICAL = new Set(['projector', 'mic', 'sound', 'ac', 'lights', 'recording']);

/**
 * What a hall's team member looks after (Server: common.ts) — each a checkbox on the person; one person can look after
 * any mix, or all. Hall in-charge, cleaning, security and "every booking" are built in; the rest are the college's needs.
 */
export type ThingGroup = 'run' | 'ready' | 'equipment' | 'access' | 'informed';
export const THING_GROUPS: Array<{ key: ThingGroup; label: string; tint: { bg: string; ink: string } }> = [
  { key: 'run', label: 'Runs the hall', tint: { bg: '#E6F2EF', ink: '#1D5D52' } },
  { key: 'ready', label: 'Getting it ready', tint: { bg: '#E7F1FB', ink: '#2D6AA3' } },
  { key: 'equipment', label: 'Equipment', tint: { bg: '#FBF0DC', ink: '#9A6200' } },
  { key: 'access', label: 'Opening & locking', tint: { bg: '#ECEEF2', ink: '#3F4652' } },
  { key: 'informed', label: 'Kept informed', tint: { bg: '#F1ECF8', ink: '#5B3F8C' } },
];
export type ThingInfo = { value: TeamRole; label: string; group: ThingGroup; when: string; icon: string; archived?: boolean };
/** Every thing (removed needs too, so saved teams still show them); `active` = what can be ticked now. */
export const thingsList = (opts: { active?: boolean } = {}): ThingInfo[] => {
  const needs = allNeeds().filter((n) => n.group !== 'cleaning' && (!opts.active || !n.archived));
  return [
    { value: 'INCHARGE', label: 'Hall in-charge', group: 'run', when: 'Every booking · approves requests · sees to anything nobody looks after', icon: P.incharge },
    { value: 'CLEANING', label: 'Cleaning', group: 'ready', when: 'Every booking — before and after', icon: P.cleaning },
    ...needs.map((n) => ({
      value: n.thing,
      label: n.label,
      group: n.group as ThingGroup,
      when: n.value === 'ac' ? 'When a booking asks for it — on before, off after' : 'When a booking asks for it',
      icon: n.icon,
      archived: n.archived,
    })),
    { value: 'SECURITY', label: 'Security', group: 'access', when: 'Evenings (from 5 PM) and weekends — opens and locks up', icon: P.security },
    { value: 'OTHER', label: 'Every booking', group: 'informed', when: 'Told of every booking — no task', icon: P.informed },
  ];
};
export const thingOf = (v: string) => thingsList().find((x) => x.value === v);
export const tintOfThing = (v: string) => THING_GROUPS.find((g) => g.key === thingOf(v)?.group)?.tint ?? THING_GROUPS[0]!.tint;
/** Quick picks for a person (the form): a whole trade in one tap. */
export const thingPresets = (): Array<{ label: string; things: TeamRole[] }> => {
  const t = thingsList({ active: true });
  return [
    { label: 'Electrical / AV', things: t.filter((x) => x.group === 'equipment').map((x) => x.value) },
    { label: 'Housekeeping', things: t.filter((x) => x.group === 'ready').map((x) => x.value) },
    { label: 'Everything', things: t.map((x) => x.value) },
  ];
};
export const roleLabel = (r: string) => (r === 'ELECTRICAL' ? 'Electrical / AV' : r === 'OTHER' ? 'Kept informed' : (thingOf(r)?.label ?? r));
/** Things with a task to mark ready: everything but running the hall and being kept informed. */
export const isDutyThing = (r: string) => r !== 'INCHARGE' && r !== 'OTHER' && r !== 'ELECTRICAL';
/** Job titles that suggest someone for the hall team (the picker lists them first). */
export const SUPPORT_TITLES =
  /in-?charge|lab|estate|maintenance|superintendent|clean|house ?keep|attender|helper|sweeper|janitor|peon|electric|technician|\bav\b|audio|sound|hvac|air ?con|security|guard|watch|gate|office assistant/i;

/** An old Electrical / AV row as the things it covered (AC too when nobody else has it). */
export function expandTeam<T extends { role: string; user: { id: string } }>(team: T[]): T[] {
  const hasAC = team.some((m) => m.role === 'AC');
  const out: T[] = [];
  for (const m of team) {
    const things = m.role === 'ELECTRICAL' ? ['PROJECTOR', 'MIC', 'SOUND', 'LIGHTS', 'RECORDING', ...(hasAC ? [] : ['AC'])] : [m.role];
    for (const role of things) if (!out.some((x) => x.user.id === m.user.id && x.role === role)) out.push({ ...m, role });
  }
  return out;
}
/**
 * Who on a hall's team is told about a booking (Server: common.ts teamFor): whoever looks after something it calls
 * for — running it, cleaning and being informed always; what it asks for; security in the evening or at weekends.
 */
export function teamFor<T extends { role: string; user: { id: string } }>(team: T[], b: { needs: string[]; startsAt: string; date: string }) {
  const weekend = [0, 6].includes(new Date(`${b.date}T00:00:00Z`).getUTCDay());
  const things = new Set<string>(['INCHARGE', 'CLEANING', 'OTHER', ...b.needs.map((n) => n.toUpperCase())]);
  if (b.startsAt >= '17:00' || weekend) things.add('SECURITY');
  return expandTeam(team).filter((m) => things.has(m.role));
}
/** Two bars — a paused hall. */
export const PAUSE = 'M9 5v14M15 5v14';
/** "Paused — AC repair" / "Paused — not taking bookings right now" */
export const pausedLine = (h: Pick<Hall, 'pauseNote'>) => `Paused — ${h.pauseNote || 'not taking bookings right now'}`;
/** Two arrows passing — an ask to move someone's booking. */
export const SWAP = 'M7 4 3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8';

// ── Time ──
export const t12 = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
/** "9 AM" / "11:15" — short, for slot seats. */
export const tShort = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return m ? `${h % 12 || 12}:${String(m).padStart(2, '0')}` : `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const span = (a: string, b: string) => `${t12(a)} – ${t12(b)}`;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayParts = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return { wd: WD[d.getUTCDay()]!, day: d.getUTCDate(), mon: MON[d.getUTCMonth()]!, year: d.getUTCFullYear(), weekend: [0, 6].includes(d.getUTCDay()) };
};
/** "Thu 16 Oct" */
export const dayLabel = (iso: string) => {
  const p = dayParts(iso);
  return `${p.wd} ${p.day} ${p.mon}`;
};
/** "Today", "Tomorrow" or "Thu 16 Oct". */
export type BookingContact = { name: string; phone: string | null; email: string | null };
/** "Ravi K. 98400 12345 ravi@example.com" */
export const contactLine = (c: BookingContact) => [c.name, c.phone, c.email].filter(Boolean).join(' ');
/**
 * Which part of the day a run of sessions covers: FN (every session starts before 12), AN (every one starts at 12 or
 * later) or both — by session start, like the FN / AN chips, so a last FN session running past 12 still reads "FN".
 * `lastStartsAt` is the start of the run's last session (without it, the end time decides).
 */
export const sessionName = (startsAt: string, endsAt: string, lastStartsAt?: string) =>
  startsAt >= '12:00' ? 'AN' : (lastStartsAt ? lastStartsAt < '12:00' : endsAt <= '12:00') ? 'FN' : 'FN + AN';
export const relDay = (iso: string, today: string) => (iso === today ? 'Today' : iso === addDays(today, 1) ? 'Tomorrow' : dayLabel(iso));

/**
 * How a hall decides — in words, for its card and the booking panel. With `team` (its details) each step also names
 * who approves: "Needs approval · In-charge (Mr. Senthil Kumar R.) → Principal (Dr. Meena S.)".
 */
export function ruleText(h: Pick<Hall, 'approval' | 'instantMaxSlots' | 'instantOwnDept' | 'department'> & { approvalSteps?: ApprovalStep[]; team?: TeamMember[] }, withNames = false) {
  if (h.approval === 'INSTANT') return 'Instant booking';
  const step = (s: ApprovalStep) => {
    const who = withNames ? stepNames(s, h.team ?? []) : '';
    return who && who !== stepShort(s) ? `${stepShort(s)} (${who})` : stepShort(s);
  };
  const chain = h.approvalSteps?.length ? h.approvalSteps.map(step).join(' → ') : '';
  if (h.approval === 'APPROVAL') return chain ? `Needs approval · ${chain}` : 'Needs approval';
  const parts = [h.instantMaxSlots ? `up to ${h.instantMaxSlots} slot${h.instantMaxSlots === 1 ? '' : 's'}` : null, h.instantOwnDept ? `${h.department?.code ?? 'its department'} staff` : null].filter(
    Boolean,
  );
  return `Instant for ${parts.join(', ')}${chain ? ` · else ${chain}` : ''}`;
}
/** Who approves at a step, in a word or two: "In-charge", "HOD", "Principal" (what the people chosen are, else their names). */
export function stepShort(s: ApprovalStep) {
  if (s.kind === 'INCHARGE') return 'In-charge';
  if (s.kind === 'HOD') return 'HOD';
  if (s.role) return s.role.name;
  const titles = [...new Set(s.people.map((p) => p.designation?.trim()).filter(Boolean))] as string[];
  return titles.length && titles.length <= 2 ? titles.join(' / ') : s.people.length === 1 ? s.people[0]!.name : `${s.people.length} people`;
}
/** Who approves at a step, by name: the hall's in-charge(s), the people chosen; the HOD depends on who books — "your HOD". */
export function stepNames(s: ApprovalStep, team: TeamMember[]) {
  if (s.kind === 'HOD') return 'your HOD';
  const names = s.kind === 'INCHARGE' ? team.filter((t) => t.role === 'INCHARGE').map((t) => t.user.name) : s.people.map((p) => p.name);
  const all = [...new Set(names)];
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} +${all.length - 2} more` : all.join(', ');
}
export const STEP_KINDS: Array<{ value: StepKind; label: string; hint: string }> = [
  { value: 'INCHARGE', label: 'Hall in-charge', hint: 'Whoever is ticked as in-charge in the support team below' },
  { value: 'HOD', label: 'Booker’s HOD', hint: 'The head of the booker’s own department — skipped if their department has none' },
  { value: 'PEOPLE', label: 'Chosen people', hint: 'e.g. the Principal or Dean — any one of them approves' },
];

export const STATUS: Record<BookingStatus, { label: string; cls: string }> = {
  CONFIRMED: { label: 'Booked', cls: 'bg-accent-row text-accent-ink' },
  PENDING: { label: 'Waiting for approval', cls: 'bg-warn-wash text-warn-text' },
  REJECTED: { label: 'Not approved', cls: 'bg-danger-wash text-danger' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-shell text-ink-3' },
  EXPIRED: { label: 'Expired', cls: 'bg-shell text-ink-3' },
  ASKING: { label: 'Asked to move', cls: 'bg-ask-wash text-ask' },
  DECLINED: { label: 'Couldn’t move', cls: 'bg-shell text-ink-3' },
};
