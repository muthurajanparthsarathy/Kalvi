'use client';

/**
 * Four company-side reports over the same dataset (students of the chosen batches, in the picked classes):
 *   Companies — every company that came, a line per drive: eligible, accepted, students sent, selected, not selected,
 *               absent, still in rounds, where students went out (per round), packages.
 *   Round-wise — a drive's rounds: took part, selected, not selected, absent, not updated, pass rate.
 *   Company history — a company across batches: drives, roles offered, students sent, placed, offers, packages.
 *   Selected students — each company and every student it selected: class, batch, drive, role offered, package.
 */
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton, Status, type MultiGroup } from '@/components/ui';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { facetCounts, narrow } from '@/components/reports/facets';
import { cx, fmt } from '@/lib/format';
import { DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE } from '@/lib/placementDrives';
import { useMe } from '@/lib/session';
import { BATCH_GROUPS, classFacets, classOptions, classPicked, classText, inClass, lpa, narrowClass, NO_CLASS, packages, pairsOf, pct, printData, summary, useAllData, useReportOptions, useStructure, type ClassFilters, type Dataset, type Drive, type DriveEntry, type Pair, type Student, type StudentFilters } from './data';
import { CountLink, FilterRows, GroupTable, Prompt, ReportFoot, type GroupRow, type Head } from './Frame';
import { candidateCounts, candidatePrint, candidateSpec, CandidatesTable, counted, ViewToggle, type CandidateGroup, type View } from './Candidates';
import { useReport } from './useReport';
import styles from './reports.module.css';

const z = (n: number) => (n ? fmt.int(n) : <span className={styles.zero}>0</span>);
const loading = <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>;

/** Each drive's entries for the students in the picked classes. */
function entriesByDrive(data: Dataset | undefined, f: ClassFilters) {
  const map = new Map<string, Array<{ x: Student; e: DriveEntry }>>();
  for (const x of data?.students ?? []) {
    if (!inClass(f, x)) continue;
    for (const e of x.drives) map.set(e.driveId, [...(map.get(e.driveId) ?? []), { x, e }]);
  }
  return map;
}
/** How a drive went for these students. */
function driveTally(d: Drive, list: Array<{ x: Student; e: DriveEntry }>) {
  const went = list.filter((v) => v.e.attended);
  const outs = new Map<number, { out: number; absent: number }>();
  for (const v of went) if (v.e.out) {
    const o = outs.get(v.e.out.no) ?? { out: 0, absent: 0 };
    if (v.e.out.absent) o.absent++;
    else o.out++;
    outs.set(v.e.out.no, o);
  }
  const offers = went.filter((v) => v.e.offer).map((v) => ({ ...v.e.offer!, driveId: d.id }));
  return {
    eligible: list.filter((v) => v.e.eligible).length,
    accepted: list.filter((v) => v.e.response === 'ACCEPTED').length,
    sent: went.length,
    selected: offers.length,
    notSelected: went.filter((v) => v.e.out && !v.e.out.absent).length,
    absent: went.filter((v) => v.e.out?.absent).length,
    inProgress: went.filter((v) => v.e.outcome === 'IN_PROGRESS').length,
    outs: [...outs.entries()].sort((p, q) => p[0] - q[0]),
    offers,
  };
}
type DriveTally = ReturnType<typeof driveTally>;
const outText = (t: DriveTally) => t.outs.map(([no, o]) => `R${no}: ${o.out}${o.absent ? ` (+${o.absent} absent)` : ''}`).join(' · ');

// ───────────────────────────── Companies ─────────────────────────────

const STUDENTS_SPEC = candidateSpec('report-companies-students', 'Company-wise students', 'Company', true);

type CompanyFilters = ClassFilters & { companies: string[]; roles: string[]; driveStatus: string[]; packages: string[] };
const NO_COMPANY: CompanyFilters = { ...NO_CLASS, companies: [], roles: [], driveStatus: [], packages: [] };
/** A drive's package as a filter value ('none' = not disclosed). */
const packageKey = (d: Drive) => d.package ?? 'none';
const packageLabel = (v: string) => (v === 'none' ? 'Not disclosed' : v);

