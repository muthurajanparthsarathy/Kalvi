/** Helpers for a module's platform insights (see `platformInsights` on the manifest). */
import { clock } from '../../lib/clock.js';
import { logger } from '../../lib/logger.js';
import { registry } from './registry.js';
import type { ModuleManifest, PlatformInsights, PlatformInsightsQuery } from './types.js';

/** The window the platform's charts read: the last `n` days (YYYY-MM-DD in the platform timezone, oldest first). */
export function insightWindow(now: Date, n = 30) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayKey = (d: Date) => fmt.format(d);
  const days = Array.from({ length: n }, (_, i) => dayKey(clock.addDays(now, i - (n - 1))));
  return { days, dayKey };
}

/**
 * Every subscribable module with its insights for the query (null when the module reports none yet). One that fails is
 * marked `failed` and logged; the others still load.
 */
export async function collectInsights(q: PlatformInsightsQuery): Promise<Array<{ module: ModuleManifest; insights: PlatformInsights | null; failed: boolean }>> {
  const mods = registry.modules().filter((m) => !m.core);
  return Promise.all(
    mods.map(async (m) => {
      if (!m.platformInsights) return { module: m, insights: null, failed: false };
      try {
        return { module: m, insights: await m.platformInsights(q), failed: false };
      } catch (err) {
        logger.error({ err, module: m.key, collegeId: q.collegeId }, 'platform insights failed');
        return { module: m, insights: null, failed: true };
      }
    }),
  );
}

/** Count each date into the query's days; dates outside the window are left out. */
export function perDay(q: PlatformInsightsQuery, dates: Date[]): number[] {
  const at = new Map(q.days.map((d, i) => [d, i]));
  const out = q.days.map(() => 0);
  for (const d of dates) {
    const i = at.get(q.dayKey(d));
    if (i != null) out[i] = (out[i] ?? 0) + 1;
  }
  return out;
}

/** groupBy rows ({ collegeId, _count._all }) → a count per college id. */
export function countByCollege(rows: Array<{ collegeId: string | null; _count: { _all: number } }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) if (r.collegeId) out[r.collegeId] = (out[r.collegeId] ?? 0) + r._count._all;
  return out;
}

export const totalOf = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
