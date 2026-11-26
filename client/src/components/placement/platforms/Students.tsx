'use client';

/**
 * Coding platforms → Student analytics: search across the full width, every filter behind the Show filters button, then
 * the numbers for the students left and the list. Sort by any platform's column; click a name for that student's numbers
 * site by site. The Showing line says which filters are on while the panel is closed.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Drawer } from '@/components/ui';
import { Columns, type ChartColumn } from '@/components/ui/charts';
import { CodingLines } from '@/components/placement/coding/CodingLines';
import { PlatformMark } from '@/components/placement/coding/parts';
import { FiltersToggle, Showing } from '@/components/placement/drives/workspace/shared';
import { ClearFilters, SearchField } from '@/components/placement/ListControls';
import { GroupTable, type GroupRow } from '@/components/placement/reports/Frame';
import reports from '@/components/placement/reports/reports.module.css';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { CODING_META, CODING_PLATFORMS } from '@/lib/coding';
import { LEVEL_ORDER, spread } from '@/lib/codingFilter';
import { cx, fmt } from '@/lib/format';
import { activeIn30, bestRating, bestSolved, hasProfile, languagesOf, sitesIn, type CodingStudent, type Filters } from './data';
import { useStudentTable } from './table';
import styles from './platforms.module.css';

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** One student's numbers: each site on its own line, activity, levels, problem types and languages. */
function StudentDetails({ x, weekStarts, onClose }: { x: CodingStudent; weekStarts: string[]; onClose: () => void }) {
  const weeks: ChartColumn[] = weekStarts.map((w, i) => {
    const value = Math.max(0, ...CODING_PLATFORMS.map((p) => x.pulse[p]?.weeks[i] ?? 0));
    return { key: w, label: dayLabel(w), value, tip: `Week of ${dayLabel(w)}: active on ${value} ${value === 1 ? 'day' : 'days'}` };
  });
  const levels = CODING_PLATFORMS.flatMap((p) => {
    const own = x.codingDetail?.[p]?.levels;
    return own ? [{ p, text: LEVEL_ORDER.filter((l) => own[l]).map((l) => `${l} ${fmt.int(own[l]!)}`).join(' · ') }] : [];
  });
  // Never added across sites: the higher site's number stands for each type.
  const topics = new Map<string, number>();
  for (const p of CODING_PLATFORMS) for (const [name, v] of Object.entries(x.codingDetail?.[p]?.topics ?? {})) topics.set(name, Math.max(topics.get(name) ?? 0, v));
  const topTopics = [...topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const languages = languagesOf(x);
  return (
    <Drawer open onClose={onClose} width={640} title={x.name} subtitle={[x.roll, x.department, x.batch, x.section !== '—' ? `Section ${x.section}` : ''].filter(Boolean).join(' · ')}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-6 pb-10 pt-5">
          <section className="flex flex-col gap-2">
            <h3 className="text-135 font-semibold text-ink">Coding platforms</h3>
            <CodingLines s={x.coding} userId={x.userId} />
          </section>
          {weeks.some((w) => w.value) && (
            <section className="flex flex-col gap-2">
              <h3 className="text-135 font-semibold text-ink">Active days each week</h3>
              <Columns items={weeks} height={120} />
            </section>
          )}
          {levels.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-135 font-semibold text-ink">Solved by difficulty</h3>
              <ul className="flex flex-col gap-1.5">
                {levels.map((l) => (
                  <li key={l.p} className="flex items-center gap-2.5 text-13 text-ink-2">
                    <PlatformMark platform={l.p} size={22} />
                    <span className="w-[100px] shrink-0 truncate">{CODING_META[l.p].name}</span>
                    <span className="num min-w-0 flex-1">{l.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {topTopics.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-135 font-semibold text-ink">Most solved problem types</h3>
              <span className={styles.chips}>{topTopics.map(([name, v]) => <span key={name} className={styles.chip}>{name} <b className="num">{fmt.int(v)}</b></span>)}</span>
            </section>
          )}
          {languages.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-135 font-semibold text-ink">Languages</h3>
              <span className={styles.chips}>{languages.map((l) => <span key={l} className={styles.chip}>{l}</span>)}</span>
            </section>
          )}
        </div>
      </div>
    </Drawer>
  );
}

export function StudentAnalytics({ kept, total, f, words, filters, now, weekStarts, onReset }: { kept: CodingStudent[]; total: number; f: Filters; words: string[]; filters: ReactNode; now: number; weekStarts: string[]; onReset: () => void }) {
  const [q, setQ] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState<CodingStudent | null>(null);
  const nameOf = useCallback((x: CodingStudent) => <button type="button" onClick={() => setOpen(x)} className={cx(reports.link, 'text-left')}>{x.name}</button>, []);
  const { sort, onSort, compare, lineHeads, lineCells } = useStudentTable(f, now, nameOf, true);
  const sites = sitesIn(f);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? kept.filter((x) => x.name.toLowerCase().includes(needle) || x.roll.toLowerCase().includes(needle)) : kept;
    return [...list].sort(compare);
  }, [kept, q, compare]);
  // Kept between renders: the table goes back to page 1 when its rows change.
  const rows = useMemo<GroupRow[]>(() => shown.map((x) => ({ key: x.userId, cells: [], lines: [{ key: x.userId, cells: lineCells(x) }] })), [shown, lineCells]);

  const m = useMemo(() => {
    const profiles = shown.filter((x) => hasProfile(x, sites));
    const solved = profiles.map((x) => bestSolved(x, sites)).filter((v) => v != null);
    const ratings = profiles.map((x) => bestRating(x, sites)).filter((v) => v != null);
    const sp = spread(solved);
    return { profiles: profiles.length, active: profiles.filter((x) => activeIn30(x, sites)).length, hundred: solved.filter((v) => v >= 100).length, typical: sp.mid, highest: sp.max, rating: ratings.length ? Math.max(...ratings) : 0, rated: ratings.length };
  }, [shown, sites]);
  const share = (n: number, of: number) => (of ? n / of : 0);
  const pct = (n: number, of: number) => Math.round(share(n, of) * 100);

  return (
    <>
      <div className={styles.toolbar}>
        <SearchField value={q} onChange={setQ} label="Search students" placeholder="Search by name or roll number" className={styles.searchFull} />
        <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={words.length} controls="coding-filters" />
      </div>
      {showFilters && <div id="coding-filters">{filters}</div>}
      <Showing badges={words.map((text) => ({ key: text, text }))} shown={shown.length} total={total} noun="students">
        {words.length > 0 && <ClearFilters onClick={onReset} />}
      </Showing>

      <StatTiles label="These students at a glance" className="grid-cols-6! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="person" label="Students" value={shown.length} meta={`of ${fmt.int(total)}`} />
        <StatTile index={1} tone="cyan" icon="globe" label="Coding profiles" value={m.profiles} ratio={share(m.profiles, shown.length)} ratioLabel={`${pct(m.profiles, shown.length)}% of these students added a username`} />
        <StatTile index={2} tone="orange" icon="clock" label="Active, 30 days" value={m.active} ratio={share(m.active, m.profiles)} ratioLabel={`${pct(m.active, m.profiles)}% of students with a profile`} />
        <StatTile index={3} tone="green" icon="check" label="100+ solved" value={m.hundred} ratio={share(m.hundred, m.profiles)} ratioLabel={`${pct(m.hundred, m.profiles)}% of students with a profile, on any one site`} />
        <StatTile index={4} tone="indigo" icon="chart" label="Typical solved" value={m.typical} meta={`highest ${fmt.int(m.highest)}`} title="Half of these students solved more than this, half solved less" />
        <StatTile index={5} tone="slate" icon="sparkle" label="Best rating" value={m.rating} meta={`${fmt.int(m.rated)} rated`} />
      </StatTiles>

      <div className={styles.fullHeads}>
        <GroupTable label="Students" groupHeads={[]} lineHeads={lineHeads} rows={rows} numbering="line" noun={['student', 'students']} minWidth={1100} sort={sort} onSort={onSort} />
      </div>
      {open && <StudentDetails x={open} weekStarts={weekStarts} onClose={() => setOpen(null)} />}
    </>
  );
}
