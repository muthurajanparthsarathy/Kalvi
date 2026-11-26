'use client';

/**
 * The Students view of a drive or company report (the Drives / Students button over its table): the same drives, one
 * line per student — their class and batch, eligible or not, their answer and the staff's approval, and how it went
 * (selected with the role and package, out in a round, absent, still in rounds). Grouped by drive or by company, with
 * its own columns when printed (Preview).
 */
import type { ReactNode } from 'react';
import { Status } from '@/components/ui';
import type { Cell, FieldDef, ReportGroup, ReportSpec } from '@/components/reports/model';
import { cx, fmt } from '@/lib/format';
import type { DriveEntry, Pair, Student } from './data';
import { GroupTable, type GroupRow, type Head } from './Frame';
import styles from './reports.module.css';

export type View = 'report' | 'students';
/** A drive's or a company's students. */
export type CandidateGroup = { key: string; title: string; sub: string; pairs: Pair[] };

/** The students a drive's numbers count: eligible or invited (not the ineligible it never asked). */
export const counted = (e: DriveEntry) => e.eligible || e.invited;

type Tone = 'ok' | 'danger' | 'progress' | 'warn' | 'neutral';
/** How the drive went for a student, in a word or two — with the printed pill's colour. */
export function resultOf(e: DriveEntry): { label: string; tone: Tone; print: string } {
  if (e.offer) return { label: 'Selected', tone: 'ok', print: 'FINAL_SELECTED' };
  if (e.out?.absent) return { label: `Absent in round ${e.out.no}`, tone: 'danger', print: 'NOT_SELECTED' };
  if (e.out) return { label: `Not selected in round ${e.out.no} · ${e.out.name}`, tone: 'danger', print: 'NOT_SELECTED' };
  if (e.attended) return e.outcome === 'NOT_PARTICIPATED' ? { label: 'Didn’t attend', tone: 'neutral', print: 'NOT_PARTICIPATED' } : { label: e.outcome === 'IN_PROGRESS' ? 'In rounds' : 'Approved to attend', tone: 'progress', print: 'IN_PROGRESS' };
  if (e.response === 'DECLINED') return { label: 'Declined', tone: 'neutral', print: 'NOT_PARTICIPATED' };
  if (e.approval === 'REJECTED') return { label: 'Not approved', tone: 'neutral', print: 'NOT_PARTICIPATED' };
  if (e.response === 'ACCEPTED') return { label: 'Waiting for approval', tone: 'warn', print: 'INVITED' };
  if (!e.eligible) return { label: 'Not eligible', tone: 'neutral', print: 'NOT_PARTICIPATED' };
  return { label: e.invited ? 'No answer yet' : 'Not invited yet', tone: 'warn', print: 'INVITED' };
}
/** Why a student wasn't selected in a drive, in words — null when they were. */
export function whyNot(e: DriveEntry): string | null {
  if (e.offer) return null;
  if (!e.eligible) return `Not eligible — ${e.reason ?? 'didn’t meet the criteria'}`;
  if (!e.invited) return 'Eligible, not invited yet';
  if (e.response === 'DECLINED') return 'Declined the drive';
  if (e.response !== 'ACCEPTED') return 'Didn’t answer the invite';
  if (e.approval === 'REJECTED') return `Not approved by the placement cell${e.staffReason ? ` — ${e.staffReason}` : ''}`;
  if (e.approval !== 'APPROVED') return 'Waiting for the placement cell’s approval';
  if (e.flagged) return 'Kept out of the rounds (flagged)';
  if (e.out?.absent) return `Absent in round ${e.out.no} · ${e.out.name}`;
  if (e.out) return `Not selected in round ${e.out.no} · ${e.out.name}`;
  if (e.outcome === 'NOT_PARTICIPATED') return 'Didn’t take part in the rounds';
  return 'Still in the rounds';
}
/** The result as a category, best first — to count, compare and pick a student's best in a company. */
export const REASONS = [
  'Selected',
  'Still in rounds',
  'Out in round 3 or later',
  'Out in round 2',
  'Out in round 1',
  'Absent in a round',
  'Didn’t take part',
  'Waiting for approval',
  'Not approved',
  'Declined',
  'No answer yet',
  'Not invited yet',
  'Not eligible',
] as const;
export type Reason = (typeof REASONS)[number];
export function reasonOf(e: DriveEntry): Reason {
  if (e.offer) return 'Selected';
  if (!e.eligible) return 'Not eligible';
  if (!e.invited) return 'Not invited yet';
  if (e.response === 'DECLINED') return 'Declined';
  if (e.response !== 'ACCEPTED') return 'No answer yet';
  if (e.approval === 'REJECTED' || e.flagged) return 'Not approved';
  if (e.approval !== 'APPROVED') return 'Waiting for approval';
  if (e.out?.absent) return 'Absent in a round';
  if (e.out) return e.out.no >= 3 ? 'Out in round 3 or later' : e.out.no === 2 ? 'Out in round 2' : 'Out in round 1';
  if (e.outcome === 'NOT_PARTICIPATED') return 'Didn’t take part';
  return 'Still in rounds';
}
/** Higher = a better result. */
export const rankOf = (e: DriveEntry) => REASONS.length - REASONS.indexOf(reasonOf(e));

