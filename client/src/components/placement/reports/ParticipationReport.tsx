'use client';

/**
 * Participation: every student's placement decision this season — Interested, Not interested (with the reason) or
 * Pending — when and how they answered, how far their registration has got and until when it's open. Filters are
 * related (each lists only what goes with the others); the table waits for Generate; every heading sorts and the
 * printout follows the screen.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton, Status, type MultiOption } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { useTableSort, type TableSort } from '@/components/placement/drives/workspace/shared';
import { REG_KEY, REG_LABEL, SOURCE_LABEL, type ListResp, type Row, type Source } from '@/components/placement/participation/model';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { facetCounts, narrow, optionsFrom } from '@/components/reports/facets';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { REASONS } from '@/lib/placement';
import { WINDOW_TONE } from '@/lib/placementHub';
import { useMe } from '@/lib/session';
import { BATCH_GROUPS, printData, summary } from './data';
import { FilterRows, GroupTable, Prompt, ReportFoot, type GroupRow, type Head } from './Frame';
import styles from './reports.module.css';

type Decision = 'INTERESTED' | 'NOT_INTERESTED' | 'NOT_DECIDED';
type GroupBy = 'department' | 'decision' | 'reason' | 'registration' | 'batch' | 'section' | 'none';
type Filters = { decisions: string[]; reasons: string[]; sources: string[]; regs: string[]; windows: string[]; batches: string[]; degrees: string[]; departments: string[]; sections: string[]; rolls: string[]; groupBy: GroupBy };
const EMPTY: Filters = { decisions: [], reasons: [], sources: [], regs: [], windows: [], batches: [], degrees: [], departments: [], sections: [], rolls: [], groupBy: 'department' };
const FILTER_KEYS = ['decisions', 'reasons', 'sources', 'regs', 'windows', 'batches', 'degrees', 'departments', 'sections', 'rolls'] as const;

/** Interested at any step after saying yes. */
const decisionOf = (x: Row): Decision => (x.status === 'NOT_INTERESTED' || x.status === 'NOT_DECIDED' ? x.status : 'INTERESTED');
const DECISION: Record<Decision, { label: string; tone: 'ok' | 'neutral' | 'warn'; print: string; rank: number }> = {
  INTERESTED: { label: 'Interested', tone: 'ok', print: 'FINAL_SELECTED', rank: 0 },
  NOT_DECIDED: { label: 'Pending', tone: 'warn', print: 'INVITED', rank: 1 },
  NOT_INTERESTED: { label: 'Not interested', tone: 'neutral', print: 'NOT_PARTICIPATED', rank: 2 },
};
const DECISION_ORDER: Decision[] = ['INTERESTED', 'NOT_INTERESTED', 'NOT_DECIDED'];
const REG_OPTIONS: Array<[string, string]> = [['none', 'Not started'], ['draft', 'In progress'], ['submitted', 'Completed']];
const WINDOW_OPTIONS: Array<[string, string]> = [['OPEN', 'Open now'], ['SCHEDULED', 'Scheduled'], ['CLOSED', 'Closed'], ['NONE', 'Not enabled']];
const WINDOW_LABEL = Object.fromEntries(WINDOW_OPTIONS) as Record<string, string>;
const REASON_LABEL = Object.fromEntries(REASONS) as Record<string, string>;
const GROUP_LABEL: Record<GroupBy, string> = { department: 'Department', decision: 'Decision', reason: 'Reason', registration: 'Registration', batch: 'Batch', section: 'Section', none: '' };
const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const byRoll = (a: Row, b: Row) => numeric(a.roll ?? a.name, b.roll ?? b.name);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const pctOf = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '—');
const sectionText = (s: string) => (s === '—' ? 'No section' : s);
/** The reason as words, only for students who opted out (blank when the viewer can't see reasons). */
const reasonOf = (x: Row) => (x.status === 'NOT_INTERESTED' && x.reason !== '—' ? (x.reason === 'Hidden' ? 'Reason hidden' : x.reason) : null);
/** Registration groups in order: furthest from registering first. */
const PROGRESS_ORDER = ['Not interested', 'Waiting for decision', 'Not started', 'In progress', 'Completed'];
/** Registration progress as the Participation page shows it. */
function progressOf(x: Row): { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral'; pct: number } {
  if (x.status === 'NOT_INTERESTED') return { label: 'Not interested', tone: 'danger', pct: 0 };
  if (x.status === 'NOT_DECIDED' && x.registration === 'NOT_STARTED') return { label: 'Waiting for decision', tone: 'neutral', pct: 0 };
  if (x.registration === 'NOT_STARTED') return { label: REG_LABEL.NOT_STARTED, tone: 'danger', pct: 0 };
  return { label: REG_LABEL[x.registration], tone: x.registration === 'SUBMITTED' ? 'ok' : 'warn', pct: x.completion };
}
const untilOf = (x: Row) => (x.status === 'NOT_INTERESTED' || x.window.state === 'NONE' || !x.window.closesAt ? null : x.window.closesAt);
const untilState = (x: Row) => (x.window.state === 'OPEN' ? 'Open now' : x.window.state === 'SCHEDULED' ? `Opens ${fmt.day(x.window.opensAt)}` : 'Closed');

