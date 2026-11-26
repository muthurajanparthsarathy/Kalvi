'use client';

/**
 * Students: any list of students — placed (one row per offer: company, role, package), attended but not placed (the
 * companies they went to, where they went out), confirmed without a drive, not interested… — by placement status,
 * company, role, the round they went out in, batch, degree, department, section and roll number, grouped any way
 * (department, company, role, degree, section, batch, status or none). E.g. "placed as Software Associate, 2027
 * batch, by department". Company and role mean the offer for placed students, the drives attended for everyone else.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton, Status } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { facetCounts, narrow } from '@/components/reports/facets';
import { cx, fmt } from '@/lib/format';
import { useMe } from '@/lib/session';
import { CODING_COLUMNS, codingValue } from '@/lib/coding';
import {
  BATCH_GROUPS,
  classFacets,
  classOptions,
  classPicked,
  classText,
  inClass,
  lpa,
  narrowClass,
  NO_STUDENT_FILTERS,
  packages,
  printData,
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_PRINT,
  STATUS_TONE,
  summary,
  useAllData,
  useReportOptions,
  useStructure,
  type Drive,
  type PlacementCode,
  type Student,
  type StudentFilters,
  type StudentGroup,
} from './data';
import { FilterRows, GroupTable, Prompt, ReportFoot, type GroupRow, type Head } from './Frame';
import { useReport } from './useReport';
import styles from './reports.module.css';

/** One row: a student — or, for a placed student, one of their offers. */
type Row = {
  key: string;
  x: Student;
  company: string;
  role: string;
  ctc: number | null;
  offerNote: string | null;
  drivesAttended: number;
  outs: Array<{ text: string; absent: boolean }>;
};
const GROUP_LABEL: Record<StudentGroup, string> = { department: 'Department', company: 'Company', role: 'Role', degree: 'Degree', section: 'Section', batch: 'Batch', status: 'Placement status', none: '' };