const ANSWER: Record<string, string> = { ACCEPTED: 'Accepted', DECLINED: 'Declined', PENDING: 'No answer' };
const APPROVAL: Record<string, string> = { APPROVED: 'Approved', REJECTED: 'Not approved', PENDING: 'Waiting' };
const classLine = (x: Student) => [x.degree, x.section && `Section ${x.section}`].filter(Boolean).join(' · ');
const deptOf = (x: Student) => x.departmentName || x.department;
const byStudent = (p: Pair, q: Pair) => deptOf(p.x).localeCompare(deptOf(q.x)) || p.x.name.localeCompare(q.x.name);

/** How many students, and how many were selected, across these groups. */
export function candidateCounts(groups: CandidateGroup[]) {
  const all = groups.flatMap((g) => g.pairs);
  return {
    lines: all.length,
    students: new Set(all.map((p) => p.x.userId)).size,
    eligible: all.filter((p) => p.e.eligible).length,
    accepted: all.filter((p) => p.e.response === 'ACCEPTED').length,
    approved: all.filter((p) => p.e.attended).length,
    selected: all.filter((p) => p.e.offer).length,
  };
}

/** The Report / Students switch over the table. */
export function ViewToggle({ value, onChange, report, students }: { value: View; onChange: (v: View) => void; report: string; students: number | null }) {
  const item = (v: View, label: ReactNode) => (
    <button
      key={v}
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => onChange(v)}
      className={cx('inline-flex h-full items-center gap-1.5 rounded-6 px-3 text-12 font-medium transition-colors', value === v ? 'bg-ink text-white' : 'text-ink-3 hover:bg-shell hover:text-ink')}
    >
      {label}
    </button>
  );
  return (
    <div className="flex items-center gap-2">
      <span className="text-12 font-medium text-ink-3">Show</span>
      <div role="radiogroup" aria-label="Show" className="inline-flex h-[30px] items-center gap-0.5 rounded-8 border border-hairline bg-white p-0.5">
        {item('report', report)}
        {item('students', <>Students{students != null && <span className={cx('num', value === 'students' ? 'text-white/70' : 'text-ink-4')}>{fmt.int(students)}</span>}</>)}
      </div>
    </div>
  );
}

/** One line per student, grouped by drive or company (`withDrive`: a company's lines say which drive). */
export function CandidatesTable({ groups, groupLabel, withDrive, label }: { groups: CandidateGroup[]; groupLabel: string; withDrive: boolean; label: string }) {
  const lineHeads: Head[] = [
    { label: 'Student', sub: 'Roll no.' },
    { label: 'Department', sub: 'Degree · Section' },
    { label: 'Batch' },
    ...(withDrive ? [{ label: 'Drive', sub: 'Drive ID · dates' }] : []),
    { label: 'Eligible' },
    { label: 'Answer', sub: 'Approval' },
    { label: 'Result' },
    { label: 'Role offered', sub: 'Package' },
  ];
  const rows: GroupRow[] = groups.map((g) => ({
    key: g.key,
    cells: [
      <span key="g" className={styles.stack}>
        <b className={styles.strong}>{g.title}</b>
        <span className={styles.sub}>{g.sub}</span>
        <span className={styles.sub}>{fmt.plural(g.pairs.length, 'student', 'students')} · {g.pairs.filter((p) => p.e.offer).length} selected</span>
      </span>,
    ],
    lines: [...g.pairs].sort(byStudent).map((p) => {
      const r = resultOf(p.e);
      return {
        key: `${p.d.id}:${p.x.userId}`,
        cells: [
          <span key="s" className={styles.stack}><span className={styles.strong}>{p.x.name}</span><span className={cx(styles.sub, styles.mono)}>{p.x.roll}</span></span>,
          <span key="d" className={styles.stack}><span>{deptOf(p.x)}</span><span className={styles.sub}>{classLine(p.x)}</span></span>,
          <span key="b">{p.x.batch}</span>,
          ...(withDrive ? [<span key="v" className={styles.stack}><span>{p.d.roles.join(', ') || 'Drive'}</span><span className={styles.sub}><span className={styles.mono}>{p.d.code}</span> · {p.d.duration}</span></span>] : []),
          <span key="e" className={p.e.eligible ? undefined : styles.none}>{p.e.eligible ? 'Eligible' : 'Not eligible'}</span>,
          <span key="a" className={styles.stack}><span>{ANSWER[p.e.response] ?? p.e.response}</span><span className={styles.sub}>{p.e.response === 'ACCEPTED' ? (APPROVAL[p.e.approval] ?? p.e.approval) : '—'}</span></span>,
          <Status key="r" tone={r.tone}>{r.label}</Status>,
          p.e.offer ? (
            <span key="o" className={styles.stack}><span className={styles.strong}>{p.e.offer.role || '—'}</span><span className={styles.sub}>{p.e.offer.ctc != null ? `${p.e.offer.ctc} LPA` : 'Package not recorded'}</span></span>
          ) : (
            <span key="o" className={styles.none}>—</span>
          ),
        ],
      };
    }),
  }));
  return <GroupTable label={label} groupHeads={[{ label: groupLabel, width: 300 }]} lineHeads={lineHeads} rows={rows} numbering="line" noun={['student', 'students']} minWidth={withDrive ? 1300 : 1150} />;
}

