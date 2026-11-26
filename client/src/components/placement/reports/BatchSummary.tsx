'use client';

/**
 * Batch summary: for the chosen passing-out batches, how the students moved — total, interested / not / no response,
 * registered → DPC verified → PC confirmed, attended a drive, in drives now, placed (students and offers), attended
 * but not placed, confirmed without a drive — and the packages. One row per department (or degree, section, batch —
 * "batch" compares batches side by side), a total underneath. Counts open those students in the Students tab.
 */
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { cx, fmt } from '@/lib/format';
import { useMe } from '@/lib/session';
import { facetCounts } from '@/components/reports/facets';
import { BATCH_GROUPS, classFacets, classOptions, classPicked, classText, inClass, lpa, narrowClass, NO_CLASS, packages, pct, printData, useAllData, useReportOptions, useStructure, type ClassFilters, type PlacementCode, type Student, type StudentFilters } from './data';
import { CountLink, FilterRows, GroupTable, Prompt, ReportFoot, type GroupRow, type Head } from './Frame';
import { useReport } from './useReport';
import styles from './reports.module.css';

type RowsBy = 'department' | 'degree' | 'section' | 'batch';
type Filters = ClassFilters & { rowsBy: RowsBy };
const EMPTY: Filters = { ...NO_CLASS, rowsBy: 'department' };
const ROWS_LABEL: Record<RowsBy, string> = { department: 'Department', degree: 'Degree', section: 'Section', batch: 'Batch' };

type Tally = { total: number; interested: number; notInterested: number; noResponse: number; registered: number; verified: number; confirmed: number; attended: number; inProgress: number; placed: number; offers: number; notPlaced: number; noDrive: number; ctc: Array<{ ctc: number | null }> };
const zero = (): Tally => ({ total: 0, interested: 0, notInterested: 0, noResponse: 0, registered: 0, verified: 0, confirmed: 0, attended: 0, inProgress: 0, placed: 0, offers: 0, notPlaced: 0, noDrive: 0, ctc: [] });
function add(t: Tally, x: Student) {
  t.total++;
  if (x.interest === 'INTERESTED') t.interested++;
  if (x.interest === 'NOT_INTERESTED') t.notInterested++;
  if (x.interest === 'NO_RESPONSE') t.noResponse++;
  if (x.registered) t.registered++;
  if (x.verified) t.verified++;
  if (x.confirmed) t.confirmed++;
  if (x.status === 'PLACED' || x.status === 'IN_PROGRESS' || x.status === 'NOT_PLACED') t.attended++;
  if (x.status === 'IN_PROGRESS') t.inProgress++;
  if (x.status === 'PLACED') t.placed++;
  if (x.status === 'NOT_PLACED') t.notPlaced++;
  if (x.status === 'NO_DRIVE') t.noDrive++;
  t.offers += x.offers.length;
  t.ctc.push(...x.offers);
}
const ATTENDED: PlacementCode[] = ['PLACED', 'IN_PROGRESS', 'NOT_PLACED'];
const INTERESTED: PlacementCode[] = ['PLACED', 'IN_PROGRESS', 'NOT_PLACED', 'NO_DRIVE', 'REGISTRATION'];

