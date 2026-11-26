'use client';

/**
 * Which students a report covers, by their class — Batch, Degree, Department, Section — the same four fields, in that order,
 * after Search in every report's filter card. Each one offers only what's left under the picks before it (2025–2029 →
 * its degrees → their departments → their sections), and a pick that no longer fits is dropped when one before it changes.
 * (The department is kept as `branch` in the data.)
 */
import { MultiSelect } from '@/components/ui';
import type { StudentRow } from './Grades';
import { Labelled } from './StudentReport';

export type ClassPicks = { degrees: string[]; branches: string[]; sections: string[]; batches: string[] };
export const NO_CLASS: ClassPicks = { degrees: [], branches: [], sections: [], batches: [] };

type Who = Pick<StudentRow, 'degree' | 'branch' | 'section' | 'batch'>;
const KEYS = [
  { pick: 'batches', of: (s: Who) => s.batch },
  { pick: 'degrees', of: (s: Who) => s.degree ?? null },
  { pick: 'branches', of: (s: Who) => s.branch },
  { pick: 'sections', of: (s: Who) => s.section },
] as const;

const distinct = (xs: Array<string | null | undefined>) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/** Whether a student is in the picked class (nothing picked: everyone). */
export const inClass = (s: Who, p: ClassPicks) => KEYS.every((k) => !p[k.pick].length || p[k.pick].includes(k.of(s) ?? ''));
export const classTouched = (p: ClassPicks) => KEYS.some((k) => p[k.pick].length > 0);
/** The picks in words, for a printed sheet's filter line: "2025–2029 · B.E. · CSE · Section A, B". */
export const classWords = (p: ClassPicks) => [p.batches.join(', '), p.degrees.join(', '), p.branches.join(', '), p.sections.length ? `Section ${p.sections.join(', ')}` : ''].filter(Boolean);

/** Each field's choices: what's left under the picks before it. */
function optionsOf(students: Who[], p: ClassPicks) {
  let pool = students;
  return KEYS.map((k) => {
    const options = distinct(pool.map(k.of));
    pool = pool.filter((s) => !p[k.pick].length || p[k.pick].includes(k.of(s) ?? ''));
    return options;
  });
}

/** Batch · Degree · Department · Section, for the students given. */
export function ClassFilters({ students, value, onChange }: { students: Who[]; value: ClassPicks; onChange: (v: ClassPicks) => void }) {
  const [batches, degrees, branches, sections] = optionsOf(students, value);
  // A change drops the picks after it that its new choices no longer hold.
  const set = (key: keyof ClassPicks, v: string[]) => {
    const next = { ...value, [key]: v };
    const opts = optionsOf(students, next);
    KEYS.forEach((k, i) => {
      const kept = next[k.pick].filter((x) => opts[i]!.includes(x));
      if (kept.length !== next[k.pick].length) next[k.pick] = kept;
    });
    onChange(next);
  };
  const field = (label: string, key: keyof ClassPicks, all: string, options: string[], word = (x: string) => x) => (
    <Labelled label={label} className="flex-[1_1_130px] sm:max-w-[180px]">
      <MultiSelect size="lg" label={label} allLabel={all} options={options.map((x) => ({ value: x, label: word(x) }))} value={value[key]} onChange={(v) => set(key, v)} />
    </Labelled>
  );
  return (
    <>
      {field('Batch', 'batches', 'All batches', batches!)}
      {field('Degree', 'degrees', 'All degrees', degrees!)}
      {field('Department', 'branches', 'All departments', branches!)}
      {field('Section', 'sections', 'All sections', sections!, (x) => `Section ${x}`)}
    </>
  );
}
