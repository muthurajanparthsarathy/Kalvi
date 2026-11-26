/** Formatting helpers — Indian grouping, short dates, relative times. */
const TZ = 'Asia/Kolkata';

/** Today as a business date in IST, "2026-11-26" — what a date input's default and its max should be (not UTC). */
export function todayIso(tz = TZ): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(iso: string | Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(new Date(iso));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { day: get('day'), month: get('month'), year: get('year') };
}

export const fmt = {
  int: (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('en-IN')),
  inr: (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`),
  inrShort(n: number | null | undefined): string {
    if (n == null) return '—';
    if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
    if (n >= 1e5) return `₹${(n / 1e5).toFixed(n >= 1e6 ? 1 : 2)} L`;
    return fmt.inr(n);
  },
  pct: (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`,
  /** 1 Oct */
  day: (iso: string | Date | null | undefined, tz = TZ) => {
    if (!iso) return '—';
    const p = parts(iso, tz);
    return `${p.day} ${MONTHS[p.month - 1]}`;
  },
  /** 01 Oct (mono columns) */
  dayPad: (iso: string | Date, tz = TZ) => {
    const p = parts(iso, tz);
    return `${String(p.day).padStart(2, '0')} ${MONTHS[p.month - 1]}`;
  },
  /** 30 Sep 2027 */
  date: (iso: string | Date | null | undefined, tz = TZ) => {
    if (!iso) return '—';
    const p = parts(iso, tz);
    return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
  },
  /** 1 Oct, 2:06 PM */
  dayTime: (iso: string | Date | null | undefined, tz = TZ): string => (iso ? `${fmt.day(iso, tz)}, ${fmt.time12(iso, tz)}` : '—'),
  /** 2:06 PM */
  time12: (iso: string | Date, tz = TZ) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz }).format(new Date(iso)),
  /** 14:06 */
  time: (iso: string | Date, tz = TZ) =>
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date(iso)),
  /** Thursday, 1 October */
  longDay: (iso: string | Date, tz = TZ) =>
    `${new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: tz }).format(new Date(iso))}, ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: tz }).format(new Date(iso))}`,
  /** "Now", "20m", "3h", "1d" relative to `now` */
  ago(iso: string | Date | null | undefined, now: string | Date): string {
    if (!iso) return '—';
    const s = (new Date(now).getTime() - new Date(iso).getTime()) / 1000;
    if (s < 120) return 'Now';
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
    return fmt.day(iso);
  },
  days(n: number) {
    return `${n} day${n === 1 ? '' : 's'}`;
  },
  /** A time of day kept as "HH:MM" → "2:30 PM" ('' stays ''). */
  clock(hhmm: string | null | undefined): string {
    const m = hhmm ? /^(\d{1,2}):(\d{2})/.exec(hhmm) : null;
    if (!m) return hhmm ?? '';
    const h = Number(m[1]) % 24;
    return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
  },
  /** "10:00 AM – 11:30 AM", or just the start when there's no end. */
  clockRange(start: string | null | undefined, end: string | null | undefined): string {
    return start ? `${fmt.clock(start)}${end ? ` – ${fmt.clock(end)}` : ''}` : '';
  },
  plural(n: number, one: string, many?: string) {
    return `${fmt.int(n)} ${n === 1 ? one : many ?? `${one}s`}`;
  },
  initials(name: string) {
    const w = name.replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, '').replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter(Boolean);
    return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase();
  },
  greeting(iso: string, tz = TZ) {
    const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(new Date(iso)));
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  },
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
