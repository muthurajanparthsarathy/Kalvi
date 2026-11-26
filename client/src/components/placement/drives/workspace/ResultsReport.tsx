'use client';

/**
 * Report tab: every candidate the drive evaluated — eligible or not — with everything the drive knows about them:
 * eligibility (and the criteria not met), invitation, the student's response, staff approval, each round's result and
 * the final outcome. Filters combine freely (within one filter any picked value matches; across filters every one
 * must — e.g. Eligible + Accepted + R1 Selected), narrowed to batches, degrees, departments, sections or roll numbers,
 * grouped by department, batch, eligibility, response, approval or final outcome. Nothing shows until Generate
 * report; filters changed afterwards wait for Update report. Preview prints and exports PDF / Excel.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, MultiSelect, Select, Skeleton, Status, type MultiOption } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { FieldDef, ReportData, ReportSpec } from '@/components/reports/model';
import rs from '@/components/reports/report.module.css';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CELL_LABEL, CELL_TONE, ELIG_LABEL, ELIG_TONE, INVITE_LABEL, OUTCOME_LABEL, RESP_LABEL, RESP_TONE, STAFF_LABEL, STAFF_TONE, type Candidate, type DriveDetail } from '@/lib/placementDrives';
import { useMe } from '@/lib/session';
import { facetCounts, narrow, type FacetDefs } from '@/components/reports/facets';
import { byRoll, cellOf, deptOf, HeadPair, optionsOf, OUTCOME_RANK, OUTCOME_TONE, PAGE_SIZES, pass, ProgrammeCell, sectionOf, sectionOptions, StudentCell, useDriveCandidates, useResultsMatrix, type Matrix } from './shared';
import styles from './workspace.module.css';

/** A candidate with their published result in each round (accepted students only have results). */
type Row = Candidate & { cells: Record<string, string> };
type GroupBy = 'department' | 'batch' | 'eligibility' | 'response' | 'approval' | 'outcome' | 'none';
type Filters = { eligibility: string[]; invite: string[]; response: string[]; approval: string[]; rounds: Record<string, string[]>; outcomes: string[]; batches: string[]; degrees: string[]; departments: string[]; sections: string[]; rolls: string[]; groupBy: GroupBy };
type Group = { key: string; label: string; badge?: string; tone?: 'ok' | 'danger' | 'warn' | 'neutral' | 'progress'; rows: Row[] };
type Round = Matrix['rounds'][number];

