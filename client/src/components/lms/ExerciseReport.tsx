'use client';

/**
 * Reports → By exercise, as LMS 10-5-2026's Course Report reads it — three pages, each a step further in:
 *  - E1, the exercises: a filter card (Search · Degree · Branch · Section · Batch · Activity · Exercises, then Reset ·
 *    Export CSV · Preview & print · Generate report) and, once generated, every exercise picked — its name and dates,
 *    activity, Module › Topic, questions, marks, how many of the students picked submitted it and have it marked, and
 *    their average. View (or the row) opens it.
 *  - E2, one exercise's students: its figures, then a list with its own Search · Status · Grade · Result filters, ticks
 *    to print only some, and Preview & print (Summary, or With question details — a column per question).
 *  - E3, one student's questions in it — a page, not a window over the list: their figures, then the questions with
 *    Search · Result · Type · Difficulty filters, and Preview & print.
 * Read-only, as LMS's: marking stays on the Grades page. Marks are each student's best marked try (server grades.ts);
 * the students are those in the class picked (Degree … Batch) when the report was generated.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Button, Checkbox, Menu, MenuItem, MenuLabel, MultiSelect, SearchInput, SkeletonLines, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { withSeq, type QuestionType } from '@/lib/lms';
import { plainText } from '@/lib/richText';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { SeqName } from './Bits';
import { classTouched, ClassFilters, classWords, inClass, NO_CLASS, type ClassPicks } from './ClassFilters';
import { ActivityTag, attemptedOf, download, num, Outcome, pct, Pill, STATE, type Cell, type ExerciseRow, type GradesData, type Question, type StudentRow } from './Grades';
import { printable } from './printable';
import { dateSpan, ReportHead, RowsSwitch } from './ReportHead';
import { ASSESSMENTS, assessmentsLabel, inActivities, Labelled, NextStep, ReportOutline } from './StudentReport';

const TH = 'whitespace-nowrap px-3 py-2 text-left text-12 font-medium text-ink-3';
const TD = 'px-3 py-2 align-middle';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A student's standing in an exercise, in the report's words (LMS's "Submitted"). */
type Status = Cell['state'] | 'NONE';
const STATUS_WORD: Record<Status, string> = { MARKED: 'Marked', WAITING: 'Waiting to be marked', RETURNED: 'Sent back', NONE: 'Not submitted' };
const statusOf = (c: Cell | null): Status => c?.state ?? 'NONE';
/** Marks as got / out of — "13 / 15", "— / 15" until marked. */
const marksOf = (c: Cell | null, total: number) => `${c?.score != null ? num(c.score) : '—'} / ${total}`;

/** A question's result, in words, with its colour. */
const RESULT: Record<Question['result'], { label: string; tone: string }> = {
  RIGHT: { label: 'Right', tone: 'text-accent-ink' },
  PARTLY: { label: 'Partly right', tone: 'text-warn-text' },
  WRONG: { label: 'Wrong', tone: 'text-danger' },
  UNANSWERED: { label: 'Not answered', tone: 'text-ink-4' },
  TO_MARK: { label: 'To be marked', tone: 'text-ask' },
  ANSWERED: { label: 'Answered', tone: 'text-ink-2' },
};
/** Question types, short — for a column. */
const QTYPE_SHORT: Record<QuestionType, string> = {
  SINGLE: 'MCQ',
  MULTIPLE: 'Multiple select',
  DROPDOWN: 'Dropdown',
  TRUE_FALSE: 'True / False',
  SHORT: 'Short answer',
  LONG: 'Written',
  NUMERIC: 'Numeric',
  MATCHING: 'Matching',
  ORDERING: 'Ordering',
  CODE: 'Program',
  FILE: 'File upload',
};
const difficultyWord = (d: string | null) => (d ? d[0] + d.slice(1).toLowerCase() : null);

/** Preview & print: one sheet opens at once; several, a menu of them. */
function PrintButton({ sheets, scope, disabled, busy, onPick, glow }: { sheets: Array<[string, string]>; scope: string; disabled?: boolean; busy?: boolean; onPick: (key: string) => void; glow?: boolean }) {
  const button = (onClick: () => void, chevron: boolean) => (
    <Button size="sm" icon="file" iconRight={chevron ? 'chevDown' : undefined} disabled={disabled} loading={busy} onClick={onClick}>
      Preview &amp; print
    </Button>
  );
  if (sheets.length === 1) return <NextStep active={!!glow}>{button(() => onPick(sheets[0]![0]), false)}</NextStep>;
  return (
    <NextStep active={!!glow}>
      <Menu align="right" trigger={({ toggle }) => button(toggle, true)}>
        {(close) => (
          <>
            <MenuLabel>Print {scope}</MenuLabel>
            {sheets.map(([key, label]) => (
              <MenuItem key={key} onClick={() => (close(), onPick(key))}>
                {label}
              </MenuItem>
            ))}
          </>
        )}
      </Menu>
    </NextStep>
  );
}

type Picks = { cls: ClassPicks; phases: string[]; picked: string[] };