export function CompaniesReport({ onOpenStudents }: { onOpenStudents: (p: Partial<StudentFilters>) => void }) {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport(NO_COMPANY);
  const [preview, setPreview] = useState(false);
  // Companies (each with its drives) or Students (one line per student, each with the drive).
  const [view, setView] = useState<View>('report');
  const { f, a, set } = r;
  const data = r.data.data;
  // Related filters over each student's drives: each lists only what goes with the others.
  const everyone = useAllData();
  const facets = useMemo(
    () =>
      everyone.data
        ? facetCounts(pairsOf(everyone.data), { ...classFacets((p: Pair) => p.x), companies: (p) => p.d.companyId, roles: (p) => p.d.roles, driveStatus: (p) => p.d.status, packages: (p) => packageKey(p.d) }, { ...classPicked(f), companies: f.companies, roles: f.roles, driveStatus: f.driveStatus, packages: f.packages })
        : null,
    [everyone.data, f],
  );
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);

  const companies = useMemo(() => {
    const entries = entriesByDrive(data, a);
    const map = new Map<string, { key: string; name: string; companyId: string | null; drives: Array<{ d: Drive; t: DriveTally; list: Array<{ x: Student; e: DriveEntry }> }> }>();
    for (const d of data?.drives ?? []) {
      const list = entries.get(d.id) ?? [];
      if (!list.length) continue;
      if (a.companies.length && !(d.companyId && a.companies.includes(d.companyId))) continue;
      if (a.roles.length && !d.roles.some((x) => a.roles.includes(x))) continue;
      if (a.driveStatus.length && !a.driveStatus.includes(d.status)) continue;
      if (a.packages.length && !a.packages.includes(packageKey(d))) continue;
      const key = d.companyId ?? d.company;
      const c = map.get(key) ?? { key, name: d.company, companyId: d.companyId, drives: [] };
      c.drives.push({ d, t: driveTally(d, list), list });
      map.set(key, c);
    }
    return [...map.values()].sort((p, q) => p.name.localeCompare(q.name));
  }, [data, a]);
  const all = companies.flatMap((c) => c.drives);
  // The Students view: each company's students (eligible or invited), with the drive.
  const candidates: CandidateGroup[] = companies
    .map((c) => ({
      key: c.key,
      title: c.name,
      sub: `${c.drives.length} ${c.drives.length === 1 ? 'drive' : 'drives'}`,
      pairs: c.drives.flatMap(({ d, list }) => list.filter((v) => counted(v.e)).map((v) => ({ x: v.x, e: v.e, d }))),
    }))
    .filter((g) => g.pairs.length);
  const cc = candidateCounts(candidates);
  const students = view === 'students';
  const sum = (k: 'eligible' | 'accepted' | 'sent' | 'selected' | 'notSelected' | 'absent' | 'inProgress') => all.reduce((n, v) => n + v.t[k], 0);
  const pk = packages(all.flatMap((v) => v.t.offers));
  const openPlaced = (companyId: string | null) => () => onOpenStudents({ batches: a.batches, degrees: a.degrees, departments: a.departments, sections: a.sections, companies: companyId ? [companyId] : [], statuses: ['PLACED'], groupBy: 'company' });
  const openNotPlaced = (companyId: string | null) => () => onOpenStudents({ batches: a.batches, degrees: a.degrees, departments: a.departments, sections: a.sections, companies: companyId ? [companyId] : [], statuses: ['NOT_PLACED', 'IN_PROGRESS'], groupBy: 'department' });

  const lineHeads: Head[] = [
    { label: 'Drive', sub: 'Job roles' },
    { label: 'Held on', sub: 'Status' },
    { label: 'Eligible', num: true, band: 'Students' },
    { label: 'Accepted', num: true, band: 'Students' },
    { label: 'Sent', sub: 'attended', num: true, band: 'Students' },
    { label: 'Selected', num: true, band: 'Result' },
    { label: 'Not selected', num: true, band: 'Result' },
    { label: 'Absent', num: true, band: 'Result' },
    { label: 'In rounds', num: true, band: 'Result' },
    { label: 'Went out in', sub: 'per round' },
    { label: 'Package', sub: 'high · avg (LPA)', num: true },
  ];
  const rows: GroupRow[] = companies.map((c) => ({
    key: c.key,
    cells: [<span key="c" className={styles.stack}><b className={styles.strong}>{c.name}</b><span className={styles.sub}>{c.drives.length} {c.drives.length === 1 ? 'drive' : 'drives'}</span></span>],
    lines: c.drives.map(({ d, t }) => {
      const p = packages(t.offers);
      return {
        key: d.id,
        cells: [
          <span key="d" className={styles.stack}><span className={styles.strong}>{d.roles.join(', ') || 'Drive'}</span><span className={styles.sub}><span className={styles.mono}>{d.code}</span>{d.package ? ` · ${d.package}` : ''}</span></span>,
          <span key="h" className={styles.stack}><span>{d.duration}</span><Status tone={DRIVE_STATUS_TONE[d.status]}>{DRIVE_STATUS_LABEL[d.status]}</Status></span>,
          z(t.eligible),
          z(t.accepted),
          z(t.sent),
          <span key="s" className={cx(t.selected > 0 && styles.okNum)}><CountLink n={t.selected} onOpen={openPlaced(c.companyId)} /></span>,
          <span key="n" className={cx(t.notSelected > 0 && styles.badNum)}><CountLink n={t.notSelected} onOpen={openNotPlaced(c.companyId)} title="Show the students who attended this company and aren’t placed" /></span>,
          z(t.absent),
          z(t.inProgress),
          t.outs.length ? <span key="o" className={styles.outs}>{t.outs.map(([no, v]) => <span key={no} className={styles.out}>R{no}: {v.out}{v.absent ? ` +${v.absent} absent` : ''}</span>)}</span> : <span key="o" className={styles.none}>—</span>,
          p.high != null ? `${p.high} · ${p.avg}` : <span key="k" className={styles.none}>—</span>,
        ],
      };
    }),
  }));

  const spec = useMemo<ReportSpec>(() => ({
    id: 'report-companies',
    filename: 'company-wise-report',
    groupNoun: ['company', 'companies'],
    lineNoun: ['drive', 'drives'],
    empty: 'No drives for these students.',
    nameKey: 'company',
    statusKey: 'status',
    layout: { title: 'Company-wise placement report', signatory: 'Placement Officer', orientation: 'landscape' },
    fields: [
      { key: 'sno', label: 'S.No', section: 'Company', level: 'group', num: true, on: true },
      { key: 'company', label: 'Company', section: 'Company', level: 'group', on: true },
      { key: 'roles', label: 'Job roles', section: 'Drive', level: 'line', on: true },
      { key: 'code', label: 'Drive ID', section: 'Drive', level: 'line' },
      { key: 'package', label: 'Package offered', section: 'Drive', level: 'line', on: true },
      { key: 'date', label: 'Held on', section: 'Drive', level: 'line', on: true },
      { key: 'status', label: 'Status', section: 'Drive', level: 'line', on: true },
      { key: 'eligible', label: 'Eligible', section: 'Students', level: 'line', num: true, on: true },
      { key: 'accepted', label: 'Accepted', section: 'Students', level: 'line', num: true },
      { key: 'sent', label: 'Sent', section: 'Students', level: 'line', num: true, on: true },
      { key: 'selected', label: 'Selected', section: 'Result', level: 'line', num: true, on: true },
      { key: 'notSelected', label: 'Not selected', section: 'Result', level: 'line', num: true, on: true },
      { key: 'absent', label: 'Absent', section: 'Result', level: 'line', num: true, on: true },
      { key: 'inProgress', label: 'In rounds', section: 'Result', level: 'line', num: true },
      { key: 'outs', label: 'Went out in', section: 'Result', level: 'line', on: true },
      { key: 'high', label: 'Highest LPA', section: 'Package', level: 'line', num: true, on: true },
      { key: 'avg', label: 'Average LPA', section: 'Package', level: 'line', num: true },
    ] as FieldDef[],
  }), []);
  const printGroups: ReportGroup[] = companies.map((c, i) => ({
    key: c.key,
    head: { sno: i + 1, company: c.name },
    lines: c.drives.map(({ d, t }): Record<string, Cell> => {
      const p = packages(t.offers);
      return { roles: d.roles.join(', ') || 'Drive', code: d.code, package: d.package ?? 'Not disclosed', date: d.duration, status: DRIVE_STATUS_LABEL[d.status], _status: d.status, eligible: t.eligible, accepted: t.accepted, sent: t.sent, selected: t.selected, notSelected: t.notSelected, absent: t.absent, inProgress: t.inProgress, outs: outText(t) || null, high: p.high, avg: p.avg };
    }),
  }));
  const companyName = (id: string) => opts.data?.companies.find((c) => c.id === id)?.name ?? id;
  const applied = [a.companies.length && `Company: ${summary(a.companies, companyName)}`, a.roles.length && `Role: ${summary(a.roles)}`, a.driveStatus.length && summary(a.driveStatus, (v) => DRIVE_STATUS_LABEL[v as Drive['status']]), a.packages.length && `Package ${summary(a.packages, packageLabel)}`, ...classText(structure.data, a)].filter(Boolean) as string[];
  const print = students
    ? printData(me, 'Company-wise students', applied, `${fmt.int(cc.students)} students · ${fmt.int(candidates.length)} companies`, [['Companies', candidates.length], ['Students', cc.students], ['Eligible', cc.eligible], ['Accepted', cc.accepted], ['Approved', cc.approved], ['Selected', cc.selected]], candidatePrint(candidates), fmt.dayTime(r.generatedAt ?? new Date()))
    : printData(me, 'Company-wise placement report', applied, `${fmt.int(companies.length)} companies · ${fmt.int(all.length)} drives`, [['Companies', companies.length], ['Drives', all.length], ['Students sent', sum('sent')], ['Selected', sum('selected')], ['Not selected', sum('notSelected')], ['Highest LPA', pk.high], ['Average LPA', pk.avg]], printGroups, fmt.dayTime(r.generatedAt ?? new Date()));

  return (
    <section className={styles.panel} aria-label="Companies">
      <FilterRows
        rows={[
          {
            label: 'Drives',
            content: (
              <>
                <MultiSelect icon="building" label="Company" allLabel="All companies" options={narrow((opts.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })), facets?.companies, f.companies)} value={f.companies} onChange={set('companies')} searchable empty="No companies in these filters" />
                <MultiSelect icon="bag" label="Role" allLabel="All roles" options={narrow((opts.data?.roles ?? []).map((v) => ({ value: v, label: v })), facets?.roles, f.roles)} value={f.roles} onChange={set('roles')} searchable empty="No job roles in these filters" />
                <MultiSelect icon="sparkle" label="Drive status" allLabel="All drive statuses" options={narrow((['UPCOMING', 'ONGOING', 'COMPLETED'] as const).map((v) => ({ value: v, label: DRIVE_STATUS_LABEL[v] })), facets?.driveStatus, f.driveStatus)} value={f.driveStatus} onChange={set('driveStatus')} />
                <MultiSelect icon="tag" label="Package" allLabel="All packages" options={narrow([...new Map((everyone.data?.drives ?? []).map((d) => [packageKey(d), d.ctcMin ?? Infinity])).entries()].sort((p, q) => p[1] - q[1] || p[0].localeCompare(q[0])).map(([v]) => ({ value: v, label: packageLabel(v) })), facets?.packages, f.packages)} value={f.packages} onChange={set('packages')} />
              </>
            ),
          },
          { label: 'Students', content: <ClassControls o={o} f={f} set={set} /> },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="Counts only the students of the picked batches and classes — pick a batch to see the companies that came for it." />
      {!r.applied ? (
        <Prompt icon="building" title="Generate a company-wise report" onGenerate={r.generate}>
          Every company that came for the picked batches, with each drive: how many students were eligible, accepted and sent, how many were selected, not selected or absent, which round they went out in, and the packages.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        loading
      ) : (
        <>
          <div className={styles.figures}>
            <div className={styles.figure}><span>Companies</span><b>{fmt.int(companies.length)}</b><small>{fmt.int(all.length)} drives</small></div>
            <div className={styles.figure}><span>Students sent</span><b>{fmt.int(sum('sent'))}</b><small>{fmt.int(sum('eligible'))} eligible</small></div>
            <div className={cx(styles.figure, styles.figureOk)}><span>Selected</span><b>{fmt.int(sum('selected'))}</b><small>{pct(sum('selected'), sum('sent'))} of sent</small></div>
            <div className={cx(styles.figure, styles.figureBad)}><span>Not selected</span><b>{fmt.int(sum('notSelected'))}</b><small>{fmt.int(sum('absent'))} absent · {fmt.int(sum('inProgress'))} in rounds</small></div>
            <div className={styles.figure}><span>Highest package</span><b>{pk.high != null ? lpa(pk.high) : '—'}</b><small>{pk.avg != null ? `average ${lpa(pk.avg)}` : 'no packages recorded'}</small></div>
          </div>
          <div className="flex flex-wrap items-center gap-3 px-1 pb-2">
            {students && (
              <span className="text-12 text-ink-3">
                {fmt.int(cc.students)} students · {fmt.int(cc.eligible)} eligible · {fmt.int(cc.accepted)} accepted · {fmt.int(cc.approved)} approved · {fmt.int(cc.selected)} selected
              </span>
            )}
            <span className="ml-auto">
              <ViewToggle value={view} onChange={setView} report="Companies" students={cc.students} />
            </span>
          </div>
          {students ? (
            <CandidatesTable groups={candidates} groupLabel="Company" withDrive label="Company-wise students" />
          ) : (
            <GroupTable
              label="Company-wise report"
              groupHeads={[{ label: 'Company' }]}
              lineHeads={lineHeads}
              rows={rows}
              numbering="group"
              noun={['company', 'companies']}
              minWidth={1400}
              foot={['', `Total · ${companies.length} companies`, `${all.length} drives`, '', fmt.int(sum('eligible')), fmt.int(sum('accepted')), fmt.int(sum('sent')), fmt.int(sum('selected')), fmt.int(sum('notSelected')), fmt.int(sum('absent')), fmt.int(sum('inProgress')), '', pk.high != null ? `${pk.high} · ${pk.avg}` : '']}
            />
          )}
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={students ? STUDENTS_SPEC : spec} />
    </section>
  );
}

/** Batch · Degree · Department · Section, the same on every tab. */
function ClassControls<F extends ClassFilters>({ o, f, set, noSection }: { o: ReturnType<typeof classOptions>; f: F; set: <K extends keyof F>(k: K) => (v: F[K]) => void; noSection?: boolean }) {
  return (
    <>
      <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches') as (v: string[]) => void} />
      <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees') as (v: string[]) => void} />
      <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments') as (v: string[]) => void} searchable />
      {!noSection && <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections') as (v: string[]) => void} />}
    </>
  );
}

// ───────────────────────────── Round-wise ─────────────────────────────

type RoundFilters = ClassFilters & { companies: string[]; drives: string[] };
const NO_ROUND: RoundFilters = { ...NO_CLASS, companies: [], drives: [] };

export function RoundsReport() {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport(NO_ROUND);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const data = r.data.data;
  // Related filters over the drives students went to (with rounds): each lists only what goes with the others.
  const everyone = useAllData();
  const facets = useMemo(
    () =>
      everyone.data
        ? facetCounts(pairsOf(everyone.data, (p) => p.e.attended && p.d.rounds.length > 0), { ...classFacets((p: Pair) => p.x), companies: (p) => p.d.companyId, drives: (p) => p.d.id }, { ...classPicked(f), companies: f.companies, drives: f.drives })
        : null,
    [everyone.data, f],
  );
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);

  const drives = useMemo(() => {
    const entries = entriesByDrive(data, a);
    return (data?.drives ?? [])
      .filter((d) => d.rounds.length && (entries.get(d.id) ?? []).some((v) => v.e.attended))
      .filter((d) => (!a.companies.length || (d.companyId && a.companies.includes(d.companyId))) && (!a.drives.length || a.drives.includes(d.id)))
      .map((d) => {
        const went = (entries.get(d.id) ?? []).filter((v) => v.e.attended);
        const rounds = d.rounds.map((rd, i) => {
          const cells = went.map((v) => v.e.cells[i]).filter((c) => c && c !== 'NOT_PARTICIPATED');
          const n = (c: string) => cells.filter((x) => x === c).length;
          return { ...rd, took: cells.length, selected: n('SELECTED'), notSelected: n('NOT_SELECTED'), absent: n('NOT_ATTENDED'), open: n('NOT_UPDATED') };
        });
        return { d, sent: went.length, rounds };
      });
  }, [data, a]);
  const driveOptions = narrow((everyone.data?.drives ?? data?.drives ?? []).map((d) => ({ value: d.id, label: d.company, hint: `${d.roles.join(', ') || 'Drive'} · ${d.duration}` })), facets?.drives, f.drives);

  const lineHeads: Head[] = [
    { label: 'Round' },
    { label: 'Took part', num: true },
    { label: 'Selected', num: true },
    { label: 'Not selected', num: true },
    { label: 'Absent', num: true },
    { label: 'Not updated', num: true },
    { label: 'Pass rate', sub: 'selected of took part', num: true },
  ];
  const rows: GroupRow[] = drives.map(({ d, sent, rounds }) => ({
    key: d.id,
    cells: [<span key="d" className={styles.stack}><b className={styles.strong}>{d.company}</b><span className={styles.sub}>{d.roles.join(', ') || 'Drive'} · {d.duration} · {sent} sent</span></span>],
    lines: rounds.map((rd) => ({
      key: `${d.id}:${rd.no}`,
      cells: [
        <span key="r">Round {rd.no} · {rd.name}</span>,
        z(rd.took),
        <span key="s" className={cx(rd.selected > 0 && styles.okNum)}>{z(rd.selected)}</span>,
        <span key="n" className={cx(rd.notSelected > 0 && styles.badNum)}>{z(rd.notSelected)}</span>,
        z(rd.absent),
        z(rd.open),
        <span key="p" className={styles.pctBar}><i style={{ ['--w' as string]: rd.took ? `${Math.round((rd.selected / rd.took) * 100)}%` : '0%' }} />{pct(rd.selected, rd.took)}</span>,
      ],
    })),
  }));
  const spec = useMemo<ReportSpec>(() => ({
    id: 'report-rounds',
    filename: 'round-wise-report',
    groupNoun: ['drive', 'drives'],
    lineNoun: ['round', 'rounds'],
    empty: 'No rounds for these students.',
    nameKey: 'drive',
    layout: { title: 'Round-wise results report', signatory: 'Placement Officer', orientation: 'landscape' },
    fields: [
      { key: 'sno', label: 'S.No', section: 'Drive', level: 'group', num: true, on: true },
      { key: 'drive', label: 'Company · drive', section: 'Drive', level: 'group', on: true },
      { key: 'round', label: 'Round', section: 'Round', level: 'line', on: true },
      { key: 'took', label: 'Took part', section: 'Round', level: 'line', num: true, on: true },
      { key: 'selected', label: 'Selected', section: 'Round', level: 'line', num: true, on: true },
      { key: 'notSelected', label: 'Not selected', section: 'Round', level: 'line', num: true, on: true },
      { key: 'absent', label: 'Absent', section: 'Round', level: 'line', num: true, on: true },
      { key: 'open', label: 'Not updated', section: 'Round', level: 'line', num: true },
      { key: 'rate', label: 'Pass rate', section: 'Round', level: 'line', num: true, on: true },
    ] as FieldDef[],
  }), []);
  const printGroups: ReportGroup[] = drives.map(({ d, rounds }, i) => ({
    key: d.id,
    head: { sno: i + 1, drive: `${d.company} · ${d.roles.join(', ') || 'Drive'} · ${d.duration}` },
    lines: rounds.map((rd) => ({ round: `Round ${rd.no} · ${rd.name}`, took: rd.took, selected: rd.selected, notSelected: rd.notSelected, absent: rd.absent, open: rd.open, rate: pct(rd.selected, rd.took) })),
  }));
  const companyName = (id: string) => opts.data?.companies.find((c) => c.id === id)?.name ?? id;
  const applied = [a.companies.length && `Company: ${summary(a.companies, companyName)}`, a.drives.length && `Drives: ${a.drives.length}`, ...classText(structure.data, a)].filter(Boolean) as string[];
  const print = printData(me, 'Round-wise results report', applied, `${fmt.int(drives.length)} drives`, [], printGroups, fmt.dayTime(r.generatedAt ?? new Date()));

  return (
    <section className={styles.panel} aria-label="Round-wise">
      <FilterRows
        rows={[
          {
            label: 'Drives',
            content: (
              <>
                <MultiSelect icon="building" label="Company" allLabel="All companies" options={narrow((opts.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })), facets?.companies, f.companies)} value={f.companies} onChange={set('companies')} searchable empty="No companies in these filters" />
                <MultiSelect icon="bag" label="Drive" allLabel="All drives" options={driveOptions} value={f.drives} onChange={set('drives')} searchable empty={everyone.data ? 'No drives in these filters' : 'Loading drives…'} panelWidth={320} />
              </>
            ),
          },
          { label: 'Students', content: <ClassControls o={o} f={f} set={set} /> },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="See where students go out: each drive's rounds with how many took part, were selected, not selected or absent." />
      {!r.applied ? (
        <Prompt icon="history" title="Generate a round-wise report" onGenerate={r.generate}>
          Each drive, round by round: how many students took part, were selected, were not selected or were absent — and the pass rate, so you can see which rounds students struggle with.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        loading
      ) : (
        <GroupTable label="Round-wise report" groupHeads={[{ label: 'Company · drive' }]} lineHeads={lineHeads} rows={rows} numbering="group" noun={['drive', 'drives']} minWidth={1000} />
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={spec} />
    </section>
  );
}

// ───────────────────────────── Company history ─────────────────────────────

type HistoryFilters = ClassFilters & { companies: string[]; roles: string[] };
const NO_HISTORY: HistoryFilters = { ...NO_CLASS, companies: [], roles: [] };

export function HistoryReport() {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport(NO_HISTORY);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const data = r.data.data;
  // Related filters over the drives students went to (role = the offer, else the drive's roles).
  const everyone = useAllData();
  const facets = useMemo(
    () =>
      everyone.data
        ? facetCounts(pairsOf(everyone.data, (p) => p.e.attended), { ...classFacets((p: Pair) => p.x), companies: (p) => p.d.companyId, roles: (p) => (p.e.offer ? [p.e.offer.role] : p.d.roles) }, { ...classPicked(f), companies: f.companies, roles: f.roles })
        : null,
    [everyone.data, f],
  );
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);

  // Company → batch: drives, students sent, offers by role, packages.
  const companies = useMemo(() => {
    const drivesById = new Map((data?.drives ?? []).map((d) => [d.id, d]));
    const map = new Map<string, { key: string; name: string; years: Map<string, { batch: string; drives: Set<string>; sent: Set<string>; placed: Set<string>; offers: Array<{ role: string; ctc: number | null }> }> }>();
    for (const x of data?.students ?? []) {
      if (!inClass(a, x)) continue;
      for (const e of x.drives) {
        const d = drivesById.get(e.driveId);
        if (!d || !e.attended) continue;
        if (a.companies.length && !(d.companyId && a.companies.includes(d.companyId))) continue;
        if (a.roles.length && !(e.offer ? a.roles.includes(e.offer.role) : d.roles.some((v) => a.roles.includes(v)))) continue;
        const key = d.companyId ?? d.company;
        const c = map.get(key) ?? { key, name: d.company, years: new Map() };
        const y = c.years.get(x.batchId) ?? { batch: x.batch, drives: new Set(), sent: new Set(), placed: new Set(), offers: [] };
        y.drives.add(d.id);
        y.sent.add(x.userId);
        if (e.offer) {
          y.placed.add(x.userId);
          y.offers.push({ role: e.offer.role, ctc: e.offer.ctc });
        }
        c.years.set(x.batchId, y);
        map.set(key, c);
      }
    }
    return [...map.values()].sort((p, q) => p.name.localeCompare(q.name)).map((c) => ({ ...c, rows: [...c.years.values()].sort((p, q) => q.batch.localeCompare(p.batch)) }));
  }, [data, a]);
  const roleText = (offers: Array<{ role: string }>) => {
    const by = new Map<string, number>();
    for (const v of offers) by.set(v.role || '—', (by.get(v.role || '—') ?? 0) + 1);
    return [...by.entries()].sort((p, q) => q[1] - p[1]).map(([role, n]) => `${role} × ${n}`).join(', ');
  };
  const lineHeads: Head[] = [
    { label: 'Batch' },
    { label: 'Drives', num: true },
    { label: 'Students sent', num: true },
    { label: 'Placed', sub: 'students', num: true },
    { label: 'Offers', num: true },
    { label: 'Roles offered' },
    { label: 'Package', sub: 'high · avg (LPA)', num: true },
  ];
  const rows: GroupRow[] = companies.map((c) => ({
    key: c.key,
    cells: [<span key="c" className={styles.stack}><b className={styles.strong}>{c.name}</b><span className={styles.sub}>{c.rows.length} {c.rows.length === 1 ? 'batch' : 'batches'}</span></span>],
    lines: c.rows.map((y) => {
      const p = packages(y.offers);
      return {
        key: `${c.key}:${y.batch}`,
        cells: [
          <span key="b" className={styles.strong}>{y.batch}</span>,
          z(y.drives.size),
          z(y.sent.size),
          <span key="p" className={cx(y.placed.size > 0 && styles.okNum)}>{z(y.placed.size)}</span>,
          z(y.offers.length),
          y.offers.length ? <span key="r">{roleText(y.offers)}</span> : <span key="r" className={styles.none}>—</span>,
          p.high != null ? `${p.high} · ${p.avg}` : <span key="k" className={styles.none}>—</span>,
        ],
      };
    }),
  }));
  const spec = useMemo<ReportSpec>(() => ({
    id: 'report-history',
    filename: 'company-history-report',
    groupNoun: ['company', 'companies'],
    lineNoun: ['batch', 'batches'],
    empty: 'No drives for these students.',
    nameKey: 'company',
    layout: { title: 'Company hiring history', signatory: 'Placement Officer', orientation: 'landscape' },
    fields: [
      { key: 'sno', label: 'S.No', section: 'Company', level: 'group', num: true, on: true },
      { key: 'company', label: 'Company', section: 'Company', level: 'group', on: true },
      { key: 'batch', label: 'Batch', section: 'Year', level: 'line', on: true },
      { key: 'drives', label: 'Drives', section: 'Year', level: 'line', num: true, on: true },
      { key: 'sent', label: 'Students sent', section: 'Year', level: 'line', num: true, on: true },
      { key: 'placed', label: 'Placed', section: 'Year', level: 'line', num: true, on: true },
      { key: 'offers', label: 'Offers', section: 'Year', level: 'line', num: true, on: true },
      { key: 'roles', label: 'Roles offered', section: 'Year', level: 'line', on: true },
      { key: 'high', label: 'Highest LPA', section: 'Package', level: 'line', num: true, on: true },
      { key: 'avg', label: 'Average LPA', section: 'Package', level: 'line', num: true, on: true },
    ] as FieldDef[],
  }), []);
  const printGroups: ReportGroup[] = companies.map((c, i) => ({
    key: c.key,
    head: { sno: i + 1, company: c.name },
    lines: c.rows.map((y) => {
      const p = packages(y.offers);
      return { batch: y.batch, drives: y.drives.size, sent: y.sent.size, placed: y.placed.size, offers: y.offers.length, roles: roleText(y.offers) || null, high: p.high, avg: p.avg };
    }),
  }));
  const companyName = (id: string) => opts.data?.companies.find((c) => c.id === id)?.name ?? id;
  const applied = [a.companies.length && `Company: ${summary(a.companies, companyName)}`, a.roles.length && `Role: ${summary(a.roles)}`, ...classText(structure.data, a)].filter(Boolean) as string[];
  const print = printData(me, 'Company hiring history', applied, `${fmt.int(companies.length)} companies`, [], printGroups, fmt.dayTime(r.generatedAt ?? new Date()));

  return (
    <section className={styles.panel} aria-label="Company history">
      <FilterRows
        rows={[
          {
            label: 'Company',
            content: (
              <>
                <MultiSelect icon="building" label="Company" allLabel="All companies" options={narrow((opts.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })), facets?.companies, f.companies)} value={f.companies} onChange={set('companies')} searchable empty="No companies in these filters" />
                <MultiSelect icon="bag" label="Role" allLabel="All roles" options={narrow((opts.data?.roles ?? []).map((v) => ({ value: v, label: v })), facets?.roles, f.roles)} value={f.roles} onChange={set('roles')} searchable empty="No job roles in these filters" />
              </>
            ),
          },
          { label: 'Students', content: <ClassControls o={o} f={f} set={set} noSection /> },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="Pick a company (e.g. Zoho) and several batches to see its hiring year by year." />
      {!r.applied ? (
        <Prompt icon="building" title="Generate a company history" onGenerate={r.generate}>
          A company across batches — for example Zoho over the last four batches: drives held, students sent, students placed and offers, the roles it hired for and the packages.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        loading
      ) : (
        <GroupTable label="Company hiring history" groupHeads={[{ label: 'Company' }]} lineHeads={lineHeads} rows={rows} numbering="group" noun={['company', 'companies']} minWidth={1000} />
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={spec} />
    </section>
  );
}

// ───────────────────────────── Selected students ─────────────────────────────

type SelectedFilters = ClassFilters & { companies: string[]; drives: string[]; roles: string[] };
const NO_SELECTED: SelectedFilters = { ...NO_CLASS, companies: [], drives: [], roles: [] };
const offerRole = (p: Pair) => p.e.offer?.role || '—';

/** Each company, then every student it selected — their class and batch, the drive, the role offered and the package. */
export function SelectedReport() {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport(NO_SELECTED);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const data = r.data.data;
  // Related filters over the offers (a student selected in a drive): each lists only what goes with the others.
  const everyone = useAllData();
  const offers = useMemo(() => pairsOf(everyone.data, (p) => !!p.e.offer), [everyone.data]);
  const facets = useMemo(
    () =>
      everyone.data
        ? facetCounts(offers, { ...classFacets((p: Pair) => p.x), companies: (p) => p.d.companyId, drives: (p) => p.d.id, roles: offerRole }, { ...classPicked(f), companies: f.companies, drives: f.drives, roles: f.roles })
        : null,
    [everyone.data, offers, f],
  );
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);
  // Drives under their company, newest first; offered roles A–Z.
  const offerDrives = useMemo(() => [...new Map(offers.map((p) => [p.d.id, p.d])).values()].sort((p, q) => p.company.localeCompare(q.company) || q.heldFrom.localeCompare(p.heldFrom)), [offers]);
  const driveOptions = narrow(
    offerDrives.map((d) => ({ value: d.id, label: d.roles.join(', ') || 'Drive', hint: `${d.company} · ${d.code} · ${d.duration}`, group: d.companyId ?? `name:${d.company}` })),
    facets?.drives,
    f.drives,
  );
  const driveGroups: MultiGroup[] = [...new Map(offerDrives.map((d) => [d.companyId ?? `name:${d.company}`, d.company])).entries()]
    .filter(([key]) => driveOptions.some((x) => x.group === key))
    .map(([key, label]) => ({ key, label }));
  const roleOptions = narrow(
    [...new Set(offers.map(offerRole))].sort((p, q) => p.localeCompare(q)).map((v) => ({ value: v, label: v === '—' ? 'Not recorded' : v })),
    facets?.roles,
    f.roles,
  );

  const companies = useMemo(() => {
    const map = new Map<string, { key: string; name: string; lines: Pair[] }>();
    for (const p of pairsOf(data, (v) => !!v.e.offer && inClass(a, v.x))) {
      if (a.companies.length && !(p.d.companyId && a.companies.includes(p.d.companyId))) continue;
      if (a.drives.length && !a.drives.includes(p.d.id)) continue;
      if (a.roles.length && !a.roles.includes(offerRole(p))) continue;
      const key = p.d.companyId ?? p.d.company;
      const c = map.get(key) ?? { key, name: p.d.company, lines: [] };
      c.lines.push(p);
      map.set(key, c);
    }
    // Most selected first; within a company by department, then name.
    return [...map.values()]
      .map((c) => ({ ...c, lines: c.lines.sort((p, q) => (p.x.departmentName || p.x.department).localeCompare(q.x.departmentName || q.x.department) || p.x.name.localeCompare(q.x.name)) }))
      .sort((p, q) => q.lines.length - p.lines.length || p.name.localeCompare(q.name));
  }, [data, a]);
  const all = companies.flatMap((c) => c.lines);
  const students = new Set(all.map((p) => p.x.userId)).size;
  const pk = packages(all.map((p) => ({ ctc: p.e.offer!.ctc })));
  const drivesOf = (lines: Pair[]) => new Set(lines.map((p) => p.d.id)).size;
  const classLine = (x: Student) => [x.degree, x.section && `Section ${x.section}`].filter(Boolean).join(' · ');

  const lineHeads: Head[] = [
    { label: 'Student', sub: 'Roll no.' },
    { label: 'Department', sub: 'Degree · Section' },
    { label: 'Batch' },
    { label: 'Drive', sub: 'Drive ID · held on' },
    { label: 'Role offered' },
    { label: 'Package', sub: 'LPA', num: true },
  ];
  const rows: GroupRow[] = companies.map((c) => ({
    key: c.key,
    cells: [
      <span key="c" className={styles.stack}>
        <b className={styles.strong}>{c.name}</b>
        <span className={styles.sub}>{c.lines.length} selected · {drivesOf(c.lines)} {drivesOf(c.lines) === 1 ? 'drive' : 'drives'}</span>
      </span>,
    ],
    lines: c.lines.map((p) => ({
      key: `${p.d.id}:${p.x.userId}`,
      cells: [
        <span key="s" className={styles.stack}><span className={styles.strong}>{p.x.name}</span><span className={cx(styles.sub, styles.mono)}>{p.x.roll}</span></span>,
        <span key="d" className={styles.stack}><span>{p.x.departmentName || p.x.department}</span><span className={styles.sub}>{classLine(p.x)}</span></span>,
        <span key="b">{p.x.batch}</span>,
        <span key="v" className={styles.stack}><span>{p.d.roles.join(', ') || 'Drive'}</span><span className={styles.sub}><span className={styles.mono}>{p.d.code}</span> · {p.d.duration}</span></span>,
        p.e.offer!.role ? <span key="r" className={styles.strong}>{p.e.offer!.role}</span> : <span key="r" className={styles.none}>—</span>,
        p.e.offer!.ctc != null ? <span key="k" className={styles.okNum}>{p.e.offer!.ctc}</span> : <span key="k" className={styles.none}>—</span>,
      ],
    })),
  }));

  const spec = useMemo<ReportSpec>(() => ({
    id: 'report-selected',
    filename: 'company-selected-students',
    groupNoun: ['company', 'companies'],
    lineNoun: ['student', 'students'],
    empty: 'No students selected for these filters.',
    nameKey: 'company',
    layout: { title: 'Company-wise selected students', signatory: 'Placement Officer', orientation: 'landscape' },
    fields: [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      { key: 'company', label: 'Company', section: 'Company', level: 'group', on: true },
      { key: 'name', label: 'Student', section: 'Student', level: 'line', on: true },
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line' },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: true },
      { key: 'section', label: 'Section', section: 'Student', level: 'line' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: true },
      { key: 'cgpa', label: 'CGPA', section: 'Student', level: 'line', num: true },
      { key: 'email', label: 'Email', section: 'Contact', level: 'line' },
      { key: 'phone', label: 'Mobile', section: 'Contact', level: 'line' },
      { key: 'drive', label: 'Drive', section: 'Drive', level: 'line', on: true },
      { key: 'code', label: 'Drive ID', section: 'Drive', level: 'line' },
      { key: 'date', label: 'Held on', section: 'Drive', level: 'line' },
      { key: 'role', label: 'Role offered', section: 'Offer', level: 'line', on: true },
      { key: 'ctc', label: 'Package (LPA)', section: 'Offer', level: 'line', num: true, on: true },
    ] as FieldDef[],
  }), []);
  let n = 0;
  const printGroups: ReportGroup[] = companies.map((c) => ({
    key: c.key,
    head: { company: `${c.name} — ${c.lines.length} selected` },
    lines: c.lines.map((p): Record<string, Cell> => ({
      sno: ++n,
      name: p.x.name,
      roll: p.x.roll,
      degree: p.x.degree,
      department: p.x.departmentName || p.x.department,
      section: p.x.section || null,
      batch: p.x.batch,
      cgpa: p.x.cgpa,
      email: p.x.email || null,
      phone: p.x.phone || null,
      drive: p.d.roles.join(', ') || 'Drive',
      code: p.d.code,
      date: p.d.duration,
      role: p.e.offer!.role || null,
      ctc: p.e.offer!.ctc,
    })),
  }));
  const companyName = (id: string) => opts.data?.companies.find((c) => c.id === id)?.name ?? id;
  const driveName = (id: string) => {
    const d = offerDrives.find((x) => x.id === id);
    return d ? `${d.company} — ${d.roles.join(', ') || 'Drive'}` : id;
  };
  const applied = [
    a.companies.length && `Company: ${summary(a.companies, companyName)}`,
    a.drives.length && `Drive: ${summary(a.drives, driveName)}`,
    a.roles.length && `Role: ${summary(a.roles, (v) => (v === '—' ? 'Not recorded' : v))}`,
    ...classText(structure.data, a),
  ].filter(Boolean) as string[];
  const print = printData(
    me,
    'Company-wise selected students',
    applied,
    `${fmt.int(students)} students · ${fmt.int(companies.length)} companies`,
    [['Companies', companies.length], ['Students selected', students], ['Offers', all.length], ['Highest LPA', pk.high], ['Average LPA', pk.avg]],
    printGroups,
    fmt.dayTime(r.generatedAt ?? new Date()),
  );

  return (
    <section className={styles.panel} aria-label="Selected students">
      <FilterRows
        rows={[
          {
            label: 'Company',
            content: (
              <>
                <MultiSelect icon="building" label="Company" allLabel="All companies" options={narrow((opts.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })), facets?.companies, f.companies)} value={f.companies} onChange={set('companies')} searchable empty="No companies in these filters" />
                <MultiSelect icon="bag" label="Drive" allLabel="All drives" options={driveOptions} groups={driveGroups} value={f.drives} onChange={set('drives')} searchable panelWidth={340} empty={everyone.data ? 'No drives in these filters' : 'Loading drives…'} />
                <MultiSelect icon="tag" label="Role offered" allLabel="All roles" options={roleOptions} value={f.roles} onChange={set('roles')} searchable empty="No roles in these filters" />
              </>
            ),
          },
          { label: 'Students', content: <ClassControls o={o} f={f} set={set} /> },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="Pick a company (or a drive) to see exactly who it selected — with their department, batch, role and package." />
      {!r.applied ? (
        <Prompt icon="person" title="Generate the selected students report" onGenerate={r.generate}>
          Each company and every student it selected: name and roll number, department, degree and section, batch, the drive, the role offered and the package.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        loading
      ) : (
        <>
          <div className={styles.figures}>
            <div className={styles.figure}><span>Companies</span><b>{fmt.int(companies.length)}</b><small>{fmt.int(drivesOf(all))} drives</small></div>
            <div className={cx(styles.figure, styles.figureOk)}><span>Students selected</span><b>{fmt.int(students)}</b><small>{fmt.int(all.length)} offers</small></div>
            <div className={styles.figure}><span>Highest package</span><b>{pk.high != null ? lpa(pk.high) : '—'}</b><small>{pk.avg != null ? `average ${lpa(pk.avg)}` : 'no packages recorded'}</small></div>
          </div>
          <GroupTable label="Company-wise selected students" groupHeads={[{ label: 'Company' }]} lineHeads={lineHeads} rows={rows} numbering="line" noun={['student', 'students']} minWidth={1100} />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={spec} />
    </section>
  );
}
