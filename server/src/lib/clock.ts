import { env } from '../config/env.js';

/**
 * Business clock. Never call `new Date()` directly in business logic.
 * With DEMO_NOW set, "now" starts at DEMO_NOW when the process boots and
 * advances in real time, so ordering stays correct while dates match the
 * prototype's sample data.
 */
const bootReal = Date.now();
const demoBase = env.DEMO_NOW ? Date.parse(env.DEMO_NOW) : NaN;
if (env.DEMO_NOW && Number.isNaN(demoBase)) {
  throw new Error('DEMO_NOW is not a valid ISO date');
}

function part(tz: string, d: Date, opt: Intl.DateTimeFormatOptions): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opt }).format(d));
}

function nowMs(): number {
  return Number.isNaN(demoBase) ? Date.now() : demoBase + (Date.now() - bootReal);
}
function now(): Date {
  return new Date(nowMs());
}
function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

export const clock = {
  isDemo: !Number.isNaN(demoBase),
  timezone: env.APP_TIMEZONE_DEFAULT,
  nowMs,
  now,
  addDays,
  addHours(d: Date, hours: number): Date {
    return new Date(d.getTime() + hours * 3_600_000);
  },
  daysAgo(days: number): Date {
    return addDays(now(), -days);
  },
  fromNow(days: number): Date {
    return addDays(now(), days);
  },
  /** Whole days between two instants (b - a), floored. */
  daysBetween(a: Date, b: Date): number {
    return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
  },
  /** Calendar year in the given timezone. */
  year(tz: string = env.APP_TIMEZONE_DEFAULT, d: Date = now()): number {
    return part(tz, d, { year: 'numeric' });
  },
  /** Month 1..12 in the given timezone. */
  month(tz: string = env.APP_TIMEZONE_DEFAULT, d: Date = now()): number {
    return part(tz, d, { month: 'numeric' });
  },
};
