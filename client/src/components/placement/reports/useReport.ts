'use client';

/**
 * A Reports tab's filters: what's being picked (`f`) and what the shown report was generated with (`applied`). Nothing
 * is fetched until Generate; changing the batches fetches that batch set (cached), anything else filters locally.
 */
import { useMemo, useState } from 'react';
import { useDataset, type ClassFilters } from './data';

export function useReport<F extends ClassFilters>(empty: F, preset?: Partial<F> | null) {
  const start = preset ? { ...empty, ...preset } : empty;
  const [f, setF] = useState<F>(start);
  const [applied, setApplied] = useState<F | null>(preset ? start : null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(preset ? new Date() : null);
  const data = useDataset(applied ? applied.batches : null);
  const set = <K extends keyof F>(key: K) => (v: F[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const generate = () => {
    if (applied && applied.batches.join() === f.batches.join()) void data.refetch();
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const changed = useMemo(() => applied !== null && JSON.stringify(f) !== JSON.stringify(applied), [f, applied]);
  const filtering = useMemo(() => JSON.stringify(f) !== JSON.stringify(empty), [f, empty]);
  return {
    f,
    set,
    setF,
    applied,
    a: applied ?? empty,
    generatedAt,
    generate,
    reset: () => setF(empty),
    changed,
    filtering,
    data,
    ready: applied !== null && !!data.data,
    generating: applied !== null && data.isFetching,
  };
}