// ── Sorting ──
const DEFAULT_SORT: TableSort = { key: 'default', dir: 'asc' };
const nullsLast = (a: string | number | null, b: string | number | null, dir: number) =>
  a == null || b == null ? (a == null && b == null ? 0 : a == null ? 1 : -1) : dir * (typeof a === 'number' && typeof b === 'number' ? a - b : numeric(String(a), String(b)));
const progressRank = (x: Row) => (x.status === 'NOT_INTERESTED' ? -2 : x.status === 'NOT_DECIDED' && x.registration === 'NOT_STARTED' ? -1 : x.registration === 'NOT_STARTED' ? 0 : x.completion + 1);
const SORTS: Record<string, (a: Row, b: Row, dir: number) => number> = {
  name: (a, b, dir) => dir * a.name.localeCompare(b.name),
  roll: (a, b, dir) => nullsLast(a.roll, b.roll, dir),
  dept: (a, b, dir) => dir * `${a.degree} ${a.dept}`.localeCompare(`${b.degree} ${b.dept}`),
  batch: (a, b, dir) => dir * numeric(`${a.batch} ${a.sec}`, `${b.batch} ${b.sec}`),
  decision: (a, b, dir) => dir * (DECISION[decisionOf(a)].rank - DECISION[decisionOf(b)].rank),
  responded: (a, b, dir) => nullsLast(a.date, b.date, dir),
  reason: (a, b, dir) => nullsLast(reasonOf(a), reasonOf(b), dir),
  progress: (a, b, dir) => dir * (progressRank(a) - progressRank(b)),
  until: (a, b, dir) => nullsLast(untilOf(a), untilOf(b), dir),
};