export function ExerciseReport({ g }: { g: GradesData }) {
  const me = useMe();
  const college = me.data?.college ?? null;
  const [search, setSearch] = useState('');
  const [cls, setCls] = useState<ClassPicks>(NO_CLASS);
  const [phases, setPhases] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  // As LMS: the filters are a draft that Generate report applies; Preview & print glows until it's opened.
  const [applied, setApplied] = useState<(Picks & { at: number }) | null>(null);
  const [seen, setSeen] = useState(false);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  // Group by activity: the exercises in the course's tab order, each activity written once, merged down its exercises.
  const [byActivity, setByActivity] = useState(false);
  const fresh = !!applied && !seen && applied.cls === cls && applied.phases === phases && applied.picked === picked;

  const hasAssessments = g.exercises.some((x) => x.kind === 'ASSESSMENT');
  const actLabel = (a: string) => (a === ASSESSMENTS ? assessmentsLabel(g.activities) : a);
  const phaseOptions = [...g.activities, ...(hasAssessments ? [ASSESSMENTS] : [])].map((a) => ({ value: a, label: actLabel(a) }));
  const groupOf = (x: ExerciseRow) => (!phases.length || phases.includes(x.activity) ? x.activity : ASSESSMENTS);
  const exerciseOptions = g.exercises.filter((x) => inActivities(x, phases)).map((x) => ({ value: x.id, label: [x.code, withSeq(x)].filter(Boolean).join(' · '), group: groupOf(x) }));

  const generate = () => (setApplied({ cls, phases, picked, at: Date.now() }), setSeen(false), setExerciseId(null), setStudentId(null));
  const touched = !!(applied || search || classTouched(cls) || phases.length || picked.length);
  const reset = () => (setSearch(''), setCls(NO_CLASS), setPhases([]), setPicked([]), setApplied(null), setExerciseId(null), setStudentId(null));

  // What was generated: the exercises picked, the students of the class picked.
  const roster = useMemo(() => (applied ? g.students.filter((s) => inClass(s, applied.cls)) : []), [applied, g.students]);
  const list = applied ? g.exercises.map((x, j) => ({ x, j })).filter(({ x }) => inActivities(x, applied.phases) && (!applied.picked.length || applied.picked.includes(x.id))) : [];
  const q = search.trim().toLowerCase();
  const found = list.filter(({ x }) => !q || [x.code, x.title, x.seq, x.activity, ...x.trail].filter(Boolean).join(' ').toLowerCase().includes(q));
  const tabAt = (a: string) => (g.activities.indexOf(a) < 0 ? 999 : g.activities.indexOf(a));
  const shown = byActivity ? [...found].sort((a, b) => tabAt(a.x.activity) - tabAt(b.x.activity) || a.x.activity.localeCompare(b.x.activity)) : found;
  const actSpans = runs(shown.map(({ x }) => x.activity), byActivity);
  const tallyOf = (j: number) => {
    const cells = roster.map((s) => s.cells[j] ?? null);
    const marked = cells.filter((c): c is Cell => c?.score != null);
    return { students: roster.length, submitted: cells.filter(Boolean).length, marked: marked.length, avg: marked.length ? marked.reduce((n, c) => n + (c.pct ?? 0), 0) / marked.length : null };
  };
  const datesOf = (x: ExerciseRow) => (x.opensAt || x.dueAt ? dateSpan(x.opensAt, x.dueAt) : null);
  const filterWords = (p: Picks) => [...classWords(p.cls), p.phases.length ? p.phases.map(actLabel).join(', ') : null, p.picked.length ? `${plural(p.picked.length, 'exercise')}` : null].filter(Boolean).join(' · ');

  const current = exerciseId ? (list.find(({ x }) => x.id === exerciseId) ?? null) : null;
  const preview = print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />;

  // ── E2 / E3 ──
  if (applied && current) {
    const student = studentId ? (roster.find((s) => s.id === studentId) ?? null) : null;
    return (
      <>
        {student ? (
          <StudentQuestions key={student.id} g={g} x={current.x} j={current.j} s={student} college={college} onBack={() => setStudentId(null)} onPrint={setPrint} />
        ) : (
          <ExerciseStudents key={current.x.id} g={g} x={current.x} j={current.j} roster={roster} classLine={classWords(applied.cls).join(' · ')} college={college} onBack={() => setExerciseId(null)} onOpen={setStudentId} onPrint={setPrint} />
        )}
        {preview}
      </>
    );
  }

  // ── E1 ──
  const printList = () => {
    setSeen(true);
    setPrint(
      printable({
        id: 'lms-report-exercises',
        fieldsVersion: 1,
        title: `${g.course.code} — exercise report`,
        columns: [
          { key: 'sno', label: 'S. No.', num: true },
          { key: 'code', label: 'Code' },
          { key: 'title', label: 'Exercise' },
          { key: 'activity', label: 'Activity' },
          { key: 'where', label: 'Module › Topic' },
          { key: 'dates', label: 'Dates' },
          { key: 'questions', label: 'Questions', num: true },
          { key: 'total', label: 'Total Marks', num: true },
          { key: 'submitted', label: 'Submitted', num: true },
          { key: 'marked', label: 'Marked', num: true },
          { key: 'avg', label: 'Avg %', num: true },
        ],
        rows: shown.map(({ x, j }, i) => {
          const t = tallyOf(j);
          return { sno: i + 1, code: x.code, title: withSeq(x), activity: x.activity, where: x.trail.join(' › ') || null, dates: datesOf(x), questions: x.questions, total: x.total, submitted: `${t.submitted} / ${t.students}`, marked: `${t.marked} / ${t.students}`, avg: t.avg == null ? null : pct(t.avg) };
        }),
        filters: [filterWords(applied!), q ? `“${search.trim()}”` : null].filter(Boolean).join(' · '),
        counts: `${plural(shown.length, 'exercise')} · ${plural(roster.length, 'student')}`,
        filename: `${g.course.code}-exercise-report`,
        rowNoun: ['exercise', 'exercises'],
        empty: 'No exercises match.',
        college,
        meta: `${g.course.code} · ${g.course.title}`,
        orientation: 'landscape',
        ...(byActivity ? { group: ['activity'], groupNoun: ['activity', 'activities'] as [string, string] } : {}),
      }),
    );
  };
  const exportList = () =>
    download(`${g.course.code}-exercise-report.csv`, [
      ['S. No.', 'Code', 'Exercise', 'Activity', 'Module › Topic', 'Dates', 'Questions', 'Total Marks', 'Submitted', 'Marked', 'Students', 'Avg %'],
      ...shown.map(({ x, j }, i) => {
        const t = tallyOf(j);
        return [i + 1, x.code, withSeq(x), x.activity, x.trail.join(' › '), datesOf(x), x.questions, x.total, t.submitted, t.marked, t.students, t.avg == null ? '' : Math.round(t.avg * 100)];
      }),
    ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label="Search" className="min-w-[200px] flex-[2_1_220px]">
            <SearchInput value={search} onChange={setSearch} label="Search exercises" placeholder="Exercise, code or topic" className="h-9 w-full" />
          </Labelled>
          <ClassFilters students={g.students} value={cls} onChange={setCls} />
          {phaseOptions.length > 1 && (
            <Labelled label="Activity" className="flex-[1_1_140px] sm:max-w-[200px]">
              <MultiSelect size="lg" label="Activity" allLabel="All activities" options={phaseOptions} value={phases} onChange={(v) => (setPhases(v), setPicked(picked.filter((id) => g.exercises.some((x) => x.id === id && inActivities(x, v)))))} />
            </Labelled>
          )}
          <Labelled label="Exercises" className="flex-[1_1_170px] sm:max-w-[260px]">
            <MultiSelect
              size="lg"
              label="Exercises"
              allLabel="All exercises"
              options={exerciseOptions}
              groups={phaseOptions.filter((p) => !phases.length || phases.includes(p.value)).map((p) => ({ key: p.value, label: p.label }))}
              value={picked}
              onChange={setPicked}
              searchable
              panelWidth={320}
            />
          </Labelled>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5">
          {applied && shown.length > 1 && <RowsSwitch grouped={byActivity} onChange={setByActivity} by="activity" />}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" icon="rotate" disabled={!touched} onClick={reset}>
            Reset
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" disabled={!shown.length} onClick={exportList}>
              Export CSV
            </Button>
          )}
          <PrintButton sheets={[['list', 'Exercise list']]} scope="the exercises" disabled={!shown.length} onPick={printList} glow={fresh} />
          <Button size="sm" variant="primary" icon="chart" onClick={generate}>
            Generate report
          </Button>
        </div>
      </div>

      {!applied ? (
        <ReportOutline />
      ) : (
        <div key={applied.at} className="animate-[rise_0.32s_cubic-bezier(0.2,0.7,0.2,1)] overflow-x-auto rounded-10 border border-card bg-white">
          <table className="w-full min-w-[1040px] border-collapse text-13">
            <thead>
              <tr className="border-b border-line bg-subtle">
                <th className={cx(TH, 'w-14 text-right')}>S. No.</th>
                <th className={TH}>Exercise</th>
                <th className={TH}>Activity</th>
                <th className={TH}>Module › Topic</th>
                <th className={cx(TH, 'text-right')}>Questions</th>
                <th className={cx(TH, 'text-right')}>Total Marks</th>
                <th className={cx(TH, 'text-right')}>Submitted</th>
                <th className={cx(TH, 'text-right')}>Marked</th>
                <th className={cx(TH, 'text-right')}>Avg %</th>
                <th className={cx(TH, 'w-[72px]')} aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {shown.map(({ x, j }, i) => {
                const t = tallyOf(j);
                const dates = datesOf(x);
                return (
                  <tr key={x.id} onClick={() => setExerciseId(x.id)} className={cx('cursor-pointer first:border-0 hover:bg-subtle', byActivity && i > 0 && actSpans[i]! > 0 ? 'border-t-2 border-line' : 'border-t border-line-soft')}>
                    <td className={cx(TD, 'num text-right text-12 text-ink-4')}>{i + 1}</td>
                    <td className={cx(TD, 'max-w-[300px]')}>
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate font-medium text-ink" title={x.title}>
                          {x.title}
                        </span>
                        <SeqName n={x.seq} className="text-12" />
                      </span>
                      <span className="num block truncate text-12 text-ink-3">{[x.code, dates].filter(Boolean).join(' · ')}</span>
                    </td>
                    {!byActivity ? (
                      <td className={TD}>
                        <ActivityTag x={x} />
                      </td>
                    ) : (
                      actSpans[i]! > 0 && (
                        <td rowSpan={actSpans[i]} onClick={(e) => e.stopPropagation()} className="cursor-default border-x border-line-soft bg-subtle px-3 py-2 text-center align-middle">
                          <ActivityTag x={x} />
                          <span className="num mt-1 block text-12 text-ink-3">{plural(actSpans[i]!, 'exercise')}</span>
                        </td>
                      )
                    )}
                    <td className={cx(TD, 'max-w-[220px]')}>
                      <span className="block truncate text-12 text-ink-2" title={x.trail.join(' › ')}>
                        {x.trail.join(' › ') || <span className="text-ink-4">—</span>}
                      </span>
                    </td>
                    <td className={cx(TD, 'num text-right text-ink-2')}>{x.questions || '—'}</td>
                    <td className={cx(TD, 'num text-right text-ink-2')}>{x.total}</td>
                    <td className={cx(TD, 'num whitespace-nowrap text-right text-ink-2')}>
                      {t.submitted} / {t.students}
                    </td>
                    <td className={cx(TD, 'num whitespace-nowrap text-right text-ink-2')}>
                      {t.marked} / {t.students}
                    </td>
                    <td className={cx(TD, 'num text-right font-medium text-ink')}>{pct(t.avg)}</td>
                    <td className={cx(TD, 'text-right')}>
                      <Button size="sm" icon="eye" onClick={(e) => (e.stopPropagation(), setExerciseId(x.id))} aria-label={`View ${x.title}`}>
                        View
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-12 text-ink-3">
                    No exercises match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {preview}
    </div>
  );
}

type College = { name?: string; initials?: string; brandColor?: string; code?: string; academicYear?: string } | null;

/** E2 — one exercise's students. */
function ExerciseStudents({ g, x, j, roster, classLine, college, onBack, onOpen, onPrint }: { g: GradesData; x: ExerciseRow; j: number; roster: StudentRow[]; classLine: string; college: College; onBack: () => void; onOpen: (studentId: string) => void; onPrint: (p: { spec: ReportSpec; data: ReportData }) => void }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [statuses, setStatuses] = useState<string[]>([]);
  const [grades, setGrades] = useState<string[]>([]);
  const [results, setResults] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Group by class: sorted by Branch · Batch · Section, each class written once, merged down its students.
  const [byClass, setByClass] = useState(false);
  const hide = x.hideNames;
  const nameOf = (s: StudentRow) => (hide ? `Student ${s.id.slice(-4).toUpperCase()}` : s.name);
  const cellOf = (s: StudentRow) => s.cells[j] ?? null;
  const hasPass = x.pass != null || !!x.partPass;
  // Grade only when the exercise's settings give it grade bands; otherwise there's no Grade column or filter.
  const hasGrades = x.bands.length > 0;
  const gradeOptions = hasGrades ? [...new Set(roster.map((s) => cellOf(s)?.band).filter((b): b is string => !!b))] : [];

  const q = search.trim().toLowerCase();
  const filtered = !!(q || statuses.length || grades.length || results.length);
  const classOf = (s: StudentRow) => [s.branch ?? '~', s.batch ?? '~', s.section ?? '~'].join('|');
  const grouped = byClass && !hide;
  const found = roster.filter((s) => {
    const c = cellOf(s);
    if (q && !`${nameOf(s)} ${hide ? '' : (s.number ?? '')}`.toLowerCase().includes(q)) return false;
    if (statuses.length && !statuses.includes(statusOf(c))) return false;
    if (grades.length && !grades.includes(c?.band ?? '')) return false;
    if (results.length && !results.includes(c?.passed == null ? '' : c.passed ? 'PASSED' : 'FAILED')) return false;
    return true;
  });
  const rows = grouped ? [...found].sort((a, b) => classOf(a).localeCompare(classOf(b))) : found;
  const classSpans = runs(rows.map(classOf), grouped);
  const clear = () => (setSearch(''), setStatuses([]), setGrades([]), setResults([]));
  const onScreen = rows.filter((s) => selected.has(s.id)).length;
  const chosen = onScreen ? rows.filter((s) => selected.has(s.id)) : rows;
  const tick = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };
  const tickAll = (on: boolean) => {
    const next = new Set(selected);
    rows.forEach((s) => (on ? next.add(s.id) : next.delete(s.id)));
    setSelected(next);
  };

  const cells = roster.map(cellOf);
  const marked = cells.filter((c): c is Cell => c?.score != null);
  const count = (st: Status) => cells.filter((c) => statusOf(c) === st).length;
  const avg = marked.length ? marked.reduce((n, c) => n + (c.pct ?? 0), 0) / marked.length : null;

  // ── Printing ──
  const who = (s: StudentRow, i: number) => ({ sno: i + 1, number: hide ? null : s.number, name: nameOf(s), branch: hide ? null : s.branch, section: hide ? null : s.section, batch: hide ? null : s.batch });
  const whoCols = [
    { key: 'sno', label: 'S. No.', num: true },
    { key: 'number', label: 'Roll No.' },
    { key: 'name', label: 'Name of the Student' },
    { key: 'branch', label: 'Department' },
    { key: 'section', label: 'Section' },
    { key: 'batch', label: 'Batch' },
  ];
  const head = {
    filters: [classLine, filtered ? [statuses.map((st) => STATUS_WORD[st as Status]).join(', '), grades.join(', '), results.map((r) => (r === 'PASSED' ? 'Passed' : 'Failed')).join(', '), q ? `“${search.trim()}”` : ''].filter(Boolean).join(' · ') : '', onScreen ? `${onScreen} selected` : ''].filter(Boolean).join(' · '),
    counts: plural(chosen.length, 'student'),
    summary: [
      ['Students', roster.length],
      ['Submitted', roster.length - count('NONE')],
      ['Marked', marked.length],
      ['Average', pct(avg)],
    ] as Array<[string, string | number]>,
    college,
    meta: `${g.course.code} · ${g.course.title}`,
    rowNoun: ['student', 'students'] as [string, string],
    empty: 'No students match.',
    nameKey: 'name',
    orientation: 'landscape' as const,
    ...(grouped ? { group: ['branch', 'section', 'batch'], groupNoun: ['class', 'classes'] as [string, string] } : {}),
  };
  const printSummary = () =>
    onPrint(
      printable({
        ...head,
        id: 'lms-report-exercise-summary',
        fieldsVersion: 1,
        title: `${x.code ? `${x.code} — ` : ''}${withSeq(x)}`,
        columns: [...whoCols, { key: 'status', label: 'Status' }, { key: 'attempted', label: 'Attempted', num: true }, { key: 'marks', label: 'Marks', num: true }, { key: 'pct', label: 'Marks (100)', num: true }, ...(hasGrades ? [{ key: 'band', label: 'Grade' }] : []), { key: 'result', label: 'Result' }],
        rows: chosen.map((s, i) => {
          const c = cellOf(s);
          return { ...who(s, i), status: STATUS_WORD[statusOf(c)], attempted: attemptedOf(c, x), marks: marksOf(c, x.total), pct: c?.pct == null ? null : pct(c.pct), band: c?.band ?? null, result: c?.passed == null ? null : c.passed ? 'Passed' : 'Failed' };
        }),
        filename: `${g.course.code}-${x.code ?? 'exercise'}-summary`,
      }),
    );
  // With question details: a column per question, each student's marks in it (the questions come from the server).
  const printQuestions = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ rows: Array<{ exerciseId: string; userId: string; questions: Question[] }> }>(`/lms/courses/${g.course.id}/grades/questions`, { users: chosen.map((s) => s.id), exercises: [x.id] });
      const of = new Map(res.rows.map((r) => [r.userId, r.questions]));
      const qs = new Map<string, Question>();
      res.rows.forEach((r) => r.questions.forEach((qn) => qs.has(qn.id) || qs.set(qn.id, qn)));
      const order = [...qs.values()].sort((a, b) => a.n - b.n);
      onPrint(
        printable({
          ...head,
          id: 'lms-report-exercise-questions',
          fieldsVersion: 1,
          title: `${x.code ? `${x.code} — ` : ''}${withSeq(x)} · questions`,
          columns: [...whoCols, { key: 'status', label: 'Status' }, { key: 'marks', label: 'Marks', num: true }, { key: 'pct', label: 'Marks (100)', num: true }, ...order.map((qn) => ({ key: `q:${qn.id}`, label: `Q${qn.n} (${num(qn.marks)})`, num: true }))],
          rows: chosen.map((s, i) => {
            const c = cellOf(s);
            const mine = new Map((of.get(s.id) ?? []).map((qn) => [qn.id, qn]));
            return {
              ...who(s, i),
              status: STATUS_WORD[statusOf(c)],
              marks: marksOf(c, x.total),
              pct: c?.pct == null ? null : pct(c.pct),
              ...Object.fromEntries(order.map((qn) => {
                const m = mine.get(qn.id);
                return [`q:${qn.id}`, m?.got != null ? num(m.got) : m && m.result === 'TO_MARK' ? 'To mark' : '—'];
              })),
            };
          }),
          filename: `${g.course.code}-${x.code ?? 'exercise'}-questions`,
        }),
      );
    } catch (e) {
      toast({ message: `Couldn’t load the questions — ${(e as Error).message}`, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = () =>
    download(`${g.course.code}-${x.code ?? 'exercise'}-students.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', 'Status', 'Attempted', 'Marks', 'Marks (100)', ...(hasGrades ? ['Grade'] : []), 'Result'],
      ...chosen.map((s, i) => {
        const c = cellOf(s);
        const w = who(s, i);
        return [w.sno, w.number, w.name, w.branch, w.section, w.batch, STATUS_WORD[statusOf(c)], attemptedOf(c, x), marksOf(c, x.total), c?.pct == null ? '' : Math.round(c.pct * 100), ...(hasGrades ? [c?.band ?? ''] : []), c?.passed == null ? '' : c.passed ? 'Passed' : 'Failed'];
      }),
    ]);

  return (
    <div className="flex flex-col gap-3">
      <ReportHead
        back="Back to exercises"
        onBack={onBack}
        title={
          <>
            <span className="truncate">{x.title}</span>
            <SeqName n={x.seq} className="text-13" />
          </>
        }
        aside={<ActivityTag x={x} />}
        sub={[x.code, x.trail.join(' › ')].filter(Boolean).join(' · ') || null}
        figures={[
          { label: 'Dates', value: dateSpan(x.opensAt, x.dueAt), wide: true },
          { label: 'Total marks', value: x.total },
          { label: 'Questions', value: x.questions },
          { label: 'Students', value: roster.length },
          { label: 'Submitted', value: roster.length - count('NONE') },
          { label: 'Marked', value: count('MARKED') },
          { label: 'Waiting', value: count('WAITING'), tone: count('WAITING') ? 'text-warn-text' : undefined },
          { label: 'Not submitted', value: count('NONE') },
          { label: 'Average', value: pct(avg), tone: 'text-accent-ink' },
        ]}
      />

      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label="Search" className="min-w-[200px] flex-[2_1_220px]">
            <SearchInput value={search} onChange={setSearch} label="Search students" placeholder="Name or roll no." className="h-9 w-full" />
          </Labelled>
          <Labelled label="Status" className="flex-[1_1_150px] sm:max-w-[210px]">
            <MultiSelect size="lg" label="Status" allLabel="All statuses" options={(Object.keys(STATUS_WORD) as Status[]).map((st) => ({ value: st, label: STATUS_WORD[st] }))} value={statuses} onChange={setStatuses} />
          </Labelled>
          {gradeOptions.length > 0 && (
            <Labelled label="Grade" className="flex-[1_1_130px] sm:max-w-[180px]">
              <MultiSelect size="lg" label="Grade" allLabel="All grades" options={gradeOptions.map((b) => ({ value: b, label: b }))} value={grades} onChange={setGrades} />
            </Labelled>
          )}
          {hasPass && (
            <Labelled label="Result" className="flex-[1_1_130px] sm:max-w-[180px]">
              <MultiSelect size="lg" label="Result" allLabel="All results" options={[{ value: 'PASSED', label: 'Passed' }, { value: 'FAILED', label: 'Failed' }]} value={results} onChange={setResults} />
            </Labelled>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5">
          {!hide && rows.length > 1 && <RowsSwitch grouped={byClass} onChange={setByClass} by="class" />}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" icon="rotate" disabled={!filtered} onClick={clear}>
            Clear
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" disabled={!rows.length} onClick={exportCsv}>
              Export CSV
            </Button>
          )}
          <PrintButton
            sheets={[
              ['summary', 'Summary'],
              ['questions', 'With question details'],
            ]}
            scope={onScreen ? `${onScreen} selected` : `all ${rows.length}`}
            disabled={!rows.length}
            busy={busy}
            onPick={(k) => (k === 'summary' ? printSummary() : void printQuestions())}
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[1180px] border-collapse text-13">
          <thead>
            <tr className="border-b border-line bg-subtle">
              <th className={cx(TH, 'w-10')}>
                <Checkbox checked={!!rows.length && onScreen === rows.length} indeterminate={onScreen > 0 && onScreen < rows.length} onChange={tickAll} label="Select all students" disabled={!rows.length} />
              </th>
              <th className={cx(TH, 'w-14 text-right')}>S. No.</th>
              <th className={TH}>Roll No.</th>
              <th className={TH}>Name of the Student</th>
              <th className={TH}>Department</th>
              <th className={TH}>Section</th>
              <th className={TH}>Batch</th>
              <th className={TH}>Status</th>
              <th className={cx(TH, 'text-right')}>Attempted</th>
              <th className={cx(TH, 'text-right')}>Marks</th>
              <th className={cx(TH, 'text-right')}>Marks (100)</th>
              {hasGrades && <th className={TH}>Grade</th>}
              <th className={TH}>Result</th>
              <th className={cx(TH, 'w-[72px]')} aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => {
              const c = cellOf(s);
              const on = selected.has(s.id);
              const st = statusOf(c);
              return (
                <tr key={s.id} onClick={() => onOpen(s.id)} className={cx('cursor-pointer first:border-0 hover:bg-subtle', grouped && i > 0 && classSpans[i]! > 0 ? 'border-t-2 border-line' : 'border-t border-line-soft', on && 'bg-accent-wash')}>
                  <td className={TD} onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={on} onChange={(v) => tick(s.id, v)} label={`Select ${nameOf(s)}`} />
                  </td>
                  <td className={cx(TD, 'num text-right text-12 text-ink-4')}>{i + 1}</td>
                  <td className={cx(TD, 'num whitespace-nowrap text-ink-2')}>{(hide ? null : s.number) ?? <span className="text-ink-4">—</span>}</td>
                  <td className={cx(TD, 'max-w-[240px]')}>
                    <span className="block truncate font-medium text-ink">{nameOf(s)}</span>
                  </td>
                  {!grouped ? (
                    <>
                      <td className={cx(TD, 'whitespace-nowrap text-ink-2')}>{(hide ? null : s.branch) ?? <span className="text-ink-4">—</span>}</td>
                      <td className={cx(TD, 'whitespace-nowrap text-ink-2')}>{(hide ? null : s.section) ?? <span className="text-ink-4">—</span>}</td>
                      <td className={cx(TD, 'whitespace-nowrap text-ink-2')}>{(hide ? null : s.batch) ?? <span className="text-ink-4">—</span>}</td>
                    </>
                  ) : (
                    classSpans[i]! > 0 &&
                    (['branch', 'section', 'batch'] as const).map((k, n) => (
                      <td key={k} rowSpan={classSpans[i]} onClick={(e) => e.stopPropagation()} className={cx('cursor-default border-r border-line-soft bg-subtle px-3 py-2 text-center align-middle', n === 0 && 'border-l')}>
                        <span className="block whitespace-nowrap text-13 font-medium text-ink">{s[k] ?? <span className="font-normal text-ink-4">—</span>}</span>
                        {n === 1 && <span className="num block text-12 text-ink-3">{plural(classSpans[i]!, 'student')}</span>}
                      </td>
                    ))
                  )}
                  <td className={TD}>
                    <Pill tone={STATE[st].tone}>{STATUS_WORD[st]}</Pill>
                  </td>
                  <td className={cx(TD, 'num whitespace-nowrap text-right text-ink-2')}>{attemptedOf(c, x)}</td>
                  <td className={cx(TD, 'num whitespace-nowrap text-right font-medium', c?.score != null ? 'text-ink' : 'text-ink-4')}>{marksOf(c, x.total)}</td>
                  <td className={cx(TD, 'num text-right text-ink-2')}>{c?.pct != null ? pct(c.pct) : '—'}</td>
                  {hasGrades && <td className={cx(TD, 'text-ink-2')}>{c?.band ?? <span className="text-ink-4">—</span>}</td>}
                  <td className={TD}>
                    <Outcome passed={c?.passed} />
                  </td>
                  <td className={cx(TD, 'text-right')}>
                    <Button size="sm" icon="eye" onClick={(e) => (e.stopPropagation(), onOpen(s.id))} aria-label={`View ${nameOf(s)}`}>
                      View
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={hasGrades ? 14 : 13} className="px-3 py-8 text-center text-12 text-ink-3">
                  {filtered ? 'No students match these filters.' : 'No students.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** E3 — one student's questions in one exercise: a page, with its own search and filters. */
function StudentQuestions({ g, x, j, s, college, onBack, onPrint }: { g: GradesData; x: ExerciseRow; j: number; s: StudentRow; college: College; onBack: () => void; onPrint: (p: { spec: ReportSpec; data: ReportData }) => void }) {
  const query = useQuery({
    queryKey: ['lms', 'grades', g.course.id, 'work', x.id, s.id, 'best'],
    queryFn: () => api.get<{ questions: Question[] }>(`/lms/courses/${g.course.id}/grades/${x.id}/students/${s.id}`),
  });
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [levels, setLevels] = useState<string[]>([]);
  const hide = x.hideNames;
  const name = hide ? `Student ${s.id.slice(-4).toUpperCase()}` : s.name;
  const c = s.cells[j] ?? null;
  const st = statusOf(c);
  const all = query.data?.questions ?? [];
  const q = search.trim().toLowerCase();
  const filtered = !!(q || results.length || types.length || levels.length);
  const rows = all.filter((qn) => (!q || plainText(qn.prompt).toLowerCase().includes(q)) && (!results.length || results.includes(qn.result)) && (!types.length || types.includes(qn.type)) && (!levels.length || levels.includes(qn.difficulty ?? '')));
  const clear = () => (setSearch(''), setResults([]), setTypes([]), setLevels([]));
  const resultOptions = (Object.keys(RESULT) as Array<Question['result']>).filter((r) => all.some((qn) => qn.result === r)).map((r) => ({ value: r, label: RESULT[r].label }));
  const typeOptions = [...new Set(all.map((qn) => qn.type))].map((t) => ({ value: t, label: QTYPE_SHORT[t] ?? t }));
  const levelOptions = [...new Set(all.map((qn) => qn.difficulty).filter((d): d is string => !!d))].map((d) => ({ value: d, label: difficultyWord(d)! }));

  const printQuestions = () =>
    onPrint(
      printable({
        id: 'lms-report-student-questions',
        fieldsVersion: 1,
        title: `${x.code ? `${x.code} — ` : ''}${withSeq(x)} · ${name}`,
        columns: [
          { key: 'n', label: 'Q. No.', num: true },
          { key: 'question', label: 'Question' },
          { key: 'type', label: 'Type' },
          { key: 'difficulty', label: 'Difficulty' },
          { key: 'max', label: 'Max', num: true },
          { key: 'got', label: 'Scored', num: true },
          { key: 'result', label: 'Result' },
        ],
        rows: rows.map((qn) => ({ n: qn.n, question: plainText(qn.prompt).slice(0, 200), type: QTYPE_SHORT[qn.type] ?? qn.type, difficulty: difficultyWord(qn.difficulty), max: num(qn.marks), got: qn.got != null ? num(qn.got) : '—', result: RESULT[qn.result].label })),
        filters: [hide ? null : [s.number, s.branch, s.section ? `Section ${s.section}` : null, s.batch].filter(Boolean).join(' · '), filtered ? [results.map((r) => RESULT[r as Question['result']].label).join(', '), types.map((t) => QTYPE_SHORT[t as QuestionType] ?? t).join(', '), levels.map((d) => difficultyWord(d)).join(', '), q ? `“${search.trim()}”` : ''].filter(Boolean).join(' · ') : null].filter(Boolean).join(' · '),
        counts: plural(rows.length, 'question'),
        summary: [
          ['Status', STATUS_WORD[st]],
          ['Attempted', attemptedOf(c, x)],
          ['Marks', marksOf(c, x.total)],
          ['Marks (100)', c?.pct != null ? pct(c.pct) : '—'],
        ],
        filename: `${g.course.code}-${x.code ?? 'exercise'}-${hide ? 'student' : (s.number ?? 'student')}`,
        rowNoun: ['question', 'questions'],
        empty: 'No questions match.',
        college,
        meta: `${g.course.code} · ${g.course.title}`,
      }),
    );

  return (
    <div className="flex flex-col gap-3">
      <ReportHead
        back="Back to students"
        onBack={onBack}
        title={<span className="truncate">{name}</span>}
        aside={
          <>
            <ActivityTag x={x} />
            <span className="truncate text-12 text-ink-3" title={withSeq(x)}>
              {withSeq(x)}
            </span>
          </>
        }
        sub={hide ? null : [s.number, s.branch, s.section ? `Section ${s.section}` : null, s.batch].filter(Boolean).join(' · ')}
        figures={[
          { label: 'Status', value: <Pill tone={STATE[st].tone}>{STATUS_WORD[st]}</Pill> },
          { label: 'Attempted', value: attemptedOf(c, x) },
          { label: 'Marks', value: marksOf(c, x.total) },
          { label: 'Marks (100)', value: c?.pct != null ? pct(c.pct) : '—', tone: 'text-accent-ink' },
          ...(c?.band ? [{ label: 'Grade', value: c.band }] : []),
          ...(c?.passed != null ? [{ label: 'Result', value: <Outcome passed={c.passed} /> }] : []),
        ]}
      />

      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label="Search" className="min-w-[200px] flex-[2_1_240px]">
            <SearchInput value={search} onChange={setSearch} label="Search questions" placeholder="Question" className="h-9 w-full" />
          </Labelled>
          <Labelled label="Result" className="flex-[1_1_140px] sm:max-w-[200px]">
            <MultiSelect size="lg" label="Result" allLabel="All results" options={resultOptions} value={results} onChange={setResults} />
          </Labelled>
          <Labelled label="Type" className="flex-[1_1_140px] sm:max-w-[200px]">
            <MultiSelect size="lg" label="Type" allLabel="All types" options={typeOptions} value={types} onChange={setTypes} />
          </Labelled>
          <Labelled label="Difficulty" className="flex-[1_1_130px] sm:max-w-[180px]">
            <MultiSelect size="lg" label="Difficulty" allLabel="All levels" options={levelOptions} value={levels} onChange={setLevels} />
          </Labelled>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5">
          <span className="flex-1" />
          <Button size="sm" variant="ghost" icon="rotate" disabled={!filtered} onClick={clear}>
            Clear
          </Button>
          <PrintButton sheets={[['questions', 'Questions']]} scope={name} disabled={!rows.length} onPick={printQuestions} />
        </div>
      </div>

      <div className="overflow-x-auto rounded-10 border border-card bg-white">
        {query.isError ? (
          <p className="px-3 py-6 text-center text-12 text-danger">{(query.error as Error).message}</p>
        ) : !query.data ? (
          <div className="p-3">
            <SkeletonLines rows={5} />
          </div>
        ) : (
          <table className="w-full min-w-[860px] border-collapse text-13">
            <thead>
              <tr className="border-b border-line bg-subtle">
                <th className={cx(TH, 'w-16 text-right')}>Q. No.</th>
                <th className={TH}>Question</th>
                <th className={TH}>Type</th>
                <th className={TH}>Difficulty</th>
                <th className={cx(TH, 'text-right')}>Max</th>
                <th className={cx(TH, 'text-right')}>Scored</th>
                <th className={TH}>Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((qn) => (
                <tr key={qn.id} className="border-t border-line-soft first:border-0">
                  <td className={cx(TD, 'num text-right text-12 text-ink-4')}>{qn.n}</td>
                  <td className={cx(TD, 'max-w-[460px]')}>
                    <span className="line-clamp-2 text-ink" title={plainText(qn.prompt)}>
                      {plainText(qn.prompt)}
                    </span>
                  </td>
                  <td className={cx(TD, 'whitespace-nowrap text-ink-2')}>{QTYPE_SHORT[qn.type] ?? qn.type}</td>
                  <td className={cx(TD, 'text-ink-2')}>{difficultyWord(qn.difficulty) ?? <span className="text-ink-4">—</span>}</td>
                  <td className={cx(TD, 'num text-right text-ink-2')}>{num(qn.marks)}</td>
                  <td className={cx(TD, 'num text-right font-semibold text-ink')}>{qn.got != null ? num(qn.got) : <span className="font-normal text-ink-4">—</span>}</td>
                  <td className={cx(TD, 'whitespace-nowrap font-medium', RESULT[qn.result].tone)}>{RESULT[qn.result].label}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-12 text-ink-3">
                    {all.length ? 'No questions match these filters.' : 'No questions — marked as a whole.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** How many rows each run of equal keys covers, on its first row (0 on the rest) — all 1 when not grouping. */
function runs(keys: string[], on: boolean) {
  return keys.map((k, i) => {
    if (!on) return 1;
    if (i > 0 && keys[i - 1] === k) return 0;
    let j = i;
    while (j < keys.length && keys[j] === k) j++;
    return j - i;
  });
}

