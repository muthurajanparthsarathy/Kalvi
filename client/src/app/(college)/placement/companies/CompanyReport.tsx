'use client';

/**
 * Companies → Reports. Pick multi-select filters (created year, industry, company, drive status), then Generate
 * report: only then are drives fetched and the company-wise report shown (each company's drives grouped under it,
 * company cells merged). Filters changed afterwards wait for the next Generate. Preview works on the generated
 * report — PDF / Excel export and printing are inside it.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, MultiSelect, Select, Skeleton, Status, type MultiOption } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { CompanyRow } from '@/lib/placementCompanies';
import { DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE, type DriveRow, type DriveStatus } from '@/lib/placementDrives';
import { useMe } from '@/lib/session';
import { CompanyAvatar } from './CompanyAvatar';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData } from '@/components/reports/model';
import { facetCounts, narrow, type FacetDefs } from '@/components/reports/facets';
import styles from '@/components/reports/report.module.css';
import { COMPANY_REPORT } from './reportModel';

type DriveFilter = DriveStatus | 'NONE';
type Group = { company: CompanyRow; drives: DriveRow[] };
type Filters = { industries: string[]; years: string[]; companies: string[]; statuses: DriveFilter[] };
type Page = { items: DriveRow[]; pageCount: number };

const EMPTY: Filters = { industries: [], years: [], companies: [], statuses: [] };
const STATUS_ORDER: DriveFilter[] = ['UPCOMING', 'ONGOING', 'COMPLETED', 'NONE'];
const STATUS_LABEL: Record<DriveFilter, string> = { ...DRIVE_STATUS_LABEL, NONE: 'No drives yet' };
const PAGE_SIZES = [10, 25, 50];
const yearOf = (iso: string) => String(new Date(iso).getFullYear());
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;

/** Every drive, across the endpoint's 200-row pages. */
async function allDrives() {
  const query = (page: number) => api.get<Page>('/placement/drives', { view: 'all', page, pageSize: 200 });
  const first = await query(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => query(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}

/** "All industries" · "IT Services" · "IT Services, Telecom" · "IT Services, Telecom +2". */
function summary(values: string[], all: string, labelOf: (v: string) => string = (v) => v) {
  if (!values.length) return all;
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

export function CompanyReport({ companies, industryNames, loading }: { companies: CompanyRow[]; industryNames: string[]; loading: boolean }) {
  const { data: me } = useMe();
  // Draft filters (`f`) only take effect when the report is generated (`applied`).
  const [f, setF] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  // Drives load with the tab, so the Drive status filter can list only what the picked companies have.
  const drives = useQuery({ queryKey: ['placement', 'drives', 'report-all'], queryFn: allDrives, staleTime: 30_000 });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  useEffect(() => setPage(1), [applied, pageSize]);
  const a = applied ?? EMPTY;
  const generate = () => {
    if (applied) void drives.refetch();
    setApplied(f);
    setGeneratedAt(new Date());
  };

  // Company → its drives, newest first.
  const byCompany = useMemo(() => {
    const map = new Map<string, DriveRow[]>();
    for (const x of drives.data ?? []) if (x.companyId) map.set(x.companyId, [...(map.get(x.companyId) ?? []), x]);
    for (const list of map.values()) list.sort((a, b) => b.heldFrom.localeCompare(a.heldFrom));
    return map;
  }, [drives.data]);

  const groups = useMemo<Group[]>(() => {
    const out: Group[] = [];
    for (const c of [...companies].sort((a, b) => a.name.localeCompare(b.name))) {
      if (a.industries.length && !c.industries.some((x) => a.industries.includes(x))) continue;
      if (a.years.length && !a.years.includes(yearOf(c.createdAt))) continue;
      if (a.companies.length && !a.companies.includes(c.id)) continue;
      const own = byCompany.get(c.id) ?? [];
      const shown = a.statuses.length ? own.filter((x) => a.statuses.includes(x.status)) : own;
      if (a.statuses.length && !shown.length && !(a.statuses.includes('NONE') && !own.length)) continue;
      out.push({ company: c, drives: shown });
    }
    return out;
    // `a` is `applied` (or no filters).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies, byCompany, applied]);

  // Options — only what goes with the other filters, each with how many companies it would leave.
  const facets = useMemo(() => {
    const defs: FacetDefs<CompanyRow> = { years: (c) => yearOf(c.createdAt), industries: (c) => c.industries, companies: (c) => c.id };
    if (drives.data) defs.statuses = (c) => {
      const own = byCompany.get(c.id) ?? [];
      return own.length ? [...new Set(own.map((x) => x.status))] : ['NONE'];
    };
    return facetCounts(companies, defs, f);
  }, [companies, byCompany, drives.data, f]);
  const industryOptions = narrow(industryNames.map((name) => ({ value: name, label: name })), facets.industries, f.industries);
  const yearOptions = narrow([...new Set(companies.map((c) => yearOf(c.createdAt)))].sort((a, b) => b.localeCompare(a)).map((y) => ({ value: y, label: y })), facets.years, f.years);
  const companyOptions = narrow([...companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name })), facets.companies, f.companies);
  const statusOptions = narrow(STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] })), facets.statuses, f.statuses);
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? id;

  // What the generated report covers.
  const chips = [
    { key: 'years' as const, text: a.years.length ? `Created ${summary(a.years, '')}` : 'All created years' },
    { key: 'industries' as const, text: summary(a.industries, 'All industries') },
    { key: 'companies' as const, text: summary(a.companies, 'All companies', companyName) },
    { key: 'statuses' as const, text: summary(a.statuses, 'All drive statuses', (s) => STATUS_LABEL[s as DriveFilter]) },
  ];
  const filtering = (Object.keys(EMPTY) as Array<keyof Filters>).some((k) => f[k].length);
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);

  const totals = groups.reduce(
    (t, g) => ({ drives: t.drives + g.drives.length, invited: t.invited + g.company.invited, attended: t.attended + g.company.attended, placed: t.placed + g.company.placed, offers: t.offers + g.company.offers }),
    { drives: 0, invited: 0, attended: 0, placed: 0, offers: 0 },
  );
  const pages = Math.max(1, Math.ceil(groups.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const visible = groups.slice(first, first + pageSize);

  // What the preview and the exports print.
  const data = useMemo<ReportData>(() => {
    const college = me?.college;
    return {
      title: 'Company report',
      // Only the filters actually applied (nothing when none are).
      filters: chips.filter((c) => a[c.key].length > 0).map((c) => c.text).join(' · '),
      counts: `${plural(groups.length, 'company', 'companies')} · ${plural(totals.drives, 'drive', 'drives')}`,
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: {
        name: college?.name ?? 'Kalvi',
        initials: college?.initials ?? 'K',
        brandColor: college?.brandColor ?? '#17181b',
        code: college?.code ?? '',
        meta: ['Placement cell', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: [['Companies', groups.length], ['Drives', totals.drives], ['Students invited', totals.invited], ['Attended', totals.attended], ['Placed', totals.placed], ['Offers', totals.offers]],
      groups: groups.map((g, gi) => {
        const c = g.company;
        return {
          key: c.id,
          head: {
            sno: gi + 1,
            company: c.name,
            industry: c.industries.join(', ') || null,
            created: yearOf(c.createdAt),
            contact: c.contactName || null,
            email: c.primaryEmail || null,
            mobile: c.primaryPhone || null,
            location: [c.city, c.state].filter(Boolean).join(', ') || null,
            invited: c.invited,
            attended: c.attended,
            placed: c.placed,
            offers: c.offers,
            rate: c.attended ? `${Math.round((c.placed / c.attended) * 100)}%` : null,
          },
          lines: g.drives.length
            ? g.drives.map((x) => ({ drive: x.role || 'Drive', code: x.code, typeMode: [x.type, x.mode].filter(Boolean).join(' · ') || null, date: x.duration, status: DRIVE_STATUS_LABEL[x.status], _status: x.status }))
            : [{ drive: 'No drives yet', code: null, typeMode: null, date: null, status: null }],
        };
      }),
    };
    // chips is derived from `applied`; `groups`/`totals` from the data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, me, applied, generatedAt]);

  const ready = applied !== null && !loading && !drives.isLoading;
  return (
    <section className={styles.card} aria-label="Company report">
      <div className={styles.toolbar}>
        <div className={cx(styles.filters, styles.filtersFill)} role="group" aria-label="Report filters">
          <MultiSelect icon="calendar" label="Created year" allLabel="All created years" options={yearOptions} value={f.years} onChange={set('years')} className={styles.filterNarrow} />
          <MultiSelect icon="tag" label="Industry" allLabel="All industries" options={industryOptions} value={f.industries} onChange={set('industries')} empty="No industries in these filters" className={styles.filter} />
          <MultiSelect icon="building" label="Company" allLabel="All companies" options={companyOptions} value={f.companies} onChange={set('companies')} searchable className={styles.filter} />
          <MultiSelect icon="bag" label="Drive status" allLabel="All drive statuses" options={statusOptions} value={f.statuses} onChange={(v) => set('statuses')(v as DriveFilter[])} className={styles.filter} />
          {filtering && <button type="button" onClick={() => setF(EMPTY)} className={styles.reset}><Icon name="history" size={12} />Reset</button>}
        </div>
        <div className={styles.actions}>
          {ready && (
            <>
              <Button size="sm" icon="eye" onClick={() => setPreview(true)} className={styles.appear}>Preview</Button>
            </>
          )}
          <Button size="sm" variant="primary" icon="chart" loading={applied !== null && drives.isFetching} disabled={loading} onClick={generate} className={cx(changed && styles.pulseButton)}>
            {changed ? 'Update report' : 'Generate report'}
          </Button>
        </div>
      </div>
      {/* No summary of the filters here — they're right above. Only say so when they've changed since Generate. */}
      {changed && (
        <div className={styles.showing} role="status">
          <span className={styles.stale}><Icon name="info" size={12} />Filters changed. Click Update report to apply them.</span>
        </div>
      )}

      {!applied ? (
        <div className={styles.prompt}>
          <span className={styles.promptIcon} aria-hidden="true"><Icon name="chart" size={22} /></span>
          <b>Generate a company report</b>
          <p>Choose industries, created years, companies or drive statuses above, or leave them as they are to include every company. The report appears here.</p>
          <Button variant="primary" icon="chart" disabled={loading} onClick={generate}>Generate report</Button>
        </div>
      ) : drives.isError ? (
        <ErrorState message={(drives.error as Error).message} onRetry={() => drives.refetch()} />
      ) : !ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Company report table" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th rowSpan={2} className={styles.sno}>S.No</th>
                <th rowSpan={2}>Company</th>
                <th rowSpan={2}>Industry</th>
                <th colSpan={3} className={styles.band}>Recruitment drives</th>
                <th colSpan={4} className={styles.band}>Students · company total</th>
              </tr>
              <tr>
                <th>Drive</th>
                <th>Date</th>
                <th>Status</th>
                <th className={styles.num}>Invited</th>
                <th className={styles.num}>Attended</th>
                <th className={styles.num}>Placed</th>
                <th className={styles.num}>Offers</th>
              </tr>
            </thead>
            {visible.length ? (
              visible.map((g, gi) => {
                const lines = g.drives.length ? g.drives : [null];
                const span = lines.length;
                const c = g.company;
                return (
                  <tbody key={c.id} className={cx(styles.group, span > 1 && styles.merged)} style={{ animationDelay: `${Math.min(gi, 12) * 28}ms` }}>
                    {lines.map((x, i) => (
                      <tr key={x?.id ?? 'none'}>
                        {i === 0 && (
                          <>
                            <td rowSpan={span} className={styles.sno}>{first + gi + 1}</td>
                            <td rowSpan={span}>
                              <div className={styles.company}>
                                <CompanyAvatar company={c} size={28} />
                                <span className={styles.companyText}>
                                  <Link href={`/placement/companies/${c.id}`} className={styles.companyName}>{c.name}</Link>
                                  <span>{span > 1 ? `${span} drives` : c.contactName || 'No contact yet'}</span>
                                </span>
                              </div>
                            </td>
                            <td rowSpan={span}>
                              {c.industries.length ? <span className={styles.industry} title={c.industries.join(', ')}>{c.industries.join(', ')}</span> : <span className={styles.none}>—</span>}
                            </td>
                          </>
                        )}
                        {x ? (
                          <>
                            <td>
                              <Link href={`/placement/drives/${x.id}`} className={styles.drive}>
                                <b>{x.role || 'Drive'}</b>
                                <span className={styles.driveMeta}><code>{x.code}</code>{[x.type, x.mode].filter(Boolean).map((part) => ` · ${part}`).join('')}</span>
                              </Link>
                            </td>
                            <td className={styles.date}>
                              {x.duration.split(' – ').map((part, n) => <span key={n} className={n ? styles.dateTo : undefined}>{n ? `to ${part}` : part}</span>)}
                            </td>
                            <td><Status tone={DRIVE_STATUS_TONE[x.status]}>{DRIVE_STATUS_LABEL[x.status]}</Status></td>
                          </>
                        ) : (
                          <td colSpan={3} className={styles.noDrives}>No drives yet</td>
                        )}
                        {i === 0 && (
                          <>
                            <td rowSpan={span} className={cx(styles.num, !c.invited && styles.zero)}>{fmt.int(c.invited)}</td>
                            <td rowSpan={span} className={cx(styles.num, !c.attended && styles.zero)}>{fmt.int(c.attended)}</td>
                            <td rowSpan={span} className={styles.num}>{c.placed ? <span className={styles.placed}>{fmt.int(c.placed)}</span> : <span className={styles.zero}>0</span>}</td>
                            <td rowSpan={span} className={cx(styles.num, !c.offers && styles.zero)}>{fmt.int(c.offers)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                );
              })
            ) : (
              <tbody>
                <tr>
                  <td colSpan={10} className={styles.empty}>
                    <b>No companies match these filters</b>
                    <span>Change a filter or reset to see every company.</span>
                  </td>
                </tr>
              </tbody>
            )}
            {groups.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3}>Total · {plural(groups.length, 'company', 'companies')}</td>
                  <td colSpan={3}>{plural(totals.drives, 'drive', 'drives')}</td>
                  <td className={styles.num}>{fmt.int(totals.invited)}</td>
                  <td className={styles.num}>{fmt.int(totals.attended)}</td>
                  <td className={styles.num}>{fmt.int(totals.placed)}</td>
                  <td className={styles.num}>{fmt.int(totals.offers)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {ready && !drives.isError && (
        <footer className={styles.pager}>
          <label className={styles.perPage}>
            Rows per page
            <Select aria-label="Companies per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          <span className={styles.range}>
            {groups.length ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, groups.length))} of ${plural(groups.length, 'company', 'companies')}` : '0 companies'}
          </span>
          <span className={styles.pages}>
            <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}><Icon name="chevLeft" size={14} /></button>
            <span className={styles.pageOf}>{current} / {pages}</span>
            <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}><Icon name="chevRight" size={14} /></button>
          </span>
        </footer>
      )}

      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={COMPANY_REPORT} />
    </section>
  );
}
