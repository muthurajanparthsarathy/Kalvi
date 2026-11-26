'use client';

/**
 * Coding platforms → Dashboard: every student at a glance, as charts: a card per platform, the headline numbers, what
 * stands out, pies of the parts of a whole, activity over time, problem types and each platform's own standing. There
 * are no filters here: the platform cards are for viewing, and clicking a slice or a bar opens Student analytics with
 * those students. Each site
 * keeps its own unit: numbers from different sites are never added, and "solved" is a student's highest on any one site.
 */
import Link from 'next/link';
import { useMemo } from 'react';
import { Button, PersonPhoto } from '@/components/ui';
import { ACCENT, ChartCard, ChartEmpty, Columns, foldParts, RowTable, type ChartColumn, type SharePart } from '@/components/ui/charts';
import { Gauge, Heatmap, LineChart, NEUTRAL, Pie, StackedBars } from '@/components/ui/viz';
import { PlatformMark } from '@/components/placement/coding/parts';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { CODING_COLUMNS, CODING_META, CODING_PLATFORMS, codingCell, metricLabel, relDay, type CodingPlatform } from '@/lib/coding';
import { hasSite, LEVEL_ONLY_ON, LEVEL_ORDER, levelReadings, NO_CODING_FILTER, spread, TOPIC_SITES, topicReadings, type CodingFilterValue } from '@/lib/codingFilter';
import { cx, fmt } from '@/lib/format';
import { activeDaysOf, activeIn30, bestRating, bestSolved, hasProfile, languagesOf, lineOn, PROFILE_LABEL, profileState, RECENCY_LABEL, RECENCY_ORDER, recencyOf, students, type CodingStudent, type Filters, type ProfileState } from './data';
import styles from './platforms.module.css';

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const sites = CODING_PLATFORMS;
/** A working level in a problem type, not just one problem. */
const WORKING = 10;
/** The types every student is expected to know: the weakest of these is worth a mention. */
const CORE = ['Array', 'String', 'Hash Table', 'Linked List', 'Stack', 'Tree', 'Graph', 'Binary Search', 'Greedy', 'Dynamic Programming', 'Recursion'];
/** Ordered bands read in one hue, light to dark; "none" stays out of the ramp. */
const NONE = '#dadce0';
const RAMP = ['#a9cdc1', '#6fa898', '#38806f', '#1d5d52', '#123f37'] as const;
const STATE_COLOR: Record<ProfileState, string> = { ok: ACCENT, not_found: '#e34948', waiting: '#eda100', none: NONE };
const STUDENT: [string, string] = ['student', 'students'];
/** Every student with a username, whatever its status. */
const HAS_USERNAME: ProfileState[] = ['ok', 'not_found', 'waiting'];

