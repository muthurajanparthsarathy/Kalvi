/** Academic calendar — holidays, vacations and events (Institution → Academic calendar; Server: college/calendar.ts). */
export type CalendarType = 'HOLIDAY' | 'VACATION' | 'EVENT';
export type CalendarEntry = {
  id: string;
  type: CalendarType;
  title: string;
  fromDate: string;
  toDate: string;
  note: string | null;
  /** Blocks hall bookings on those days. */
  blocks: boolean;
  /** Which halls it blocks (empty + blocks = every hall). */
  hallIds: string[];
  /** Which sessions of those days it blocks ("09:00-10:00" …; empty + blocks = the whole day). */
  slots?: string[];
  createdAt: string;
};
export type CalendarData = { items: CalendarEntry[] };
export type CalendarHall = { id: string; name: string; kind: string; building: string | null; floor: string | null; capacity: number; department: { code: string } | null };
/** A session of the college's day (Hall booking → Halls & settings → time slots). */
export type CalendarSlot = { startsAt: string; endsAt: string; label: string | null };
/** "14:00" → "2:00 PM". */
const t12 = (x: string) => {
  const [h, m] = x.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
/** "09:00-10:00" → "9:00 AM – 10:00 AM"; several in a row read as one span ("9:00 AM – 12:15 PM"). */
export const sessionsLabel = (slots: string[]) => {
  const t = t12;
  const sorted = [...slots].sort();
  const spans: Array<[string, string]> = [];
  for (const s of sorted) {
    const [a, b] = [s.slice(0, 5), s.slice(6, 11)];
    const last = spans[spans.length - 1];
    if (last && last[1] === a) last[1] = b;
    else spans.push([a, b]);
  }
  return spans.map(([a, b]) => `${t(a)} – ${t(b)}`).join(', ');
};

/** The three kinds; holidays and vacations block hall bookings, events only inform. */
export const CAL_TYPES: Array<{ value: CalendarType; label: string; cls: string; blocks: boolean; hint: string }> = [
  { value: 'HOLIDAY', label: 'Holiday', cls: 'bg-danger-wash text-danger', blocks: true, hint: 'Halls can’t be booked that day' },
  { value: 'VACATION', label: 'Vacation', cls: 'bg-warn-wash text-warn-text', blocks: true, hint: 'Halls can’t be booked those days' },
  { value: 'EVENT', label: 'Event', cls: 'bg-accent-row text-accent-ink', blocks: false, hint: 'Shown to people booking & approving a hall' },
];
export const calType = (t: string) => CAL_TYPES.find((x) => x.value === t) ?? CAL_TYPES[2]!;

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return { day: d.getUTCDate(), mon: MON[d.getUTCMonth()]!, year: d.getUTCFullYear() };
};
/** "16 Oct 2026" or "16–20 Oct 2026" / "28 Oct – 2 Nov 2026". */
export function rangeLabel(from: string, to: string) {
  const a = parts(from);
  const b = parts(to);
  if (from === to) return `${a.day} ${a.mon} ${a.year}`;
  if (a.mon === b.mon && a.year === b.year) return `${a.day}–${b.day} ${a.mon} ${a.year}`;
  if (a.year === b.year) return `${a.day} ${a.mon} – ${b.day} ${b.mon} ${a.year}`;
  return `${a.day} ${a.mon} ${a.year} – ${b.day} ${b.mon} ${b.year}`;
}
/** Days the range spans (inclusive). */
export const spanDays = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
