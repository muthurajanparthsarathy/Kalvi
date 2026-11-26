/**
 * Business dates — whole days in the business timezone (IST, APP_TIMEZONE_DEFAULT), the one helper every contract
 * date goes through: today, a term's last day, days to renewal, billing periods.
 *
 * A business date is stored as UTC midnight of that day (Date.UTC(y, m, d)) — how subscriptions and invoices keep
 * their dates. Some older rows carry a time of day; `dateOf` reads any instant as the IST day it falls on, so
 * 24 Dec 08:51 UTC and 24 Dec 00:00 UTC are both 24 Dec.
 */
import { clock } from './clock.js';

const DAY = 86_400_000;

/** The IST calendar day an instant falls on, as UTC midnight of that day. */
export function dateOf(d: Date): Date {
  const [y, m, day] = new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, day!));
}

/** Today's business date (IST). */
export function today(): Date {
  return dateOf(clock.now());
}

/** "2026-11-26" — a business date as the API and the date inputs write it. */
export function ymd(d: Date): string {
  return dateOf(d).toISOString().slice(0, 10);
}

/** A "YYYY-MM-DD" string as a business date. */
export function fromYmd(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

export function addDays(d: Date, n: number): Date {
  return new Date(dateOf(d).getTime() + n * DAY);
}

/** Same day n months on (31 Jan + 1 month rolls into March, as invoice periods always have). */
export function addMonths(d: Date, n: number): Date {
  const x = dateOf(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, x.getUTCDate()));
}

/** The last day of a term of `months` starting on `start`: 26 Nov 2026 + 12 months → 25 Nov 2027. */
export function termEnd(start: Date, months: number): Date {
  return addDays(addMonths(start, months), -1);
}

/** Whole calendar days from `a` to `b` (IST days, not 24-hour blocks): 25 Nov → 26 Nov is 1 at any hour. */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((dateOf(b).getTime() - dateOf(a).getTime()) / DAY);
}

/** Days from today to a business date — 0 today, negative once it has passed. */
export function daysUntil(d: Date): number {
  return daysBetween(clock.now(), d);
}

/** Whole months from one date to another, for a term saved as start + last day (12, 24, 36). */
export function monthsBetween(start: Date, lastDay: Date): number {
  const a = dateOf(start);
  const b = addDays(lastDay, 1);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}
