'use client';

/**
 * Colleges → Reports. The same filters as the Colleges list, then Generate report: only then are the colleges fetched
 * and shown, one group per college with its modules as lines (college cells merged down them). Filters changed
 * afterwards wait for Update report. Preview works on the generated report — print, PDF and Excel are inside it,
 * drawn with Kalvi's own template (the console has no college).
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, ErrorState, SearchInput, Select, Skeleton, Status } from '@/components/ui';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { defaultFields, loadFields, saveFields, type FieldDef, type FieldsPref, type ReportData, type ReportSpec } from '@/components/reports/model';
import styles from '@/components/reports/report.module.css';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { INSTITUTION_LABEL, type CollegeList, type CollegeRow } from '@/lib/platform';
import { ColumnsMenu, FilterBar, NO_FILTERS, filterParams, type CollegeFilters } from './CollegeFilters';
import { MODS } from './shared';

type ModuleLine = { key: string; name: string; status: 'Active' | 'Trial' | 'Selected'; amount: number | null };
type ReportRow = CollegeRow & { moduleLines: ModuleLine[] };
type Applied = { q: string; f: CollegeFilters };

const PAGE_SIZES = [10, 25, 50];
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const kindOf = (r: CollegeRow) => (r.institution ? INSTITUTION_LABEL[r.institution] : null);

/** Print / PDF / Excel columns, in the screen's order. */
export const COLLEGES_REPORT: ReportSpec = {
  id: 'platform-colleges',
  filename: 'colleges-report',
  groupNoun: ['college', 'colleges'],
  lineNoun: ['module', 'modules'],
  empty: 'No colleges match these filters.',
  nameKey: 'college',
  fields: [
    { key: 'sno', label: 'S.No', section: 'College', level: 'group', num: true, on: true },
    { key: 'college', label: 'College', section: 'College', level: 'group', on: true, w: 2 },
    { key: 'code', label: 'Code', section: 'College', level: 'group' },
    { key: 'city', label: 'City', section: 'College', level: 'group' },
    { key: 'workspace', label: 'Workspace', section: 'College', level: 'group' },
    { key: 'year', label: 'Created Year', section: 'College', level: 'group', on: true },
    { key: 'institution', label: 'Institution', section: 'College', level: 'group', on: true },
    { key: 'stage', label: 'Stage', section: 'College', level: 'group', on: true },
    { key: 'module', label: 'Module', section: 'Modules', level: 'line', on: true },
    { key: 'amount', label: 'Amount', section: 'Modules', level: 'line', num: true, on: true },
    { key: 'users', label: 'Licensed users', section: 'Subscription', level: 'group', num: true, on: true },
    { key: 'acv', label: 'Annual value', section: 'Subscription', level: 'group', num: true, on: true },
    { key: 'renewal', label: 'Renewal', section: 'Subscription', level: 'group', on: true },
    { key: 'owner', label: 'Account owner', section: 'Subscription', level: 'group' },
  ],
  layout: { title: 'Colleges report', signatory: 'Authorised signatory' },
};

/** The screen's Columns menu lists the print columns; S.No and College always show. */
const ALWAYS = ['sno', 'college'];
const REPORT_CHOICES = COLLEGES_REPORT.fields.map((fd) => ({ key: fd.key, label: fd.label, always: ALWAYS.includes(fd.key) }));
const REPORT_DEFAULTS = COLLEGES_REPORT.fields.filter((fd) => fd.on).map((fd) => fd.key);

