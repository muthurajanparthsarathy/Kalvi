'use client';

/**
 * Reports → By branch: the post-assessment analysis, branch-wise (the college's own sheet, "Post-Assessment Analysis –
 * Branch-wise"). For the tests picked, each branch's students trained and how many of them fell in each band of marks
 * (0–39 %, 40–49 %, 50–59 %, 60–100 %) or were absent — as numbers and as a share of the branch — and the total.
 *  - A student's mark: what they scored over the marks of the tests — each test's best marked try, as Grades counts it;
 *    a test they didn't hand in counts 0, one handed in but not marked yet is left out until it is. Absent: none of the
 *    tests handed in. Nothing of theirs marked yet: Not marked (a column only when there are any). The counts say how
 *    many students still have work waiting to be marked.
 *  - Branch: the student's department (CSE …), else their section's. Trained: the branch's students in the course.
 *  - Assessment date, mode and who conducted it are filled in from the tests (when they open, MCQ / programming, the
 *    course's teachers), can be changed before printing, and print over the table with the number of tests.
 * As the other reports, the filters are a draft that Generate report applies (Activity starts on Assessment); Preview &
 * print glows once there's a report.
 */
import { useState } from 'react';
import { Button, Input, MultiSelect, SearchInput } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { withSeq, type Content } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { TOTAL, type FieldDef, type ReportData, type ReportSpec } from '@/components/reports/model';
import { download, type ExerciseRow, type GradesData, type StudentRow } from './Grades';
import { classTouched, ClassFilters, classWords, inClass, NO_CLASS, type ClassPicks } from './ClassFilters';
import { ASSESSMENTS, assessmentsLabel, inActivities, Labelled, NextStep, ReportOutline } from './StudentReport';

/** The sheet's bands of marks, in per cent: from ≤ mark < to. */
const BANDS = [
  { key: 'b0', label: '0% – 39%', from: 0, to: 40 },
  { key: 'b40', label: '40% – 49%', from: 40, to: 50 },
  { key: 'b50', label: '50% – 59%', from: 50, to: 60 },
  { key: 'b60', label: '60% – 100%', from: 60, to: Infinity },
] as const;
type Outcome = (typeof BANDS)[number]['key'] | 'absent' | 'pending';
type Col = { key: Outcome; label: string };
const ABSENT: Col = { key: 'absent', label: 'Absent' };
const PENDING: Col = { key: 'pending', label: 'Not marked' };
/** How a test is sat, for "Mode of assessment". */
const MODE: Record<Content, string> = { QUIZ: 'MCQ', PROGRAM: 'Programming', COMBINED: 'MCQ + programming', OTHER: 'Written' };
const NO_BRANCH = 'No department';

type Test = { j: number; x: ExerciseRow };
type Tally = Record<Outcome, number> & { branch: string; trained: number };
type Picks = { cls: ClassPicks; phases: string[]; picked: string[] };

/**
 * Where a student stands over the tests: a band of their marks, absent (none handed in), or not marked (nothing of theirs
 * marked yet). A test not handed in counts 0; one waiting to be marked is left out until it is.
 */
function outcomeOf(s: StudentRow, tests: Test[]): Outcome {
  let score = 0;
  let outOf = 0;
  let took = 0;
  let marked = 0;
  for (const { j, x } of tests) {
    const c = s.cells[j];
    if (c) took++;
    if (c && c.score == null) continue;
    outOf += x.total;
    if (c?.score != null) {
      marked++;
      score += c.score;
    }
  }
  if (!took) return 'absent';
  if (!marked) return 'pending';
  const p = outOf ? (score / outOf) * 100 : 0;
  return BANDS.find((b) => p >= b.from && p < b.to)!.key;
}
/** Some of their work in these tests handed in and still waiting to be marked. */
const waitingIn = (s: StudentRow, tests: Test[]) => tests.some(({ j }) => !!s.cells[j] && s.cells[j]!.score == null);
const blank = (branch: string): Tally => ({ branch, trained: 0, b0: 0, b40: 0, b50: 0, b60: 0, absent: 0, pending: 0 });
/** A share of the branch: "33.3%". */
const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—');
const distinct = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))].sort();

/** Headings; each says its own alignment. */
const TH = 'whitespace-nowrap px-3 py-2 text-12 font-medium text-ink-3';
const TD = 'px-3 py-2 align-middle';

