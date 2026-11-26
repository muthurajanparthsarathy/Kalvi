'use client';

/**
 * Final results: every student who accepted, their result in each round and the final outcome. A summary line counts
 * them — total, final selected, not selected, not attended (absent in a round), still in rounds — and each count shows
 * just those students. Every heading sorts. Reports live in the Report tab.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, ErrorState, MultiSelect, Status } from '@/components/ui';
import { ClearFilters, ListPager, SearchField } from '@/components/placement/ListControls';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CELL_LABEL, CELL_TONE, OUTCOME_LABEL, type DriveDetail } from '@/lib/placementDrives';
import { byName, byRoll, cellOf, CELL_RANK, deptOf, FiltersToggle, matchesPerson, optionsOf, OUTCOME_RANK, OUTCOME_TONE, PAGE_SIZES, pass, pickedText, ProgrammeCell, sectionOf, sectionOptions, Showing, SortButton, SortPair, StudentCell, TableLoading, useResultsMatrix, useTableSort, type Badge, type MatrixRow } from './shared';
import styles from './workspace.module.css';

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%');
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Where a student ended up: absent in a round counts as Not attended (their outcome is Not selected). */
type Kind = 'selected' | 'not' | 'absent' | 'progress' | 'none';
const kindOf = (x: MatrixRow): Kind =>
  x.outcome === 'FINAL_SELECTED' ? 'selected' : Object.values(x.cells).includes('NOT_ATTENDED') ? 'absent' : x.outcome === 'NOT_SELECTED' ? 'not' : x.outcome === 'IN_PROGRESS' ? 'progress' : 'none';