export function CollegesReport() {
  // Draft filters only take effect when the report is generated.
  const [search, setSearch] = useState('');
  const [f, setF] = useState<CollegeFilters>(NO_FILTERS);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  useEffect(() => setPage(1), [applied, pageSize]);

  // Which columns show — the same choice Preview & print keeps (and its Fields panel edits), so screen and print match.
  const [cols, setCols] = useState<FieldsPref>(() => defaultFields(COLLEGES_REPORT));
  useEffect(() => setCols(loadFields(COLLEGES_REPORT)), []);
  const shown = [...new Set([...ALWAYS, ...cols.on])];
  const setShown = (on: string[]) => {
    const next = { order: cols.order, on: [...new Set([...ALWAYS, ...on])] };
    setCols(next);
    saveFields(COLLEGES_REPORT, next);
  };
  const fields = COLLEGES_REPORT.fields.filter((fd) => shown.includes(fd.key));
  const collegeCols = fields.filter((fd) => fd.section === 'College');
  const moduleCols = fields.filter((fd) => fd.section === 'Modules');
  const subCols = fields.filter((fd) => fd.section === 'Subscription');

  // Years and owners for the filter lists.
  const facets = useQuery({ queryKey: ['platform', 'colleges', 'facets'], queryFn: () => api.get<CollegeList>('/platform/colleges', { view: 'all', page: 1, pageSize: 1 }) });
  const report = useQuery({
    queryKey: ['platform', 'colleges-report', applied],
    queryFn: () => api.get<{ items: ReportRow[] }>('/platform/colleges/report', { view: 'all', q: applied!.q || undefined, ...filterParams(applied!.f, 'all'), sort: 'name', dir: 'asc' }),
    enabled: applied !== null,
  });
  const generate = () => {
    const next = { q: search.trim(), f };
    if (applied && JSON.stringify(next) === JSON.stringify(applied)) void report.refetch();
    setApplied(next);
    setGeneratedAt(new Date());
  };
  const changed = applied !== null && JSON.stringify({ q: search.trim(), f }) !== JSON.stringify(applied);

  const rows = report.data?.items ?? [];
  const totals = rows.reduce((t, r) => ({ modules: t.modules + r.moduleLines.length, users: t.users + r.students, acv: t.acv + (r.acv ?? 0) }), { modules: 0, users: 0, acv: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const visible = rows.slice(first, first + pageSize);

  // What the applied filters cover, in words, for the printed sheet.
  const filterWords = useMemo(() => {
    if (!applied) return '';
    const a = applied.f;
    const name = (k: string) => MODS.find((m) => m.key === k)?.name ?? k;
    return [
      applied.q && `Search "${applied.q}"`,
      a.year && `Created ${a.year}`,
      a.kind && (a.kind === 'NONE' ? 'Institution not configured' : INSTITUTION_LABEL[a.kind as keyof typeof INSTITUTION_LABEL]),
      a.stages.length && `Stage: ${a.stages.map((s) => s.charAt(0) + s.slice(1).toLowerCase()).join(', ')}`,
      a.modules.length && `Modules: ${a.modules.map(name).join(', ')}`,
      a.renewal && `Renewal: ${a.renewal === 'none' ? 'not scheduled' : a.renewal === 'expired' ? 'expired' : `next ${a.renewal} days`}`,
      (a.usersMin || a.usersMax) && `Users ${a.usersMin || 0}–${a.usersMax || '∞'}`,
      (a.acvMin || a.acvMax) && `Annual value ₹${a.acvMin || 0}–${a.acvMax ? `₹${a.acvMax}` : '∞'}`,
      a.owner && `Owner: ${a.owner}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }, [applied]);

  const data = useMemo<ReportData>(
    () => ({
      title: 'Colleges report',
      filters: filterWords,
      counts: `${plural(rows.length, 'college', 'colleges')} · ${plural(totals.modules, 'module', 'modules')}`,
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: { name: 'Kalvi', initials: 'K', brandColor: '#17181B', code: 'KALVI', meta: 'Platform console' },
      summary: [
        ['Colleges', rows.length],
        ['Live', rows.filter((r) => r.stage === 'LIVE').length],
        ['Onboarding', rows.filter((r) => r.stageLabel === 'Onboarding').length],
        ['Draft', rows.filter((r) => r.stage === 'DRAFT').length],
        ['Licensed users', fmt.int(totals.users)],
        ['Annual value', fmt.inr(totals.acv)],
      ],
      groups: rows.map((r, i) => ({
        key: r.id,
        head: {
          sno: i + 1,
          college: r.name,
          code: r.code,
          city: r.city,
          workspace: `${r.slug}.kalvi.app`,
          year: r.createdAt.slice(0, 4),
          institution: kindOf(r),
          stage: r.stageLabel,
          users: r.students ? fmt.int(r.students) : null,
          acv: r.acv ? fmt.inr(r.acv) : r.stage === 'DRAFT' ? 'Not priced' : null,
          renewal: r.renewsOn ? fmt.date(r.renewsOn) : null,
          owner: r.accountOwner,
        },
        lines: r.moduleLines.length
          ? r.moduleLines.map((m) => ({ module: m.name, amount: m.amount != null ? fmt.inr(m.amount) : null }))
          : [{ module: 'No modules', amount: null }],
      })),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [report.data, filterWords, generatedAt],
  );

  const ready = applied !== null && !report.isLoading;
  return (
    <section className={cx(styles.card, 'm-5 mt-4')} aria-label="Colleges report">
      {/* Row 1: what goes into the report. */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Report filters">
        <SearchInput value={search} onChange={setSearch} label="Search colleges" placeholder="Search colleges" className="h-9! min-w-[220px] flex-[2.4] rounded-8! bg-white px-3!" />
        <FilterBar value={f} onChange={setF} view="all" modules={MODS} owners={facets.data?.owners ?? []} years={facets.data?.years ?? []} renewal={false} more={false} fill />
        <ColumnsMenu choices={REPORT_CHOICES} shown={shown} defaults={REPORT_DEFAULTS} onChange={setShown} />
      </div>
      {/* Row 2: the report's buttons (and a note when the filters changed since Generate). */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <span className="text-13 text-ink-3" role="status">
          {changed ? (
            <span className={styles.stale}>
              <Icon name="info" size={12} />
              Filters changed. Click Update report to apply them.
            </span>
          ) : null}
        </span>
        <span className={styles.actions}>
          {ready && !report.isError && (
            <Button icon="eye" onClick={() => setPreview(true)} className={styles.appear}>
              Preview &amp; print
            </Button>
          )}
          <Button variant="primary" icon="chart" loading={applied !== null && report.isFetching} onClick={generate} className={cx(changed && styles.pulseButton)}>
            {changed ? 'Update report' : 'Generate report'}
          </Button>
        </span>
      </div>

      {!applied ? (
        <div className={styles.prompt}>
          <span className={styles.promptIcon} aria-hidden="true">
            <Icon name="chart" size={22} />
          </span>
          <b>Generate a colleges report</b>
          <Button variant="primary" icon="chart" onClick={generate}>
            Generate report
          </Button>
        </div>
      ) : report.isError ? (
        <ErrorState message={(report.error as Error).message} onRetry={() => report.refetch()} />
      ) : !ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Colleges report table" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                {fields.map((fd) => (
                  <th key={fd.key} className={headClass(fd)}>
                    {fd.label}
                  </th>
                ))}
              </tr>
            </thead>
            {visible.length ? (
              visible.map((r, gi) => {
                // One line per module while a module column shows; otherwise one line per college.
                const lines: Array<ModuleLine | null> = moduleCols.length && r.moduleLines.length ? r.moduleLines : [null];
                const span = lines.length;
                return (
                  <tbody key={r.id} className={cx(styles.group, span > 1 && styles.merged)} style={{ animationDelay: `${Math.min(gi, 12) * 28}ms` }}>
                    {lines.map((m, i) => (
                      <tr key={m?.key ?? 'none'}>
                        {i === 0 &&
                          collegeCols.map((fd) => {
                            const [node, cls] = groupCell(fd.key, r, first + gi + 1);
                            return (
                              <td key={fd.key} rowSpan={span} className={cls}>
                                {node}
                              </td>
                            );
                          })}
                        {moduleCols.length > 0 &&
                          (m ? (
                            moduleCols.map((fd) => {
                              const [node, cls] = lineCell(fd.key, m);
                              return (
                                <td key={fd.key} className={cls}>
                                  {node}
                                </td>
                              );
                            })
                          ) : (
                            <td colSpan={moduleCols.length} className={styles.noDrives}>
                              No modules
                            </td>
                          ))}
                        {i === 0 &&
                          subCols.map((fd) => {
                            const [node, cls] = groupCell(fd.key, r, first + gi + 1);
                            return (
                              <td key={fd.key} rowSpan={span} className={cls}>
                                {node}
                              </td>
                            );
                          })}
                      </tr>
                    ))}
                  </tbody>
                );
              })
            ) : (
              <tbody>
                <tr>
                  <td colSpan={fields.length} className={styles.empty}>
                    <b>No colleges match these filters</b>
                  </td>
                </tr>
              </tbody>
            )}
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={collegeCols.length}>Total · {plural(rows.length, 'college', 'colleges')}</td>
                  {moduleCols.length > 0 && <td colSpan={moduleCols.length}>{plural(totals.modules, 'module', 'modules')}</td>}
                  {subCols.map((fd) => (
                    <td key={fd.key} className={fd.num ? styles.num : undefined}>
                      {fd.key === 'users' ? fmt.int(totals.users) : fd.key === 'acv' ? fmt.inr(totals.acv) : null}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {ready && !report.isError && (
        <footer className={styles.pager}>
          <label className={styles.perPage}>
            Rows per page
            <Select aria-label="Colleges per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
          <span className={styles.range}>{rows.length ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, rows.length))} of ${plural(rows.length, 'college', 'colleges')}` : '0 colleges'}</span>
          <span className={styles.pages}>
            <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)} className={cx(styles.pageButton, 'w-auto! gap-1 px-2.5')}>
              <Icon name="chevLeft" size={14} />
              Previous
            </button>
            <span className={styles.pageOf}>
              {current} / {pages}
            </span>
            <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)} className={cx(styles.pageButton, 'w-auto! gap-1 px-2.5')}>
              Next
              <Icon name="chevRight" size={14} />
            </button>
          </span>
        </footer>
      )}

      <PrintPreview
        open={preview}
        onClose={() => {
          setPreview(false);
          setCols(loadFields(COLLEGES_REPORT));
        }}
        data={data}
        spec={COLLEGES_REPORT}
      />
    </section>
  );
}