export function StudentsReport({ preset }: { preset?: Partial<StudentFilters> | null }) {
  const { data: me } = useMe();
  const structure = useStructure();
  const opts = useReportOptions();
  const r = useReport<StudentFilters>(NO_STUDENT_FILTERS, preset);
  const [preview, setPreview] = useState(false);
  const { f, a, set } = r;
  const data = r.data.data;
  // Related filters: each lists only what goes with the others (company and role = the drives attended and the offers).
  const everyone = useAllData();
  const facets = useMemo(() => {
    const ds = everyone.data;
    if (!ds) return null;
    const driveById = new Map(ds.drives.map((d) => [d.id, d]));
    const went = (x: Student) => x.drives.filter((e) => e.attended);
    return facetCounts(
      ds.students,
      {
        ...classFacets((x: Student) => x),
        statuses: (x) => x.status,
        companies: (x) => [...went(x).map((e) => driveById.get(e.driveId)?.companyId), ...x.offers.map((v) => driveById.get(v.driveId)?.companyId)].filter((v): v is string => !!v),
        roles: (x) => [...went(x).flatMap((e) => driveById.get(e.driveId)?.roles ?? []), ...x.offers.map((v) => v.role)].filter(Boolean),
        outs: (x) => went(x).filter((e) => e.out).map((e) => (e.out!.absent ? 'absent' : `R${e.out!.no}`)),
        rolls: (x) => x.roll,
      },
      { ...classPicked(f), statuses: f.statuses, companies: f.companies, roles: f.roles, outs: f.outs, rolls: f.rolls },
    );
  }, [everyone.data, f]);
  const o = narrowClass(classOptions(structure.data, opts.data, f), facets, f);
  const driveOf = useMemo(() => new Map((data?.drives ?? []).map((d) => [d.id, d])), [data]);
  const companyName = (id: string) => opts.data?.companies.find((c) => c.id === id)?.name ?? id;

  // ── Rows ──
  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const out: Row[] = [];
    const companyOk = (d: Drive | undefined) => !a.companies.length || (!!d?.companyId && a.companies.includes(d.companyId));
    const roleOk = (roles: string[]) => !a.roles.length || roles.some((x) => a.roles.includes(x));
    for (const x of data.students) {
      if (!inClass(a, x) || (a.statuses.length && !a.statuses.includes(x.status)) || (a.rolls.length && !a.rolls.includes(x.roll))) continue;
      // The drives that count here: those attended, at the picked companies / roles.
      const went = x.drives.filter((e) => e.attended && companyOk(driveOf.get(e.driveId)) && roleOk(driveOf.get(e.driveId)?.roles ?? []));
      const outs = went.filter((e) => e.out).map((e) => ({ text: `${driveOf.get(e.driveId)?.company ?? 'Drive'} · R${e.out!.no}${e.out!.absent ? ' absent' : ''}`, absent: e.out!.absent, no: e.out!.no }));
      if (a.outs.length && !outs.some((v) => a.outs.includes(v.absent ? 'absent' : `R${v.no}`))) continue;
      const offers = x.offers.filter((v) => companyOk(driveOf.get(v.driveId)) && roleOk([v.role]));
      if (x.status === 'PLACED' && offers.length) {
        for (const v of offers) {
          const d = driveOf.get(v.driveId);
          out.push({ key: `${x.userId}:${v.driveId}`, x, company: d?.company ?? '—', role: v.role || '—', ctc: v.ctc, offerNote: x.offers.length > 1 ? `${x.offers.length} offers` : null, drivesAttended: x.drives.filter((e) => e.attended).length, outs });
        }
        continue;
      }
      // Not placed (or placed, but not at the picked companies / roles): one row, the companies they went to.
      if ((a.companies.length || a.roles.length) && !went.length) continue;
      const companies = [...new Set(went.map((e) => driveOf.get(e.driveId)?.company ?? ''))].filter(Boolean);
      const roles = [...new Set(went.flatMap((e) => driveOf.get(e.driveId)?.roles ?? []))];
      out.push({ key: x.userId, x, company: companies.join(', ') || '—', role: roles.join(', ') || '—', ctc: null, offerNote: null, drivesAttended: x.drives.filter((e) => e.attended).length, outs });
    }
    return out;
  }, [data, a, driveOf]);

  // ── Groups ──
  const groupOf = (row: Row): { key: string; label: string; sub: string } => {
    const x = row.x;
    switch (a.groupBy) {
      case 'department': return { key: x.departmentId, label: x.department, sub: x.degree };
      case 'company': return x.status === 'PLACED' ? { key: `c:${row.company}`, label: row.company, sub: 'Placed' } : { key: 'z:none', label: 'No offer', sub: STATUS_LABEL[x.status] };
      case 'role': return x.status === 'PLACED' ? { key: `r:${row.role}`, label: row.role, sub: 'Placed as' } : { key: 'z:none', label: 'No offer', sub: '' };
      case 'degree': return { key: x.degreeId, label: x.degree, sub: '' };
      case 'section': return { key: `${x.batchId}|${x.departmentId}|${x.sectionId}`, label: `${x.department} · ${x.section === '—' ? 'No section' : x.section}`, sub: `${x.degree} · ${x.batch}` };
      case 'batch': return { key: x.batchId, label: x.batch, sub: x.degree };
      case 'status': return { key: String(STATUS_ORDER.indexOf(x.status)).padStart(2, '0'), label: STATUS_LABEL[x.status], sub: '' };
      default: return { key: row.key, label: '', sub: '' };
    }
  };
  const byRoll = (p: Row, q: Row) => p.x.roll.localeCompare(q.x.roll, undefined, { numeric: true }) || p.x.name.localeCompare(q.x.name);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; sub: string; rows: Row[] }>();
    for (const row of rows) {
      const g = groupOf(row);
      const cur = map.get(g.key) ?? { ...g, rows: [] };
      cur.rows.push(row);
      map.set(g.key, cur);
    }
    const list = [...map.values()];
    list.forEach((g) => g.rows.sort(byRoll));
    return a.groupBy === 'none' ? list.sort((p, q) => byRoll(p.rows[0]!, q.rows[0]!)) : list.sort((p, q) => p.key.localeCompare(q.key, undefined, { numeric: true }));
    // groupOf reads `a`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, a.groupBy]);

  // ── Filter options — only what goes with the other filters, counted ──
  const fc = facets ?? undefined;
  const statusOptions = narrow(STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] })), fc?.statuses, f.statuses);
  const companyOptions = narrow((opts.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })), fc?.companies, f.companies);
  const roleOptions = narrow((opts.data?.roles ?? []).map((v) => ({ value: v, label: v })), fc?.roles, f.roles);
  const maxRounds = Math.max(0, ...(everyone.data?.drives ?? data?.drives ?? []).map((d) => d.rounds.length));
  const outOptions = narrow([...Array.from({ length: maxRounds }, (_, i) => ({ value: `R${i + 1}`, label: `Out in round ${i + 1}` })), ...(maxRounds ? [{ value: 'absent', label: 'Absent in a round' }] : [])], fc?.outs, f.outs);
  const allRolls = useMemo(() => (everyone.data?.students ?? []).filter((x) => x.roll).sort((p, q) => p.roll.localeCompare(q.roll, undefined, { numeric: true })).map((x) => ({ value: x.roll, label: x.roll, hint: x.name })), [everyone.data]);
  const rollOptions = narrow(allRolls, fc?.rolls, f.rolls);

  // ── Screen table ──
  const grouped = a.groupBy !== 'none';
  const show = { department: a.groupBy !== 'department' && a.groupBy !== 'section', company: a.groupBy !== 'company', role: a.groupBy !== 'role', status: a.groupBy !== 'status' };
  const lineHeads: Head[] = [
    { label: 'Student', sub: 'Roll no.' },
    ...(show.department ? [{ label: 'Degree · Dept', sub: 'Batch · Section' }] : [{ label: 'Batch', sub: 'Section' }]),
    ...(show.status ? [{ label: 'Placement status' }] : []),
    ...(show.company ? [{ label: 'Company' }] : []),
    ...(show.role ? [{ label: 'Role' }] : []),
    { label: 'Package', sub: 'LPA', num: true },
    { label: 'Drives', sub: 'attended', num: true },
    { label: 'Went out in' },
  ];
  const lineCells = (row: Row) => {
    const x = row.x;
    return [
      <span key="s" className={styles.stack}>
        <Link href={`/placement/registrations/${x.userId}`} className={styles.link}>{x.name}</Link>
        <span className={cx(styles.sub, styles.mono)}>{x.roll || 'No roll number'}</span>
      </span>,
      show.department ? (
        <span key="p" className={styles.stack}><span className={styles.nowrap}>{x.degree} · {x.department}</span><span className={cx(styles.sub, styles.nowrap)}>{x.batch} · {x.section}</span></span>
      ) : (
        <span key="p" className={styles.stack}><span className={styles.nowrap}>{x.batch}</span><span className={styles.sub}>Section {x.section}</span></span>
      ),
      ...(show.status ? [<Status key="st" tone={STATUS_TONE[x.status]}>{STATUS_LABEL[x.status]}</Status>] : []),
      ...(show.company ? [<span key="c" className={styles.stack}><span className={cx(x.status === 'PLACED' && styles.strong)}>{row.company}</span>{row.offerNote && <span className={styles.sub}>{row.offerNote}</span>}</span>] : []),
      ...(show.role ? [<span key="r">{row.role}</span>] : []),
      row.ctc != null ? row.ctc : <span key="k" className={styles.none}>—</span>,
      row.drivesAttended ? row.drivesAttended : <span key="d" className={styles.zero}>0</span>,
      row.outs.length ? <span key="o" className={styles.outs}>{row.outs.map((v, i) => <span key={i} className={cx(styles.out, v.absent && styles.outAbsent)}>{v.text}</span>)}</span> : <span key="o" className={styles.none}>—</span>,
    ];
  };
  const tableRows: GroupRow[] = groups.map((g) => ({
    key: g.key,
    cells: grouped ? [<span key="g" className={styles.stack}><b className={styles.strong}>{g.label}</b><span className={styles.sub}>{[g.sub, `${g.rows.length} ${g.rows.length === 1 ? 'row' : 'rows'}`].filter(Boolean).join(' · ')}</span></span>] : [],
    lines: g.rows.map((row) => ({ key: row.key, cells: lineCells(row) })),
  }));

  // ── Figures ──
  const studentsShown = new Set(rows.map((x) => x.x.userId)).size;
  const placedRows = rows.filter((x) => x.x.status === 'PLACED');
  const pk = packages(placedRows);

  // ── Print ──
  const spec = useMemo<ReportSpec>(() => {
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      ...(a.groupBy !== 'none' ? [{ key: 'group', label: GROUP_LABEL[a.groupBy], section: 'Group', level: 'group' as const, on: true }] : []),
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line', on: a.groupBy !== 'degree' },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: a.groupBy !== 'department' && a.groupBy !== 'section' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: a.groupBy !== 'batch' },
      { key: 'section', label: 'Section', section: 'Student', level: 'line', on: true },
      { key: 'status', label: 'Placement status', section: 'Placement', level: 'line', on: a.groupBy !== 'status' },
      { key: 'company', label: 'Company', section: 'Placement', level: 'line', on: a.groupBy !== 'company' },
      { key: 'role', label: 'Role', section: 'Placement', level: 'line', on: a.groupBy !== 'role' },
      { key: 'ctc', label: 'Package (LPA)', section: 'Placement', level: 'line', num: true, on: true },
      { key: 'drives', label: 'Drives attended', section: 'Placement', level: 'line', num: true, on: true },
      { key: 'outs', label: 'Went out in', section: 'Placement', level: 'line', on: true },
      { key: 'cgpa', label: 'CGPA', section: 'Academics', level: 'line', num: true },
      { key: 'arrears', label: 'Arrears', section: 'Academics', level: 'line', num: true },
      // Coding analytics — one number in one unit per column, read from the students' public profiles.
      ...CODING_COLUMNS.map((c): FieldDef => ({ key: `coding_${c.key}`, label: c.label, section: 'Coding', level: 'line', num: true })),
      { key: 'reason', label: 'Reason (not interested)', section: 'Placement', level: 'line' },
      { key: 'strength', label: 'Strength', section: 'Placement', level: 'line' },
      { key: 'gender', label: 'Gender', section: 'Contact', level: 'line' },
      { key: 'email', label: 'Email', section: 'Contact', level: 'line' },
      { key: 'phone', label: 'Phone', section: 'Contact', level: 'line' },
    ];
    return { id: `students-${a.groupBy}`, fields, layout: { title: 'Student placement report', signatory: 'Placement Officer', orientation: 'landscape' }, filename: 'student-placement-report', groupNoun: [GROUP_LABEL[a.groupBy].toLowerCase() || 'student', `${GROUP_LABEL[a.groupBy].toLowerCase() || 'student'}s`], lineNoun: ['student', 'students'], empty: 'No students match these filters.', nameKey: grouped ? 'group' : 'name', statusKey: 'status' };
  }, [a.groupBy, grouped]);
  let sno = 0;
  const printGroups: ReportGroup[] = groups.map((g) => ({
    key: g.key,
    head: { group: g.label },
    lines: g.rows.map((row): Record<string, Cell> => {
      const x = row.x;
      const coding = Object.fromEntries(CODING_COLUMNS.map((c) => [`coding_${c.key}`, codingValue(x.coding, c.key)]));
      return { sno: ++sno, roll: x.roll, name: x.name, degree: x.degree, department: x.department, batch: x.batch, section: x.section, status: STATUS_LABEL[x.status], _status: STATUS_PRINT[x.status as PlacementCode], company: row.company, role: row.role, ctc: row.ctc, drives: row.drivesAttended, outs: row.outs.map((v) => v.text).join(', ') || null, cgpa: x.cgpa, arrears: x.arrears, ...coding, reason: x.reason, strength: x.strength, gender: x.gender, email: x.email, phone: x.phone };
    }),
  }));
  const applied = [
    a.statuses.length && summary(a.statuses, (v) => STATUS_LABEL[v as PlacementCode]),
    a.companies.length && `Company: ${summary(a.companies, companyName)}`,
    a.roles.length && `Role: ${summary(a.roles)}`,
    a.outs.length && summary(a.outs, (v) => (v === 'absent' ? 'Absent in a round' : `Out in round ${v.slice(1)}`)),
    ...classText(structure.data, a),
    a.rolls.length && `Roll no. ${summary(a.rolls)}`,
  ].filter(Boolean) as string[];
  const print = printData(me, 'Student placement report', applied, `${fmt.int(studentsShown)} students · ${fmt.int(rows.length)} rows`, [['Students', studentsShown], ['Placed', new Set(placedRows.map((x) => x.x.userId)).size], ['Offers', placedRows.length], ['Highest LPA', pk.high], ['Average LPA', pk.avg]], printGroups, fmt.dayTime(r.generatedAt ?? new Date()));

  return (
    <section className={styles.panel} aria-label="Students">
      <FilterRows
        rows={[
          {
            label: 'Placement',
            content: (
              <>
                <MultiSelect icon="check" label="Placement status" allLabel="All placement statuses" options={statusOptions} value={f.statuses} onChange={set('statuses')} panelWidth={280} />
                <MultiSelect icon="building" label="Company" allLabel="All companies" options={companyOptions} value={f.companies} onChange={set('companies')} searchable empty="No companies in these filters" />
                <MultiSelect icon="bag" label="Role" allLabel="All roles" options={roleOptions} value={f.roles} onChange={set('roles')} searchable empty="No job roles in these filters" />
                <MultiSelect icon="x" label="Went out in" allLabel="All rounds" options={outOptions} value={f.outs} onChange={set('outs')} empty={everyone.data ? 'No one in these filters went out in a round' : 'Loading…'} />
              </>
            ),
          },
          {
            label: 'Students',
            content: (
              <>
                <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches')} />
                <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees')} />
                <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments')} searchable />
                <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections')} />
                <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={f.rolls} onChange={set('rolls')} searchable empty={everyone.data ? 'No students in these filters' : 'Loading students…'} />
                <ToolbarSelect icon="columns" label="Group the report" value={f.groupBy} onChange={(v) => set('groupBy')(v as StudentGroup)}>
                  <option value="department">Group by department</option>
                  <option value="company">Group by company</option>
                  <option value="role">Group by role</option>
                  <option value="degree">Group by degree</option>
                  <option value="section">Group by section</option>
                  <option value="batch">Group by batch</option>
                  <option value="status">Group by placement status</option>
                  <option value="none">No grouping</option>
                </ToolbarSelect>
              </>
            ),
          },
        ]}
      />
      <ReportFoot applied={!!r.applied} changed={r.changed} filtering={r.filtering} generating={r.generating} ready={r.ready} onReset={r.reset} onPreview={() => setPreview(true)} onGenerate={r.generate} hint="Company and role mean the offer for placed students, and the drives they attended for everyone else." />

      {!r.applied ? (
        <Prompt title="Generate a student report" onGenerate={r.generate}>
          Any list of students — for example: placed as Software Associate in the 2023–2027 batch, by department; attended Zoho but not placed; went out in round 1; confirmed but never attended a drive. Combine any filters and group it any way.
        </Prompt>
      ) : r.data.isError ? (
        <ErrorState message={(r.data.error as Error).message} onRetry={() => r.data.refetch()} />
      ) : !r.ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <>
          <div className={styles.figures}>
            <div className={styles.figure}><span>Students</span><b>{fmt.int(studentsShown)}</b><small>{fmt.int(rows.length)} rows</small></div>
            <div className={cx(styles.figure, styles.figureOk)}><span>Placed</span><b>{fmt.int(new Set(placedRows.map((x) => x.x.userId)).size)}</b><small>{fmt.int(placedRows.length)} offers</small></div>
            <div className={styles.figure}><span>Highest package</span><b>{pk.high != null ? lpa(pk.high) : '—'}</b><small>{pk.avg != null ? `average ${lpa(pk.avg)}` : 'no packages recorded'}</small></div>
          </div>
          <GroupTable label="Student placement report" groupHeads={grouped ? [{ label: GROUP_LABEL[a.groupBy] }] : []} lineHeads={lineHeads} rows={tableRows} numbering="line" noun={grouped ? ['group', 'groups'] : ['student', 'students']} minWidth={1180} />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={print} spec={spec} />
    </section>
  );
}