export function ViewResults({ d, preset }: { d: DriveDetail; preset?: string | null }) {
  const q = useResultsMatrix(d.id);
  const m = q.data;
  const rounds = useMemo(() => m?.rounds ?? [], [m]);
  const all = useMemo(() => m?.items ?? [], [m]);
  const [search, setSearch] = useState('');
  const [outcomes, setOutcomes] = useState<string[]>(preset === 'selected' ? ['FINAL_SELECTED'] : []);
  const [batches, setBatches] = useState<string[]>([]);
  const [degrees, setDegrees] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sections, setSections] = useState<string[]>([]);
  const [rolls, setRolls] = useState<string[]>([]);
  // A summary count clicked: just those students.
  const [kind, setKind] = useState<Kind | null>(null);
  // The filter row opens by itself when the tab is opened with a filter (Overview's "Final selected").
  const [showFilters, setShowFilters] = useState(preset === 'selected');
  const { sort, toggle: sortBy, ariaSort } = useTableSort({ key: 'roll', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  useEffect(() => setPage(1), [search, outcomes, batches, degrees, departments, sections, rolls, sort, pageSize, kind]);

  // Every roll number, with the student's name under it (the search finds either).
  const rollOptions = useMemo(() => all.filter((x) => x.roll).sort(byRoll).map((x) => ({ value: x.roll!, label: x.roll!, hint: x.name })), [all]);
  const base = useMemo(() => {
    const by = (a: MatrixRow, b: MatrixRow): number => {
      if (sort.key === 'name') return byName(a, b);
      if (sort.key === 'programme') return numeric(deptOf(a), deptOf(b));
      if (sort.key === 'batch') return numeric(`${a.batch} ${sectionOf(a)}`, `${b.batch} ${sectionOf(b)}`);
      if (sort.key === 'outcome') return (OUTCOME_RANK[a.outcome] ?? 9) - (OUTCOME_RANK[b.outcome] ?? 9);
      if (sort.key.startsWith('round:')) {
        const no = Number(sort.key.slice(6));
        return (CELL_RANK[cellOf(a, no)] ?? 9) - (CELL_RANK[cellOf(b, no)] ?? 9);
      }
      return byRoll(a, b);
    };
    const dir = sort.dir === 'asc' ? 1 : -1;
    return all
      .filter((x) => matchesPerson(search, x) && pass(outcomes, x.outcome) && pass(batches, x.batch) && pass(degrees, x.degree) && pass(departments, x.department) && pass(sections, sectionOf(x)) && pass(rolls, x.roll ?? ''))
      .sort((a, b) => dir * by(a, b) || byRoll(a, b));
  }, [all, search, outcomes, batches, degrees, departments, sections, rolls, sort]);
  const filtered = useMemo(() => (kind ? base.filter((x) => kindOf(x) === kind) : base), [base, kind]);
  const tally = (k: Kind) => base.filter((x) => kindOf(x) === k).length;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  const filtering = !!kind || !!search.trim() || outcomes.length > 0 || batches.length > 0 || degrees.length > 0 || departments.length > 0 || sections.length > 0 || rolls.length > 0;
  const activeFilters = [outcomes, batches, degrees, departments, sections, rolls].filter((v) => v.length > 0).length;
  const clearFilters = () => (setOutcomes([]), setBatches([]), setDegrees([]), setDepartments([]), setSections([]), setRolls([]));
  const clearAll = () => (setSearch(''), setKind(null), clearFilters());
  const badges: Badge[] = [
    search.trim() && { key: 'q', text: `“${search.trim()}”` },
    outcomes.length > 0 && { key: 'outcome', text: pickedText(outcomes, (v) => OUTCOME_LABEL[v] ?? v, 'outcomes') },
    batches.length > 0 && { key: 'batch', text: pickedText(batches, (v) => v, 'batches') },
    degrees.length > 0 && { key: 'degree', text: pickedText(degrees, (v) => v, 'degrees') },
    departments.length > 0 && { key: 'department', text: pickedText(departments, (v) => v, 'departments') },
    sections.length > 0 && { key: 'section', text: pickedText(sections, (v) => (v === '—' ? 'No section' : `Section ${v}`), 'sections') },
    rolls.length > 0 && { key: 'roll', text: pickedText(rolls, (v) => v, 'roll numbers') },
    kind && { key: 'kind', text: { selected: 'Final selected', not: 'Not selected', absent: 'Not attended', progress: 'Still in rounds', none: 'Not participated' }[kind] },
  ].filter((b): b is Badge => !!b);

  return (
    <div className={styles.content}>
      {/* Row 1: wide search + Show / Hide filters. Row 2 (toggled): Final outcome, Batch, Degree, Department, Section, Roll number.
          Sorting is on the column headings. */}
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <SearchField value={search} onChange={setSearch} label="Search results" placeholder="Search by student name or roll number" className={styles.searchWide} />
        </div>
        <div className={styles.actions}>
          <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={activeFilters} controls="final-filters" />
        </div>
      </div>

      {showFilters && (
        <div id="final-filters" className={styles.filterRow} role="group" aria-label="Filter final results">
          <MultiSelect icon="sparkle" label="Final outcome" allLabel="All final outcomes" options={optionsOf(all, (x) => x.outcome, OUTCOME_LABEL, ['—'])} value={outcomes} onChange={setOutcomes} className={styles.filterGrow} />
          <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={optionsOf(all, (x) => x.batch)} value={batches} onChange={setBatches} className={styles.filterGrow} />
          <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={optionsOf(all, (x) => x.degree)} value={degrees} onChange={setDegrees} className={styles.filterGrow} />
          <MultiSelect icon="building" label="Department" allLabel="All departments" options={optionsOf(all, (x) => x.department)} value={departments} onChange={setDepartments} searchable className={styles.filterGrow} />
          <MultiSelect icon="columns" label="Section" allLabel="All sections" options={sectionOptions(all)} value={sections} onChange={setSections} className={styles.filterGrow} />
          <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={rolls} onChange={setRolls} searchable empty="No roll numbers yet" className={styles.filterGrow} />
          {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
        </div>
      )}

      {/* Summary: how the drive ended for these students; each count shows just them (click again for everyone). */}
      {m && all.length > 0 && (
        <div className={styles.showing} aria-label="Summary">
          <span className={cx(styles.badge, styles.badgeStrong)}>{fmt.int(base.length)} {base.length === 1 ? 'student' : 'students'}</span>
          <span className={styles.divider} aria-hidden="true" />
          {([
            ['selected', 'final selected', styles.badgeOk],
            ['not', 'not selected', styles.badgeDanger],
            ['absent', 'not attended', styles.badgeMuted],
            ['progress', 'still in rounds', styles.badgeProgress],
            ['none', 'not participated', styles.badgeMuted],
          ] as const)
            .filter(([k]) => k !== 'none' || tally('none') > 0 || kind === 'none')
            .map(([k, text, tone]) => {
              const n = tally(k);
              const on = kind === k;
              return (
                <button key={k} type="button" aria-pressed={on} disabled={!n && !on} onClick={() => setKind(on ? null : k)} className={cx(styles.badge, tone, styles.badgeButton, on && styles.badgeOn)} title={on ? 'Show every student again' : `Show only these ${fmt.int(n)} student${n === 1 ? '' : 's'}`}>
                  {fmt.int(n)} {text}
                  {on && <Icon name="x" size={11} strokeWidth={2.4} />}
                </button>
              );
            })}
          <span className={styles.showingCount}>{pct(tally('selected'), base.length)} selected</span>
        </div>
      )}
      {filtering && m && <Showing badges={badges} shown={filtered.length} total={all.length} noun="students" />}

      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !m ? (
        <TableLoading label="Loading round results" />
      ) : !all.length ? (
        <EmptyState title="No results yet" className={styles.empty}>Results appear once students accept and rounds are updated.</EmptyState>
      ) : !filtered.length ? (
        <EmptyState title="No students match" className={styles.empty} actions={<Button icon="x" onClick={clearAll}>Clear filters</Button>}>Try another search or change the filters.</EmptyState>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Round results table" tabIndex={0}>
          <table className={styles.table} style={{ minWidth: 52 + 240 + 190 + rounds.length * 128 + 140 }}>
            <caption className="sr-only">Each student’s result per round and final outcome</caption>
            <colgroup>
              <col className={styles.colIndex} />
              <col style={{ width: 240 }} />
              <col style={{ width: 190 }} />
              {rounds.map((r) => <col key={r.no} style={{ width: 128 }} />)}
              <col style={{ width: 140 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={styles.index}>S.No</th>
                <th scope="col" aria-sort={ariaSort('name', 'roll')}>
                  <SortPair top={{ key: 'name', label: 'Student' }} sub={{ key: 'roll', label: 'Roll no.' }} sort={sort} onSort={sortBy} />
                </th>
                <th scope="col" aria-sort={ariaSort('programme', 'batch')}>
                  <SortPair top={{ key: 'programme', label: 'Degree · Dept' }} sub={{ key: 'batch', label: 'Batch · Section' }} sort={sort} onSort={sortBy} />
                </th>
                {rounds.map((r) => (
                  <th key={r.no} scope="col" aria-sort={ariaSort(`round:${r.no}`)}>
                    <SortButton
                      label={`Round ${r.no} · ${r.name}`}
                      sortKey={`round:${r.no}`}
                      sort={sort}
                      onSort={sortBy}
                      title={`Round ${r.no} · ${r.name}${r.publishedAt ? ` · published ${fmt.dayTime(r.publishedAt)}` : ' · not published yet'} — click to sort, selected first`}
                    >
                      R{r.no} · {r.name}
                    </SortButton>
                  </th>
                ))}
                <th scope="col" aria-sort={ariaSort('outcome')}>
                  <SortButton label="Final outcome" sortKey="outcome" sort={sort} onSort={sortBy} title="Sort by final outcome — final selected first" />
                </th>
              </tr>
            </thead>
            <tbody key={`${current}-${sort.key}-${sort.dir}`}>
              {visible.map((x, i) => (
                <tr key={x.userId} className={styles.row} style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}>
                  <td className={styles.index}>{(current - 1) * pageSize + i + 1}</td>
                  <td><StudentCell userId={x.userId} name={x.name} roll={x.roll} image={x.image} /></td>
                  <td><ProgrammeCell x={x} /></td>
                  {rounds.map((r) => {
                    const c = cellOf(x, r.no);
                    return (
                      <td key={r.no}>
                        {c === 'NOT_PARTICIPATED' ? <span className={styles.none}>—</span> : <Status tone={CELL_TONE[c]}>{CELL_LABEL[c]}</Status>}
                      </td>
                    );
                  })}
                  <td>
                    <Status tone={OUTCOME_TONE[x.outcome] ?? 'neutral'} className={cx(x.outcome === 'FINAL_SELECTED' && cx(styles.outcome, styles.outcomeOk))}>{OUTCOME_LABEL[x.outcome] ?? x.outcome}</Status>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {m && filtered.length > 0 && <ListPager total={filtered.length} page={current} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="student" many="students" />}
    </div>
  );
}