const headClass = (fd: FieldDef) => (fd.key === 'sno' ? styles.sno : fd.num ? styles.num : undefined);
const dash = <span className={styles.none}>—</span>;

/** A college-level cell: its content and class. */
function groupCell(key: string, r: ReportRow, sno: number): [ReactNode, string | undefined] {
  switch (key) {
    case 'sno':
      return [sno, styles.sno];
    case 'college':
      return [
        <div key="c" className={styles.company}>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-7 bg-shell text-105 font-semibold text-ink-2">{r.code.slice(0, 2)}</span>
          <span className={styles.companyText}>
            <Link href={`/platform/colleges/${r.id}`} className={styles.companyName}>
              {r.name}
            </Link>
            <span>
              {r.code}
              {r.city ? ` · ${r.city}` : ''}
            </span>
          </span>
        </div>,
        undefined,
      ];
    case 'code':
      return [<span key="c" className="mono text-12">{r.code}</span>, styles.nowrapCell];
    case 'city':
      return [r.city || dash, undefined];
    case 'workspace':
      return [<span key="w" className="mono text-12">{r.slug}.kalvi.app</span>, styles.nowrapCell];
    case 'year':
      return [r.createdAt.slice(0, 4), styles.nowrapCell];
    case 'institution':
      return [kindOf(r) ?? dash, undefined];
    case 'stage':
      return [
        <Status key="s" color={r.stage === 'LIVE' ? '#2F7A4D' : '#A3A6AC'} className={r.stage === 'LIVE' ? 'st-live' : undefined}>
          {r.stageLabel}
        </Status>,
        undefined,
      ];
    case 'users':
      return [r.students ? fmt.int(r.students) : '—', cx(styles.num, !r.students && styles.zero)];
    case 'acv':
      return [r.acv ? fmt.inr(r.acv) : r.stage === 'DRAFT' ? 'Not priced' : '—', cx(styles.num, !r.acv && styles.zero)];
    case 'renewal':
      return [r.renewsOn ? fmt.date(r.renewsOn) : dash, styles.nowrapCell];
    case 'owner':
      return [r.accountOwner || dash, undefined];
    default:
      return [null, undefined];
  }
}

/** A module-level cell: its content and class. */
function lineCell(key: string, m: ModuleLine): [ReactNode, string | undefined] {
  if (key === 'module') return [m.name, undefined];
  return [m.amount != null ? fmt.inr(m.amount) : '—', cx(styles.num, m.amount == null && styles.zero)];
}