export function BranchReport({ g, teachers = [] }: { g: GradesData; teachers?: string[] }) {
  const me = useMe();
  const hasAssessments = g.exercises.some((x) => x.kind === 'ASSESSMENT');
  // A post-assessment analysis: the Activity filter starts on Assessment.
  const [startPhases] = useState<string[]>(() => (hasAssessments ? [ASSESSMENTS] : []));
  const [search, setSearch] = useState('');
  // Degree · Branch · Section · Batch (ClassFilters).
  const [cls, setCls] = useState<ClassPicks>(NO_CLASS);
  const [phases, setPhases] = useState<string[]>(startPhases);
  const [picked, setPicked] = useState<string[]>([]);
  // As the other reports: nothing until Generate report applies the filters; Preview & print glows until opened.
  const [applied, setApplied] = useState<(Picks & { at: number }) | null>(null);
  const [seen, setSeen] = useState(false);
  const [info, setInfo] = useState({ date: '', mode: '', by: '' });
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  const fresh = !!applied && !seen && applied.cls === cls && applied.phases === phases && applied.picked === picked;

  const branchOf = (s: StudentRow) => s.branch ?? NO_BRANCH;
  const actLabel = (a: string) => (a === ASSESSMENTS ? assessmentsLabel(g.activities) : a);
  const phaseOptions = [...g.activities, ...(hasAssessments ? [ASSESSMENTS] : [])].map((a) => ({ value: a, label: actLabel(a) }));
  const groupOf = (x: ExerciseRow) => (!phases.length || phases.includes(x.activity) ? x.activity : ASSESSMENTS);
  const exerciseOptions = g.exercises.filter((x) => inActivities(x, phases)).map((x) => ({ value: x.id, label: [x.code, withSeq(x)].filter(Boolean).join(' · '), group: groupOf(x) }));

  const testsOf = (p: Pick<Picks, 'phases' | 'picked'>): Test[] => g.exercises.map((x, j) => ({ j, x })).filter(({ x }) => inActivities(x, p.phases) && (!p.picked.length || p.picked.includes(x.id)));
  const tests = applied ? testsOf(applied) : [];

  // What's filled in over the table, from the tests: when they opened (else when the first hand-in came), how they're sat.
  const prefill = (t: Test[]) => {
    const firstIn = (j: number) => g.students.reduce<string | null>((m, s) => (s.cells[j] && (!m || s.cells[j]!.at < m) ? s.cells[j]!.at : m), null);
    const days = t.map(({ j, x }) => x.opensAt ?? firstIn(j)).filter((d): d is string => !!d).sort();
    const from = days.length ? fmt.date(days[0]!) : '';
    const to = days.length ? fmt.date(days[days.length - 1]!) : '';
    const kinds = [...new Set(t.map(({ x }) => MODE[x.content]))];
    return { date: from === to ? from : `${from} – ${to}`, mode: kinds.length ? `Online — ${kinds.join(', ')}` : 'Online', by: teachers.join(', ') };
  };
  const generate = () => {
    const next = { cls, phases, picked, at: Date.now() };
    setApplied(next);
    setSeen(false);
    setInfo(prefill(testsOf(next)));
  };
  const touched = !!(applied || search || classTouched(cls) || picked.length || phases !== startPhases);
  const reset = () => (setSearch(''), setCls(NO_CLASS), setPhases(startPhases), setPicked([]), setApplied(null));

  // ── The table: a row per branch, then the total ──
  const students = !applied
    ? []
    : g.students.filter((s) => inClass(s, applied.cls));
  const tallies = new Map<string, Tally>();
  const q = search.trim().toLowerCase();
  const shown = students.filter((s) => !q || branchOf(s).toLowerCase().includes(q));
  const waiting = shown.filter((s) => waitingIn(s, tests)).length;
  for (const s of students) {
    const t = tallies.get(branchOf(s)) ?? blank(branchOf(s));
    t.trained++;
    t[outcomeOf(s, tests)]++;
    tallies.set(t.branch, t);
  }
  const rows = [...tallies.values()].filter((t) => !q || t.branch.toLowerCase().includes(q)).sort((a, b) => (a.branch === NO_BRANCH ? 1 : b.branch === NO_BRANCH ? -1 : a.branch.localeCompare(b.branch)));
  const total = rows.reduce((sum, t) => {
    for (const k of ['trained', 'b0', 'b40', 'b50', 'b60', 'absent', 'pending'] as const) sum[k] += t[k];
    return sum;
  }, blank('Total'));
  // Not marked shows only when someone's work waits to be marked.
  const cols: Col[] = [...BANDS.map((b) => ({ key: b.key, label: b.label })), ABSENT, ...(total.pending ? [PENDING] : [])];

  // ── Printing and CSV ──
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const testNames = tests.map(({ x }) => x.seq ?? x.code ?? x.title);
  const filters = applied
    ? [
        applied.picked.length ? testNames.join(', ') : applied.phases.length ? applied.phases.map(actLabel).join(', ') : null,
        ...classWords(applied.cls),
        q ? `“${search.trim()}”` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const header: Array<[string, string | number]> = [
    ['Assessment Date', info.date.trim() || '—'],
    ['Mode of Assessment', info.mode.trim() || '—'],
    ['Conducted by', info.by.trim() || '—'],
    ['No. of Tests Conducted', tests.length],
  ];
  const lineOf = (t: Tally, n: number | null) => ({
    sno: n,
    branch: t.branch,
    trained: t.trained,
    ...Object.fromEntries(cols.map((c) => [`n:${c.key}`, t[c.key]])),
    ...Object.fromEntries(cols.map((c) => [`p:${c.key}`, share(t[c.key], t.trained)])),
  });
  const startPrint = () => {
    setSeen(true);
    const N = 'No. of Students by Marks';
    const P = '% of Students by Marks';
    const fields: FieldDef[] = [
      { key: 'sno', label: 'S. No.', section: 'Department', level: 'line', num: true, on: true },
      { key: 'branch', label: 'Department', section: 'Department', level: 'line', on: true },
      { key: 'trained', label: 'No. of Students Trained', section: 'Department', level: 'line', num: true, on: true },
      ...cols.map((c): FieldDef => ({ key: `n:${c.key}`, label: c.label, section: 'No. of students by marks', level: 'line', num: true, on: true, head: N })),
      ...cols.map((c): FieldDef => ({ key: `p:${c.key}`, label: c.label, section: '% of students by marks', level: 'line', num: true, on: true, head: P })),
    ];
    const title = 'Post-Assessment Analysis – Department-wise';
    const spec: ReportSpec = {
      id: 'lms-report-branch',
      fieldsVersion: 1,
      fields,
      layout: { title, signatory: 'Head of the department', orientation: 'landscape' },
      filename: `${g.course.code}-post-assessment-branch-wise`.replace(/[^\w.-]+/g, '-'),
      groupNoun: ['department', 'departments'],
      lineNoun: ['department', 'departments'],
      empty: 'No departments match.',
    };
    const data: ReportData = {
      title,
      filters,
      counts: `${plural(rows.length, 'department', 'departments')} · ${plural(total.trained, 'student')} · ${plural(tests.length, 'test')}`,
      generated: fmt.dayTime(new Date()),
      college: {
        name: me.data?.college?.name ?? 'Kalvi',
        initials: me.data?.college?.initials ?? 'K',
        brandColor: me.data?.college?.brandColor ?? '#17181b',
        code: me.data?.college?.code ?? '',
        meta: [`${g.course.code} · ${g.course.title}`, me.data?.college?.academicYear && `AY ${me.data.college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: header,
      groups: [{ key: 'branches', head: {}, lines: [...rows.map((t, i) => lineOf(t, i + 1)), { ...lineOf(total, null), [TOTAL]: 1 }] }],
    };
    setPrint({ spec, data });
  };
  const exportCsv = () =>
    download(`${g.course.code}-post-assessment-branch-wise.csv`, [
      ['Post-Assessment Analysis – Department-wise'],
      [`${g.course.code} · ${g.course.title}`],
      ...header,
      [],
      ['S. No.', 'Department', 'No. of Students Trained', ...cols.map((c) => `No. of Students by Marks: ${c.label}`), ...cols.map((c) => `% of Students by Marks: ${c.label}`)],
      ...rows.map((t, i) => [i + 1, t.branch, t.trained, ...cols.map((c) => t[c.key]), ...cols.map((c) => share(t[c.key], t.trained))]),
      ['', 'Total', total.trained, ...cols.map((c) => total[c.key]), ...cols.map((c) => share(total[c.key], total.trained))],
    ]);

  const infoField = (label: string, k: keyof typeof info) => (
    <Labelled label={label} className="min-w-[180px] flex-[1_1_200px]">
      <Input value={info[k]} onChange={(e) => setInfo({ ...info, [k]: e.target.value })} aria-label={label} className="h-9 w-full" />
    </Labelled>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Filters, then what the report covers and its actions — one card. */}
      <div className="rounded-10 border border-card bg-white px-3 pb-2.5 pt-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
          <Labelled label="Search" className="min-w-[200px] flex-[2_1_220px]">
            <SearchInput value={search} onChange={setSearch} label="Search departments" placeholder="Department" className="h-9 w-full" />
          </Labelled>
          <ClassFilters students={g.students} value={cls} onChange={setCls} />
          {phaseOptions.length > 1 && (
            <Labelled label="Activity" className="flex-[1_1_140px] sm:max-w-[200px]">
              <MultiSelect size="lg" label="Activity" allLabel="All activities" options={phaseOptions} value={phases} onChange={(v) => (setPhases(v), setPicked(picked.filter((id) => g.exercises.some((x) => x.id === id && inActivities(x, v)))))} />
            </Labelled>
          )}
          <Labelled label="Tests" className="flex-[1_1_170px] sm:max-w-[260px]">
            <MultiSelect
              size="lg"
              label="Tests"
              allLabel="All tests"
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
          <span className="num flex-1 text-12 text-ink-3">
            {applied && waiting > 0 && <span className="text-warn-text">{plural(waiting, 'student')} with work waiting to be marked</span>}
          </span>
          <Button size="sm" variant="ghost" icon="rotate" disabled={!touched} onClick={reset}>
            Reset
          </Button>
          {g.can.export && (
            <Button size="sm" variant="ghost" icon="download" disabled={!applied || !rows.length} onClick={exportCsv}>
              Export CSV
            </Button>
          )}
          <NextStep active={fresh}>
            <Button size="sm" icon="file" disabled={!applied || !rows.length} onClick={startPrint}>
              Preview &amp; print
            </Button>
          </NextStep>
          <Button size="sm" variant="primary" icon="chart" onClick={generate}>
            Generate report
          </Button>
        </div>
      </div>

      {!applied ? (
        <ReportOutline />
      ) : (
        <div key={applied.at} className="flex animate-[rise_0.32s_cubic-bezier(0.2,0.7,0.2,1)] flex-col gap-3">
          {/* The sheet's header: filled in from the tests, changed here before printing. */}
          <div className="rounded-10 border border-card bg-white px-3 pb-3 pt-4">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3.5">
              {infoField('Assessment date', 'date')}
              {infoField('Mode of assessment', 'mode')}
              {infoField('Conducted by', 'by')}
              <Labelled label="No. of tests conducted" className="min-w-[150px] flex-[0_1_170px]">
                <span className="num flex h-9 items-center rounded-7 border border-control bg-subtle px-2.5 text-13 font-semibold text-ink">{tests.length}</span>
              </Labelled>
            </div>
          </div>

          <div className="overflow-x-auto rounded-10 border border-card bg-white">
            <table className="w-full min-w-[1040px] border-collapse text-13">
              <thead>
                <tr className="border-b border-line-soft bg-subtle">
                  <th rowSpan={2} className={cx(TH, 'w-16 text-center')}>
                    S. No.
                  </th>
                  <th rowSpan={2} className={cx(TH, 'text-left')}>
                    Department
                  </th>
                  <th rowSpan={2} className={cx(TH, 'text-right')}>
                    No. of Students Trained
                  </th>
                  <th colSpan={cols.length} className={cx(TH, 'border-l border-line text-center text-ink-2')}>
                    No. of Students by Marks
                  </th>
                  <th colSpan={cols.length} className={cx(TH, 'border-l border-line text-center text-ink-2')}>
                    % of Students by Marks
                  </th>
                </tr>
                <tr className="border-b border-line bg-subtle">
                  {[0, 1].map((half) =>
                    cols.map((c, i) => (
                      <th key={`${half}-${c.key}`} className={cx(TH, 'text-right', i === 0 && 'border-l border-line')}>
                        {c.label}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((t, i) => (
                  <tr key={t.branch} className="border-t border-line-soft first:border-0 hover:bg-subtle">
                    <td className={cx(TD, 'num text-center text-12 text-ink-4')}>{i + 1}</td>
                    <td className={cx(TD, 'font-medium text-ink')}>{t.branch}</td>
                    <td className={cx(TD, 'num text-right text-ink')}>{t.trained}</td>
                    {cols.map((c, ci) => (
                      <td key={`n-${c.key}`} className={cx(TD, 'num text-right', ci === 0 && 'border-l border-line-soft', t[c.key] ? 'text-ink' : 'text-ink-4')}>
                        {t[c.key]}
                      </td>
                    ))}
                    {cols.map((c, ci) => (
                      <td key={`p-${c.key}`} className={cx(TD, 'num text-right', ci === 0 && 'border-l border-line-soft', t[c.key] ? 'text-ink-2' : 'text-ink-4')}>
                        {share(t[c.key], t.trained)}
                      </td>
                    ))}
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={3 + cols.length * 2} className="px-3 py-8 text-center text-12 text-ink-3">
                      No departments match.
                    </td>
                  </tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-line bg-subtle font-semibold text-ink">
                    <td className={TD} />
                    <td className={TD}>Total</td>
                    <td className={cx(TD, 'num text-right')}>{total.trained}</td>
                    {cols.map((c, ci) => (
                      <td key={`n-${c.key}`} className={cx(TD, 'num text-right', ci === 0 && 'border-l border-line-soft')}>
                        {total[c.key]}
                      </td>
                    ))}
                    {cols.map((c, ci) => (
                      <td key={`p-${c.key}`} className={cx(TD, 'num text-right', ci === 0 && 'border-l border-line-soft')}>
                        {share(total[c.key], total.trained)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
      {print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />}
    </div>
  );
}
