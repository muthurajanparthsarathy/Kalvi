'use client';

/**
 * Reports → By student: LMS 10-5-2026's Course Report "By Student", in Kalvi's look.
 *  - S1, the list: a filter card (Search · Degree · Branch · Section · Batch · Activity · Exercises, then Reset · Export · Preview & print · Generate report) over
 *    every student with totals across the picked exercises; a section is written once, merged down its students.
 *    Tick students to print only them.
 *  - S2, one student: their figures, then every picked exercise — open one for its questions.
 * Preview & print asks which sheet, as LMS does: Totals only (a row per student), Exercise-wise (each student's
 * exercises) or With question details (every question of every exercise). All three open in the college's own print
 * preview (components/reports), where columns, layout and branding are picked.
 */
import { useQuery } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import { Button, Checkbox, Menu, MenuItem, MenuLabel, MultiSelect, SearchInput, SkeletonLines, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { seqName, ENROL_STATUS, QTYPE, withSeq } from '@/lib/lms';
import { plainText } from '@/lib/richText';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { FieldDef, ReportData, ReportGroup, ReportSpec } from '@/components/reports/model';
import { SeqName, useWords } from './Bits';
import { classTouched, ClassFilters, classWords, inClass, NO_CLASS, type ClassPicks } from './ClassFilters';
import { ReportHead, RowsSwitch } from './ReportHead';
import { ActivityTag, attemptedOf, download, num, Outcome, pct, Pill, QuestionTable, STATE, type ExerciseRow, type GradesData, type Question, type StudentRow } from './Grades';

type Layout = 'totals' | 'exercises' | 'questions';
const LAYOUT: Record<Layout, string> = { totals: 'Totals only', exercises: 'Exercise-wise', questions: 'With question details' };

/**
 * The Activity filter's own option beside the course's tabs: every assessment in the course, whichever tab holds it
 * (an exercise's kind, not its tab). Its key can't clash with a tab's name.
 */
export const ASSESSMENTS = '\u0000assessments';
/** What the Assessment option is called — "All assessments" when a tab is already named Assessment. */
export const assessmentsLabel = (tabs: string[]) => (tabs.some((t) => /^assessments?$/i.test(t.trim())) ? 'All assessments' : 'Assessment');
/** Whether an exercise is in the picked activities (none picked: all). */
export const inActivities = (x: { activity: string; kind: string }, picked: string[]) => !picked.length || picked.includes(x.activity) || (picked.includes(ASSESSMENTS) && x.kind === 'ASSESSMENT');

/** A student's figures over the picked exercises. */
/** `lastAt`: when they last submitted one of these exercises (LMS's word, Submitted). */
type Totals = { score: number; outOf: number; overall: number | null; passed: number; failed: number; lastAt: string | null };
function totalsOf(g: GradesData, s: StudentRow, idx: number[]): Totals {
  const t: Totals = { score: 0, outOf: 0, overall: null, passed: 0, failed: 0, lastAt: null };
  for (const j of idx) {
    const x = g.exercises[j]!;
    const c = s.cells[j];
    if (c?.score != null) {
      t.score += c.score;
      t.outOf += x.total;
    }
    if (c?.passed === true) t.passed++;
    if (c?.passed === false) t.failed++;
    if (c && (!t.lastAt || c.at > t.lastAt)) t.lastAt = c.at;
  }
  t.overall = t.outOf ? t.score / t.outOf : null;
  return t;
}
/** An exercise as a column head: its number in the course — "Assessment 2", "Practice 3" — else its code or name. */
const colName = (x: ExerciseRow) => seqName(x) ?? x.code ?? x.title;
/** A student's marks in one exercise — got / out of, "7 / 10" (the column head is the exercise alone), or what stands in for them. */
const cellMarks = (x: ExerciseRow, c: StudentRow['cells'][number]) => (c?.score != null ? `${num(c.score)} / ${x.total}` : c ? (c.state === 'RETURNED' ? 'Sent back' : '-') : '—');
/** Students of one class: the same branch, batch and section (two branches can each have a Section A). */
const classKey = (s: StudentRow) => `${s.branch ?? ''}|${s.batch ?? ''}|${s.section ?? ''}`;
/** A mark in the CSV as on screen — "2 / 4", or what stands in for it (empty when not handed in). */
const csvMark = (x: ExerciseRow, c: StudentRow['cells'][number]) => (c ? cellMarks(x, c) : '');
const marks = (t: Totals) => (t.outOf ? `${num(t.score)} / ${t.outOf}` : '—');
const resultWord = (passed: boolean | null | undefined) => (passed == null ? null : passed ? 'Passed' : 'Failed');
const QRESULT: Record<Question['result'], string> = { RIGHT: 'Right', PARTLY: 'Partly', WRONG: 'Wrong', UNANSWERED: 'Not answered', TO_MARK: 'To mark', ANSWERED: 'Answered' };

const TH = 'whitespace-nowrap px-3 py-2 text-left text-12 font-medium text-ink-3';
const TD = 'px-3 py-2 align-middle';

/** A filter field with its name on its top border — one row of fields, no label line over each. */
export function Labelled({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx('relative', className)}>
      {children}
      <span className="pointer-events-none absolute -top-[7px] left-2 z-[1] bg-white px-1 text-11 leading-[14px] text-ink-3">{label}</span>
    </div>
  );
}

