/** Shared vocabulary of Hall booking: kinds, facilities, needs, team roles, slots, times and settings. */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';
import { hallVocab, onHallListsChange } from '../../college/fields.js';

export const KINDS = ['SEMINAR', 'AUDITORIUM', 'LAB', 'CONFERENCE', 'CLASSROOM', 'OTHER'] as const;
export const FACILITIES = ['projector', 'smartboard', 'mic', 'sound', 'ac', 'wifi', 'stage', 'podium', 'recording', 'video'] as const;
/** What a booking can ask for — and who it brings in. */
export const NEEDS = ['projector', 'mic', 'sound', 'ac', 'lights', 'recording', 'chairs', 'stage', 'water', 'cleaning'] as const;
/**
 * What a hall's team member looks after — they tick any of these, and one person can look after all of them.
 * INCHARGE runs the hall (approves requests, covers anything nobody looks after); OTHER is only kept informed; the rest
 * are tasks when a booking calls for them.
 */
export const THINGS = ['INCHARGE', 'CLEANING', 'CHAIRS', 'STAGE', 'WATER', 'PROJECTOR', 'MIC', 'SOUND', 'LIGHTS', 'RECORDING', 'AC', 'SECURITY', 'OTHER'] as const;
/** Team rows may still hold the old Electrical / AV job — read as the things it covered (expandTeam). */
export const TEAM_ROLES = [...THINGS, 'ELECTRICAL'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
/** Things with a task to mark ready (all but running the hall and being kept informed). */
export const DUTY_ROLES = ['CLEANING', 'CHAIRS', 'STAGE', 'WATER', 'PROJECTOR', 'MIC', 'SOUND', 'LIGHTS', 'RECORDING', 'AC', 'SECURITY'] as const;
export const isDuty = (thing: string) => (DUTY_ROLES as readonly string[]).includes(thing);
/** The thing each booking need calls for. */
export const NEED_THING: Record<string, string> = {
  projector: 'PROJECTOR',
  mic: 'MIC',
  sound: 'SOUND',
  lights: 'LIGHTS',
  recording: 'RECORDING',
  ac: 'AC',
  chairs: 'CHAIRS',
  stage: 'STAGE',
  water: 'WATER',
  cleaning: 'CLEANING',
};
const AV = ['PROJECTOR', 'MIC', 'SOUND', 'LIGHTS', 'RECORDING'];
/** A thing's step after the event, in words (the rest only get ready). */
export const AFTER: Record<string, string> = { CLEANING: 'Cleaned up', AC: 'Switched off', SECURITY: 'Locked up' };
/** How long before the start things should be ready. */
export const READY_LEAD = 30;

export const HALL_SETTINGS = z.object({
  /** When the day-before reminder goes out (college time). */
  reminderAt: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .default('17:00'),
  /** Also email the notices (in-app always). */
  email: z.boolean().default(false),
});
export type HallSettings = z.infer<typeof HALL_SETTINGS>;

export async function settingsOf(collegeId: string): Promise<HallSettings> {
  const row = await prisma.moduleSetting.findUnique({ where: { collegeId_moduleKey: { collegeId, moduleKey: 'hall' } } });
  const parsed = HALL_SETTINGS.safeParse(row?.settings ?? {});
  return parsed.success ? parsed.data : HALL_SETTINGS.parse({});
}

/** A college day in slots until it sets its own. */
export const DEFAULT_SLOTS: Array<[string, string]> = [
  ['09:00', '10:00'],
  ['10:00', '11:00'],
  ['11:15', '12:15'],
  ['12:15', '13:15'],
  ['14:00', '15:00'],
  ['15:00', '16:00'],
  ['16:00', '17:00'],
];
export type Slot = { id: string; startsAt: string; endsAt: string; label: string | null };

export async function slotsOf(collegeId: string): Promise<Slot[]> {
  const rows = await prisma.hallSlot.findMany({ where: { collegeId }, orderBy: [{ sortOrder: 'asc' }, { startsAt: 'asc' }] });
  if (rows.length) return rows.map((r) => ({ id: r.id, startsAt: r.startsAt, endsAt: r.endsAt, label: r.label }));
  return DEFAULT_SLOTS.map(([startsAt, endsAt], i) => ({ id: `default-${i}`, startsAt, endsAt, label: null }));
}

// ── Dates and times (dates are YYYY-MM-DD, times HH:MM in college time) ──

export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30');
export const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date');
export const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000));

export async function timezoneOf(collegeId: string) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { timezone: true } });
  return c?.timezone || 'Asia/Kolkata';
}
/** Today and the time now, in the college's time zone (follows the demo clock). */
export function localNow(tz: string) {
  const now = clock.now();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now).replace(/^24/, '00');
  return { date, time };
}

