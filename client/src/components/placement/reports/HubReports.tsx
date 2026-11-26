'use client';

/**
 * Placement → Reports tabs that hold several related reports (no sub-tabs: a "Report" chooser is the first filter
 * row), and the reports that also live on their own pages:
 *   Registrations — class-wise summary and student-wise list (DPC verification, PC confirmation).
 *   Drives        — Drive list (every drive, company-wise) · Drive candidates (pick a drive: its candidates,
 *                   eligibility, response, approval and round results) · Round-wise results.
 *   Companies     — Company-wise results · Selected students (who each company selected) · Company history (across
 *                   batches) · Company list (directory with contacts).
 * Each is the same report as on its page, with the same filters, Generate and Preview; a sub-report shows only to
 * people who may see its data.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { ErrorState, Select, Skeleton } from '@/components/ui';
import { CompanyReport } from '@/app/(college)/placement/companies/CompanyReport';
import { DriveReport } from '@/app/(college)/placement/drives/DriveReport';
import { ResultsReport } from '@/components/placement/drives/workspace/ResultsReport';
import { RegistrationReports, type ReportKind } from '@/components/placement/registrations/RegistrationReports';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { CompanyList } from '@/lib/placementCompanies';
import { DRIVE_STATUS_LABEL, type DriveDetail, type DriveRow, type DriveStatus, type Options, type OptionsInUse } from '@/lib/placementDrives';
import type { Catalog } from '@/lib/placementHub';
import { useCan } from '@/lib/session';
import { CompaniesReport, HistoryReport, RoundsReport, SelectedReport } from './CompanyReports';
import { useAllData, type StudentFilters } from './data';
import { ReportPicker } from './Frame';
import styles from './reports.module.css';

type Sub<K extends string> = { key: K; label: string; hint: string; show?: boolean; render: () => ReactNode };
/** One report tab holding several reports: the Report chooser on top, each report drawn once opened and kept while you switch. */
function Grouped<K extends string>({ label, subs, initial }: { label: string; subs: Array<Sub<K>>; initial?: K }) {
  const shown = subs.filter((x) => x.show !== false);
  const [picked, setPicked] = useState<K | undefined>(initial);
  const kind = shown.some((x) => x.key === picked) ? picked! : shown[0]?.key;
  const [seen, setSeen] = useState<Set<K>>(() => new Set(initial ? [initial] : []));
  // The report being left stays mounted too, so its filters and table survive the switch.
  const pick = (k: K) => {
    setSeen((cur) => {
      const next = new Set(cur).add(k);
      if (kind) next.add(kind);
      return next;
    });
    setPicked(k);
  };
  return (
    <section className={cx(styles.panel, styles.grouped)} aria-label={label}>
      {shown.length > 1 && <ReportPicker value={kind as K} onChange={pick} items={shown.map((x) => ({ value: x.key, label: x.label, hint: x.hint }))} />}
      {shown.map((x) => (x.key === kind || seen.has(x.key) ? <div key={x.key} role="tabpanel" aria-label={x.label} hidden={x.key !== kind}>{x.render()}</div> : null))}
    </section>
  );
}

// ───────────────────────────── Registrations ─────────────────────────────

export function RegistrationsReports() {
  const structure = useQuery({ queryKey: ['placement', 'options'], queryFn: () => api.get<Options>('/placement/options'), staleTime: 5 * 60_000 });
  const inUse = useQuery({ queryKey: ['placement', 'options', 'in-use', 'registration'], queryFn: () => api.get<OptionsInUse>('/placement/options/in-use', { for: 'registration' }), staleTime: 30_000 });
  const [kind, setKind] = useState<ReportKind>('classes');
  return (
    <section className={styles.panel} aria-label="Registrations">
      <RegistrationReports options={structure.data} counts={inUse.data?.counts} kind={kind} onKind={setKind} />
    </section>
  );
}

// ───────────────────────────── Drives ─────────────────────────────

