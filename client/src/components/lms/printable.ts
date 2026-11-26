/**
 * An LMS table on the college's own report page. Every LMS print goes through the shared preview
 * (components/reports/PrintPreview) — the one Placement and People use — so a printed mark sheet, attendance report or
 * course report comes out on the same letterhead, with the same column chooser, page layout, branding and watermark,
 * and the college's settings behind all of them.
 *
 * A table here is flat: one group whose lines are its rows. `printable` turns a column list and those rows into the
 * `spec` and `data` the preview wants, so a call site says what its columns are and hands over its rows.
 */
import { fmt } from '@/lib/format';
import type { Cell, ReportData, ReportGroup, ReportSpec } from '@/components/reports/model';

/**
 * One column of a printed LMS table. `num` right-aligns it. `w` is how much of the page's width it wants beside the
 * others — a name or a question needs room a one-digit rating doesn't. A table that sets none is measured as before.
 */
export type PrintColumn = { key: string; label: string; num?: boolean; w?: number };

export type PrintableInput = {
  /** Where this table's column choice is remembered, e.g. "lms-attendance-report". */
  id: string;
  /** Raised when its columns change, so a column choice saved before is set aside (ReportSpec.fieldsVersion). */
  fieldsVersion?: number;
  /** The heading on the page, e.g. "CS3492 — student progress". */
  title: string;
  columns: PrintColumn[];
  rows: Array<Record<string, Cell>>;
  /** What was filtered when it was read — shown under the title. */
  filters?: string;
  /** "60 students", "8 exercises". */
  counts: string;
  /** The figures above the table. */
  summary?: Array<[string, Cell]>;
  /** Download name, without the date. */
  filename: string;
  /** What one row is: ["student", "students"]. */
  rowNoun: [string, string];
  /** Shown when nothing matches. */
  empty: string;
  /** Drawn bold, and repeated with "contd." when a group carries over a page. */
  nameKey?: string;
  college?: { name?: string; initials?: string; brandColor?: string; code?: string; academicYear?: string } | null;
  /** The line under the college's name — the course it is for, say. */
  meta?: string;
  /** Who signs, when Report settings leaves the caption blank. */
  signatory?: string;
  /** Portrait unless it has enough columns to need the width; override to force one. */
  orientation?: 'portrait' | 'landscape';
  /** Group by these columns: rows next to each other with the same values in all of them form a group, and those
   * columns are merged down it. Without it the table is one flat list. Sort the rows by them first. */
  group?: string[];
  /** What one group is, when grouped: ["class", "classes"]. */
  groupNoun?: [string, string];
};

/** The `spec` and `data` the shared preview takes, from one flat table. */
export function printable(x: PrintableInput): { spec: ReportSpec; data: ReportData } {
  return {
    spec: {
      id: x.id,
      fieldsVersion: x.fieldsVersion,
      fields: x.columns.map((c) => ({ key: c.key, label: c.label, section: 'Columns', level: x.group?.includes(c.key) ? ('group' as const) : ('line' as const), num: c.num, w: c.w, on: true })),
      layout: { title: x.title, signatory: x.signatory ?? 'Head of the department', orientation: x.orientation ?? (x.columns.length > 8 ? 'landscape' : 'portrait'), flat: !x.group?.length },
      filename: x.filename,
      groupNoun: x.group?.length ? (x.groupNoun ?? ['group', 'groups']) : x.rowNoun,
      lineNoun: x.rowNoun,
      empty: x.empty,
      ...(x.nameKey ? { nameKey: x.nameKey } : {}),
    },
    data: {
      title: x.title,
      filters: x.filters ?? '',
      counts: x.counts,
      generated: fmt.dayTime(new Date()),
      college: {
        name: x.college?.name ?? 'Kalvi',
        initials: x.college?.initials ?? 'K',
        brandColor: x.college?.brandColor ?? '#17181b',
        code: x.college?.code ?? '',
        meta: [x.meta, x.college?.academicYear && `AY ${x.college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: x.summary ?? [],
      // Flat: one group with no group columns, so nothing is merged down the page. Grouped: a group per run of rows
      // sharing the group columns' values, merged down it.
      groups: x.group?.length ? groupRows(x.rows, x.group) : [{ key: x.id, head: {}, lines: x.rows }],
    },
  };
}

/** Consecutive rows with the same values in `keys`, as report groups whose head holds those values. */
function groupRows(rows: Array<Record<string, Cell>>, keys: string[]): ReportGroup[] {
  const out: ReportGroup[] = [];
  for (const r of rows) {
    const key = JSON.stringify(keys.map((k) => r[k] ?? null));
    let g = out[out.length - 1];
    if (!g || g.key !== key) out.push((g = { key, head: Object.fromEntries(keys.map((k) => [k, r[k] ?? '—'])), lines: [] }));
    g.lines.push(r);
  }
  return out;
}