/** Every student in the season; the list endpoint pages at 200 (the Participation page shares this). */
async function allRows() {
  const get = (page: number) => api.get<ListResp>('/placement/participation', { page, pageSize: 200, sort: 'roll' });
  const first = await get(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => get(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}

export function ParticipationReport() {
  const { data: me } = useMe();
  const list = useQuery({ queryKey: ['placement', 'participation', 'rows'], queryFn: allRows, staleTime: 30_000 });
  const all = useMemo(() => list.data ?? [], [list.data]);
  const [f, setF] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [preview, setPreview] = useState(false);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const generate = () => {
    if (applied) void list.refetch();
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const a = applied ?? EMPTY;
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const filtering = JSON.stringify(f) !== JSON.stringify(EMPTY);

  // ── Related filters: each lists only what goes with the others, counted ──
  const defs = useMemo(
    () => ({
      decisions: (x: Row) => decisionOf(x),
      reasons: (x: Row) => x.reasonCode,
      sources: (x: Row) => x.sourceCode,
      regs: (x: Row) => REG_KEY[x.registration],
      windows: (x: Row) => x.window.state,
      batches: (x: Row) => x.batchId,
      degrees: (x: Row) => x.degreeId,
      departments: (x: Row) => x.departmentId,
      sections: (x: Row) => x.sectionId,
      rolls: (x: Row) => x.roll,
    }),
    [],
  );
  const pickedOf = (v: Filters) => Object.fromEntries(FILTER_KEYS.map((k) => [k, v[k]]));
  const facets = useMemo(() => facetCounts(all, defs, pickedOf(f)), [all, defs, f]);
  const known = list.data ? facets : undefined;
  const labelFrom = (get: (x: Row) => string | null) => {
    const m = new Map<string, Row>();
    for (const x of all) {
      const v = get(x);
      if (v && !m.has(v)) m.set(v, x);
    }
    return m;
  };
  // One student per batch / degree / department / section, for its name.
  const batchRow = labelFrom((x) => x.batchId);
  const degreeRow = labelFrom((x) => x.degreeId);
  const deptRow = labelFrom((x) => x.departmentId);
  const sectionRow = labelFrom((x) => x.sectionId);
  const decisionOptions = narrow(DECISION_ORDER.map((d) => ({ value: d, label: DECISION[d].label, hint: d === 'INTERESTED' ? 'Said yes — registering or registered' : d === 'NOT_DECIDED' ? 'Hasn’t answered yet' : 'Opted out of placement' })), known?.decisions, f.decisions);
  const reasonOptions = narrow(REASONS.map(([code, label]) => ({ value: code, label })), known?.reasons, f.reasons);
  const sourceOptions = narrow((Object.keys(SOURCE_LABEL) as Source[]).map((code) => ({ value: code, label: SOURCE_LABEL[code] })), known?.sources, f.sources);
  const regOptions = narrow(REG_OPTIONS.map(([value, label]) => ({ value, label })), known?.regs, f.regs);
  const windowOptions = narrow(WINDOW_OPTIONS.map(([value, label]) => ({ value, label })), known?.windows, f.windows);
  const batchOptions: MultiOption[] = optionsFrom(known?.batches, (v) => batchRow.get(v)?.batch ?? v, (v) => batchRow.get(v)?.degree);
  const degreeOptions = optionsFrom(known?.degrees, (v) => degreeRow.get(v)?.degree ?? v);
  const departmentOptions = optionsFrom(known?.departments, (v) => deptRow.get(v)?.dept ?? v, (v) => [deptRow.get(v)?.degree, deptRow.get(v)?.departmentName].filter(Boolean).join(' · '));
  const sectionOptions = optionsFrom(
    known?.sections,
    (v) => { const x = sectionRow.get(v); return x ? `${x.dept} · ${x.sec === '—' ? 'No section' : `Section ${x.sec}`}` : v; },
    (v) => sectionRow.get(v)?.batch,
  );
  const allRolls = useMemo(() => all.filter((x) => x.roll).sort(byRoll).map((x) => ({ value: x.roll!, label: x.roll!, hint: `${x.name} · ${x.dept}` })), [all]);
  const rollOptions = narrow(allRolls, known?.rolls, f.rolls);
  // Picked values the narrowed lists no longer carry stay visible so they can be unticked.
  const keepPicked = (options: MultiOption[], picked: string[], label: (v: string) => string) => [...options, ...picked.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: label(v), count: 0 }))];

  // ── The generated report ──
  const rows = useMemo(() => {
    if (!applied) return [];
    const p = pickedOf(applied);
    return all.filter((x) => FILTER_KEYS.every((k) => {
      const picked = p[k] as string[];
      if (!picked.length) return true;
      const v = defs[k](x);
      return !!v && picked.includes(v);
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, applied, defs]);
  const grouped = a.groupBy !== 'none';
  const groups = useMemo(() => {
    const groupOf = (x: Row): { key: string; label: string; sub: string; order: string } => {
      const d = decisionOf(x);
      switch (a.groupBy) {
        case 'department': return { key: `${x.departmentId}`, label: x.dept, sub: [x.degree, x.departmentName].filter(Boolean).join(' · '), order: `${x.degree} ${x.dept}` };
        case 'decision': return { key: d, label: DECISION[d].label, sub: '', order: String(DECISION[d].rank) };
        case 'reason': return reasonOf(x) ? { key: `r:${x.reasonCode ?? x.reason}`, label: reasonOf(x)!, sub: 'Not interested', order: `0${reasonOf(x)}` } : { key: 'none', label: d === 'NOT_INTERESTED' ? 'No reason given' : 'Not opted out', sub: '', order: '1' };
        case 'registration': { const pr = progressOf(x); return { key: pr.label, label: pr.label, sub: '', order: String(PROGRESS_ORDER.indexOf(pr.label)) }; }
        case 'batch': return { key: `${x.batchId}`, label: x.batch, sub: x.degree, order: `${x.batchPassedOut ? 1 : 0}${x.batch}` };
        case 'section': return { key: `${x.batchId}|${x.departmentId}|${x.sectionId}`, label: `${x.dept} · ${x.sec === '—' ? 'No section' : `Section ${x.sec}`}`, sub: `${x.degree} · ${x.batch}`, order: `${x.dept} ${x.batch} ${x.sec}` };
        default: return { key: x.userId, label: '', sub: '', order: '' };
      }
    };
    const map = new Map<string, { key: string; label: string; sub: string; order: string; rows: Row[] }>();
    for (const x of rows) {
      const g = groupOf(x);
      const cur = map.get(g.key) ?? { ...g, rows: [] };
      cur.rows.push(x);
      map.set(g.key, cur);
    }
    const list2 = [...map.values()];
    list2.forEach((g) => g.rows.sort(byRoll));
    return a.groupBy === 'none' ? list2.sort((p, q) => byRoll(p.rows[0]!, q.rows[0]!)) : list2.sort((p, q) => numeric(p.order, q.order));
  }, [rows, a.groupBy]);
  const { sort, toggle: onSort } = useTableSort(DEFAULT_SORT);
  const view = useMemo(() => {
    if (sort.key === 'default') return groups;
    const dir = sort.dir === 'asc' ? 1 : -1;
    if (sort.key === 'group') return [...groups].sort((p, q) => dir * numeric(p.order || p.label, q.order || q.label));
    const by = SORTS[sort.key];
    if (!by) return groups;
    if (!grouped) return [...groups].sort((p, q) => by(p.rows[0]!, q.rows[0]!, dir) || byRoll(p.rows[0]!, q.rows[0]!));
    return groups.map((g) => ({ ...g, rows: [...g.rows].sort((p, q) => by(p, q, dir) || byRoll(p, q)) }));
  }, [groups, sort, grouped]);

  // ── Screen table ──
  const showDept = a.groupBy !== 'department' && a.groupBy !== 'section';
  const lineHeads: Head[] = [
    { label: 'Student', sub: 'Roll no.', sortKey: 'name', subSortKey: 'roll' },
    showDept ? { label: 'Degree · Dept', sub: 'Batch · Section', sortKey: 'dept', subSortKey: 'batch' } : { label: 'Batch', sub: 'Section', sortKey: 'batch' },
    { label: 'Decision', sub: 'Answered on · via', sortKey: 'decision', subSortKey: 'responded' },
    { label: 'Reason', sub: 'not interested', sortKey: 'reason' },
    { label: 'Registration', sub: 'Progress', sortKey: 'progress' },
    { label: 'Registration until', sortKey: 'until' },
  ];
  const none = <span className={styles.none}>—</span>;
  const lineCells = (x: Row) => {
    const d = decisionOf(x);
    const pr = progressOf(x);
    const until = untilOf(x);
    return [
      <span key="s" className={styles.stack}>
        <Link href={`/placement/participation?person=${x.userId}`} className={styles.link}>{x.name}</Link>
        <span className={cx(styles.sub, styles.mono)}>{x.roll || 'No roll number'}</span>
      </span>,
      showDept ? (
        <span key="p" className={styles.stack}><span className={styles.nowrap} title={x.departmentName ?? undefined}>{x.degree} · {x.dept}</span><span className={cx(styles.sub, styles.nowrap)}>{x.batch} · {sectionText(x.sec)}</span></span>
      ) : (
        <span key="p" className={styles.stack}><span className={styles.nowrap}>{x.batch}</span><span className={styles.sub}>{x.sec === '—' ? 'No section' : `Section ${x.sec}`}</span></span>
      ),
      <span key="d" className={styles.stack}>
        <Status tone={DECISION[d].tone}>{DECISION[d].label}</Status>
        <span className={styles.sub}>{x.date ? `${fmt.date(x.date)} · ${x.source}` : !x.invite.sent ? 'Not invited yet' : x.invite.bounced ? 'Email bounced' : x.source}</span>
      </span>,
      reasonOf(x) ? <span key="r" className={styles.sub} style={{ whiteSpace: 'normal' }}>{reasonOf(x)}</span> : <span key="r">{none}</span>,
      <span key="g" className={styles.stack}>
        <Status tone={pr.tone} className={cx(pr.tone === 'danger' && styles.badNum)}>{pr.label}</Status>
        <span className={cx(styles.pctBar, pr.tone === 'danger' && styles.badNum)}><i style={{ ['--w' as string]: `${pr.pct}%` }} />{pr.pct}%</span>
      </span>,
      until ? (
        <span key="u" className={styles.stack}><span className={styles.nowrap}>{fmt.date(until)} · {fmt.time12(until)}</span><Status tone={WINDOW_TONE[x.window.state]}>{untilState(x)}</Status></span>
      ) : (
        <span key="u" className={styles.none}>{x.status === 'NOT_INTERESTED' ? '—' : 'Not enabled'}</span>
      ),
    ];
  };
  const tableRows: GroupRow[] = view.map((g) => ({
    key: g.key,
    cells: grouped ? [<span key="g" className={cx(styles.stack, styles.groupCell)}><b className={styles.strong}>{g.label}</b><span className={cx(styles.sub, styles.wrap)}>{[g.sub, plural(g.rows.length, 'student', 'students')].filter(Boolean).join(' · ')}</span></span>] : [],
    lines: g.rows.map((x) => ({ key: x.userId, cells: lineCells(x) })),
  }));

  // ── Figures ──
  const count = (pred: (x: Row) => boolean) => rows.filter(pred).length;
  const interested = count((x) => decisionOf(x) === 'INTERESTED');
  const notInterested = count((x) => decisionOf(x) === 'NOT_INTERESTED');
  const pending = count((x) => decisionOf(x) === 'NOT_DECIDED');
  const completed = count((x) => x.registration === 'SUBMITTED');

  // ── Print ──
  const spec = useMemo<ReportSpec>(() => {
    const g = a.groupBy;
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      ...(g !== 'none' ? [{ key: 'group', label: GROUP_LABEL[g], section: 'Group', level: 'group' as const, on: true }] : []),
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line', on: g !== 'department' && g !== 'section' },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: g !== 'department' && g !== 'section' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: g !== 'batch' && g !== 'section' },
      { key: 'section', label: 'Section', section: 'Student', level: 'line', on: g !== 'section' },
      { key: 'decision', label: 'Decision', section: 'Decision', level: 'line', on: g !== 'decision' },
      { key: 'respondedOn', label: 'Answered on', section: 'Decision', level: 'line', on: true },
      { key: 'via', label: 'Answered via', section: 'Decision', level: 'line' },
      { key: 'reason', label: 'Reason (not interested)', section: 'Decision', level: 'line', on: g !== 'reason' },
      { key: 'registration', label: 'Registration', section: 'Registration', level: 'line', on: g !== 'registration' },
      { key: 'progress', label: 'Progress %', section: 'Registration', level: 'line', num: true, on: true },
      { key: 'until', label: 'Registration until', section: 'Registration', level: 'line', on: true },
      { key: 'window', label: 'Registration window', section: 'Registration', level: 'line' },
    ];
    const noun = (GROUP_LABEL[g] || 'student').toLowerCase();
    return {
      id: `participation-${g}`,
      fields,
      layout: { title: 'Placement participation report', signatory: 'Placement Officer', orientation: 'landscape' },
      filename: 'participation-report',
      groupNoun: [noun, `${noun}s`],
      lineNoun: ['student', 'students'],
      empty: 'No students match these filters.',
      nameKey: g !== 'none' ? 'group' : 'name',
      statusKey: 'decision',
    };
  }, [a.groupBy]);
  let sno = 0;
  const printGroups: ReportGroup[] = view.map((g) => ({
    key: g.key,
    head: { group: g.sub && (a.groupBy === 'department' || a.groupBy === 'batch') ? `${g.label} (${g.sub.split(' · ')[0]})` : g.label },
    lines: g.rows.map((x): Record<string, Cell> => {
      const d = decisionOf(x);
      const pr = progressOf(x);
      const until = untilOf(x);
      return {
        sno: ++sno,
        roll: x.roll,
        name: x.name,
        degree: x.degree,
        department: x.dept,
        batch: x.batch,
        section: sectionText(x.sec),
        decision: DECISION[d].label,
        _status: DECISION[d].print,
        respondedOn: x.date ? fmt.date(x.date) : null,
        via: x.date ? x.source : null,
        reason: reasonOf(x),
        registration: pr.label,
        progress: `${pr.pct}%`,
        until: until ? `${fmt.date(until)}, ${fmt.time12(until)}` : null,
        window: x.status === 'NOT_INTERESTED' ? null : WINDOW_LABEL[x.window.state] ?? null,
      };
    }),
  }));
  const labels = (values: string[], of: Record<string, string>) => summary(values, (v) => of[v] ?? v);
  const appliedText = [
    a.decisions.length && labels(a.decisions, Object.fromEntries(DECISION_ORDER.map((d) => [d, DECISION[d].label]))),
    a.reasons.length && `Reason: ${labels(a.reasons, REASON_LABEL)}`,
    a.sources.length && `Answered via ${labels(a.sources, SOURCE_LABEL)}`,
    a.regs.length && `Registration: ${labels(a.regs, Object.fromEntries(REG_OPTIONS))}`,
    a.windows.length && `Window: ${labels(a.windows, WINDOW_LABEL)}`,
    a.batches.length && `Batch ${summary(a.batches, (v) => batchRow.get(v)?.batch ?? v)}`,
    a.degrees.length && summary(a.degrees, (v) => degreeRow.get(v)?.degree ?? v),
    a.departments.length && summary(a.departments, (v) => deptRow.get(v)?.dept ?? v),
    a.sections.length && `Section ${summary(a.sections, (v) => sectionRow.get(v)?.sec ?? v)}`,
    a.rolls.length && `Roll no. ${summary(a.rolls)}`,
  ].filter(Boolean) as string[];
  const data = printData(
    me,
    'Placement participation report',
    appliedText,
    plural(rows.length, 'student', 'students'),
    [['Students', rows.length], ['Interested', interested], ['Not interested', notInterested], ['Pending', pending], ['Registration completed', completed]],
    printGroups,
    fmt.dayTime(generatedAt ?? new Date()),
  );

  const ready = applied !== null && !!list.data;
  return (
    <section className={styles.panel} aria-label="Participation">
      <FilterRows
        rows={[
          {
            label: 'Decision',
            content: (
              <>
                <MultiSelect icon="check" label="Decision" allLabel="All decisions" options={decisionOptions} value={f.decisions} onChange={set('decisions')} panelWidth={280} />
                <MultiSelect icon="x" label="Reason" allLabel="All reasons" options={reasonOptions} value={f.reasons} onChange={set('reasons')} panelWidth={280} empty="No one in these filters opted out" />
                <MultiSelect icon="mail" label="Answered via" allLabel="All ways of answering" options={sourceOptions} value={f.sources} onChange={set('sources')} panelWidth={240} empty="No answers in these filters" />
                <MultiSelect icon="file" label="Registration" allLabel="All registration progress" options={regOptions} value={f.regs} onChange={set('regs')} panelWidth={240} />
                <MultiSelect icon="calendar" label="Registration window" allLabel="All registration windows" options={windowOptions} value={f.windows} onChange={set('windows')} panelWidth={240} />
              </>
            ),
          },
          {
            label: 'Students',
            content: (
              <>
                <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={keepPicked(batchOptions, f.batches, (v) => batchRow.get(v)?.batch ?? v).map((o) => ({ ...o, group: batchRow.get(o.value)?.batchPassedOut ? 'passed' : 'current' }))} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches')} panelWidth={260} />
                <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={keepPicked(degreeOptions, f.degrees, (v) => degreeRow.get(v)?.degree ?? v)} value={f.degrees} onChange={set('degrees')} />
                <MultiSelect icon="building" label="Department" allLabel="All departments" options={keepPicked(departmentOptions, f.departments, (v) => deptRow.get(v)?.dept ?? v)} value={f.departments} onChange={set('departments')} searchable panelWidth={300} />
                <MultiSelect icon="columns" label="Section" allLabel="All sections" options={keepPicked(sectionOptions, f.sections, (v) => sectionRow.get(v)?.sec ?? v)} value={f.sections} onChange={set('sections')} searchable panelWidth={260} />
                <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={f.rolls} onChange={set('rolls')} searchable panelWidth={280} empty={list.data ? 'No students in these filters' : 'Loading students…'} />
                <ToolbarSelect icon="columns" label="Group the report" value={f.groupBy} onChange={(v) => set('groupBy')(v as GroupBy)}>
                  <option value="department">Group by department</option>
                  <option value="decision">Group by decision</option>
                  <option value="reason">Group by reason</option>
                  <option value="registration">Group by registration</option>
                  <option value="batch">Group by batch</option>
                  <option value="section">Group by section</option>
                  <option value="none">No grouping</option>
                </ToolbarSelect>
              </>
            ),
          },
        ]}
      />
      <ReportFoot applied={!!applied} changed={changed} filtering={filtering} generating={applied !== null && list.isFetching} ready={ready} onReset={() => setF(EMPTY)} onPreview={() => setPreview(true)} onGenerate={generate} hint="For example: not interested in CSE with the reason, or interested students who haven’t started registering." />

      {!applied ? (
        <Prompt title="Generate a participation report" onGenerate={generate}>
          Every student’s placement decision — interested, not interested (with the reason) or pending — when and how they answered, how far their registration has got and until when it’s open.
        </Prompt>
      ) : list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : !ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <>
          <div className={styles.figures}>
            <div className={styles.figure}><span>Students</span><b>{fmt.int(rows.length)}</b>{grouped && <small>{plural(groups.length, GROUP_LABEL[a.groupBy].toLowerCase(), `${GROUP_LABEL[a.groupBy].toLowerCase()}s`)}</small>}</div>
            <div className={cx(styles.figure, styles.figureOk)}><span>Interested</span><b>{fmt.int(interested)}</b><small>{pctOf(interested, rows.length)}</small></div>
            <div className={styles.figure}><span>Not interested</span><b>{fmt.int(notInterested)}</b><small>{pctOf(notInterested, rows.length)}</small></div>
            <div className={styles.figure}><span>Pending</span><b>{fmt.int(pending)}</b><small>{pctOf(pending, rows.length)}</small></div>
            <div className={styles.figure}><span>Registration completed</span><b>{fmt.int(completed)}</b><small>{pctOf(completed, interested)} of interested</small></div>
          </div>
          <GroupTable label="Placement participation report" groupHeads={grouped ? [{ label: GROUP_LABEL[a.groupBy], sortKey: 'group' }] : []} lineHeads={lineHeads} rows={tableRows} numbering="line" noun={grouped ? ['group', 'groups'] : ['student', 'students']} minWidth={1040} sort={sort} onSort={onSort} />
        </>
      )}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}