/** Every drive; the list endpoint pages at 200 (the Drives page shares this). */
async function allDrives() {
  const query = (page: number) => api.get<{ items: DriveRow[]; pageCount: number }>('/placement/drives', { view: 'all', page, pageSize: 200 });
  const first = await query(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => query(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}
const useAllDrives = () => useQuery({ queryKey: ['placement', 'drives', 'all-list'], queryFn: allDrives });

export type DrivesKind = 'list' | 'candidates' | 'rounds';
/** Drives: the drive list and one drive's candidates need Drives → View; round-wise results only Reports → View. */
export function DrivesReports({ initial }: { initial?: DrivesKind }) {
  const can = useCan();
  const drives = can('placement.drives.view');
  return (
    <Grouped<DrivesKind>
      label="Drives"
      initial={initial}
      subs={[
        { key: 'list', label: 'Drive list', hint: 'Every drive, company-wise — dates, type and mode, status, eligible, accepted and approved students.', show: drives, render: () => <div className={styles.indent}><DriveList /></div> },
        { key: 'candidates', label: 'Drive candidates', hint: 'One drive’s candidates — eligibility, response, approval and every round’s result.', show: drives, render: () => <DriveCandidates /> },
        { key: 'rounds', label: 'Round-wise results', hint: 'Each drive’s rounds — took part, selected, not selected, absent and pass rate.', render: () => <RoundsReport /> },
      ]}
    />
  );
}

function DriveList() {
  const cat = useQuery({ queryKey: ['placement', 'catalog'], queryFn: () => api.get<Catalog>('/placement/catalog'), staleTime: Infinity });
  const list = useAllDrives();
  // Every student's drives — for the Students view of the list.
  const people = useAllData();
  return (
    <DriveReport
      drives={list.data ?? []}
      loading={list.isLoading || list.isFetching}
      error={list.isError ? (list.error as Error) : null}
      onRefresh={() => (void list.refetch(), void people.refetch())}
      modes={cat.data?.driveModes ?? []}
      types={cat.data?.driveTypes ?? []}
      people={people.data}
    />
  );
}

const STATUS_ORDER: DriveStatus[] = ['ONGOING', 'UPCOMING', 'COMPLETED'];

const companyOf = (d: DriveRow) => d.companyId ?? `name:${d.company.trim().toLowerCase()}`;

/** Pick a company, then one of its drives (or any drive), then its candidate report — the same one as the drive's Report tab. */
function DriveCandidates() {
  const list = useAllDrives();
  const [company, setCompany] = useState('');
  const [id, setId] = useState('');
  const detail = useQuery({ queryKey: ['placement', 'drives', 'detail', id], queryFn: () => api.get<DriveDetail>(`/placement/drives/${id}`), enabled: !!id });
  // The companies that held drives, A–Z, each with how many.
  const companies = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>();
    for (const d of list.data ?? []) m.set(companyOf(d), { name: d.company, n: (m.get(companyOf(d))?.n ?? 0) + 1 });
    return [...m.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [list.data]);
  // The picked company's drives (or every drive): ongoing first, then upcoming, then completed; newest first within each.
  const byStatus = useMemo(() => {
    const drives = [...(list.data ?? [])].filter((d) => !company || companyOf(d) === company).sort((a, b) => b.heldFrom.localeCompare(a.heldFrom));
    return STATUS_ORDER.map((st) => ({ st, drives: drives.filter((d) => d.status === st) })).filter((g) => g.drives.length);
  }, [list.data, company]);
  const pickCompany = (c: string) => {
    setCompany(c);
    const mine = (list.data ?? []).filter((d) => !c || companyOf(d) === c);
    // A company with one drive opens it straight away; a drive of another company is let go.
    if (c && mine.length === 1) setId(mine[0]!.id);
    else if (id && !mine.some((d) => d.id === id)) setId('');
  };
  return (
    <div className={styles.panel}>
      <div className={styles.row} role="group" aria-label="Drive">
        <span className={styles.rowLabel}>Drive</span>
        <div className={styles.rowFilters}>
          <Select aria-label="Pick a company" value={company} onChange={(e) => pickCompany(e.target.value)} className="max-w-[320px]">
            <option value="">{list.data ? 'All companies' : 'Loading companies…'}</option>
            {companies.map(([key, c]) => (
              <option key={key} value={key}>{`${c.name} · ${c.n} ${c.n === 1 ? 'drive' : 'drives'}`}</option>
            ))}
          </Select>
          <Select aria-label="Pick a drive" value={id} onChange={(e) => setId(e.target.value)} className={styles.drivePick}>
            <option value="">{list.data ? 'Pick a drive…' : 'Loading drives…'}</option>
            {byStatus.map((g) => (
              <optgroup key={g.st} label={DRIVE_STATUS_LABEL[g.st]}>
                {g.drives.map((d) => (
                  <option key={d.id} value={d.id}>{[d.company, d.role || 'Drive', d.duration, d.code].filter(Boolean).join(' · ')}</option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
      </div>
      {!id ? (
        <div className={styles.prompt}>
          <span className={styles.promptIcon} aria-hidden="true"><Icon name="person" size={22} /></span>
          <b>Pick a drive</b>
          <p>Pick the company, then its drive: its candidates with eligibility, response, approval and every round’s result — filter, group, generate and print, the same as the drive’s Report tab.</p>
        </div>
      ) : detail.isError ? (
        <ErrorState message={(detail.error as Error).message} onRetry={() => detail.refetch()} />
      ) : !detail.data ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <ResultsReport key={id} d={detail.data} className={styles.embedded} />
      )}
    </div>
  );
}

// ───────────────────────────── Companies ─────────────────────────────

export type CompaniesKind = 'results' | 'selected' | 'history' | 'list';
/** Companies: results, selected students and history need Reports → View; the company list (contacts) Companies → View. */
export function CompaniesReports({ initial, onOpenStudents }: { initial?: CompaniesKind; onOpenStudents: (p: Partial<StudentFilters>) => void }) {
  const can = useCan();
  return (
    <Grouped<CompaniesKind>
      label="Companies"
      initial={initial}
      subs={[
        { key: 'results', label: 'Company-wise results', hint: 'Each company’s drives for the students you pick — eligible, sent, selected, not selected, packages.', render: () => <CompaniesReport onOpenStudents={onOpenStudents} /> },
        { key: 'selected', label: 'Selected students', hint: 'Each company and the students it selected — department, batch, drive, role offered and package.', render: () => <SelectedReport /> },
        { key: 'history', label: 'Company history', hint: 'Each company across batches — drives, roles offered, students sent, placed, offers, packages.', render: () => <HistoryReport /> },
        { key: 'list', label: 'Company list', hint: 'The company directory — industry, contact, email, mobile, drives, students invited, attended and placed.', show: can('placement.companies.view'), render: () => <div className={styles.indent}><CompanyListReport /></div> },
      ]}
    />
  );
}

// ───────────────────────────── Company list ─────────────────────────────

export function CompanyListReport() {
  const list = useQuery({ queryKey: ['placement', 'companies', 'list', ''], queryFn: () => api.get<CompanyList>('/placement/companies') });
  const industryList = useQuery({ queryKey: ['fields', 'options', 'industry'], queryFn: () => api.get<{ items: string[] }>('/fields/options', { kind: 'industry' }), staleTime: 30_000 });
  const companies = useMemo(() => list.data?.items ?? [], [list.data]);
  const industryNames = useMemo(() => [...new Set([...(industryList.data?.items ?? []), ...companies.flatMap((c) => c.industries)])].sort((a, b) => a.localeCompare(b)), [industryList.data, companies]);
  return list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} /> : <CompanyReport companies={companies} industryNames={industryNames} loading={!list.data} />;
}