type Edge = [label: string, from: number, to: number];
const SOLVED_BINS: Edge[] = [['None yet', 0, 1], ['1–24', 1, 25], ['25–49', 25, 50], ['50–99', 50, 100], ['100–199', 100, 200], ['200 and up', 200, Infinity]];
/** Highest first: the bar's percentage is its first part, so it reads as "% with 100 or more". */
const DEPARTMENT_BINS: Edge[] = [['100 and up', 100, Infinity], ['50–99', 50, 100], ['25–49', 25, 50], ['1–24', 1, 25], ['None yet', 0, 1]];
const DEPARTMENT_COLORS = [RAMP[3], RAMP[2], RAMP[1], RAMP[0], NEUTRAL];
const ACTIVE_BINS: Edge[] = [['None', 0, 1], ['1–4', 1, 5], ['5–9', 5, 10], ['10–19', 10, 20], ['20–30', 20, Infinity]];
const LEETCODE_BANDS: Edge[] = [['Below 1500', 0, 1500], ['1500 to 1699', 1500, 1700], ['1700 to 1899', 1700, 1900], ['1900 to 2099', 1900, 2100], ['2100 and up', 2100, Infinity]];
const CODEFORCES_RANKS: Edge[] = [['Newbie', 0, 1200], ['Pupil', 1200, 1400], ['Specialist', 1400, 1600], ['Expert', 1600, 1900], ['Candidate Master', 1900, 2100], ['Master and above', 2100, Infinity]];
const BADGE_BINS: Edge[] = [['None', 0, 1], ['1 or 2', 1, 3], ['3 to 5', 3, 6], ['6 to 9', 6, 10], ['10 or more', 10, Infinity]];
const SCORE_BINS: Edge[] = [['Below 100', 0, 100], ['100 to 499', 100, 500], ['500 to 999', 500, 1000], ['1,000 to 1,999', 1000, 2000], ['2,000 and up', 2000, Infinity]];
const inBand = (values: number[], [, from, to]: Edge) => values.filter((v) => v >= from && v < to).length;
/** Codewars ranks run 8 kyu up to 1 kyu, then 1 dan up. */
const rankOrder = (label: string) => {
  const m = /(\d+)\s*(kyu|dan)/i.exec(label);
  return m ? (m[2]!.toLowerCase() === 'kyu' ? -Number(m[1]) : Number(m[1])) : -99;
};
/** The hardest level a student has solved anything at. */
function hardestOf(x: CodingStudent) {
  const has = (level: string) => (levelReadings(x, level, sites)[0]?.value ?? 0) > 0;
  return has('Hard') ? 'hard' : has('Medium') ? 'medium' : has('Easy') || has('Basic') || has('School') ? 'easy' : 'none';
}

type BarItem = { key: string; label: string; sub?: string; value: number; tip: string; onClick?: () => void; color?: string };

