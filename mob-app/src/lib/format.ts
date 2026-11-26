/** Dates and times the way the web app shows them: "12 Oct", "Today", "2:30 PM". */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
/** Today as YYYY-MM-DD on this phone. */
export const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parts = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { y: y!, m: m!, d: d! };
};
export const day = (iso: string) => {
  const p = parts(iso);
  return `${p.d} ${MONTHS[p.m - 1]}`;
};
/** "12 Mar 2004" — dates where the year matters (birth, certificates). */
export const fullDay = (iso: string) => {
  const p = parts(iso);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
};
export const dayNum = (iso: string) => String(parts(iso).d);
export const month = (iso: string) => MONTHS[parts(iso).m - 1]!;
export const daysUntil = (iso: string, today = todayIso()) => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
/** "Today", "Tomorrow", "In 3 days", "12 Oct". */
export const when = (iso: string) => {
  const n = daysUntil(iso);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 7 ? `In ${n} days` : day(iso);
};
/** "14:30" → "2:30 PM". */
export const clock = (hhmm?: string | null) => {
  const m = hhmm ? /^(\d{1,2}):(\d{2})/.exec(hhmm) : null;
  if (!m) return '';
  const h = Number(m[1]) % 24;
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};
export const clockRange = (a?: string | null, b?: string | null) => (a ? `${clock(a)}${b ? ` – ${clock(b)}` : ''}` : '');
/** "3h ago", "Yesterday", "12 Oct". */
export const ago = (iso: string, now = Date.now()) => {
  const s = (now - Date.parse(iso)) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 172800) return 'Yesterday';
  return day(new Date(iso).toISOString());
};
export const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 17 ? 'Good afternoon' : 'Good evening');
export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;