/** What Preview prints for the Students view. */
export function candidateSpec(id: string, title: string, groupLabel: string, withDrive: boolean): ReportSpec {
  return {
    id,
    filename: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    groupNoun: groupLabel === 'Company' ? ['company', 'companies'] : ['drive', 'drives'],
    lineNoun: ['student', 'students'],
    empty: 'No students for these filters.',
    nameKey: 'group',
    statusKey: 'result',
    layout: { title, signatory: 'Placement Officer', orientation: 'landscape' },
    fields: [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      { key: 'group', label: groupLabel, section: groupLabel, level: 'group', on: true },
      { key: 'name', label: 'Student', section: 'Student', level: 'line', on: true },
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'degree', label: 'Degree', section: 'Student', level: 'line' },
      { key: 'department', label: 'Department', section: 'Student', level: 'line', on: true },
      { key: 'section', label: 'Section', section: 'Student', level: 'line' },
      { key: 'batch', label: 'Batch', section: 'Student', level: 'line', on: true },
      { key: 'cgpa', label: 'CGPA', section: 'Student', level: 'line', num: true },
      { key: 'email', label: 'Email', section: 'Contact', level: 'line' },
      { key: 'phone', label: 'Mobile', section: 'Contact', level: 'line' },
      ...(withDrive
        ? ([
            { key: 'drive', label: 'Drive', section: 'Drive', level: 'line', on: true },
            { key: 'code', label: 'Drive ID', section: 'Drive', level: 'line' },
            { key: 'date', label: 'Dates', section: 'Drive', level: 'line' },
          ] as FieldDef[])
        : []),
      { key: 'eligible', label: 'Eligible', section: 'Drive', level: 'line', on: true },
      { key: 'answer', label: 'Answer', section: 'Drive', level: 'line', on: true },
      { key: 'approval', label: 'Approval', section: 'Drive', level: 'line', on: true },
      { key: 'result', label: 'Result', section: 'Result', level: 'line', on: true },
      { key: 'role', label: 'Role offered', section: 'Result', level: 'line', on: true },
      { key: 'ctc', label: 'Package (LPA)', section: 'Result', level: 'line', num: true, on: true },
    ] as FieldDef[],
  };
}

/** The printed groups for the Students view. */
export function candidatePrint(groups: CandidateGroup[]): ReportGroup[] {
  let n = 0;
  return groups.map((g) => ({
    key: g.key,
    head: { group: `${g.title} — ${g.sub}` },
    lines: [...g.pairs].sort(byStudent).map((p): Record<string, Cell> => {
      const r = resultOf(p.e);
      return {
        sno: ++n,
        name: p.x.name,
        roll: p.x.roll,
        degree: p.x.degree,
        department: deptOf(p.x),
        section: p.x.section || null,
        batch: p.x.batch,
        cgpa: p.x.cgpa,
        email: p.x.email || null,
        phone: p.x.phone || null,
        drive: p.d.roles.join(', ') || 'Drive',
        code: p.d.code,
        date: p.d.duration,
        eligible: p.e.eligible ? 'Eligible' : 'Not eligible',
        answer: ANSWER[p.e.response] ?? p.e.response,
        approval: p.e.response === 'ACCEPTED' ? (APPROVAL[p.e.approval] ?? p.e.approval) : null,
        result: r.label,
        _result: r.print,
        role: p.e.offer?.role || null,
        ctc: p.e.offer?.ctc ?? null,
      };
    }),
  }));
}
