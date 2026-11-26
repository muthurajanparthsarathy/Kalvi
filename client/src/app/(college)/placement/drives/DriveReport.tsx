'use client';

/**
 * Drives → Reports. Pick multi-select filters (held year, status, mode, type, package, company, drive — the drives
 * listed under their company), then Generate report: only
 * then is the company-wise drive report shown (each company's drives grouped under it, company cells merged, with
 * each drive's candidate counts and a totals row). Filters changed afterwards wait for the next Generate. Preview
 * opens the print preview, which prints and exports PDF / Excel with the chosen columns and layout.
 * In Placement → Reports (`people` = its dataset) a Drives / Students switch over the table shows the same drives as
 * one line per student — eligible, answer, approval, result — and Preview prints that view.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, MultiSelect, Select, Skeleton, Status, type MultiGroup, type MultiOption } from '@/components/ui';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { facetCounts, narrow } from '@/components/reports/facets';
import styles from '@/components/reports/report.module.css';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE, type DriveRow, type DriveStatus } from '@/lib/placementDrives';
import { useMe } from '@/lib/session';
import { CompanyAvatar } from '../companies/CompanyAvatar';
import { candidateCounts, candidatePrint, candidateSpec, CandidatesTable, counted, ViewToggle, type CandidateGroup, type View } from '@/components/placement/reports/Candidates';
import type { Dataset, Pair } from '@/components/placement/reports/data';

type Filters = { years: string[]; statuses: string[]; modes: string[]; types: string[]; packages: string[]; companies: string[]; drives: string[] };
type Group = { key: string; company: string; companyId: string | null; drives: DriveRow[] };

const EMPTY: Filters = { years: [], statuses: [], modes: [], types: [], packages: [], companies: [], drives: [] };
/** A drive's package as a filter value ('none' = not disclosed). */
const packageKey = (x: DriveRow) => x.package ?? 'none';
const packageLabel = (v: string) => (v === 'none' ? 'Not disclosed' : v);
const STATUSES: DriveStatus[] = ['UPCOMING', 'ONGOING', 'COMPLETED'];
const PAGE_SIZES = [25, 50, 100];
const yearOf = (iso: string) => iso.slice(0, 4);
const companyKey = (x: DriveRow) => x.companyId ?? `name:${x.company.trim().toLowerCase()}`;
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
/** "All modes" · "Online" · "Online, Offline" · "Online, Offline +1". */
function summary(values: string[], all: string, labelOf: (v: string) => string = (v) => v) {
  if (!values.length) return all;
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

/** Company cells merge down its drives; every other column is per drive. */
export const DRIVE_REPORT: ReportSpec = {
  id: 'drives',
  filename: 'drive-report',
  groupNoun: ['company', 'companies'],
  empty: 'No drives match these filters.',
  nameKey: 'company',
  statusKey: 'status',
  fields: [
    { key: 'sno', label: 'S.No', section: 'Drive', level: 'line', num: true, on: true },
    { key: 'company', label: 'Company', section: 'Company', level: 'group', on: true },
    { key: 'code', label: 'Drive ID', section: 'Drive', level: 'line', on: true },
    { key: 'role', label: 'Job roles', section: 'Drive', level: 'line', on: true },
    { key: 'date', label: 'Dates', section: 'Drive', level: 'line', on: true },
    { key: 'location', label: 'Location', section: 'Drive', level: 'line' },
    { key: 'typeMode', label: 'Type · Mode', section: 'Drive', level: 'line', on: true },
    { key: 'package', label: 'Package', section: 'Drive', level: 'line', on: true },
    { key: 'status', label: 'Status', section: 'Drive', level: 'line', on: true },
    { key: 'evaluated', label: 'Evaluated', section: 'Candidates', level: 'line', num: true },
    { key: 'eligible', label: 'Eligible', section: 'Candidates', level: 'line', num: true, on: true },
    { key: 'accepted', label: 'Accepted', section: 'Candidates', level: 'line', num: true, on: true },
    { key: 'declined', label: 'Declined', section: 'Candidates', level: 'line', num: true },
    { key: 'approved', label: 'Approved', section: 'Candidates', level: 'line', num: true, on: true },
    { key: 'rejected', label: 'Rejected', section: 'Candidates', level: 'line', num: true },
  ],
  layout: { title: 'Drive report', signatory: 'Placement Officer' },
  lineNoun: ['drive', 'drives'],
};
const STUDENTS_REPORT = candidateSpec('drives-students', 'Drive-wise students', 'Drive', false);

export function DriveReport({ drives, loading, error, onRefresh, modes, types, people }: { drives: DriveRow[]; loading: boolean; error?: Error | null; onRefresh: () => void; modes: string[]; types: string[]; people?: Dataset }) {
  const { data: me } = useMe();
  // Draft filters (`f`) only take effect when the report is generated (`applied`).
  const [f, setF] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  const [view, setView] = useState<View>('report');
  useEffect(() => setPage(1), [applied, pageSize]);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const generate = () => {
    if (applied) onRefresh();
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const a = applied ?? EMPTY;

  // Options — only what goes with the other filters, each with how many drives it would leave.
  const facets = useMemo(
    () => facetCounts(drives, { years: (x) => yearOf(x.heldFrom), statuses: (x) => x.status, modes: (x) => x.mode, types: (x) => x.type, packages: packageKey, companies: companyKey, drives: (x) => x.id }, f),
    [drives, f],
  );
  const unique = (values: Array<string | null>) => [...new Set(values.filter((v): v is string => !!v))].sort((x, y) => x.localeCompare(y));
  const allCompanies: MultiOption[] = [...new Map(drives.map((x) => [companyKey(x), x.company])).entries()].sort((x, y) => x[1].localeCompare(y[1])).map(([key, name]) => ({ value: key, label: name }));
  const yearOptions = narrow(unique(drives.map((x) => yearOf(x.heldFrom))).reverse().map((y) => ({ value: y, label: y })), facets.years, f.years);
  const statusOptions = narrow(STATUSES.map((st) => ({ value: st, label: DRIVE_STATUS_LABEL[st] })), facets.statuses, f.statuses);
  const modeOptions = narrow(unique([...modes, ...drives.map((x) => x.mode)]).map((m) => ({ value: m, label: m })), facets.modes, f.modes);
  const typeOptions = narrow(unique([...types, ...drives.map((x) => x.type)]).map((m) => ({ value: m, label: m })), facets.types, f.types);
  // Packages lowest first, then "Not disclosed".
  const packageOptions = narrow(
    [...new Map(drives.map((x) => [packageKey(x), x.ctcMin ?? Infinity])).entries()].sort((p, q) => p[1] - q[1] || p[0].localeCompare(q[0])).map(([v]) => ({ value: v, label: packageLabel(v) })),
    facets.packages,
    f.packages,
  );
  const companyOptions = narrow(allCompanies, facets.companies, f.companies);
  const companyName = (key: string) => allCompanies.find((o) => o.value === key)?.label ?? key;
  // Every drive by name (its job roles), under its company, newest first — the company, ID and dates searchable too.
  const driveOptions = narrow(
    [...drives]
      .sort((x, y) => x.company.localeCompare(y.company) || y.heldFrom.localeCompare(x.heldFrom))
      .map((x) => ({ value: x.id, label: x.role || 'Drive', hint: `${x.company} · ${x.code} · ${x.duration}`, group: companyKey(x) })),
    facets.drives,
    f.drives,
  );
  const driveGroups: MultiGroup[] = allCompanies.filter((c) => driveOptions.some((o) => o.group === c.value)).map((c) => ({ key: c.value, label: c.label }));
  const driveName = (id: string) => {
    const x = drives.find((d) => d.id === id);
    return x ? `${x.company} — ${x.role || 'Drive'}` : id;
  };

  // Company → its drives (newest first), companies A–Z.
  const groups = useMemo<Group[]>(() => {
    if (!applied) return [];
    const map = new Map<string, Group>();
    for (const x of drives) {
      if (a.years.length && !a.years.includes(yearOf(x.heldFrom))) continue;
      if (a.statuses.length && !a.statuses.includes(x.status)) continue;
      if (a.modes.length && !a.modes.includes(x.mode ?? '')) continue;
      if (a.types.length && !a.types.includes(x.type ?? '')) continue;
      if (a.packages.length && !a.packages.includes(packageKey(x))) continue;
      if (a.companies.length && !a.companies.includes(companyKey(x))) continue;
      if (a.drives.length && !a.drives.includes(x.id)) continue;
      const key = companyKey(x);
      const g = map.get(key) ?? { key, company: x.company, companyId: x.companyId, drives: [] };
      g.drives.push(x);
      map.set(key, g);
    }
    return [...map.values()].map((g) => ({ ...g, drives: g.drives.sort((x, y) => y.heldFrom.localeCompare(x.heldFrom)) })).sort((x, y) => x.company.localeCompare(y.company));
    // `a` is `applied`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drives, applied]);
  const list = groups.flatMap((g) => g.drives);
  // Students view: each of these drives' students (eligible or invited), from the reports dataset.
  const candidates = useMemo<CandidateGroup[]>(() => {
    if (!people) return [];
    const byId = new Map(people.drives.map((d) => [d.id, d]));
    const byDrive = new Map<string, Pair[]>();
    for (const x of people.students)
      for (const e of x.drives) {
        const d = byId.get(e.driveId);
        if (d && counted(e)) byDrive.set(d.id, [...(byDrive.get(d.id) ?? []), { x, e, d }]);
      }
    return groups.flatMap((g) => g.drives).map((x) => ({ key: x.id, title: x.company, sub: `${x.role || 'Drive'} · ${x.code} · ${x.duration}`, pairs: byDrive.get(x.id) ?? [] })).filter((g) => g.pairs.length);
  }, [people, groups]);
  const cc = candidateCounts(candidates);
  const students = view === 'students' && !!people;
  const sum = (key: 'evaluated' | 'eligible' | 'accepted' | 'declined' | 'approved' | 'rejected') => list.reduce((n, x) => n + (x.counts?.[key] ?? 0), 0);
  const totals = { eligible: sum('eligible'), accepted: sum('accepted'), approved: sum('approved'), evaluated: sum('evaluated'), declined: sum('declined'), rejected: sum('rejected') };
  const byStatus = (st: DriveStatus) => list.filter((x) => x.status === st).length;

  // Drives on this page; a company that runs across pages repeats its cell with "contd.".
  const flat = groups.flatMap((g, gi) => g.drives.map((x, i) => ({ gi, i, x })));
  const pages = Math.max(1, Math.ceil(flat.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const chunks: Array<{ gi: number; contd: boolean; start: number; rows: typeof flat }> = [];
  flat.slice(first, first + pageSize).forEach((row, n) => {
    const last = chunks[chunks.length - 1];
    if (last && last.gi === row.gi) last.rows.push(row);
    else chunks.push({ gi: row.gi, contd: row.i > 0, start: first + n, rows: [row] });
  });

  // What the generated report covers.
  const chips = [
    { key: 'years' as const, text: a.years.length ? `Held in ${summary(a.years, '')}` : 'All years' },
    { key: 'statuses' as const, text: summary(a.statuses, 'All statuses', (v) => DRIVE_STATUS_LABEL[v as DriveStatus] ?? v) },
    { key: 'modes' as const, text: summary(a.modes, 'All modes') },
    { key: 'types' as const, text: summary(a.types, 'All types') },
    { key: 'packages' as const, text: a.packages.length ? `Package ${summary(a.packages, '', packageLabel)}` : 'All packages' },
    { key: 'companies' as const, text: summary(a.companies, 'All companies', companyName) },
    { key: 'drives' as const, text: summary(a.drives, 'All drives', driveName) },
  ];
  const filtering = (Object.keys(EMPTY) as Array<keyof Filters>).some((k) => f[k].length);
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const ready = applied !== null && !loading;

  // What the preview and its exports print.
  const data = useMemo<ReportData>(() => {
    const college = me?.college;
    let n = 0;
    return {
      title: DRIVE_REPORT.layout.title,
      // Only the filters actually applied (nothing when none are).
      filters: chips.filter((c) => a[c.key].length > 0).map((c) => c.text).join(' · '),
      counts: `${plural(list.length, 'drive', 'drives')} · ${plural(groups.length, 'company', 'companies')}`,
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: {
        name: college?.name ?? 'Kalvi',
        initials: college?.initials ?? 'K',
        brandColor: college?.brandColor ?? '#17181b',
        code: college?.code ?? '',
        meta: ['Placement cell', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: [
        ['Drives', list.length],
        ['Companies', groups.length],
        ['Upcoming', byStatus('UPCOMING')],
        ['Ongoing', byStatus('ONGOING')],
        ['Completed', byStatus('COMPLETED')],
        ['Eligible', totals.eligible],
        ['Accepted', totals.accepted],
        ['Approved', totals.approved],
      ],
      groups: groups.map((g) => ({
        key: g.key,
        head: { company: g.company },
        lines: g.drives.map((x) => ({
          sno: ++n,
          code: x.code,
          role: x.role || null,
          date: x.duration,
          location: x.location,
          typeMode: [x.type, x.mode].filter(Boolean).join(' · ') || null,
          package: x.package ?? 'Not disclosed',
          status: DRIVE_STATUS_LABEL[x.status],
          _status: x.status,
          evaluated: x.counts?.evaluated ?? null,
          eligible: x.counts?.eligible ?? null,
          accepted: x.counts?.accepted ?? null,
          declined: x.counts?.declined ?? null,
          approved: x.counts?.approved ?? null,
          rejected: x.counts?.rejected ?? null,
        })),
      })),
    };
    // chips derive from `applied`; groups and totals from the drives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, me, applied, generatedAt]);

  const numCell = (v: number | undefined) => <td className={cx(styles.num, !v && styles.zero)}>{v === undefined ? '—' : fmt.int(v)}</td>;

  return (
    <section className={styles.card} aria-label="Drive report">
      <div className={styles.toolbar}>
        <div className={cx(styles.filters, styles.filtersFill)} role="group" aria-label="Report filters">
          {/* The company first, then its drives — the rest narrow them down (or follow them). */}
          <MultiSelect icon="building" label="Company" allLabel="All companies" options={companyOptions} value={f.companies} onChange={set('companies')} searchable className={styles.filter} />
          <MultiSelect
            icon="bag"
            label="Drive"
            allLabel="All drives"
            options={driveOptions}
            groups={driveGroups}
            value={f.drives}
            onChange={set('drives')}
            searchable
            panelWidth={340}
            className={styles.filter}
            empty={drives.length ? 'No drives in these filters' : 'Loading drives…'}
          />
          <MultiSelect icon="calendar" label="Held in" allLabel="All years" options={yearOptions} value={f.years} onChange={set('years')} className={styles.filterNarrow} />
          <MultiSelect icon="sparkle" label="Status" allLabel="All statuses" options={statusOptions} value={f.statuses} onChange={set('statuses')} className={styles.filterNarrow} />
          <MultiSelect icon="globe" label="Mode" allLabel="All modes" options={modeOptions} value={f.modes} onChange={set('modes')} className={styles.filterNarrow} />
          <MultiSelect icon="bag" label="Type" allLabel="All types" options={typeOptions} value={f.types} onChange={set('types')} className={styles.filterNarrow} />
          <MultiSelect icon="tag" label="Package" allLabel="All packages" options={packageOptions} value={f.packages} onChange={set('packages')} className={styles.filterNarrow} />
          {filtering && <button type="button" onClick={() => setF(EMPTY)} className={styles.reset}><Icon name="history" size={12} />Reset</button>}
        </div>
      </div>

      {/* Under the filters: on the left, that they changed since Generate (or the Students view's numbers); on the
          right, Show (Drives / Students), Preview and Generate / Update report. */}
      <div className={styles.showing}>
        {changed ? (
          <span className={cx(styles.stale, 'ml-0!')} role="status"><Icon name="info" size={12} />Filters changed. Click Update report to apply them.</span>
        ) : (
          students && ready && <span className="text-12 text-ink-3">{fmt.int(cc.students)} students · {fmt.int(cc.eligible)} eligible · {fmt.int(cc.accepted)} accepted · {fmt.int(cc.approved)} approved · {fmt.int(cc.selected)} selected</span>
        )}
        <div className={cx(styles.actions, 'ml-auto flex-wrap justify-end')}>
          {ready && !error && people && <ViewToggle value={view} onChange={setView} report="Drives" students={cc.students} />}
          {ready && (!students || cc.lines > 0) && <Button size="sm" icon="eye" onClick={() => setPreview(true)} className={styles.appear}>Preview</Button>}
          <Button size="sm" variant="primary" icon="chart" loading={applied !== null && loading} onClick={generate} className={cx(changed && styles.pulseButton)}>
            {changed ? 'Update report' : 'Generate report'}
          </Button>
        </div>
      </div>

      {!applied ? (
        <div className={styles.prompt}>
          <span className={styles.promptIcon} aria-hidden="true"><Icon name="chart" size={22} /></span>
          <b>Generate a drive report</b>
          <p>Choose years, statuses, modes, types, companies or drives above, or leave them as they are to include every drive. The report appears here, grouped by company.</p>
          <Button variant="primary" icon="chart" onClick={generate}>Generate report</Button>
        </div>
      ) : error ? (
        <ErrorState message={error.message} onRetry={onRefresh} />
      ) : !ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : students ? (
        <CandidatesTable groups={candidates} groupLabel="Drive" withDrive={false} label="Drive-wise students" />
      ) : (
        <div className={styles.scroll} role="region" aria-label="Drive report table" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th rowSpan={2} className={styles.sno}>S.No</th>
                <th rowSpan={2}>Company</th>
                <th colSpan={5} className={styles.band}>Drive</th>
                <th colSpan={3} className={styles.band}>Candidates</th>
              </tr>
              <tr>
                <th>Drive</th>
                <th>Dates</th>
                <th>Type · Mode</th>
                <th>Package</th>
                <th>Status</th>
                <th className={styles.num}>Eligible</th>
                <th className={styles.num}>Accepted</th>
                <th className={styles.num}>Approved</th>
              </tr>
            </thead>
            {chunks.length ? (
              chunks.map((chunk, ci) => {
                const g = groups[chunk.gi]!;
                const span = chunk.rows.length;
                return (
                  <tbody key={`${g.key}-${chunk.rows[0]!.i}`} className={cx(styles.group, span > 1 && styles.merged)} style={{ animationDelay: `${Math.min(ci, 12) * 28}ms` }}>
                    {chunk.rows.map(({ x }, ri) => (
                      <tr key={x.id}>
                        <td className={styles.sno}>{chunk.start + ri + 1}</td>
                        {ri === 0 && (
                          <td rowSpan={span}>
                            <div className={styles.company}>
                              <CompanyAvatar company={{ name: g.company, logoUrl: null }} size={28} />
                              <span className={styles.companyText}>
                                {g.companyId ? <Link href={`/placement/companies/${g.companyId}`} className={styles.companyName}>{g.company}</Link> : <span className={styles.companyName}>{g.company}</span>}
                                <span>{chunk.contd ? 'contd.' : plural(g.drives.length, 'drive', 'drives')}</span>
                              </span>
                            </div>
                          </td>
                        )}
                        <td>
                          <Link href={`/placement/drives/${x.id}`} className={styles.drive}>
                            <b>{x.role || 'Drive'}</b>
                            <span className={styles.driveMeta}><code>{x.code}</code>{x.location ? ` · ${x.location}` : ''}</span>
                          </Link>
                        </td>
                        <td className={styles.date}>
                          {x.duration.split(' – ').map((part, n) => <span key={n} className={n ? styles.dateTo : undefined}>{n ? `to ${part}` : part}</span>)}
                        </td>
                        <td>{[x.type, x.mode].filter(Boolean).join(' · ') || <span className={styles.none}>—</span>}</td>
                        <td className={styles.nowrapCell}>{x.package ?? <span className={styles.none} title="Package not disclosed">—</span>}</td>
                        <td><Status tone={DRIVE_STATUS_TONE[x.status]}>{DRIVE_STATUS_LABEL[x.status]}</Status></td>
                        {numCell(x.counts?.eligible)}
                        {numCell(x.counts?.accepted)}
                        <td className={styles.num}>{x.counts?.approved ? <span className={styles.placed}>{fmt.int(x.counts.approved)}</span> : <span className={styles.zero}>0</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                );
              })
            ) : (
              <tbody>
                <tr>
                  <td colSpan={10} className={styles.empty}>
                    <b>No drives match these filters</b>
                    <span>Change a filter or reset to see every drive.</span>
                  </td>
                </tr>
              </tbody>
            )}
            {list.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2}>Total · {plural(groups.length, 'company', 'companies')}</td>
                  <td colSpan={2}>{plural(list.length, 'drive', 'drives')}</td>
                  <td colSpan={3}>{fmt.int(byStatus('UPCOMING'))} upcoming · {fmt.int(byStatus('ONGOING'))} ongoing · {fmt.int(byStatus('COMPLETED'))} completed</td>
                  <td className={styles.num}>{fmt.int(totals.eligible)}</td>
                  <td className={styles.num}>{fmt.int(totals.accepted)}</td>
                  <td className={styles.num}>{fmt.int(totals.approved)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {ready && !error && !students && (
        <footer className={styles.pager}>
          <label className={styles.perPage}>
            Rows per page
            <Select aria-label="Drives per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          <span className={styles.range}>{list.length ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, list.length))} of ${plural(list.length, 'drive', 'drives')}` : '0 drives'}</span>
          <span className={styles.pages}>
            <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}><Icon name="chevLeft" size={14} /></button>
            <span className={styles.pageOf}>{current} / {pages}</span>
            <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}><Icon name="chevRight" size={14} /></button>
          </span>
        </footer>
      )}

      <PrintPreview
        open={preview}
        onClose={() => setPreview(false)}
        data={
          students
            ? {
                ...data,
                title: STUDENTS_REPORT.layout.title,
                counts: `${plural(cc.students, 'student', 'students')} · ${plural(candidates.length, 'drive', 'drives')}`,
                summary: [['Drives', candidates.length], ['Students', cc.students], ['Eligible', cc.eligible], ['Accepted', cc.accepted], ['Approved', cc.approved], ['Selected', cc.selected]],
                groups: candidatePrint(candidates),
              }
            : data
        }
        spec={students ? STUDENTS_REPORT : DRIVE_REPORT}
      />
    </section>
  );
}
