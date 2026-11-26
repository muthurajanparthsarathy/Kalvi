/**
 * Related filters for every Reports tab: pick a value in one filter and the others list only what still goes with it —
 * pick CSE and Section lists CSE's sections, Roll number CSE's students, Company the companies they went to — each
 * with how many rows it would leave. A filter's own choice doesn't narrow itself (any value within a filter, every
 * filter across), and a value already ticked stays listed so it can be unticked.
 */
import type { MultiOption } from '@/components/ui';

/** What a row carries for each filter (several values for multi-valued ones, e.g. a company's industries). */
export type FacetDefs<R> = Record<string, (row: R) => string | readonly string[] | null | undefined>;
/** The values picked in each filter. */
export type Picked = Record<string, readonly string[] | undefined>;
export type FacetCounts = Record<string, Map<string, number>>;

const valuesOf = (v: string | readonly string[] | null | undefined): readonly string[] => (v == null ? [] : typeof v === 'string' ? [v] : v);

/** For each filter, how many rows carry each value among the rows that pass every OTHER filter. */
export function facetCounts<R>(rows: readonly R[], defs: FacetDefs<R>, picked: Picked): FacetCounts {
  const keys = Object.keys(defs);
  const out: FacetCounts = Object.fromEntries(keys.map((k) => [k, new Map<string, number>()]));
  for (const row of rows) {
    const vals: Record<string, readonly string[]> = {};
    let failed: string | null = null;
    let fails = 0;
    for (const k of keys) {
      vals[k] = valuesOf(defs[k]!(row));
      const p = picked[k];
      if (p?.length && !vals[k]!.some((v) => p.includes(v))) {
        fails++;
        failed = k;
        if (fails > 1) break;
      }
    }
    if (fails > 1) continue;
    // A row that fails only filter k still counts for k's options (picking one of them would bring it in).
    for (const k of keys) {
      if (fails === 1 && failed !== k) continue;
      for (const v of new Set(vals[k])) out[k]!.set(v, (out[k]!.get(v) ?? 0) + 1);
    }
  }
  return out;
}

/** Options left by the other filters, with their counts; ticked ones stay (count 0) so they can be unticked. Unknown counts leave the list as it is. */
export function narrow(options: readonly MultiOption[], counts: Map<string, number> | undefined, picked: readonly string[] = []): MultiOption[] {
  if (!counts) return [...options];
  return options.filter((o) => counts.has(o.value) || picked.includes(o.value)).map((o) => ({ ...o, count: counts.get(o.value) ?? 0 }));
}

/** Ticked values the other filters now leave out stay listed (no count), so they can be unticked. */
export function keepPicked(options: readonly MultiOption[], picked: readonly string[], labelOf: (v: string) => string = (v) => v): MultiOption[] {
  const missing = picked.filter((v) => !options.some((o) => o.value === v));
  return missing.length ? [...options, ...missing.map((value) => ({ value, label: labelOf(value) }))] : [...options];
}

/** Options straight from the rows (value → label), A–Z (numbers in order), counted the same way. */
export function optionsFrom(counts: Map<string, number> | undefined, labelOf: (v: string) => string = (v) => v, hintOf?: (v: string) => string | undefined): MultiOption[] {
  return [...(counts?.keys() ?? [])]
    .sort((a, b) => labelOf(a).localeCompare(labelOf(b), undefined, { numeric: true }))
    .map((value) => ({ value, label: labelOf(value), hint: hintOf?.(value), count: counts!.get(value) ?? 0 }));
}