const EMPTY: Filters = { eligibility: [], invite: [], response: [], approval: [], rounds: {}, outcomes: [], batches: [], degrees: [], departments: [], sections: [], rolls: [], groupBy: 'department' };
const APPROVAL_LABEL: Record<string, string> = { ...STAFF_LABEL, FLAGGED: 'Flagged for review' };
const GROUP: Record<GroupBy, { label: string; noun: [string, string] }> = {
  department: { label: 'Department', noun: ['department', 'departments'] },
  batch: { label: 'Batch', noun: ['batch', 'batches'] },
  eligibility: { label: 'Eligibility', noun: ['eligibility state', 'eligibility states'] },
  response: { label: 'Student response', noun: ['response', 'responses'] },
  approval: { label: 'Approval status', noun: ['approval status', 'approval statuses'] },
  outcome: { label: 'Final outcome', noun: ['outcome', 'outcomes'] },
  none: { label: '', noun: ['student', 'students'] },
};
/** Status-type groups in a sensible order (best first), each with its colour. */
const STATUS_GROUPS: Partial<Record<GroupBy, { of: (x: Row) => string; labels: Record<string, string>; rank: string[]; tone: Record<string, Group['tone']> }>> = {
  eligibility: { of: (x) => x.eligibility, labels: ELIG_LABEL, rank: ['ELIGIBLE', 'UNABLE_TO_ASSESS', 'INELIGIBLE'], tone: ELIG_TONE },
  response: { of: (x) => x.response, labels: RESP_LABEL, rank: ['ACCEPTED', 'PENDING', 'DECLINED'], tone: RESP_TONE },
  approval: { of: (x) => x.staffStatus, labels: STAFF_LABEL, rank: ['APPROVED', 'PENDING', 'REJECTED'], tone: STAFF_TONE },
  outcome: { of: (x) => x.outcome, labels: OUTCOME_LABEL, rank: Object.keys(OUTCOME_RANK).sort((a, b) => OUTCOME_RANK[a]! - OUTCOME_RANK[b]!), tone: OUTCOME_TONE },
};
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const sectionLabel = (v: string) => (v === '—' ? 'No section' : `Section ${v}`);
const day = (iso: string | null) => (iso ? fmt.date(iso) : null);
/** "Selected, Not selected" · "Selected, Not selected +1". */
function summary(values: string[], labelOf: (v: string) => string = (v) => v) {
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

/** The rows a filter combination keeps. */
const matches = (x: Row, a: Filters) =>
  pass(a.eligibility, x.eligibility) &&
  pass(a.invite, x.inviteStatus) &&
  pass(a.response, x.response) &&
  (!a.approval.length || a.approval.includes(x.staffStatus) || (a.approval.includes('FLAGGED') && x.flagged)) &&
  Object.entries(a.rounds).every(([no, picked]) => pass(picked, cellOf(x, Number(no)))) &&
  pass(a.outcomes, x.outcome) &&
  pass(a.batches, x.batch) &&
  pass(a.degrees, x.degree) &&
  pass(a.departments, x.department) &&
  pass(a.sections, sectionOf(x)) &&
  pass(a.rolls, x.roll ?? '');

/** Rows → groups (A–Z; status groups best first), each group's students by roll number. */
function groupRows(rows: Row[], by: GroupBy): Group[] {
  if (by === 'none') return [{ key: 'all', label: 'All students', rows: [...rows].sort(byRoll) }];
  const status = STATUS_GROUPS[by];
  const map = new Map<string, Group>();
  for (const x of rows) {
    const g: Omit<Group, 'rows'> = status
      ? { key: status.of(x), label: status.labels[status.of(x)] ?? status.of(x), tone: status.tone[status.of(x)] ?? 'neutral' }
      : by === 'department'
        ? { key: deptOf(x), label: deptOf(x), badge: x.department }
        : { key: x.batch || '—', label: x.batch ? `Batch ${x.batch}` : 'No batch' };
    const cur = map.get(g.key) ?? { ...g, rows: [] };
    cur.rows.push(x);
    map.set(g.key, cur);
  }
  const rank = (k: string) => (status ? (status.rank.indexOf(k) + 1 || 99) : 0);
  const order = (a: Group, b: Group) => (status ? rank(a.key) - rank(b.key) : a.key === '—' ? 1 : b.key === '—' ? -1 : numeric(a.label, b.label));
  return [...map.values()].map((g) => ({ ...g, rows: g.rows.sort(byRoll) })).sort(order);
}

/** Report columns: the group merges down its students; one column per round. Settings are remembered per drive and grouping. */
function reportSpec(d: DriveDetail, rounds: Round[], by: GroupBy): ReportSpec {
  const fields: FieldDef[] = [
    { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
    ...(by === 'none' ? [] : [{ key: 'group', label: GROUP[by].label, section: 'Group', level: 'group' as const, on: true }]),
    { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
    { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
    { key: 'degree', label: 'Degree', section: 'Academic', level: 'line', on: by !== 'department' },
    { key: 'department', label: 'Department', section: 'Academic', level: 'line', on: by !== 'department' },
    { key: 'batch', label: 'Batch', section: 'Academic', level: 'line', on: by !== 'batch' },
    { key: 'section', label: 'Section', section: 'Academic', level: 'line', on: true },
    { key: 'eligibility', label: 'Eligibility', section: 'Candidate', level: 'line', on: by !== 'eligibility' },
    { key: 'reason', label: 'Criteria not met', section: 'Candidate', level: 'line' },
    { key: 'invite', label: 'Invitation', section: 'Candidate', level: 'line' },
    { key: 'invitedAt', label: 'Invited on', section: 'Candidate', level: 'line' },
    { key: 'response', label: 'Student response', section: 'Candidate', level: 'line', on: by !== 'response' },
    { key: 'respondedAt', label: 'Responded on', section: 'Candidate', level: 'line' },
    { key: 'approval', label: 'Approval status', section: 'Candidate', level: 'line', on: by !== 'approval' },
    { key: 'staffReason', label: 'Approval note', section: 'Candidate', level: 'line' },
    { key: 'flag', label: 'Flag', section: 'Candidate', level: 'line' },
    ...rounds.map((r) => ({ key: `round:${r.no}`, label: `R${r.no} · ${r.name}`, section: 'Results', level: 'line' as const, on: true })),
    { key: 'outcome', label: 'Final outcome', section: 'Results', level: 'line', on: by !== 'outcome' },
  ];
  return {
    id: `drive-report.${d.id}.${by}`,
    filename: `${d.company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drive'}-candidates`,
    groupNoun: GROUP[by].noun,
    empty: 'No students match these filters.',
    nameKey: by === 'none' ? undefined : 'group',
    statusKey: 'outcome',
    fields,
    layout: { title: `${d.company} — candidate report`, signatory: 'Placement Officer' },
    lineNoun: ['student', 'students'],
  };
}

/** `className` lets another page (Placement → Reports) drop the workspace padding. */
export function ResultsReport({ d, className }: { d: DriveDetail; className?: string }) {
  const { data: me } = useMe();
  const candidates = useDriveCandidates(d.id);
  const matrix = useResultsMatrix(d.id);
  const rounds = useMemo(() => matrix.data?.rounds ?? [], [matrix.data]);
  // Every candidate, with the round results of those who have them.
  const all = useMemo<Row[]>(() => {
    const cells = new Map((matrix.data?.items ?? []).map((m) => [m.userId, m.cells]));
    return (candidates.data ?? []).map((c) => ({ ...c, cells: cells.get(c.userId) ?? {} }));
  }, [candidates.data, matrix.data]);
  // Draft filters (`f`) only take effect when the report is generated (`applied`).
  const [f, setF] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  useEffect(() => setPage(1), [applied, pageSize]);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  // A round with nothing picked is dropped, so clearing it reads as "no change".
  const setRound = (no: number) => (v: string[]) =>
    setF((cur) => {
      const next = { ...cur.rounds };
      if (v.length) next[no] = v;
      else delete next[no];
      return { ...cur, rounds: next };
    });
  const generate = () => {
    if (applied) {
      void candidates.refetch();
      void matrix.refetch();
    }
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const a = applied ?? EMPTY;
  const by = a.groupBy;
  const grouped = by !== 'none';
  const loaded = !!candidates.data && !!matrix.data;
  const failed = candidates.error ?? matrix.error;

  // ── Options — only what goes with the other filters, each with how many candidates it would leave ──
  const facetDefs = useMemo(() => {
    const defs: FacetDefs<Row> = {
      eligibility: (x) => x.eligibility,
      invite: (x) => x.inviteStatus,
      response: (x) => x.response,
      approval: (x) => (x.flagged ? [x.staffStatus, 'FLAGGED'] : x.staffStatus),
      outcomes: (x) => x.outcome,
      batches: (x) => x.batch,
      degrees: (x) => x.degree,
      departments: (x) => x.department,
      sections: sectionOf,
      rolls: (x) => x.roll ?? '',
    };
    for (const r of rounds) defs[`round:${r.no}`] = (x) => cellOf(x, r.no);
    return defs;
  }, [rounds]);
  const facets = useMemo(() => {
    const { groupBy: _groupBy, rounds: picked, ...rest } = f;
    return facetCounts(all, facetDefs, { ...rest, ...Object.fromEntries(Object.entries(picked).map(([no, v]) => [`round:${no}`, v])) });
  }, [all, facetDefs, f]);
  const facet = <K extends keyof Filters>(key: K & string, options: MultiOption[]) => narrow(options, facets[key], f[key] as string[]);
  const roundOptions = (no: number) => narrow(optionsOf(all, (x) => cellOf(x, no), CELL_LABEL), facets[`round:${no}`], f.rounds[no] ?? []);
  const rollOptions = useMemo(() => all.filter((x) => x.roll).sort(byRoll).map((x) => ({ value: x.roll!, label: x.roll!, hint: x.name })), [all]);
  const approvalOptions = [...optionsOf(all, (x) => x.staffStatus, STAFF_LABEL), { value: 'FLAGGED', label: APPROVAL_LABEL.FLAGGED!, count: all.filter((x) => x.flagged).length }];
  const roundName = (no: string) => rounds.find((r) => String(r.no) === no);

  // ── The generated report ──
  const rows = useMemo(() => (applied ? all.filter((x) => matches(x, applied)) : []), [all, applied]);
  const groups = useMemo(() => groupRows(rows, by), [rows, by]);
  const total = rows.length;
  const count = (pred: (x: Row) => boolean) => rows.filter(pred).length;
  const selectedIn = (no: number) => count((x) => cellOf(x, no) === 'SELECTED');
  const spec = useMemo(() => reportSpec(d, rounds, by), [d, rounds, by]);

  // Students on this page; a group that runs across pages repeats its cell with "contd.".
  const flat = groups.flatMap((g, gi) => g.rows.map((x, i) => ({ gi, i, x })));
  const pages = Math.max(1, Math.ceil(flat.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const chunks: Array<{ gi: number; contd: boolean; start: number; rows: typeof flat }> = [];
  flat.slice(first, first + pageSize).forEach((row, n) => {
    const last = chunks[chunks.length - 1];
    if (last && last.gi === row.gi) last.rows.push(row);
    else chunks.push({ gi: row.gi, contd: row.i > 0, start: first + n, rows: [row] });
  });

  // The filters actually applied, for the report's Filters line (nothing when none are).
  const appliedText = [
    a.eligibility.length && `Eligibility: ${summary(a.eligibility, (v) => ELIG_LABEL[v as keyof typeof ELIG_LABEL] ?? v)}`,
    a.invite.length && `Invitation: ${summary(a.invite, (v) => INVITE_LABEL[v] ?? v)}`,
    a.response.length && `Response: ${summary(a.response, (v) => RESP_LABEL[v] ?? v)}`,
    a.approval.length && `Approval: ${summary(a.approval, (v) => APPROVAL_LABEL[v] ?? v)}`,
    ...Object.entries(a.rounds).map(([no, picked]) => `R${no}${roundName(no) ? ` · ${roundName(no)!.name}` : ''}: ${summary(picked, (v) => CELL_LABEL[v] ?? v)}`),
    a.outcomes.length && summary(a.outcomes, (v) => OUTCOME_LABEL[v] ?? v),
    a.batches.length && summary(a.batches),
    a.degrees.length && summary(a.degrees),
    a.departments.length && summary(a.departments),
    a.sections.length && summary(a.sections, sectionLabel),
    a.rolls.length && `Roll no. ${summary(a.rolls)}`,
  ].filter(Boolean).join(' · ');
  const filtering = f.eligibility.length + f.invite.length + f.response.length + f.approval.length + Object.keys(f.rounds).length + f.outcomes.length + f.batches.length + f.degrees.length + f.departments.length + f.sections.length + f.rolls.length > 0;
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const ready = applied !== null && loaded;
  const counts = grouped ? `${plural(total, 'student', 'students')} · ${plural(groups.length, ...GROUP[by].noun)}` : plural(total, 'student', 'students');

  // What the preview and the exports print. Ungrouped, every student is its own group so the rows still shade alternately.
  const data = useMemo<ReportData>(() => {
    const college = me?.college;
    let n = 0;
    const line = (x: Row) => ({
      sno: ++n,
      roll: x.roll,
      name: x.name,
      degree: x.degree || null,
      department: x.department || null,
      batch: x.batch || null,
      section: sectionOf(x) === '—' ? null : sectionOf(x),
      eligibility: ELIG_LABEL[x.eligibility] ?? x.eligibility,
      reason: x.eligibility === 'ELIGIBLE' ? null : x.reason,
      invite: INVITE_LABEL[x.inviteStatus] ?? x.inviteStatus,
      invitedAt: day(x.invitedAt),
      response: RESP_LABEL[x.response] ?? x.response,
      respondedAt: day(x.respondedAt),
      approval: STAFF_LABEL[x.staffStatus] ?? x.staffStatus,
      staffReason: x.staffReason,
      flag: x.flagged ? x.flagReason || 'Flagged for review' : null,
      ...Object.fromEntries(rounds.map((r) => [`round:${r.no}`, CELL_LABEL[cellOf(x, r.no)] ?? null])),
      outcome: OUTCOME_LABEL[x.outcome] ?? x.outcome,
      _status: x.outcome,
    });
    return {
      title: spec.layout.title,
      filters: appliedText,
      counts,
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: {
        name: college?.name ?? 'Kalvi',
        initials: college?.initials ?? 'K',
        brandColor: college?.brandColor ?? '#17181b',
        code: college?.code ?? '',
        meta: ['Placement cell', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: [
        ['Candidates', total],
        ['Eligible', count((x) => x.eligibility === 'ELIGIBLE')],
        ['Accepted', count((x) => x.response === 'ACCEPTED')],
        ['Approved', count((x) => x.staffStatus === 'APPROVED')],
        ['Final selected', count((x) => x.outcome === 'FINAL_SELECTED')],
        // Per-round figures only while they fit on one line of the sheet.
        ...(rounds.length <= 3 ? rounds.map((r) => [`R${r.no} selected`, selectedIn(r.no)] as [string, number]) : []),
      ],
      groups: grouped
        ? groups.map((g) => ({ key: g.key, head: { group: g.label }, lines: g.rows.map(line) }))
        : groups.flatMap((g) => g.rows.map((x) => ({ key: x.userId, head: {}, lines: [line(x)] }))),
    };
    // appliedText and counts derive from `applied` and the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, me, applied, generatedAt, spec, rounds]);

  const groupCell = (g: Group, contd: boolean) => (
    <div className={rs.company}>
      {by === 'department' && <span className={rs.deptBadge} aria-hidden="true">{g.badge}</span>}
      <span className={rs.companyText}>
        {g.tone ? <Status tone={g.tone}>{g.label}</Status> : <span className={rs.companyName}>{g.label}</span>}
        <span>{contd ? 'contd.' : plural(g.rows.length, 'student', 'students')}</span>
      </span>
    </div>
  );
  // A column the grouping already shows is left out.
  const show = { eligibility: by !== 'eligibility', response: by !== 'response', approval: by !== 'approval', outcome: by !== 'outcome' };
  const columns = (grouped ? 2 : 1) + 2 + Number(show.eligibility) + Number(show.response) + Number(show.approval) + rounds.length + Number(show.outcome);
  const filterProps = { className: styles.reportFilter };

  return (
    <section className={cx(styles.content, className)} aria-label="Candidate report">
      {/* Three rows, each filling the width: the candidate's state, their results, and who they are (+ grouping). */}
      <div className={styles.reportRows}>
        <div className={styles.reportRow} role="group" aria-label="Candidates to include">
          <span className={styles.reportRowLabel}>Candidates</span>
          <div className={styles.reportFilters}>
            <MultiSelect icon="filter" label="Eligibility" allLabel="All eligibility states" options={facet('eligibility', optionsOf(all, (x) => x.eligibility, ELIG_LABEL))} value={f.eligibility} onChange={set('eligibility')} {...filterProps} />
            <MultiSelect icon="mail" label="Invitation" allLabel="All invitations" options={facet('invite', optionsOf(all, (x) => x.inviteStatus, INVITE_LABEL))} value={f.invite} onChange={set('invite')} {...filterProps} />
            <MultiSelect icon="user" label="Student response" allLabel="All responses" options={facet('response', optionsOf(all, (x) => x.response, RESP_LABEL))} value={f.response} onChange={set('response')} {...filterProps} />
            <MultiSelect icon="check" label="Approval status" allLabel="All approval statuses" options={facet('approval', approvalOptions)} value={f.approval} onChange={set('approval')} {...filterProps} />
          </div>
        </div>
        <div className={styles.reportRow} role="group" aria-label="Results to include">
          <span className={styles.reportRowLabel}>Results</span>
          <div className={styles.reportFilters}>
            {rounds.map((r) => (
              <MultiSelect key={r.no} icon="chart" label={`Round ${r.no} · ${r.name} result`} allLabel={`All R${r.no} · ${r.name} results`} prefix={`R${r.no}`} options={roundOptions(r.no)} value={f.rounds[r.no] ?? []} onChange={setRound(r.no)} {...filterProps} />
            ))}
            <MultiSelect icon="sparkle" label="Final outcome" allLabel="All final outcomes" options={facet('outcomes', optionsOf(all, (x) => x.outcome, OUTCOME_LABEL, ['—']))} value={f.outcomes} onChange={set('outcomes')} {...filterProps} />
          </div>
        </div>
        <div className={styles.reportRow} role="group" aria-label="Students to include">
          <span className={styles.reportRowLabel}>Students</span>
          <div className={styles.reportFilters}>
            <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={facet('batches', optionsOf(all, (x) => x.batch))} value={f.batches} onChange={set('batches')} {...filterProps} />
            <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={facet('degrees', optionsOf(all, (x) => x.degree))} value={f.degrees} onChange={set('degrees')} {...filterProps} />
            <MultiSelect icon="building" label="Department" allLabel="All departments" options={facet('departments', optionsOf(all, (x) => x.department))} value={f.departments} onChange={set('departments')} searchable {...filterProps} />
            <MultiSelect icon="columns" label="Section" allLabel="All sections" options={facet('sections', sectionOptions(all))} value={f.sections} onChange={set('sections')} {...filterProps} />
            <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={facet('rolls', rollOptions)} value={f.rolls} onChange={set('rolls')} searchable empty="No roll numbers yet" {...filterProps} />
            <ToolbarSelect icon="columns" label="Group the report" value={f.groupBy} onChange={(v) => set('groupBy')(v as GroupBy)} className={styles.reportGroupBy}>
              <option value="department">Group by department</option>
              <option value="batch">Group by batch</option>
              <option value="eligibility">Group by eligibility</option>
              <option value="response">Group by student response</option>
              <option value="approval">Group by approval status</option>
              <option value="outcome">Group by final outcome</option>
              <option value="none">No grouping</option>
            </ToolbarSelect>
          </div>
        </div>
      </div>

      <div className={styles.reportFoot}>
        {/* No summary of the filters here — they're right above. Only say so when they've changed since Generate. */}
        <div aria-live="polite" className={styles.reportNote}>
          {applied ? (
            changed && <span className={rs.stale}><Icon name="info" size={12} />Filters changed. Click Update report to apply them.</span>
          ) : (
            <p className={styles.reportHint}><Icon name="info" size={12} />Within one filter any choice matches; across filters every one must.</p>
          )}
        </div>
        <div className={rs.actions}>
          {filtering && <button type="button" onClick={() => setF((cur) => ({ ...EMPTY, groupBy: cur.groupBy }))} className={rs.reset}><Icon name="history" size={12} />Reset</button>}
          {ready && <Button size="sm" icon="eye" onClick={() => setPreview(true)} className={rs.appear}>Preview</Button>}
          <Button size="sm" variant="primary" icon="chart" loading={applied !== null && (candidates.isFetching || matrix.isFetching)} onClick={generate} className={cx(changed && rs.pulseButton)}>
            {changed ? 'Update report' : 'Generate report'}
          </Button>
        </div>
      </div>

      {!applied ? (
        <div className={rs.prompt}>
          <span className={rs.promptIcon} aria-hidden="true"><Icon name="chart" size={22} /></span>
          <b>Generate a candidate report</b>
          <p>Every student this drive evaluated, with their eligibility, invitation, response, approval, round results and final outcome. Combine any filters — for example Eligible and Accepted, or Selected in R1 but Not selected in R2 — or leave them as they are to include everyone.</p>
          <Button variant="primary" icon="chart" onClick={generate}>Generate report</Button>
        </div>
      ) : failed ? (
        <ErrorState message={(failed as Error).message} onRetry={() => (void candidates.refetch(), void matrix.refetch())} />
      ) : !ready ? (
        <div className={rs.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <div className={rs.scroll} role="region" aria-label="Candidate report table" tabIndex={0}>
          <table className={rs.table}>
            <thead>
              <tr>
                <th className={rs.sno}>S.No</th>
                {grouped && <th>{GROUP[by].label}</th>}
                <th><HeadPair top="Student" sub="Roll no." /></th>
                <th><HeadPair top="Degree · Dept" sub="Batch · Section" /></th>
                {show.eligibility && <th>Eligibility</th>}
                {show.response && <th>Response</th>}
                {show.approval && <th>Approval</th>}
                {rounds.map((r) => <th key={r.no} title={`Round ${r.no} · ${r.name}`}>R{r.no} · {r.name}</th>)}
                {show.outcome && <th>Final outcome</th>}
              </tr>
            </thead>
            {chunks.length ? (
              chunks.map((chunk, ci) => {
                const g = groups[chunk.gi]!;
                const span = chunk.rows.length;
                return (
                  <tbody key={`${g.key}-${chunk.rows[0]!.i}`} className={cx(rs.group, grouped && span > 1 && rs.merged)} style={{ animationDelay: `${Math.min(ci, 12) * 28}ms` }}>
                    {chunk.rows.map(({ x }, ri) => (
                      <tr key={x.userId}>
                        <td className={rs.sno}>{chunk.start + ri + 1}</td>
                        {grouped && ri === 0 && <td rowSpan={span}>{groupCell(g, chunk.contd)}</td>}
                        <td><StudentCell userId={x.userId} name={x.name} roll={x.roll} image={x.image} /></td>
                        <td><ProgrammeCell x={x} /></td>
                        {show.eligibility && (
                          <td title={x.eligibility === 'ELIGIBLE' ? undefined : x.reason ?? undefined}>
                            <Status tone={ELIG_TONE[x.eligibility]}>{ELIG_LABEL[x.eligibility]}</Status>
                          </td>
                        )}
                        {show.response && <td><Status tone={RESP_TONE[x.response] ?? 'neutral'}>{RESP_LABEL[x.response] ?? x.response}</Status></td>}
                        {show.approval && (
                          <td title={x.flagged ? x.flagReason ?? 'Flagged for review' : x.staffReason ?? undefined}>
                            <Status tone={STAFF_TONE[x.staffStatus] ?? 'neutral'}>{STAFF_LABEL[x.staffStatus] ?? x.staffStatus}</Status>
                            {x.flagged && <span className={rs.none}> · flagged</span>}
                          </td>
                        )}
                        {rounds.map((r) => {
                          const c = cellOf(x, r.no);
                          return <td key={r.no}>{c === 'NOT_PARTICIPATED' ? <span className={rs.none}>—</span> : <Status tone={CELL_TONE[c]}>{CELL_LABEL[c]}</Status>}</td>;
                        })}
                        {show.outcome && <td><Status tone={OUTCOME_TONE[x.outcome] ?? 'neutral'}>{OUTCOME_LABEL[x.outcome] ?? x.outcome}</Status></td>}
                      </tr>
                    ))}
                  </tbody>
                );
              })
            ) : (
              <tbody>
                <tr>
                  <td colSpan={columns} className={rs.empty}>
                    <b>No students match this combination</b>
                    <span>Change a filter or reset to include every candidate.</span>
                  </td>
                </tr>
              </tbody>
            )}
            {total > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={grouped ? 2 : 1}>Total{grouped ? ` · ${plural(groups.length, ...GROUP[by].noun)}` : ''}</td>
                  <td>{plural(total, 'student', 'students')}</td>
                  <td />
                  {show.eligibility && <td>{fmt.int(count((x) => x.eligibility === 'ELIGIBLE'))} eligible</td>}
                  {show.response && <td>{fmt.int(count((x) => x.response === 'ACCEPTED'))} accepted</td>}
                  {show.approval && <td>{fmt.int(count((x) => x.staffStatus === 'APPROVED'))} approved</td>}
                  {rounds.map((r) => <td key={r.no}>{fmt.int(selectedIn(r.no))} selected</td>)}
                  {show.outcome && <td>{fmt.int(count((x) => x.outcome === 'FINAL_SELECTED'))} final selected</td>}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {ready && !failed && total > 0 && (
        <footer className={rs.pager}>
          <label className={rs.perPage}>
            Rows per page
            <Select aria-label="Students per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={rs.perPageSelect}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          <span className={rs.range}>{`${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, total))} of ${plural(total, 'student', 'students')}`}</span>
          <span className={rs.pages}>
            <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={rs.pageButton}><Icon name="chevLeft" size={14} /></button>
            <span className={rs.pageOf}>{current} / {pages}</span>
            <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={rs.pageButton}><Icon name="chevRight" size={14} /></button>
          </span>
        </footer>
      )}

      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}