/** Preview & print: with one sheet it opens straight away, with several it asks which. */
function PrintMenu({ layouts, scope, disabled, busy, onPick }: { layouts: Layout[]; scope: string; disabled?: boolean; busy?: boolean; onPick: (l: Layout) => void }) {
  if (layouts.length === 1)
    return (
      <Button size="sm" icon="file" disabled={disabled} loading={busy} onClick={() => onPick(layouts[0]!)}>
        Preview &amp; print
      </Button>
    );
  return (
    <Menu
      align="right"
      trigger={({ toggle }) => (
        <Button size="sm" icon="file" iconRight="chevDown" disabled={disabled} loading={busy} onClick={toggle}>
          Preview &amp; print
        </Button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>Print {scope}</MenuLabel>
          {layouts.map((l) => (
            <MenuItem key={l} onClick={() => (close(), onPick(l))}>
              {LAYOUT[l]}
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}

export function StudentReport({ g, onWork }: { g: GradesData; onWork: (exerciseId: string, userId: string) => void }) {
  const w = useWords();
  const me = useMe();
  const toast = useToast();
  const [search, setSearch] = useState('');
  // Degree · Branch · Section · Batch (ClassFilters).
  const [cls, setCls] = useState<ClassPicks>(NO_CLASS);
  const [phases, setPhases] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  const [busy, setBusy] = useState(false);
  // Group by class: off, every row shows its own Branch · Section · Batch; on, sorted by class and each class written
  // once, merged down its students — on screen and in Preview & print. Offered once a list is generated.
  const [grouped, setGrouped] = useState(false);
  // As LMS 10-5-2026's Course Report: the filters are a draft — nothing is listed until Generate report applies them.
  // Search then works on the list generated. Preview & print glows (next-step) until it's opened or a filter
  // changes; each filter change makes a new array, so comparing them says whether the list is still what's picked.
  const [applied, setApplied] = useState<{ cls: ClassPicks; phases: string[]; picked: string[]; at: number } | null>(null);
  const [seen, setSeen] = useState(false);
  const fresh = !!applied && !seen && applied.cls === cls && applied.phases === phases && applied.picked === picked;
  const generate = () => (setApplied({ cls, phases, picked, at: Date.now() }), setSeen(false), setSelected(new Set()));
  const ap = applied ?? { cls: NO_CLASS, phases: [] as string[], picked: [] as string[] };

  // More than one class (branch · batch · section) among them: sorted and merged by class.
  const bySection = new Set(g.students.map(classKey)).size > 1;
  // Activities are the course's own tabs (Practice, Practical, Test your skill …), as the grades list them.
  // …and Assessment: every assessment in the course, whichever tab it's under.
  const hasAssessments = g.exercises.some((x) => x.kind === 'ASSESSMENT');
  const actLabel = (a: string) => (a === ASSESSMENTS ? assessmentsLabel(g.activities) : a);
  const phaseOptions = [...g.activities, ...(hasAssessments ? [ASSESSMENTS] : [])].map((a) => ({ value: a, label: actLabel(a) }));
  // In the Exercises list, under its tab — or under Assessment when only that option takes it in.
  const groupOf = (x: ExerciseRow) => (!phases.length || phases.includes(x.activity) ? x.activity : ASSESSMENTS);
  const exerciseOptions = g.exercises.filter((x) => inActivities(x, phases)).map((x) => ({ value: x.id, label: [x.code, withSeq(x)].filter(Boolean).join(' · '), group: groupOf(x) }));
  // The picked exercises, as indexes into each student's cells.
  const idx = g.exercises.map((x, j) => (inActivities(x, ap.phases) && (!ap.picked.length || ap.picked.includes(x.id)) ? j : -1)).filter((j) => j >= 0);
  // A column per exercise — Practice 1, Practice 2, Assessment 1 … — for the activities or exercises picked (none by
  // default); no "done / set" column per tab.
  const cols = ap.picked.length || ap.phases.length ? idx.map((j) => ({ j, x: g.exercises[j]! })) : [];

  const t = search.trim().toLowerCase();
  const rows = (applied ? g.students : [])
    .filter((s) => inClass(s, ap.cls) && (!t || `${s.name} ${s.number ?? ''}`.toLowerCase().includes(t)))
    .map((s) => ({ s, t: totalsOf(g, s, idx) }))
    // By class (branch · batch · section) when there's more than one, each class by roll no. (as the server lists them).
    .sort((a, b) => (grouped && bySection ? (a.s.branch ?? '~').localeCompare(b.s.branch ?? '~') || (a.s.batch ?? '~').localeCompare(b.s.batch ?? '~') || (a.s.section ?? '~').localeCompare(b.s.section ?? '~') : 0));
  // The same section on consecutive rows is written once, merged down over them.
  const spans = rows.map((r, i) => {
    if (!grouped) return 1;
    if (i > 0 && classKey(rows[i - 1]!.s) === classKey(r.s)) return 0;
    let j = i;
    while (j < rows.length && classKey(rows[j]!.s) === classKey(r.s)) j++;
    return j - i;
  });
  const onScreen = rows.filter((r) => selected.has(r.s.id)).length;
  const chosen = onScreen ? rows.filter((r) => selected.has(r.s.id)) : rows;
  const touched = !!(applied || search || classTouched(cls) || phases.length || picked.length || selected.size);
  const reset = () => (setSearch(''), setCls(NO_CLASS), setPhases([]), setPicked([]), setSelected(new Set()), setApplied(null));
  const tick = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };
  const tickAll = (on: boolean) => {
    const next = new Set(selected);
    rows.forEach((r) => (on ? next.add(r.s.id) : next.delete(r.s.id)));
    setSelected(next);
  };

  // ── Printing ──
  const college = {
    name: me.data?.college?.name ?? 'Kalvi',
    initials: me.data?.college?.initials ?? 'K',
    brandColor: me.data?.college?.brandColor ?? '#17181b',
    code: me.data?.college?.code ?? '',
    meta: [g.course.title, me.data?.college?.academicYear && `AY ${me.data.college.academicYear}`].filter(Boolean).join(' · '),
  };
  const filters = [...classWords(ap.cls), ap.phases.length ? ap.phases.map(actLabel).join(', ') : null, ap.picked.length ? cols.map((c) => colName(c.x)).join(', ') : null, t ? `“${search.trim()}”` : null].filter(Boolean).join(' · ');
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const f = (key: string, label: string, section: string, level: 'group' | 'line', on = true, isNum = false): FieldDef => ({ key, label, section, level, on, num: isNum });
  const base = (layout: Layout, list: Array<{ s: StudentRow; t: Totals }>, who: string) => ({
    title: `${g.course.code} — ${layout === 'totals' ? 'student report' : `student report · ${LAYOUT[layout].toLowerCase()}`}`,
    filters,
    counts: `${plural(list.length, 'student')} · ${plural(idx.length, 'exercise')}`,
    generated: fmt.dayTime(new Date()),
    college,
    summary: [
      ['Students', list.length],
      ['Exercises', idx.length],
      ['Overall', pct(list.reduce((n, r) => n + r.t.score, 0) / Math.max(1, list.reduce((n, r) => n + r.t.outOf, 0)) || null)],
    ] as ReportData['summary'],
    file: `${g.course.code}-${who}-${layout}`.replace(/[^\w.-]+/g, '-'),
  });
  const specOf = (layout: Layout, fields: FieldDef[], file: string, group: [string, string], line: [string, string], nameKey?: string): ReportSpec => ({
    id: `lms-report-${layout}`,
    // 2: the student before their class (S. No. · Roll No. · Name of the Student · Branch · Section · Batch).
    fieldsVersion: 2,
    fields,
    layout: { title: `${g.course.code} — student report`, signatory: 'Head of the department', orientation: 'landscape' },
    filename: file,
    groupNoun: group,
    lineNoun: line,
    empty: 'No students match.',
    nameKey,
  });
  const exerciseLine = (x: ExerciseRow, s: StudentRow, n: number) => {
    const c = s.cells[g.exercises.indexOf(x)] ?? null;
    return {
      sno: n,
      code: x.code,
      exercise: withSeq(x),
      activity: x.activity,
      status: STATE[c?.state ?? 'NONE'].label,
      attempted: attemptedOf(c, x),
      marks: c?.score != null ? `${num(c.score)} / ${x.total}` : '—',
      percent: c?.pct != null ? pct(c.pct) : '—',
      band: c?.band ?? null,
      result: resultWord(c?.passed),
      at: c ? fmt.date(c.at) : null,
    };
  };

  const startPrint = async (layout: Layout, list: Array<{ s: StudentRow; t: Totals }>, who: string) => {
    const b = base(layout, list, who);
    const head = { title: b.title, filters: b.filters, counts: b.counts, generated: b.generated, college: b.college, summary: b.summary };
    if (layout === 'totals') {
      const S = 'Student';
      // The columns come on, but for Passed, Failed and Last submitted, which wait in the preview's Fields panel. The
      // student first — S. No., Roll No., Name of the Student — then their class, Branch · Section · Batch (merged down
      // its students); then progress, each picked exercise, marks.
      const C = 'Class';
      const fields = [
        f('sno', 'S. No.', S, 'line', true, true),
        f('number', 'Roll No.', S, 'line'),
        f('name', 'Name of the Student', S, 'line'),
        // Merged down each class when grouped; otherwise every student's own, on their line.
        f('branch', 'Department', C, grouped ? 'group' : 'line'),
        f('section', 'Section', C, grouped ? 'group' : 'line'),
        f('batch', 'Batch', C, grouped ? 'group' : 'line'),
        f('status', 'Standing', S, 'line'),
        ...cols.map(({ x }) => f(`ex:${x.id}`, colName(x), 'Exercises', 'line', true, true)),
        f('marks', 'Marks', 'Marks', 'line', true, true),
        f('overall', 'Overall %', 'Marks', 'line', true, true),
        // Off until ticked in the preview's Fields panel.
        f('passed', 'Passed', 'Marks', 'line', false, true),
        f('failed', 'Failed', 'Marks', 'line', false, true),
        f('lastAt', 'Last submitted', 'Marks', 'line', false),
      ];
      const groups: ReportGroup[] = [];
      list.forEach((r, i) => {
        const key = grouped ? classKey(r.s) : 'all';
        let grp = groups[groups.length - 1];
        if (!grp || grp.key !== key) groups.push((grp = { key, head: { branch: r.s.branch ?? '—', batch: r.s.batch ?? '—', section: r.s.section ?? '—' }, lines: [] }));
        grp.lines.push({
          sno: i + 1,
          number: r.s.number,
          name: r.s.name,
          ...(grouped ? {} : { branch: r.s.branch ?? '—', section: r.s.section ?? '—', batch: r.s.batch ?? '—' }),
          status: ENROL_STATUS[r.s.status].label,
          ...Object.fromEntries(cols.map(({ j, x }) => [`ex:${x.id}`, cellMarks(x, r.s.cells[j] ?? null)])),
          marks: marks(r.t),
          overall: pct(r.t.overall),
          passed: r.t.passed,
          failed: r.t.failed,
          lastAt: r.t.lastAt ? fmt.date(r.t.lastAt) : null,
        });
      });
      const spec = specOf(layout, fields, b.file, ['class', 'classes'], ['student', 'students']);
      setPrint({ spec: grouped ? spec : { ...spec, layout: { ...spec.layout, flat: true } }, data: { ...head, groups } });
      return;
    }
    const studentFields = [f('number', 'Roll No.', 'Student', 'group'), f('name', 'Name of the Student', 'Student', 'group'), f('branch', 'Department', 'Student', 'group'), f('section', 'Section', 'Student', 'group'), f('batch', 'Batch', 'Student', 'group')];
    const studentHead = (s: StudentRow) => ({ number: s.number, name: s.name, branch: s.branch, batch: s.batch, section: s.section });
    if (layout === 'exercises') {
      const E = 'Exercise';
      const fields = [
        ...studentFields,
        f('overallMarks', 'Overall marks', 'Student', 'group', false),
        f('overall', 'Overall %', 'Student', 'group'),
        f('sno', 'S. No.', E, 'line', true, true),
        f('code', 'Code', E, 'line', false),
        f('exercise', 'Exercise', E, 'line'),
        f('activity', 'Activity', E, 'line'),
        f('status', 'Status', E, 'line'),
        f('attempted', 'Attempted', E, 'line', true, true),
        f('marks', 'Marks', E, 'line', true, true),
        f('percent', 'Marks (100)', E, 'line', true, true),
        // Grade only when one of the exercises has grade bands in its settings.
        ...(idx.some((j) => g.exercises[j]!.bands.length) ? [f('band', 'Grade', E, 'line')] : []),
        f('result', 'Result', E, 'line'),
        f('at', 'Submitted on', E, 'line', false),
      ];
      const groups: ReportGroup[] = list.map((r) => ({
        key: r.s.id,
        head: { ...studentHead(r.s), overallMarks: marks(r.t), overall: pct(r.t.overall) },
        lines: idx.map((j, n) => exerciseLine(g.exercises[j]!, r.s, n + 1)),
      }));
      setPrint({ spec: specOf(layout, fields, b.file, ['student', 'students'], ['exercise', 'exercises'], 'name'), data: { ...head, groups } });
      return;
    }
    // With question details: the questions come from the server, for exactly these students and exercises.
    setBusy(true);
    try {
      const res = await api.post<{ rows: Array<{ exerciseId: string; userId: string; questions: Question[] }> }>(`/lms/courses/${g.course.id}/grades/questions`, {
        users: list.map((r) => r.s.id),
        exercises: idx.map((j) => g.exercises[j]!.id),
      });
      const of = new Map(res.rows.map((x) => [`${x.exerciseId}:${x.userId}`, x.questions]));
      const Q = 'Question';
      const fields = [
        ...studentFields,
        f('exercise', 'Exercise', 'Exercise', 'group'),
        f('activity', 'Activity', 'Exercise', 'group', false),
        f('total', 'Marks', 'Exercise', 'group'),
        f('qNo', 'Q. No.', Q, 'line', true, true),
        f('question', 'Question', Q, 'line'),
        f('qType', 'Type', Q, 'line'),
        f('difficulty', 'Difficulty', Q, 'line', false),
        f('max', 'Max', Q, 'line', true, true),
        f('scored', 'Scored', Q, 'line', true, true),
        f('result', 'Result', Q, 'line'),
      ];
      const groups: ReportGroup[] = list.flatMap((r) =>
        idx.flatMap((j) => {
          const x = g.exercises[j]!;
          const qs = of.get(`${x.id}:${r.s.id}`) ?? [];
          if (!qs.length) return [];
          const c = r.s.cells[j];
          return [
            {
              key: `${r.s.id}:${x.id}`,
              head: { ...studentHead(r.s), exercise: withSeq(x), activity: x.activity, total: c?.score != null ? `${num(c.score)} / ${x.total}` : `— / ${x.total}` },
              lines: qs.map((q) => ({
                qNo: q.n,
                question: plainText(q.prompt).slice(0, 160),
                qType: QTYPE[q.type]?.label ?? q.type,
                difficulty: q.difficulty ? q.difficulty[0] + q.difficulty.slice(1).toLowerCase() : null,
                max: q.marks,
                scored: q.got != null ? num(q.got) : '—',
                result: QRESULT[q.result],
              })),
            },
          ];
        }),
      );
      setPrint({ spec: specOf(layout, fields, b.file, ['exercise', 'exercises'], ['question', 'questions'], 'name'), data: { ...head, groups } });
    } catch (e) {
      toast({ message: `Couldn’t load the questions — ${(e as Error).message}`, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () =>
    download(`${g.course.code}-student-report.csv`, [
      ['S. No.', 'Roll No.', 'Name of the Student', 'Department', 'Section', 'Batch', 'Standing', ...cols.map(({ x }) => colName(x)), 'Marks', 'Out of', 'Overall %', 'Passed', 'Failed', 'Last submitted'],
      ...chosen.map(({ s, t: x }, i) => [i + 1, s.number, s.name, s.branch, s.section, s.batch, ENROL_STATUS[s.status].label, ...cols.map(({ j, x: e }) => csvMark(e, s.cells[j] ?? null)), x.score, x.outOf, x.overall == null ? '' : Math.round(x.overall * 100), x.passed, x.failed, x.lastAt ? fmt.dayTime(x.lastAt) : '']),
    ]);

  const current = open ? (rows.find((r) => r.s.id === open) ?? null) : null;
  const preview = print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />;

  if (current)
    return (
      <>
        <StudentPage
          g={g}
          s={current.s}
          t={current.t}
          idx={idx}
          busy={busy}
          onBack={() => setOpen(null)}
          onWork={(exerciseId) => onWork(exerciseId, current.s.id)}
          onPrint={(l) => startPrint(l, [current], current.s.name)}
        />
        {preview}
      </>
    );

  return (
    <div className="flex flex-col gap-3">
      {/* Filters, then what the report covers and its actions — one card. */}
      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label="Search" className="min-w-[220px] flex-[2_1_240px]">
            <SearchInput value={search} onChange={setSearch} label="Search students" placeholder="Name or roll no." className="h-9 w-full" />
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
          {applied && rows.length > 1 && <RowsSwitch grouped={grouped} onChange={setGrouped} by="class" />}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" icon="rotate" disabled={!touched} onClick={reset}>
            Reset
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" disabled={!rows.length} onClick={exportCsv}>
              Export CSV
            </Button>
          )}
          <NextStep active={fresh}>
            <PrintMenu layouts={['totals', 'exercises', 'questions']} scope={onScreen ? `${onScreen} selected` : rows.length === 1 ? '1 student' : `all ${rows.length} students`} disabled={!rows.length} busy={busy} onPick={(l) => (setSeen(true), startPrint(l, chosen, onScreen ? 'selected' : 'all'))} />
          </NextStep>
          <Button size="sm" variant="primary" icon="chart" onClick={generate}>
            Generate report
          </Button>
        </div>
      </div>

      {!applied ? (
        <ReportOutline />
      ) : (
      <div key={applied.at} className="animate-[rise_0.32s_cubic-bezier(0.2,0.7,0.2,1)] overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[980px] border-collapse text-13">
          <thead>
            <tr className="border-b border-line bg-subtle">
              <th className={cx(TH, 'w-10')}>
                <Checkbox checked={!!rows.length && onScreen === rows.length} indeterminate={onScreen > 0 && onScreen < rows.length} onChange={tickAll} label="Select all students" disabled={!rows.length} />
              </th>
              <th className={cx(TH, 'w-12 text-right')}>S. No.</th>
              <th className={TH}>Roll No.</th>
              <th className={TH}>Name of the Student</th>
              <th className={TH}>Department</th>
              <th className={TH}>Section</th>
              <th className={TH}>Batch</th>
              {cols.map(({ x }) => (
                <th key={x.id} className={cx(TH, 'text-right')} title={withSeq(x)}>
                  {colName(x)}
                </th>
              ))}
              <th className={cx(TH, 'text-right')}>Marks</th>
              <th className={cx(TH, 'text-right')}>Overall</th>
              <th className={cx(TH, 'w-[72px]')} aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, t: x }, i) => {
              const on = selected.has(s.id);
              return (
                <tr key={s.id} onClick={() => setOpen(s.id)} className={cx('group cursor-pointer hover:bg-subtle', grouped && i > 0 && spans[i]! > 0 ? 'border-t-2 border-line' : 'border-t border-line-soft', on && 'bg-accent-wash')}>
                  <td className={TD} onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={on} onChange={(v) => tick(s.id, v)} label={`Select ${s.name}`} />
                  </td>
                  <td className={cx(TD, 'num text-right text-12 text-ink-4')}>{i + 1}</td>
                  <td className={cx(TD, 'num whitespace-nowrap text-ink-2')}>{s.number ?? <span className="text-ink-4">—</span>}</td>
                  <td className={cx(TD, 'max-w-[260px]')}>
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-ink">{s.name}</span>
                      {s.status !== 'ACTIVE' && <Pill tone={ENROL_STATUS[s.status].tone}>{ENROL_STATUS[s.status].label}</Pill>}
                    </span>
                  </td>
                  {/* Their class — Branch · Section · Batch — written once, merged down its students. */}
                  {!grouped &&
                    (['branch', 'section', 'batch'] as const).map((k) => (
                      <td key={k} className={cx(TD, 'whitespace-nowrap text-ink-2')}>
                        {s[k] ?? <span className="text-ink-4">—</span>}
                      </td>
                    ))}
                  {grouped &&
                    spans[i]! > 0 &&
                    (['branch', 'section', 'batch'] as const).map((k, n) => (
                      <td key={k} rowSpan={spans[i]} onClick={(e) => e.stopPropagation()} className={cx('cursor-default border-r border-line-soft bg-subtle px-3 py-2 text-center align-middle', n === 0 && 'border-l')}>
                        <span className="block whitespace-nowrap text-13 font-medium text-ink">{s[k] ?? <span className="font-normal text-ink-4">—</span>}</span>
                        {n === 1 && <span className="num block text-12 text-ink-3">{plural(spans[i]!, 'student')}</span>}
                      </td>
                    ))}
                  {cols.map(({ j, x: e }) => {
                    const c = s.cells[j] ?? null;
                    return (
                      <td key={e.id} className={cx(TD, 'num whitespace-nowrap text-right', c?.score == null ? 'text-ink-4' : c.passed === false ? 'font-medium text-danger' : 'font-medium text-ink')}>
                        {cellMarks(e, c)}
                      </td>
                    );
                  })}
                  <td className={cx(TD, 'num text-right font-medium text-ink')}>{marks(x)}</td>
                  <td className={cx(TD, 'num text-right font-semibold text-accent-ink')}>{pct(x.overall)}</td>
                  <td className={cx(TD, 'text-right')}>
                    <Button size="sm" icon="eye" onClick={(e) => (e.stopPropagation(), setOpen(s.id))} aria-label={`View ${s.name}`}>
                      View
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={20} className="px-3 py-8 text-center text-12 text-ink-3">
                  No students match.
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

/** Around a button: the "do this next" cue (globals.css .next-step) — a light round it and a ring pulsing out. */
export function NextStep({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className={cx('relative inline-flex', active && 'next-step')}>
      {children}
      {active && <span aria-hidden className="next-step-light" />}
    </span>
  );
}

/** Before a report is generated: the list's outline, its rows shimmering in turn, and what to do. */
export function ReportOutline() {
  return (
    <div className="relative overflow-hidden rounded-10 border border-dashed border-line bg-white">
      <div aria-hidden className="flex flex-col">
        <div className="flex h-9 items-center gap-6 border-b border-line-soft bg-subtle px-4">
          {[56, 48, 60, 24, 72, 120, 60, 60, 60].map((wd, i) => (
            <span key={i} className="h-2 rounded-full bg-line" style={{ width: wd }} />
          ))}
        </div>
        {Array.from({ length: 7 }, (_, r) => (
          <div key={r} className="report-ghost-row flex h-10 items-center gap-6 border-b border-line-soft px-4 last:border-0" style={{ animationDelay: `${r * 0.14}s` }}>
            {[56, 48, 60, 24, 72, 120 - (r % 3) * 18, 60, 60, 60].map((wd, i) => (
              <span key={i} className="h-2 rounded-full bg-shell" style={{ width: wd }} />
            ))}
          </div>
        ))}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/55 text-center">
        <span className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-10 bg-accent-wash text-accent-ink">
          <Icon name="chart" size={20} />
        </span>
        <h2 className="text-14 font-semibold text-ink">Generate a report to see the results</h2>
        <p className="mt-1 text-12 text-ink-3">
          Pick what you need, then <span className="font-semibold text-ink">Generate report</span>.
        </p>
      </div>
    </div>
  );
}

/** S2 — one student: their figures, then each picked exercise, open for its questions. */
function StudentPage({ g, s, t, idx, busy, onBack, onWork, onPrint }: { g: GradesData; s: StudentRow; t: Totals; idx: number[]; busy: boolean; onBack: () => void; onWork: (exerciseId: string) => void; onPrint: (l: Layout) => void }) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const q = search.trim().toLowerCase();
  const list = idx.map((j) => g.exercises[j]!).filter((x) => !q || `${x.code ?? ''} ${x.title}`.toLowerCase().includes(q));
  // A Grade column only when one of these exercises has grade bands in its settings.
  const graded = idx.some((j) => g.exercises[j]!.bands.length > 0);
  const allOpen = !!list.length && list.every((x) => expanded.has(x.id));
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };
  return (
    <div className="flex flex-col gap-3">
      <ReportHead
        back="Back to students"
        onBack={onBack}
        title={
          <>
            <span className="truncate">{s.name}</span>
            {s.status !== 'ACTIVE' && <Pill tone={ENROL_STATUS[s.status].tone}>{ENROL_STATUS[s.status].label}</Pill>}
          </>
        }
        sub={[s.number, s.branch, s.section ? `Section ${s.section}` : null, s.batch].filter(Boolean).join(' · ')}
        figures={[
          { label: 'Submitted', value: `${idx.filter((j) => s.cells[j]).length} / ${idx.length}` },
          { label: 'Marks', value: marks(t) },
          { label: 'Overall', value: pct(t.overall), tone: 'text-accent-ink' },
          { label: 'Passed', value: t.passed },
          { label: 'Failed', value: t.failed },
        ]}
      />

      <div className="overflow-hidden rounded-10 border border-card bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <SearchInput value={search} onChange={setSearch} label="Search exercises" placeholder="Search exercises" className="h-8 w-[220px]" />
          <Button size="sm" variant="ghost" disabled={!list.length} onClick={() => setExpanded(allOpen ? new Set() : new Set(list.map((x) => x.id)))}>
            {allOpen ? 'Collapse all' : 'Expand all questions'}
          </Button>
          <span className="flex-1" />
          <PrintMenu layouts={['exercises', 'questions']} scope={s.name} disabled={!idx.length} busy={busy} onPick={onPrint} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-13">
            <thead>
              <tr className="border-b border-line bg-subtle">
                <th className={cx(TH, 'w-8')} aria-label="Open" />
                <th className={cx(TH, 'w-10 text-right')}>#</th>
                <th className={TH}>Exercise</th>
                <th className={TH}>Activity</th>
                <th className={TH}>Status</th>
                <th className={cx(TH, 'text-right')}>Attempted</th>
                <th className={cx(TH, 'text-right')}>Marks</th>
                <th className={cx(TH, 'text-right')}>Marks (100)</th>
                {graded && <th className={TH}>Grade</th>}
                <th className={TH}>Result</th>
                <th className={cx(TH, 'w-[72px]')} aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {list.map((x, i) => {
                const c = s.cells[g.exercises.indexOf(x)] ?? null;
                const isOpen = expanded.has(x.id);
                return (
                  <Fragment key={x.id}>
                    <tr onClick={() => toggle(x.id)} aria-expanded={isOpen} className="cursor-pointer border-t border-line-soft first:border-0 hover:bg-subtle">
                      <td className={TD}>
                        <Icon name="chevRight" size={14} className={cx('text-accent transition-transform duration-150', isOpen && 'rotate-90')} />
                      </td>
                      <td className={cx(TD, 'num text-right text-12 text-ink-4')}>{i + 1}</td>
                      <td className={cx(TD, 'max-w-[280px]')}>
                        <span className="flex min-w-0 items-baseline gap-1">
                          <span className="truncate font-medium text-ink">{x.title}</span>
                          <SeqName n={x.seq} className="text-12" />
                        </span>
                        {x.code && <span className="num block text-12 text-ink-3">{x.code}</span>}
                      </td>
                      <td className={TD}>
                        <ActivityTag x={x} />
                      </td>
                      <td className={TD}>
                        <Pill tone={STATE[c?.state ?? 'NONE'].tone}>{STATE[c?.state ?? 'NONE'].label}</Pill>
                      </td>
                      <td className={cx(TD, 'num whitespace-nowrap text-right text-ink-2')}>{attemptedOf(c, x)}</td>
                      <td className={cx(TD, 'num text-right font-medium text-ink')}>{c?.score != null ? `${num(c.score)} / ${x.total}` : '—'}</td>
                      <td className={cx(TD, 'num text-right text-ink-2')}>{c?.pct != null ? pct(c.pct) : '—'}</td>
                      {graded && <td className={cx(TD, 'text-ink-2')}>{c?.band ?? <span className="text-ink-4">—</span>}</td>}
                      <td className={TD}>
                        <Outcome passed={c?.passed} />
                      </td>
                      <td className={cx(TD, 'text-right')}>
                        <Button size="sm" icon="eye" onClick={(e) => (e.stopPropagation(), onWork(x.id))} aria-label={`Open ${x.title}`}>
                          View
                        </Button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-subtle/60">
                        <td colSpan={graded ? 11 : 10} className="px-3 pb-3 pt-1 sm:pl-12">
                          <Questions courseId={g.course.id} exerciseId={x.id} userId={s.id} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!list.length && (
                <tr>
                  <td colSpan={graded ? 11 : 10} className="px-3 py-8 text-center text-12 text-ink-3">
                    No exercises match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** One student's questions in one exercise (the try that counts). */
function Questions({ courseId, exerciseId, userId }: { courseId: string; exerciseId: string; userId: string }) {
  const q = useQuery({
    queryKey: ['lms', 'grades', courseId, 'work', exerciseId, userId, 'best'],
    queryFn: () => api.get<{ questions: Question[] }>(`/lms/courses/${courseId}/grades/${exerciseId}/students/${userId}`),
  });
  if (q.isError) return <p className="px-1 py-3 text-12 text-danger">{(q.error as Error).message}</p>;
  if (!q.data) return <SkeletonLines rows={3} />;
  if (!q.data.questions.length) return <p className="px-1 py-3 text-12 text-ink-3">No questions — marked as a whole.</p>;
  return <QuestionTable questions={q.data.questions} />;
}
