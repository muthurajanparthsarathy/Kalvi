const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(d);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { day: get('day'), month: get('month'), year: get('year') };
}

/** "1 Oct" / "01 Oct" / "1 Oct 2026" — fixed 3-letter months (Intl gives "Sept" in en-GB). */
export function dayMonth(d: Date, tz = 'Asia/Kolkata', pad = false) {
  const { day, month } = parts(d, tz);
  return `${pad ? String(day).padStart(2, '0') : day} ${MONTHS[month - 1]}`;
}
export function dayMonthYear(d: Date, tz = 'Asia/Kolkata') {
  const { day, month, year } = parts(d, tz);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}