/** A list of bars from the same start. Pass `onClick` on a row to open those students. */
function BarList({ items, empty }: { items: BarItem[]; empty: string }) {
  if (!items.some((x) => x.value)) return <ChartEmpty>{empty}</ChartEmpty>;
  const max = Math.max(1, ...items.map((x) => x.value));
  return (
    <ul className={styles.bars}>
      {items.map((x) => {
        const body = (
          <>
            <span className={styles.barName}>
              <span>{x.label}</span>
              {x.sub && <small>{x.sub}</small>}
            </span>
            <span className={styles.barTrack}><i style={{ width: `${(x.value / max) * 100}%`, minWidth: x.value ? 3 : 0, background: x.color ?? ACCENT }} /></span>
            <b className="num">{fmt.int(x.value)}</b>
          </>
        );
        return (
          <li key={x.key}>
            {x.onClick ? (
              <button type="button" title={x.tip} onClick={x.onClick} className={cx(styles.bar, styles.barButton)}>{body}</button>
            ) : (
              <div title={x.tip} className={styles.bar}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A platform at a glance, for viewing only. */
function PlatformCard({ p, rows }: { p: CodingPlatform; rows: CodingStudent[] }) {
  const metric = CODING_COLUMNS.find((c) => c.key === p)?.metric ?? 'solved';
  const lines = rows.map((x) => lineOn(x, p)).filter((l) => !!l);
  const values = lines.map((l) => l[metric]).filter((v): v is number => v != null);
  const sp = spread(values);
  const active = rows.filter((x) => (x.pulse[p]?.days30 ?? 0) > 0).length;
  const notFound = lines.filter((l) => l.status === 'NOT_FOUND').length;
  // CodeChef's site doesn't share daily activity.
  const tracked = p !== 'codechef';
  return (
    <div className={styles.site}>
      <span className={styles.siteHead}>
        <PlatformMark platform={p} size={24} muted={!rows.length} />
        <span className={styles.siteName}>{CODING_META[p].name}</span>
      </span>
      <span className={styles.siteCount}>
        <b className="num">{fmt.int(rows.length)}</b>
        <small>{rows.length === 1 ? 'student' : 'students'}</small>
      </span>
      <span className={styles.siteMeter} aria-hidden="true"><i style={{ width: tracked ? `${pct(active, rows.length)}%` : 0 }} /></span>
      <span className={styles.siteLine}>{tracked ? `${fmt.int(active)} active in 30 days` : 'Daily activity not shared'}</span>
      <span className={styles.siteLine}>
        {values.length ? <>{metricLabel(p, metric)}: typical <b className="num">{fmt.int(sp.mid)}</b>, top <b className="num">{fmt.int(sp.max)}</b></> : `No ${metricLabel(p, metric).toLowerCase()} yet`}
      </span>
      {notFound > 0 && <span className={styles.siteWarn}>{fmt.int(notFound)} {notFound === 1 ? 'username' : 'usernames'} not found</span>}
    </div>
  );
}

export function CodingDashboard({ everyone, now, weekStarts, onOpen }: { everyone: CodingStudent[]; now: number; weekStarts: string[]; onOpen: (patch: Partial<Filters>) => void }) {
  const m = useMemo(() => {
    const profiles = everyone.filter((x) => hasProfile(x, sites));
    const active = profiles.filter((x) => activeIn30(x, sites));
    const solved = profiles.map((x) => bestSolved(x, sites) ?? 0);
    const rated = profiles.filter((x) => bestRating(x, sites) != null);
    const notFound = everyone.filter((x) => sites.some((p) => lineOn(x, p)?.status === 'NOT_FOUND'));
    const noUsername = everyone.filter((x) => !hasProfile(x, sites));
    const quiet = profiles.filter((x) => ['quarter', 'older', 'never'].includes(recencyOf(x, now)));
    // Students at a working level in each problem type, counted once however many sites show it.
    const topics = new Map<string, number>();
    for (const x of profiles) {
      const seen = new Set<string>();
      for (const p of TOPIC_SITES) for (const [name, v] of Object.entries(x.codingDetail?.[p]?.topics ?? {})) if (v >= WORKING) seen.add(name);
      for (const name of seen) topics.set(name, (topics.get(name) ?? 0) + 1);
    }
    const topicList = [...topics.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const core = CORE.map((name) => ({ name, n: topics.get(name) ?? 0 })).sort((a, b) => a.n - b.n);
    return { profiles, active, solved, rated, notFound, noUsername, quiet, topicList, core };
  }, [everyone, now]);

  const { profiles, active, solved, rated, notFound, noUsername, quiet, topicList, core } = m;
  const n = everyone.length;
  if (!n) return <ChartCard title="No students yet"><ChartEmpty>Students show here once they’re in a batch with placement data.</ChartEmpty></ChartCard>;

  const hundred = solved.filter((v) => v >= 100).length;
  const weakest = topicList.length ? core[0] : undefined;
  const openCoding = (patch: Partial<CodingFilterValue>) => onOpen({ coding: { ...NO_CODING_FILTER, ...patch } });

  // ── Pies: each one the parts of a whole ──
  const stateParts: SharePart[] = (['ok', 'not_found', 'waiting', 'none'] as const).map((k) => ({ key: k, label: PROFILE_LABEL[k], color: STATE_COLOR[k], value: everyone.filter((x) => profileState(x, null) === k).length }));
  const solvedParts: SharePart[] = SOLVED_BINS.map((b, i) => ({ key: b[0], label: b[0], color: i ? RAMP[i - 1]! : NONE, value: inBand(solved, b) }));
  const counts = [0, 1, 2, 3].map((c) => everyone.filter((x) => (x.coding?.platforms.length ?? 0) === c).length);
  const spreadParts: SharePart[] = [
    { key: '0', label: 'No platform', color: NONE, value: counts[0]! },
    { key: '1', label: '1 platform', color: RAMP[0], value: counts[1]! },
    { key: '2', label: '2 platforms', color: RAMP[1], value: counts[2]! },
    { key: '3', label: '3 platforms', color: RAMP[2], value: counts[3]! },
    { key: '4', label: '4 or more platforms', color: RAMP[3], value: n - counts.reduce((a, b) => a + b, 0) },
  ];
  const recencyColor = { week: RAMP[3], month: RAMP[2], quarter: RAMP[1], older: RAMP[0], never: NONE };
  const recencyParts: SharePart[] = RECENCY_ORDER.map((r) => ({ key: r, label: RECENCY_LABEL[r], color: recencyColor[r], value: profiles.filter((x) => recencyOf(x, now) === r).length }));
  const hardest = profiles.map(hardestOf);
  const hardestParts: SharePart[] = [
    { key: 'hard', label: 'Hard', color: RAMP[3], value: hardest.filter((h) => h === 'hard').length },
    { key: 'medium', label: 'Medium', color: RAMP[2], value: hardest.filter((h) => h === 'medium').length },
    { key: 'easy', label: 'Easy or below', color: RAMP[0], value: hardest.filter((h) => h === 'easy').length },
    { key: 'none', label: 'None yet', color: NONE, value: hardest.filter((h) => h === 'none').length },
  ];
  const languageCounts = new Map<string, number>();
  for (const x of everyone) for (const l of languagesOf(x)) languageCounts.set(l, (languageCounts.get(l) ?? 0) + 1);
  const languageParts = foldParts([...languageCounts.entries()].map(([key, value]) => ({ key, label: key, value })), 5);

  // ── Over time ──
  const weekly = weekStarts.map((w, i) => ({ key: w, label: dayLabel(w), values: [everyone.filter((x) => sites.some((p) => (x.pulse[p]?.weeks[i] ?? 0) > 0)).length] }));
  const activeDays = profiles.map((x) => activeDaysOf(x, null)).filter((v) => v != null);
  const activeColumns: ChartColumn[] = ACTIVE_BINS.map((b) => {
    const value = inBand(activeDays, b);
    return { key: b[0], label: b[0], value, tip: `${b[0]} active days: ${students(value)}` };
  });

  // ── Skill ──
  const levels: BarItem[] = LEVEL_ORDER.map((name) => {
    const value = everyone.filter((x) => (levelReadings(x, name, sites)[0]?.value ?? 0) > 0).length;
    const only = LEVEL_ONLY_ON[name];
    return { key: name, label: name, sub: only ? `${CODING_META[only].name} only` : undefined, value, tip: `${students(value)} solved at least one ${name} problem`, onClick: () => openCoding({ levels: [{ name, min: 1 }] }) };
  }).filter((x) => x.value > 0);
  const typeItem = (t: { name: string; n: number }, color?: string): BarItem => ({ key: t.name, label: t.name, value: t.n, tip: `${students(t.n)} solved ${WORKING} or more ${t.name} problems`, onClick: () => openCoding({ topics: [{ name: t.name, min: WORKING }] }), color });

  // ── Departments ──
  const departments = [...new Map(everyone.map((x) => [x.departmentId, x.department])).entries()];
  const heatCols = topicList.slice(0, 10);
  const heatValue = (row: string, col: string) => everyone.filter((x) => x.departmentId === row && (topicReadings(x, col, sites)[0]?.value ?? 0) >= WORKING).length;
  const solvedByDepartment = departments.map(([id, name]) => {
    const values = everyone.filter((x) => x.departmentId === id && hasProfile(x, sites)).map((x) => bestSolved(x, sites) ?? 0);
    return { key: id, label: name, values: DEPARTMENT_BINS.map((b) => inBand(values, b)), onClick: () => onOpen({ departments: [id] }) };
  });
  const departmentRows = departments
    .map(([id, name]) => {
      const list = everyone.filter((x) => x.departmentId === id);
      const withProfile = list.filter((x) => hasProfile(x, sites));
      const best = withProfile.map((x) => bestSolved(x, sites) ?? 0);
      const rating = Math.max(0, ...withProfile.map((x) => bestRating(x, sites) ?? 0));
      return {
        key: id,
        size: list.length,
        onClick: () => onOpen({ departments: [id] }),
        cells: [
          <span key="n" className="font-medium text-ink">{name}</span>,
          fmt.int(list.length),
          `${pct(withProfile.length, list.length)}%`,
          `${pct(withProfile.filter((x) => activeIn30(x, sites)).length, withProfile.length)}%`,
          withProfile.length ? fmt.int(spread(best).mid) : '—',
          fmt.int(best.filter((v) => v >= 100).length),
          rating ? fmt.int(rating) : '—',
        ],
      };
    })
    .sort((a, b) => b.size - a.size);

  // ── Each platform's own standing ──
  const linesOn = (p: CodingPlatform) => everyone.map((x) => lineOn(x, p)).filter((l) => !!l);
  const bandItems = (values: number[], edges: Edge[]): BarItem[] => edges.map((b) => {
    const value = inBand(values, b);
    return { key: b[0], label: b[0], value, tip: `${b[0]}: ${students(value)}` };
  });
  const labelItems = (labels: string[], order: (a: string, b: string) => number): BarItem[] => [...new Set(labels)].sort(order).map((label) => {
    const value = labels.filter((l) => l === label).length;
    return { key: label, label, value, tip: `${label}: ${students(value)}` };
  });
  const numbers = (p: CodingPlatform, key: 'rating' | 'badges') => linesOn(p).map((l) => l[key]).filter((v): v is number => v != null);
  const labels = (p: CodingPlatform) => linesOn(p).map((l) => l.ratingLabel).filter((v): v is string => !!v);
  const standing: Array<{ p: CodingPlatform; sub: string; items: BarItem[]; empty: string }> = [
    { p: 'leetcode', sub: 'contest rating', items: bandItems(numbers('leetcode', 'rating').filter((v) => v > 0), LEETCODE_BANDS), empty: 'No rated contests yet' },
    { p: 'codeforces', sub: 'rank, from the rating', items: bandItems(numbers('codeforces', 'rating').filter((v) => v > 0), CODEFORCES_RANKS), empty: 'No rated contests yet' },
    { p: 'codechef', sub: 'stars', items: labelItems(labels('codechef'), (a, b) => parseInt(a, 10) - parseInt(b, 10)), empty: 'No rated contests yet' },
    { p: 'hackerrank', sub: 'badges', items: bandItems(numbers('hackerrank', 'badges'), BADGE_BINS), empty: 'No badges yet' },
    { p: 'codewars', sub: 'rank', items: labelItems(labels('codewars'), (a, b) => rankOrder(a) - rankOrder(b)), empty: 'No ranks yet' },
    { p: 'gfg', sub: 'coding score', items: bandItems(numbers('gfg', 'rating'), SCORE_BINS), empty: 'No scores yet' },
  ];
  const profileRows = sites.map((p) => {
    const lines = linesOn(p);
    const notRead = lines.filter((l) => l.status === 'NOT_FOUND').length;
    const waiting = lines.filter((l) => l.status === 'PENDING').length;
    return { key: p, label: CODING_META[p].name, values: [lines.length - notRead - waiting, notRead, waiting, n - lines.length], onClick: () => openCoding({ sites: [p] }) };
  });

  // ── Top coders ──
  const top = [...profiles].sort((p, q) => (bestSolved(q, sites) ?? -1) - (bestSolved(p, sites) ?? -1)).slice(0, 10);
  const topHeads = ['Student', 'Department', ...CODING_COLUMNS.map((c) => c.label), 'Last solved'];
  const topRows = top.map((x) => ({
    key: x.userId,
    cells: [
      <span key="s" className="flex min-w-0 items-center gap-2.5">
        <PersonPhoto name={x.name} src={x.image} size={30} />
        <span className="flex min-w-0 flex-col leading-tight">
          <Link href={`/placement/registrations/${x.userId}#coding`} className="truncate font-semibold text-ink hover:underline">{x.name}</Link>
          <span className="truncate font-mono text-11 text-ink-4">{x.roll || 'No roll number'}</span>
        </span>
      </span>,
      x.department,
      ...CODING_COLUMNS.map((c) => {
        const cell = codingCell(x.coding, c.key);
        return <span key={c.key} title={cell.title} className={cell.muted ? 'whitespace-nowrap text-ink-5' : 'whitespace-nowrap'}>{cell.text}</span>;
      }),
      x.coding?.lastSolvedAt ? relDay(x.coding.lastSolvedAt, now) : <span key="l" className="text-ink-5">—</span>,
    ],
  }));

  return (
    <div className={styles.dash}>
      <section className={styles.sites} aria-label="Each platform">
        {sites.map((p) => <PlatformCard key={p} p={p} rows={everyone.filter((x) => hasSite(x, p))} />)}
      </section>

      <StatTiles label="Coding at a glance" className="grid-cols-6! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="person" label="Students" value={n} />
        <StatTile index={1} tone="cyan" icon="globe" label="Coding profiles" value={profiles.length} ratio={profiles.length / n} ratioLabel={`${pct(profiles.length, n)}% of students added a username`} />
        <StatTile index={2} tone="orange" icon="clock" label="Active, 30 days" value={active.length} ratio={profiles.length ? active.length / profiles.length : 0} ratioLabel={`${pct(active.length, profiles.length)}% of students with a profile`} />
        <StatTile index={3} tone="green" icon="check" label="100+ solved" value={hundred} ratio={profiles.length ? hundred / profiles.length : 0} ratioLabel={`${pct(hundred, profiles.length)}% of students with a profile, on any one site`} />
        <StatTile index={4} tone="indigo" icon="sparkle" label="Contest rated" value={rated.length} ratio={profiles.length ? rated.length / profiles.length : 0} ratioLabel={`${pct(rated.length, profiles.length)}% of students with a profile`} />
        <StatTile index={5} tone="slate" icon="warn" label="Usernames to fix" value={notFound.length} meta="not found" onClick={() => onOpen({ profiles: ['not_found'] })} title="See students with a username the site doesn’t know" />
      </StatTiles>

      <section className={styles.insights} aria-label="What stands out">
        {quiet.length > 0 && <div className={styles.insight}><span><b className="num">{students(quiet.length)}</b> with a profile {quiet.length === 1 ? 'hasn’t' : 'haven’t'} solved anything in the last 30 days.</span><button type="button" onClick={() => onOpen({ recency: ['quarter', 'older', 'never'], profiles: HAS_USERNAME })}>See {quiet.length === 1 ? 'this student' : 'these students'}</button></div>}
        {weakest && <div className={styles.insight}><span>Weakest area: only <b className="num">{pct(weakest.n, profiles.length)}%</b> of students with a profile have solved {WORKING} or more {weakest.name} problems.</span><button type="button" onClick={() => openCoding({ topics: [{ name: weakest.name, min: WORKING }] })}>See who has</button></div>}
        {noUsername.length > 0 && <div className={styles.insight}><span><b className="num">{students(noUsername.length)}</b> {noUsername.length === 1 ? 'hasn’t' : 'haven’t'} added any coding username yet.</span><button type="button" onClick={() => onOpen({ profiles: ['none'] })}>See {noUsername.length === 1 ? 'this student' : 'these students'}</button></div>}
      </section>

      <div className={styles.grid3}>
        <ChartCard title="Coding profiles">
          <Pie parts={stateParts} unit="students" empty="No students yet." size={150} noun={STUDENT} onPick={(k) => onOpen({ profiles: [k] })} />
        </ChartCard>
        <ChartCard title="Problems solved" sub="highest on any one site">
          <Pie parts={solvedParts} unit="students" empty="No profiles yet." size={150} noun={STUDENT} />
        </ChartCard>
        <ChartCard title="How many platforms students use">
          <Pie parts={spreadParts} unit="students" empty="No students yet." size={150} noun={STUDENT} />
        </ChartCard>
      </div>

      <div className={styles.grid3}>
        <ChartCard title="Active students" sub="solved or submitted something that week" className={styles.span2}>
          <LineChart series={[{ key: 'active', label: 'Active students', color: ACCENT }]} points={weekly} empty="No activity in these weeks." height={220} />
        </ChartCard>
        <ChartCard title="Active in the last 30 days" sub="students with a profile">
          <div className="flex flex-1 items-center justify-center py-1">
            <Gauge value={active.length} of={profiles.length} label="Solved something this month" size={170} />
          </div>
        </ChartCard>
      </div>

      <div className={styles.grid3}>
        <ChartCard title="When students last solved a problem">
          <Pie parts={recencyParts} unit="students" empty="No profiles yet." size={150} noun={STUDENT} onPick={(k) => onOpen({ recency: [k], profiles: HAS_USERNAME })} />
        </ChartCard>
        <ChartCard title="Highest level reached">
          <Pie parts={hardestParts} unit="students" empty="These platforms don’t share difficulty." size={150} noun={STUDENT} />
        </ChartCard>
        <ChartCard title="Active days" sub="in the last 30 days">
          <Columns items={activeColumns} empty="No profiles yet." height={170} />
        </ChartCard>
      </div>

      <div className={styles.grid3}>
        <ChartCard title="Problems solved by department" sub="% with 100 or more · click one to see its students" className={styles.span2}>
          <StackedBars share total="with a profile" series={DEPARTMENT_BINS.map((b, i) => ({ key: b[0], label: b[0], color: DEPARTMENT_COLORS[i]! }))} rows={solvedByDepartment} empty="No profiles yet." />
        </ChartCard>
        <ChartCard title="Languages" sub="used on their profiles">
          <Pie parts={languageParts} unit="uses" empty="No languages yet." size={150} noun={STUDENT} onPick={(k) => k !== 'other' && onOpen({ languages: [k] })} />
        </ChartCard>
      </div>

      {topicList.length > 0 && (
        <div className={styles.grid3}>
          <ChartCard title="Problem types" sub={`students with ${WORKING} or more · click one to see them`}>
            <div className="grid grid-cols-2 gap-4 max-[560px]:grid-cols-1">
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-115 font-medium text-group">Most solved</span>
                <BarList items={topicList.slice(0, 6).map((t) => typeItem(t))} empty="None yet." />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-115 font-medium text-group">Needs practice</span>
                <BarList items={core.slice(0, 6).map((t) => typeItem(t, '#eb6834'))} empty="None yet." />
              </div>
            </div>
          </ChartCard>
          <ChartCard title="Problem types by department" sub={`students with ${WORKING} or more`} className={styles.span2}>
            <Heatmap rows={departments.map(([key, label]) => ({ key, label }))} cols={heatCols.map((t) => ({ key: t.name, label: t.name.length > 10 ? `${t.name.slice(0, 9)}…` : t.name, tip: t.name }))} value={heatValue} empty="No problem types to compare." unit="students" one="student" />
          </ChartCard>
        </div>
      )}

      <div className={styles.grid3}>
        {standing.map((s) => (
          <ChartCard key={s.p} title={CODING_META[s.p].name} sub={s.sub} action={<PlatformMark platform={s.p} size={20} />}>
            <BarList items={s.items} empty={s.empty} />
          </ChartCard>
        ))}
      </div>

      <div className={styles.grid3}>
        <ChartCard title="Departments" sub="click one to see its students" className={styles.span2}>
          <RowTable heads={['Department', 'Students', 'Coding profile', 'Active, 30 days', 'Typical solved', '100+ solved', 'Best rating']} nums={[1, 2, 3, 4, 5, 6]} rows={departmentRows} minWidth={720} />
        </ChartCard>
        <ChartCard title="Difficulty" sub="students who solved any · click one to see them">
          <BarList items={levels} empty="No levels yet." />
          <p className="mt-auto text-115 leading-[1.45] text-ink-4">From LeetCode, Codeforces and GeeksforGeeks. Codeforces levels group its problem ratings.</p>
        </ChartCard>
      </div>

      <ChartCard title="Profile status" sub="each platform · click one to see its students">
        <StackedBars
          share
          total="students"
          series={[
            { key: 'ok', label: 'Read', color: ACCENT },
            { key: 'nf', label: 'Not found', color: '#e34948' },
            { key: 'wait', label: 'Waiting', color: '#eda100' },
            { key: 'none', label: 'Not added', color: NEUTRAL },
          ]}
          rows={profileRows}
          empty="No students to show."
        />
      </ChartCard>

      <ChartCard title="Top coders" sub="by problems solved on any one site" action={<Button size="sm" variant="ghost" onClick={() => onOpen({})}>See all students</Button>}>
        <RowTable heads={topHeads} nums={[2, 3, 4, 5, 6, 7, 8]} rows={topRows} minWidth={1000} />
      </ChartCard>
    </div>
  );
}
