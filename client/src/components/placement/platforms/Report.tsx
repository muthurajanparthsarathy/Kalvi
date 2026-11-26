'use client';

/**
 * Coding platforms → Report: the list of students, made like every other report: Generate report, the figures, a
 * grouped table with a pager, then Preview to pick columns, print or download (the same Print preview). A student has
 * one row; each site keeps its own column in its own unit, and each coding filter that's on adds a column of its number.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Skeleton } from '@/components/ui';
import { GroupTable, Prompt, ReportFoot, type GroupRow } from '@/components/placement/reports/Frame';
import { printData, type Structure } from '@/components/placement/reports/data';
import reports from '@/components/placement/reports/reports.module.css';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { CODING_COLUMNS, CODING_META, codingValue, relDay, type CodingPlatform } from '@/lib/coding';
import { levelReadings } from '@/lib/codingFilter';
import { cx, fmt } from '@/lib/format';
import { useMe } from '@/lib/session';
import { activeDaysOf, activeIn30, bestRating, bestSolved, filterWords, GROUP_LABEL, hasProfile, languagesOf, lineOn, matcher, NO_FILTERS, sitesIn, students, type CodingDataset, type CodingStudent, type Filters } from './data';
import { useStudentTable } from './table';
import styles from './platforms.module.css';

const registrationLink = (x: CodingStudent) => <Link href={`/placement/registrations/${x.userId}#coding`} className={reports.link}>{x.name}</Link>;

export function CodingReport({ data, loading, f, applied, generatedAt, filtering, now, structure, onReset, onGenerate }: { data: CodingDataset | undefined; loading: boolean; f: Filters; applied: Filters | null; generatedAt: Date | null; filtering: boolean; now: number; structure: Structure | undefined; onReset: () => void; onGenerate: () => void }) {
  const { data: me } = useMe();
  const [preview, setPreview] = useState(false);
  const a = applied ?? NO_FILTERS;
  const changed = useMemo(() => applied !== null && JSON.stringify(f) !== JSON.stringify(applied), [f, applied]);
  const sites = sitesIn(a);
  const { sort, onSort, parts, columns, repeated, compare, lineHeads, lineCells } = useStudentTable(a, now, registrationLink, a.groupBy !== 'department' && a.groupBy !== 'section');
  const rows = useMemo(() => {
    const match = matcher(a, now);
    return applied ? (data?.students ?? []).filter((x) => match(x)) : [];
  }, [applied, a, data, now]);

  // ── Groups ──
  const grouped = a.groupBy !== 'none';
  const groups = useMemo(() => {
    const groupOf = (x: CodingStudent): { key: string; label: string; sub: string } => {
      switch (a.groupBy) {
        case 'department': return { key: x.departmentId || x.department, label: x.department, sub: x.degree };
        case 'section': return { key: `${x.batchId}|${x.departmentId}|${x.sectionId}`, label: `${x.department} · ${x.section === '—' ? 'No section' : x.section}`, sub: `${x.degree} · ${x.batch}` };
        case 'batch': return { key: x.batchId, label: x.batch, sub: x.degree };
        case 'degree': return { key: x.degreeId, label: x.degree, sub: '' };
        default: return { key: x.userId, label: '', sub: '' };
      }
    };
    const map = new Map<string, { key: string; label: string; sub: string; rows: CodingStudent[] }>();
    for (const x of rows) {
      const g = groupOf(x);
      const cur = map.get(g.key) ?? { ...g, rows: [] };
      cur.rows.push(x);
      map.set(g.key, cur);
    }
    const list = [...map.values()];
    list.forEach((g) => g.rows.sort(compare));
    return a.groupBy === 'none' ? list.sort((p, q) => compare(p.rows[0]!, q.rows[0]!)) : list.sort((p, q) => p.label.localeCompare(q.label, undefined, { numeric: true }));
  }, [rows, a.groupBy, compare]);

  // Kept between renders: the table goes back to page 1 when its rows change.
  const tableRows = useMemo<GroupRow[]>(
    () =>
      groups.map((g) => ({
        key: g.key,
        cells: grouped ? [<span key="g" className={reports.stack}><b className={reports.strong}>{g.label}</b><span className={reports.sub}>{[g.sub, students(g.rows.length)].filter(Boolean).join(' · ')}</span></span>] : [],
        lines: g.rows.map((x) => ({ key: x.userId, cells: lineCells(x) })),
      })),
    [groups, grouped, lineCells],
  );

  // ── Figures ──
  const profiles = rows.filter((x) => hasProfile(x, sites)).length;
  const active = rows.filter((x) => activeIn30(x, sites)).length;
  const highest = rows.reduce((m, x) => Math.max(m, bestSolved(x, sites) ?? 0), 0);
  const rating = rows.reduce((m, x) => Math.max(m, bestRating(x, sites) ?? 0), 0);

  // ── Print ──
  const spec = useMemo<ReportSpec>(() => {
    const single = (site: CodingPlatform) => a.coding.sites?.length === 1 && a.coding.sites[0] === site;
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      ...(grouped ? [{ key: 'group', label: GROUP_LABEL[a.groupBy], section: 'Group', level: 'group' as const, on: true }] : []),
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line' },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: a.groupBy !== 'department' && a.groupBy !== 'section' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: a.groupBy !== 'batch' },
      { key: 'section', label: 'Section', section: 'Student', level: 'line', on: a.groupBy !== 'section' },
      ...parts.map((p): FieldDef => ({ key: `part_${p.key}`, label: p.column, section: 'Filters', level: 'line', num: true, on: true })),
      // One number in one unit per column, read from the students' public profiles.
      ...CODING_COLUMNS.filter((c) => !repeated.has(c.key)).map((c): FieldDef => ({ key: `coding_${c.key}`, label: c.label, section: 'Coding', level: 'line', num: true, on: columns.includes(c) })),
      { key: 'last', label: 'Last solved', section: 'Coding', level: 'line', on: true },
      { key: 'lastOn', label: 'Last solved on', section: 'Coding', level: 'line' },
      { key: 'lc_easy', label: 'LeetCode easy', section: 'LeetCode', level: 'line', num: true, on: single('leetcode') },
      { key: 'lc_medium', label: 'LeetCode medium', section: 'LeetCode', level: 'line', num: true, on: single('leetcode') },
      { key: 'lc_hard', label: 'LeetCode hard', section: 'LeetCode', level: 'line', num: true, on: single('leetcode') },
      { key: 'lc_rating', label: 'LeetCode rating', section: 'LeetCode', level: 'line', num: true, on: single('leetcode') },
      { key: 'cf_rank', label: 'Codeforces rank', section: 'Codeforces', level: 'line', on: single('codeforces') },
      { key: 'cf_solved', label: 'Codeforces solved', section: 'Codeforces', level: 'line', num: true, on: single('codeforces') },
      { key: 'cc_stars', label: 'CodeChef stars', section: 'CodeChef', level: 'line', on: single('codechef') },
      { key: 'hr_solved', label: 'HackerRank solved', section: 'HackerRank', level: 'line', num: true, on: single('hackerrank') },
      { key: 'cw_rank', label: 'Codewars rank', section: 'Codewars', level: 'line', on: single('codewars') },
      { key: 'gfg_score', label: 'GeeksforGeeks score', section: 'GeeksforGeeks', level: 'line', num: true, on: single('gfg') },
      { key: 'languages', label: 'Languages', section: 'Coding', level: 'line' },
      { key: 'usernames', label: 'Usernames', section: 'Coding', level: 'line' },
      { key: 'email', label: 'Email', section: 'Contact', level: 'line' },
      { key: 'phone', label: 'Phone', section: 'Contact', level: 'line' },
    ];
    const noun = GROUP_LABEL[a.groupBy].toLowerCase() || 'student';
    // Each set of filter columns remembers its own choice of columns.
    return { id: ['coding-platforms', a.groupBy, a.coding.sites?.join('-') ?? 'all', ...parts.map((p) => p.key)].join('.'), fields, layout: { title: 'Coding platforms report', signatory: 'Placement Officer', orientation: 'landscape' }, filename: 'coding-platforms-report', groupNoun: [noun, `${noun}s`], lineNoun: ['student', 'students'], empty: 'No students match these filters.', nameKey: grouped ? 'group' : 'name' };
  }, [a.groupBy, a.coding.sites, grouped, parts, columns, repeated]);
  let sno = 0;
  const printGroups: ReportGroup[] = groups.map((g) => ({
    key: g.key,
    head: { group: g.label },
    lines: g.rows.map((x): Record<string, Cell> => {
      const level = (name: string) => levelReadings(x, name, ['leetcode'])[0]?.value ?? null;
      return {
        sno: ++sno,
        roll: x.roll,
        name: x.name,
        degree: x.degree,
        department: x.department,
        batch: x.batch,
        section: x.section,
        ...Object.fromEntries(parts.map((p) => [`part_${p.key}`, p.value(x)])),
        ...Object.fromEntries(CODING_COLUMNS.map((c) => [`coding_${c.key}`, c.key === 'active' ? activeDaysOf(x, a.coding.sites) : codingValue(x.coding, c.key)])),
        last: x.coding?.lastSolvedAt ? relDay(x.coding.lastSolvedAt, now) : null,
        lastOn: x.coding?.lastSolvedOn ?? null,
        lc_easy: level('Easy'),
        lc_medium: level('Medium'),
        lc_hard: level('Hard'),
        lc_rating: lineOn(x, 'leetcode')?.rating ?? null,
        cf_rank: lineOn(x, 'codeforces')?.ratingLabel ?? null,
        cf_solved: lineOn(x, 'codeforces')?.solved ?? null,
        cc_stars: lineOn(x, 'codechef')?.ratingLabel ?? null,
        hr_solved: lineOn(x, 'hackerrank')?.solved ?? null,
        cw_rank: lineOn(x, 'codewars')?.ratingLabel ?? null,
        gfg_score: lineOn(x, 'gfg')?.rating ?? null,
        languages: languagesOf(x).join(', ') || null,
        usernames: (x.coding?.platforms ?? []).map((l) => `${CODING_META[l.platform].short} ${l.handle}`).join(', ') || null,
        email: x.email,
        phone: x.phone,
      };
    }),
  }));
  const print = printData(me, 'Coding platforms report', filterWords(a, structure), students(rows.length), [['Students', rows.length], ['Coding profiles', profiles], ['Active in 30 days', active], ['Highest solved', highest || null], ['Best rating', rating || null]], printGroups, fmt.dayTime(generatedAt ?? new Date()));

  const ready = !!applied && !!data;
  return (
    <>
      <ReportFoot applied={!!applied} changed={changed} filtering={filtering} generating={loading} ready={ready} onReset={onReset} onPreview={() => setPreview(true)} onGenerate={onGenerate} hint="Each site keeps its own numbers; they are never added together." />

      {!applied ? (
        <Prompt title="Generate a coding report" onGenerate={onGenerate}>
          Any list of students by their coding profiles. For example: LeetCode only, by department; 100 or more Array problems; active on 10 of the last 30 days; usernames not found. Combine any filters and group it any way.
        </Prompt>
      ) : !ready ? (
        <div className={reports.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <>
          <div className={reports.figures}>
            <div className={reports.figure}><span>Students</span><b>{fmt.int(rows.length)}</b><small>{fmt.int(profiles)} with a coding profile</small></div>
            <div className={cx(reports.figure, reports.figureOk)}><span>Active in 30 days</span><b>{fmt.int(active)}</b><small>{profiles ? `${Math.round((active / profiles) * 100)}% of profiles` : 'no profiles'}</small></div>
            <div className={reports.figure}><span>Highest solved</span><b>{highest ? fmt.int(highest) : '—'}</b><small>on any one site</small></div>
            <div className={reports.figure}><span>Best rating</span><b>{rating ? fmt.int(rating) : '—'}</b><small>any contest site</small></div>
          </div>
          <div className={styles.fullHeads}>
            <GroupTable label="Coding platforms report" groupHeads={grouped ? [{ label: GROUP_LABEL[a.groupBy] }] : []} lineHeads={lineHeads} rows={tableRows} numbering="line" noun={grouped ? ['group', 'groups'] : ['student', 'students']} minWidth={1100} sort={sort} onSort={onSort} />
          </div>
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={spec} />
    </>
  );
}