/** The instant a college-time date + time happens. */
export function atLocal(date: string, time: string, tz: string) {
  const guess = new Date(`${date}T${time}:00Z`);
  const local = new Date(guess.toLocaleString('en-US', { timeZone: tz }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - (local.getTime() - utc.getTime()));
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Thu 16 Oct" */
export const dayLabel = (iso: string) => {
  const d = toDate(iso);
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};
/** "10:00 AM" */
export const t12 = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const span = (a: string, b: string) => `${t12(a)} – ${t12(b)}`;
export const isWeekend = (iso: string) => [0, 6].includes(toDate(iso).getUTCDay());

export const NEED_LABEL: Record<string, string> = {
  projector: 'Projector',
  mic: 'Mic',
  sound: 'Sound system',
  ac: 'AC',
  lights: 'Stage lights',
  recording: 'Recording',
  chairs: 'Extra chairs',
  stage: 'Stage setup',
  water: 'Drinking water',
  cleaning: 'Cleaning after',
};
export const ROLE_LABEL: Record<string, string> = {
  INCHARGE: 'Hall in-charge',
  CLEANING: 'Cleaning',
  CHAIRS: 'Extra chairs',
  STAGE: 'Stage setup',
  WATER: 'Drinking water',
  PROJECTOR: 'Projector',
  MIC: 'Mic',
  SOUND: 'Sound system',
  LIGHTS: 'Stage lights',
  RECORDING: 'Recording',
  AC: 'AC',
  SECURITY: 'Security',
  OTHER: 'Kept informed',
  ELECTRICAL: 'Electrical / AV',
};

/** A hall's team as things: an old Electrical / AV row counts as projector, mic, sound, lights, recording (and AC when nobody else has it). */
export function expandTeam<T extends { role: string; user: { id: string } }>(team: T[]): T[] {
  const hasAC = team.some((m) => m.role === 'AC');
  const out: T[] = [];
  for (const m of team) {
    const things = m.role === 'ELECTRICAL' ? [...AV, ...(hasAC ? [] : ['AC'])] : [m.role];
    for (const role of things) if (!out.some((x) => x.user.id === m.user.id && x.role === role)) out.push({ ...m, role });
  }
  return out;
}

/** What a booking calls for: running it, cleaning and being informed always; what it asked for; security in the evening or at weekends. */
export function thingsFor(b: { needs: string[]; startsAt: string; date: string }) {
  const out = new Set<string>(['INCHARGE', 'CLEANING', 'OTHER']);
  for (const n of b.needs) out.add(needThing(n));
  if (b.startsAt >= '17:00' || isWeekend(b.date)) out.add('SECURITY');
  return out;
}

/** Who on a hall's team hears about a booking: whoever looks after something it calls for (one row per person and thing). */
export function teamFor<T extends { role: string; user: { id: string } }>(team: T[], b: { needs: string[]; startsAt: string; date: string }) {
  const things = thingsFor(b);
  return expandTeam(team).filter((m) => things.has(m.role));
}

/**
 * The things with a task for a booking: what it asked for (even when nobody looks after it — the in-charge does then),
 * and cleaning / security when someone looks after them.
 */
export function jobsFor<T extends { role: string; user: { id: string } }>(team: T[], b: { needs: string[]; startsAt: string; date: string }) {
  const things = thingsFor(b);
  const asked = new Set(b.needs.map(needThing));
  const covered = new Set(expandTeam(team).map((m) => m.role));
  // Built-in things first (in their order), then the college's own (from Settings → Dynamic fields → Hall).
  const order = [...DUTY_ROLES, ...[...things].filter((t) => !(DUTY_ROLES as readonly string[]).includes(t))];
  return order.filter((x) => isDuty(x) && things.has(x) && (asked.has(x) || covered.has(x)));
}
/** Things a booking needs that nobody on the team looks after (the in-charge sees to them). */
export function uncovered<T extends { role: string; user: { id: string } }>(team: T[], b: { needs: string[]; startsAt: string; date: string }) {
  const covered = new Set(expandTeam(team).map((m) => m.role));
  return jobsFor(team, b).filter((x) => !covered.has(x));
}

/** What has to be done for a thing — before the booking starts, and after it (if anything). */
export function dutyOf(thing: string, b: { attendees: number; endsAt: string }, own?: { label: string; group: 'ready' | 'equipment' | null }): { before: string; after: string | null } {
  const end = t12(b.endsAt);
  switch (thing) {
    case 'CLEANING':
      return { before: `Clean and set up for ${b.attendees} people`, after: `Clean up after ${end}` };
    case 'CHAIRS':
      return { before: 'Put out extra chairs', after: null };
    case 'STAGE':
      return { before: 'Set up the stage', after: null };
    case 'WATER':
      return { before: `Drinking water for ${b.attendees} people`, after: null };
    case 'PROJECTOR':
      return { before: 'Set up and test the projector', after: null };
    case 'MIC':
      return { before: 'Set up and test the mic', after: null };
    case 'SOUND':
      return { before: 'Set up and test the sound system', after: null };
    case 'LIGHTS':
      return { before: 'Set up and test the stage lights', after: null };
    case 'RECORDING':
      return { before: 'Set up the recording', after: null };
    case 'AC':
      return { before: 'Switch the AC on and cool the hall', after: `Switch it off after ${end}` };
    case 'SECURITY':
      return { before: 'Open the hall', after: `Lock up after ${end}` };
    default:
      // A college's own item (Settings → Dynamic fields → Hall).
      if (!own) return { before: thing.toLowerCase(), after: null };
      return { before: own.group === 'equipment' ? `Set up and test ${lowerFirst(own.label)}` : `Arrange ${lowerFirst(own.label)}`, after: null };
  }
}
const lowerFirst = (label: string) => (/^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));

// ───────────── The college's hall lists (Settings → Dynamic fields → Hall) ─────────────

/** A need's thing: its code upper-cased ("projector" → PROJECTOR, "x_generator" → X_GENERATOR). */
export const needThing = (need: string) => need.toUpperCase();
/** Things that are always there (fixed rules), with their names. */
const BUILT_IN: Record<string, string> = { INCHARGE: 'Hall in-charge', CLEANING: 'Cleaning', SECURITY: 'Security', OTHER: 'Kept informed', ELECTRICAL: 'Electrical / AV' };
export const BUILT_IN_THINGS = ['INCHARGE', 'CLEANING', 'SECURITY', 'OTHER'];

export type HallVocab = Awaited<ReturnType<typeof hallVocab>> & {
  needLabel: (need: string) => string;
  thingLabel: (thing: string) => string;
  thingInfo: (thing: string) => { label: string; group: 'ready' | 'equipment' | null };
  /** Every thing a team member can be given (built-in + the college's needs, removed ones too). */
  things: Set<string>;
  /** Needs a booking can ask for now (removed ones can't be picked). */
  activeNeeds: Set<string>;
};
const cache = new Map<string, { at: number; v: HallVocab }>();
onHallListsChange((collegeId) => cache.delete(collegeId));
/** The college's hall types, facilities and needs — cached a minute, dropped when the lists change. */
export async function vocabOf(collegeId: string): Promise<HallVocab> {
  const hit = cache.get(collegeId);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const raw = await hallVocab(collegeId);
  const needs = new Map<string, { label: string; group: 'ready' | 'equipment' }>([
    ...raw.ready.map((x) => [x.code, { label: x.label, group: 'ready' as const }] as const),
    ...raw.equipment.map((x) => [x.code, { label: x.label, group: 'equipment' as const }] as const),
  ]);
  const v: HallVocab = {
    ...raw,
    needLabel: (n) => (n === 'cleaning' ? 'Cleaning after' : (needs.get(n)?.label ?? NEED_LABEL[n] ?? n)),
    thingLabel: (t) => BUILT_IN[t] ?? needs.get(t.toLowerCase())?.label ?? ROLE_LABEL[t] ?? t,
    thingInfo: (t) => {
      const n = needs.get(t.toLowerCase());
      return { label: BUILT_IN[t] ?? n?.label ?? ROLE_LABEL[t] ?? t, group: n?.group ?? null };
    },
    things: new Set([...BUILT_IN_THINGS, ...[...needs.keys()].map(needThing)]),
    activeNeeds: new Set(['cleaning', ...[...raw.ready, ...raw.equipment].filter((x) => !x.archived).map((x) => x.code)]),
  };
  cache.set(collegeId, { at: Date.now(), v });
  return v;
}

/** "09:30" — when the jobs should be ready (READY_LEAD minutes before the start). */
export function readyTime(startsAt: string) {
  const [h, m] = startsAt.split(':').map(Number) as [number, number];
  const t = Math.max(0, h * 60 + m - READY_LEAD);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
/** "HH:MM" plus some minutes (stops at 23:59). */
export function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const t = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** One of a booking's contact people. */
export type Contact = { name: string; phone: string | null; email: string | null };
/** A booking's contact people — its `contacts`, else the older single contact name / phone. */
export function contactsOf(b: { contacts?: unknown; contactName: string | null; contactPhone: string | null }): Contact[] {
  const list = Array.isArray(b.contacts)
    ? (b.contacts as Array<Record<string, unknown>>)
        .map((c) => ({ name: String(c?.name ?? '').trim(), phone: String(c?.phone ?? '').trim() || null, email: String(c?.email ?? '').trim() || null }))
        .filter((c) => c.name || c.phone)
    : [];
  if (list.length) return list;
  return b.contactName || b.contactPhone ? [{ name: b.contactName ?? '', phone: b.contactPhone, email: null }] : [];
}
/** "Ravi K. 98400 12345 ravi@example.com · Uma S. 97890 11111" */
export const contactsText = (cs: Contact[]) => cs.map((c) => [c.name, c.phone, c.email].filter(Boolean).join(' ')).join(' · ');