export function BatchSummary({ onOpenStudents }: { onOpenStudents: (p: Partial<StudentFilters>) => void }) {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport(EMPTY);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  // Related filters: each lists only what goes with the others.
  const everyone = useAllData();
  const facets = useMemo(() => (everyone.data ? facetCounts(everyone.data.students, classFacets((x: Student) => x), classPicked(f)) : null), [everyone.data, f]);
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);

  // Rows: one per department (or degree / section / batch), in the picked classes.
  const rows = useMemo(() => {
    const students = (r.data.data?.students ?? []).filter((x) => inClass(a, x));
    const by = new Map<string, { key: string; label: string; sub: string; at: Partial<ClassFilters>; t: Tally }>();
    const total = zero();
    for (const x of students) {
      const k =
        a.rowsBy === 'department' ? { key: x.departmentId, label: x.department, sub: x.degree, at: { departments: [x.departmentId] } }
        : a.rowsBy === 'degree' ? { key: x.degreeId, label: x.degree, sub: '', at: { degrees: [x.degreeId] } }
        : a.rowsBy === 'batch' ? { key: x.batchId, label: x.batch, sub: `${x.degree}${x.passedOut ? ' · passed out' : ''}`, at: { batches: [x.batchId] } }
        : { key: `${x.batchId}|${x.departmentId}|${x.sectionId}`, label: `${x.department} · ${x.section === '—' ? 'No section' : `Section ${x.section}`}`, sub: `${x.degree} · ${x.batch}`, at: { batches: [x.batchId], departments: [x.departmentId], ...(x.sectionId ? { sections: [x.sectionId] } : {}) } };
      const row = by.get(k.key) ?? { ...k, t: zero() };
      add(row.t, x);
      add(total, x);
      by.set(k.key, row);
    }
    return { list: [...by.values()].sort((p, q) => (a.rowsBy === 'batch' ? q.label.localeCompare(p.label) : p.label.localeCompare(q.label, undefined, { numeric: true }))), total };
  }, [r.data.data, a]);

  // A count → those students in the Students tab (this report's classes, narrowed to the row).
  const open = (at: Partial<ClassFilters>, statuses: PlacementCode[]) => () => onOpenStudents({ batches: a.batches, degrees: a.degrees, departments: a.departments, sections: a.sections, ...at, statuses, groupBy: a.rowsBy === 'batch' ? 'batch' : 'department' });
  const t = rows.total;
  const pk = packages(t.ctc);

  const heads: Head[] = [
    { label: 'Total', num: true, band: 'Students' },
    { label: 'Interested', num: true, band: 'Students' },
    { label: 'Not interested', num: true, band: 'Students' },
    { label: 'No response', num: true, band: 'Students' },
    { label: 'Registered', num: true, band: 'Registration' },
    { label: 'DPC verified', num: true, band: 'Registration' },
    { label: 'PC confirmed', num: true, band: 'Registration' },
    { label: 'Attended', num: true, band: 'Drives' },
    { label: 'In drives now', num: true, band: 'Drives' },
    { label: 'Not placed', sub: 'attended', num: true, band: 'Drives' },
    { label: 'No drive yet', sub: 'confirmed', num: true, band: 'Drives' },
    { label: 'Placed', sub: 'students', num: true, band: 'Placed' },
    { label: 'Offers', num: true, band: 'Placed' },
    { label: 'Placed %', sub: 'of interested', num: true, band: 'Placed' },
    { label: 'Highest', sub: 'LPA', num: true, band: 'Package' },
    { label: 'Average', sub: 'LPA', num: true, band: 'Package' },
  ];
  const cells = (x: Tally, at: Partial<ClassFilters>) => {
    const p = packages(x.ctc);
    return [
      <CountLink key="t" n={x.total} onOpen={open(at, [])} />,
      <CountLink key="i" n={x.interested} onOpen={open(at, INTERESTED)} />,
      <CountLink key="ni" n={x.notInterested} onOpen={open(at, ['NOT_INTERESTED'])} />,
      <CountLink key="nr" n={x.noResponse} onOpen={open(at, ['NO_RESPONSE'])} />,
      x.registered ? fmt.int(x.registered) : <span className={styles.zero}>0</span>,
      x.verified ? fmt.int(x.verified) : <span className={styles.zero}>0</span>,
      x.confirmed ? fmt.int(x.confirmed) : <span className={styles.zero}>0</span>,
      <CountLink key="a" n={x.attended} onOpen={open(at, ATTENDED)} />,
      <CountLink key="ip" n={x.inProgress} onOpen={open(at, ['IN_PROGRESS'])} />,
      <span key="np" className={cx(x.notPlaced > 0 && styles.badNum)}><CountLink n={x.notPlaced} onOpen={open(at, ['NOT_PLACED'])} /></span>,
      <CountLink key="nd" n={x.noDrive} onOpen={open(at, ['NO_DRIVE'])} />,
      <span key="p" className={cx(x.placed > 0 && styles.okNum)}><CountLink n={x.placed} onOpen={open(at, ['PLACED'])} /></span>,
      x.offers ? fmt.int(x.offers) : <span className={styles.zero}>0</span>,
      <span key="pc" className={styles.pctBar}><i style={{ ['--w' as string]: x.interested ? `${Math.round((x.placed / x.interested) * 100)}%` : '0%' }} />{pct(x.placed, x.interested)}</span>,
      p.high != null ? p.high : <span className={styles.none}>—</span>,
      p.avg != null ? p.avg : <span className={styles.none}>—</span>,
    ];
  };
  const tableRows: GroupRow[] = rows.list.map((row) => ({
    key: row.key,
    cells: [<span key="g" className={styles.stack}><b className={styles.strong}>{row.label}</b>{row.sub && <span className={styles.sub}>{row.sub}</span>}</span>],
    lines: [{ key: row.key, cells: cells(row.t, row.at) }],
  }));

  // What the preview prints.
  const spec = useMemo<ReportSpec>(() => {
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Row', level: 'line', num: true, on: true },
      { key: 'name', label: ROWS_LABEL[a.rowsBy], section: 'Row', level: 'line', on: true },
      ...[
        ['total', 'Total students'], ['interested', 'Interested'], ['notInterested', 'Not interested'], ['noResponse', 'No response'], ['registered', 'Registered'], ['verified', 'DPC verified'], ['confirmed', 'PC confirmed'],
        ['attended', 'Attended a drive'], ['inProgress', 'In drives now'], ['notPlaced', 'Attended, not placed'], ['noDrive', 'Confirmed, no drive'], ['placed', 'Placed students'], ['offers', 'Offers'], ['rate', 'Placed % of interested'], ['high', 'Highest LPA'], ['avg', 'Average LPA'],
      ].map(([key, label]) => ({ key: key!, label: label!, section: 'Figures', level: 'line' as const, num: true, on: !['verified', 'inProgress'].includes(key!) })),
    ];
    return { id: `batch-summary-${a.rowsBy}`, fields, layout: { title: 'Batch placement summary', signatory: 'Placement Officer', orientation: 'landscape' }, filename: 'batch-summary', groupNoun: ['row', 'rows'], lineNoun: ['row', 'rows'], empty: 'No students in these batches.' };
  }, [a.rowsBy]);
  const line = (sno: number | string, name: string, x: Tally) => {
    const p = packages(x.ctc);
    return { sno, name, total: x.total, interested: x.interested, notInterested: x.notInterested, noResponse: x.noResponse, registered: x.registered, verified: x.verified, confirmed: x.confirmed, attended: x.attended, inProgress: x.inProgress, notPlaced: x.notPlaced, noDrive: x.noDrive, placed: x.placed, offers: x.offers, rate: pct(x.placed, x.interested), high: p.high, avg: p.avg };
  };
  const printGroups: ReportGroup[] = [...rows.list.map((row, i) => ({ key: row.key, head: {}, lines: [line(i + 1, row.label, row.t)] })), ...(rows.list.length > 1 ? [{ key: 'total', head: {}, lines: [line('', 'Total', t)] }] : [])];
  const data = printData(me, 'Batch placement summary', classText(structure.data, a), `${fmt.int(t.total)} students · ${fmt.int(t.placed)} placed`, [['Students', t.total], ['Interested', t.interested], ['Placed', t.placed], ['Offers', t.offers], ['Placed % of interested', pct(t.placed, t.interested)], ['Highest LPA', pk.high], ['Average LPA', pk.avg]], printGroups, fmt.dayTime(r.generatedAt ?? new Date()));

  return (
    <section className={styles.panel} aria-label="Batch summary">
      <FilterRows
        rows={[
          {
            label: 'Students',
            content: (
              <>
                <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches')} />
                <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees')} />
                <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments')} searchable />
                <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections')} />
                <ToolbarSelect icon="columns" label="One row per" value={f.rowsBy} onChange={(v) => set('rowsBy')(v as RowsBy)}>
                  <option value="department">A row per department</option>
                  <option value="degree">A row per degree</option>
                  <option value="section">A row per section</option>
                  <option value="batch">A row per batch (compare batches)</option>
                </ToolbarSelect>
              </>
            ),
          },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="All batches = every batch with placement data. Pick one batch (e.g. 2023–2027) for its placement record, or several to compare." />

      {!r.applied ? (
        <Prompt title="Generate a batch summary" onGenerate={r.generate}>
          How a batch did: total students, interested, registered and confirmed, attended drives, placed and offers, not placed — with packages. A row per department, degree, section or batch; click any count to see those students.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <>
          <div className={styles.figures}>
            <div className={styles.figure}><span>Students</span><b>{fmt.int(t.total)}</b><small>{fmt.int(t.interested)} interested</small></div>
            <div className={styles.figure}><span>PC confirmed</span><b>{fmt.int(t.confirmed)}</b><small>{pct(t.confirmed, t.interested)} of interested</small></div>
            <div className={cx(styles.figure, styles.figureOk)}><span>Placed</span><b>{fmt.int(t.placed)}</b><small>{pct(t.placed, t.interested)} of interested · {fmt.int(t.offers)} offers</small></div>
            <div className={cx(styles.figure, styles.figureBad)}><span>Attended, not placed</span><b>{fmt.int(t.notPlaced)}</b><small>{fmt.int(t.inProgress)} still in drives</small></div>
            <div className={styles.figure}><span>Highest package</span><b>{pk.high != null ? lpa(pk.high) : '—'}</b><small>{pk.avg != null ? `average ${lpa(pk.avg)}` : 'no packages recorded yet'}</small></div>
          </div>
          <GroupTable
            label="Batch summary"
            groupHeads={[{ label: ROWS_LABEL[a.rowsBy] }]}
            lineHeads={heads}
            rows={tableRows}
            numbering="group"
            noun={['row', 'rows']}
            minWidth={1560}
            foot={rows.list.length > 1 ? ['', 'Total', ...cells(t, {})] : undefined}
          />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}
