'use client';

/**
 * The student table both lists share (Student analytics and Report): each site's own column in its own unit, only the
 * picked platforms, and a column for each coding filter that's on. Click a heading to sort; left alone, the first
 * filter's number comes first, highest first, else the roll number.
 */
import { useCallback, useMemo, type ReactNode } from 'react';
import { useTableSort } from '@/components/placement/drives/workspace/shared';
import type { Head } from '@/components/placement/reports/Frame';
import { summary } from '@/components/placement/reports/data';
import reports from '@/components/placement/reports/reports.module.css';
import { CODING_COLUMNS, CODING_META, codingCell, codingValue, relDay, type CodingColumn, type CodingPlatform } from '@/lib/coding';
import { codingParts, type CodingPart } from '@/lib/codingFilter';
import { cx } from '@/lib/format';
import { activeDaysOf, type CodingStudent, type Filters } from './data';

/** Under each site's name in the table's heading. */
const UNIT: Record<CodingColumn, string> = { leetcode: 'solved', codeforces: 'rating', codechef: 'rating', hackerrank: 'badges', codewars: 'katas', gfg: 'solved', active: 'of the last 30' };
const labelOf = (k: CodingColumn) => (k === 'active' ? 'Active days' : CODING_META[k].name);

/** A filter's column: a site's score and Active days read like the site's own column. */
function partHead(p: CodingPart): Head {
  const own = p.key.startsWith('score:') ? (p.key.slice(6) as CodingColumn) : p.key === 'active' ? 'active' : null;
  return own ? { label: labelOf(own), sub: UNIT[own], num: true, sortKey: p.key } : { label: p.column, num: true, sortKey: p.key };
}

/** Active days on the picked sites only. */
function activeCell(x: CodingStudent, sites: CodingPlatform[]) {
  const days = activeDaysOf(x, sites);
  const names = summary(sites, (v) => CODING_META[v as CodingPlatform].name);
  return days == null ? { text: '—', muted: true, title: `No daily activity from ${names}` } : { text: `${days} / 30`, muted: false, title: `Active on ${days} of the last 30 days on ${names}` };
}

/** `nameOf` draws the student's name (a link, or a button that opens their details); keep it the same between renders. */
export function useStudentTable(a: Filters, now: number, nameOf: (x: CodingStudent) => ReactNode, showDepartment: boolean) {
  const { sort, toggle: onSort } = useTableSort({ key: 'roll', dir: 'asc' });
  const sites = a.coding.sites;
  const parts = useMemo(() => codingParts(a.coding), [a.coding]);
  // A filter's own column already shows these numbers, so the site's column isn't repeated beside it.
  const repeated = useMemo(() => {
    const on = new Set(parts.map((p) => p.key));
    const only = sites?.length === 1 ? sites[0] : null;
    return new Set(CODING_COLUMNS.filter((c) => on.has(`score:${c.key}`) || (c.key === 'active' && on.has('active')) || (c.key === only && !!c.metric && on.has(c.metric))).map((c) => c.key));
  }, [parts, sites]);
  const columns = useMemo(() => CODING_COLUMNS.filter((c) => !repeated.has(c.key) && (c.key === 'active' || !sites || sites.includes(c.key as CodingPlatform))), [sites, repeated]);

  const compare = useMemo(() => {
    const byRoll = (p: CodingStudent, q: CodingStudent) => p.roll.localeCompare(q.roll, undefined, { numeric: true }) || p.name.localeCompare(q.name);
    const first = parts[0];
    if (sort.key === 'roll' && sort.dir === 'asc') return first ? (p: CodingStudent, q: CodingStudent) => (first.value(q) ?? -1) - (first.value(p) ?? -1) || byRoll(p, q) : byRoll;
    if (sort.key === 'roll') return (p: CodingStudent, q: CodingStudent) => byRoll(q, p);
    const dir = sort.dir === 'asc' ? 1 : -1;
    const value = (x: CodingStudent): number | null => {
      if (sort.key === 'last') return x.coding?.lastSolvedAt ? Date.parse(x.coding.lastSolvedAt) : null;
      if (sort.key === 'coding:active') return activeDaysOf(x, sites);
      if (sort.key.startsWith('coding:')) return codingValue(x.coding, sort.key.slice(7) as CodingColumn);
      return parts.find((p) => p.key === sort.key)?.value(x) ?? null;
    };
    return (p: CodingStudent, q: CodingStudent) => {
      const u = value(p);
      const v = value(q);
      if (u == null || v == null) return u == null && v == null ? byRoll(p, q) : u == null ? 1 : -1;
      return (u - v) * dir || byRoll(p, q);
    };
  }, [sort, parts, sites]);

  const lineHeads = useMemo<Head[]>(
    () => [
      { label: 'Student', sub: 'Roll no.', sortKey: 'roll', width: 190 },
      showDepartment ? { label: 'Degree · Dept', sub: 'Batch · Section' } : { label: 'Batch', sub: 'Section' },
      ...parts.map(partHead),
      ...columns.map((c): Head => ({ label: labelOf(c.key), sub: UNIT[c.key], num: true, sortKey: `coding:${c.key}` })),
      { label: 'Last solved', sortKey: 'last' },
    ],
    [parts, columns, showDepartment],
  );

  const lineCells = useCallback(
    (x: CodingStudent) => [
      <span key="s" className={reports.stack}>
        {nameOf(x)}
        <span className={cx(reports.sub, reports.mono)}>{x.roll || 'No roll number'}</span>
      </span>,
      showDepartment ? (
        <span key="p" className={reports.stack}><span>{x.degree} · {x.department}</span><span className={cx(reports.sub, reports.nowrap)}>{x.batch} · {x.section}</span></span>
      ) : (
        <span key="p" className={reports.stack}><span className={reports.nowrap}>{x.batch}</span><span className={reports.sub}>Section {x.section}</span></span>
      ),
      ...parts.map((p) => {
        const v = p.value(x);
        return v == null ? <span key={p.key} className={reports.none}>—</span> : <b key={p.key} className={reports.strong} title={p.title(x)}>{p.cell(v)}</b>;
      }),
      ...columns.map((c) => {
        const cell = c.key === 'active' && sites ? activeCell(x, sites) : codingCell(x.coding, c.key);
        return <span key={c.key} title={cell.title} className={cx(reports.nowrap, cell.muted && reports.none)}>{cell.text}</span>;
      }),
      x.coding?.lastSolvedAt ? (
        <span key="l" className={reports.stack}><span className={reports.nowrap}>{relDay(x.coding.lastSolvedAt, now)}</span>{x.coding.lastSolvedOn && <span className={reports.sub}>{x.coding.lastSolvedOn}</span>}</span>
      ) : (
        <span key="l" className={reports.none}>—</span>
      ),
    ],
    [parts, columns, sites, now, nameOf, showDepartment],
  );

  return { sort, onSort, parts, columns, repeated, compare, lineHeads, lineCells };
}
