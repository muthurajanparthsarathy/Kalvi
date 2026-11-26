'use client';

/**
 * Placement → Analytics: the placement data (every batch's students, their drives round by round and offers — the
 * Reports dataset) as charts, at four levels picked at the top, over one row of class filters (Batch · Degree ·
 * Department · Section) that every level shares:
 *   Overall   — the whole placement: placement rate, where every student stands, the funnel, progress over the
 *               season, offers by company, packages, departments, batches and gender, CGPA against result, and every
 *               drive and the top students — click one to open it.
 *   Drive     — one drive (picked, or opened from a table): its funnel round by round, outcomes, answers to the
 *               invite, departments, CGPA against result and every candidate.
 *   Student   — one student: their profile, rounds cleared, how their drives went, how they compare with their
 *               department and the college, each drive round by round and where they sit among their classmates.
 *   Compare   — two to four students, drives or companies side by side (Compare.tsx).
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ErrorState, MultiSelect, PersonPhoto, Status, type MultiOption, type SearchOption } from '@/components/ui';
import { ChartCard, ChartEmpty, ChartLoading, Columns, HBars, Legend, RowTable as Table, SERIES, type ChartBar, type SharePart } from '@/components/ui/charts';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { counted, reasonOf, resultOf, whyNot } from '@/components/placement/reports/Candidates';
import { COMPARE_MAX, CompareCompanies, CompareDrives, CompareStudents, type CompareKind } from './Compare';
import { Benchmarks, DotPlot, Funnel, Gauge, LineChart, NEUTRAL, Picker, Pie, StackedBars, type Dot } from '@/components/ui/viz';
import { BATCH_GROUPS, classOptions, inClass, lpa, NO_CLASS, packages, STATUS_LABEL, STATUS_TONE, useAllData, useReportOptions, useStructure, type ClassFilters, type Drive, type DriveEntry, type Pair, type Student } from '@/components/placement/reports/data';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';

type Level = 'overall' | 'drive' | 'student' | 'compare';
const LEVELS: Array<[Level, string, IconName, string]> = [
  ['overall', 'Overall placement', 'chart', 'Every drive and every student'],
  ['drive', 'One drive', 'bag', 'A drive round by round'],
  ['student', 'One student', 'person', 'A student’s whole journey'],
  ['compare', 'Compare', 'swap', 'Two to four side by side'],
];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const deptOf = (x: Student) => x.departmentName || x.department;
const driveName = (d: Drive) => d.roles.join(', ') || 'Drive';
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const initials = (v: string) =>
  v
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 2) || '—';

/** Where each student stands — one colour each; the three "not taking part" kinds share the grey. */
const STANDING = [
  { key: 'placed', label: 'Placed', color: SERIES[2], test: (x: Student) => x.status === 'PLACED' },
  { key: 'now', label: 'In drives now', color: SERIES[0], test: (x: Student) => x.status === 'IN_PROGRESS' },
  { key: 'not', label: 'Attended, not placed', color: SERIES[4], test: (x: Student) => x.status === 'NOT_PLACED' },
  { key: 'yet', label: 'No drive attended yet', color: SERIES[3], test: (x: Student) => x.status === 'NO_DRIVE' },
  { key: 'reg', label: 'Registration pending', color: SERIES[1], test: (x: Student) => x.status === 'REGISTRATION' },
  { key: 'off', label: 'Not in placement', color: NEUTRAL, test: (x: Student) => ['NOT_INTERESTED', 'NO_RESPONSE', 'NOT_IN_SEASON'].includes(x.status) },
] as const;
const standingOf = (x: Student) => STANDING.find((s) => s.test(x))!.key;

/** How a drive went for a student, as one of five outcomes. */
const OUTCOME = [
  { key: 'selected', label: 'Selected', color: SERIES[2] },
  { key: 'rounds', label: 'Still in rounds', color: SERIES[0] },
  { key: 'out', label: 'Not selected in a round', color: SERIES[4] },
  { key: 'absent', label: 'Absent in a round', color: SERIES[3] },
  { key: 'stopped', label: 'Didn’t go ahead', color: SERIES[1] },
] as const;
type OutcomeKey = (typeof OUTCOME)[number]['key'];
function outcomeOf(e: DriveEntry): OutcomeKey {
  if (e.offer) return 'selected';
  if (e.out?.absent) return 'absent';
  if (e.out) return 'out';
  if (e.attended && e.outcome !== 'NOT_PARTICIPATED') return 'rounds';
  return 'stopped';
}
const outcomeParts = (es: DriveEntry[]): SharePart[] => OUTCOME.map((o) => ({ key: o.key, label: o.label, color: o.color, value: es.filter((e) => outcomeOf(e) === o.key).length }));

const PACKAGE_BANDS = [
  { key: 'p0', label: '< 3', test: (v: number) => v < 3 },
  { key: 'p3', label: '3–4', test: (v: number) => v >= 3 && v < 4 },
  { key: 'p4', label: '4–5', test: (v: number) => v >= 4 && v < 5 },
  { key: 'p5', label: '5–6', test: (v: number) => v >= 5 && v < 6 },
  { key: 'p6', label: '6–8', test: (v: number) => v >= 6 && v < 8 },
  { key: 'p8', label: '8–10', test: (v: number) => v >= 8 && v < 10 },
  { key: 'p10', label: '10+', test: (v: number) => v >= 10 },
];

/** Group rows by a key. */
function groupBy<T>(rows: T[], keyOf: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
  return [...m.entries()];
}

export function PlacementAnalytics() {
  const all = useAllData();
  const structure = useStructure();
  const opts = useReportOptions();
  const [level, setLevel] = useState<Level>('overall');
  const [f, setF] = useState<ClassFilters>(NO_CLASS);
  const [driveId, setDriveId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [cmp, setCmp] = useState<CompareKind>('students');
  const [picks, setPicks] = useState<Record<CompareKind, string[]>>({ students: [], drives: [], companies: [] });
  const topRef = useRef<HTMLDivElement>(null);
  const toTop = () => requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const set =
    <K extends keyof ClassFilters>(k: K) =>
    (v: ClassFilters[K]) =>
      setF((cur) => ({ ...cur, [k]: v }));
  const data = all.data;

  // ── What the class filters leave: the students, their counted drives, and those drives ──
  const scope = useMemo(() => {
    if (!data) return null;
    const driveById = new Map(data.drives.map((d) => [d.id, d]));
    const students = data.students.filter((x) => inClass(f, x));
    const pairs: Pair[] = [];
    for (const x of students)
      for (const e of x.drives) {
        const d = driveById.get(e.driveId);
        if (d && counted(e)) pairs.push({ x, e, d });
      }
    const drives = [...new Map(pairs.map((p) => [p.d.id, p.d])).values()].sort((a, b) => b.heldFrom.localeCompare(a.heldFrom));
    return { students, pairs, drives, driveById };
  }, [data, f]);

  const openDrive = (id: string) => (setDriveId(id), setLevel('drive'), toTop());
  const openStudent = (id: string) => (setStudentId(id), setLevel('student'), toTop());
  const o = classOptions(structure.data, opts.data, f);
  const filtering = (Object.keys(NO_CLASS) as Array<keyof ClassFilters>).some((k) => f[k].length);

  // The drive and the student open: the one picked, else the latest drive held / the student with the best record.
  const drive = scope && (scope.drives.find((d) => d.id === driveId) ?? scope.drives.find((d) => d.status !== 'UPCOMING') ?? scope.drives[0]);
  const ranked = useMemo(() => (scope ? topStudents(scope.students) : []), [scope]);
  const student = scope && (scope.students.find((x) => x.userId === studentId) ?? ranked[0]);

  return (
    <>
      <div ref={topRef} aria-hidden="true" />
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Analytics']} />
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Placement analytics</h1>
          <p className="text-13 text-ink-3">The whole placement season, one drive or one student — as charts. Click any drive or student to open it.</p>
        </header>

        {/* What to analyse: four big choices. */}
        <div role="tablist" aria-label="Analyse" className="grid grid-cols-4 gap-2 max-[900px]:grid-cols-2">
          {LEVELS.map(([v, label, icon, sub]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={level === v}
              onClick={() => setLevel(v)}
              className={cx(
                'flex items-center gap-3 rounded-12 border px-3.5 py-3 text-left transition-colors',
                level === v ? 'border-ink bg-ink text-white' : 'border-card bg-white text-ink hover:border-hairline hover:bg-hover',
              )}
            >
              <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-8', level === v ? 'bg-white/15' : 'bg-accent-row text-accent-ink')}>
                <Icon name={icon} size={16} />
              </span>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-14 font-semibold">{label}</b>
                <span className={cx('truncate text-12', level === v ? 'text-white/70' : 'text-ink-4')}>{sub}</span>
              </span>
            </button>
          ))}
        </div>

        {/* The class filters, above everything they change. */}
        <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))_auto] items-center gap-2 max-[1000px]:grid-cols-2" role="group" aria-label="Filters">
          <span className="mr-1 inline-flex items-center gap-1.5 text-12 font-medium text-ink-3">
            <Icon name="filter" size={13} />
            Students in
          </span>
          <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches')} className="min-w-0" />
          <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees')} className="min-w-0" />
          <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments')} searchable className="min-w-0" />
          <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections')} className="min-w-0" />
          {filtering && (
            <button type="button" onClick={() => setF(NO_CLASS)} className="inline-flex h-[30px] items-center gap-1 rounded-8 px-2 text-12 font-medium text-ink-3 hover:bg-shell hover:text-ink">
              <Icon name="x" size={12} />
              Clear
            </button>
          )}
          {scope && (
            <span className="ml-auto whitespace-nowrap text-12 text-ink-4">
              {plural(scope.students.length, 'student', 'students')} · {plural(scope.drives.length, 'drive', 'drives')}
            </span>
          )}
        </div>

        {all.isError ? (
          <ErrorState message={(all.error as Error).message} onRetry={() => all.refetch()} />
        ) : !scope || !data ? (
          <ChartCard title="Loading">
            <ChartLoading />
          </ChartCard>
        ) : !scope.students.length ? (
          <ChartCard title="No students">
            <ChartEmpty>No students for these filters — change or clear them.</ChartEmpty>
          </ChartCard>
        ) : level === 'overall' ? (
          <Overall students={scope.students} pairs={scope.pairs} drives={scope.drives} onDrive={openDrive} onStudent={openStudent} onDepartment={(id) => setF((cur) => ({ ...cur, departments: [id] }))} />
        ) : level === 'drive' ? (
          drive ? (
            <DriveView d={drive} drives={scope.drives} pairs={scope.pairs.filter((p) => p.d.id === drive.id)} onDrive={setDriveId} onStudent={openStudent} />
          ) : (
            <ChartCard title="No drives">
              <ChartEmpty>No drives for these students yet.</ChartEmpty>
            </ChartCard>
          )
        ) : level === 'student' ? (
          student ? <StudentView x={student} students={scope.students} ranked={ranked} driveById={scope.driveById} onStudent={setStudentId} onDrive={openDrive} /> : null
        ) : (
          <CompareView
            kind={cmp}
            onKind={setCmp}
            picked={picks[cmp]}
            onPick={(v) => setPicks((cur) => ({ ...cur, [cmp]: v }))}
            options={
              cmp === 'students'
                ? ranked.map((x) => ({ value: x.userId, label: x.name, hint: `${x.roll} · ${deptOf(x)} · ${x.batch}` }))
                : cmp === 'drives'
                  ? scope.drives.map((d) => ({ value: d.id, label: `${d.company} · ${driveName(d)}`, hint: `${d.code} · ${d.duration}` }))
                  : [...new Map(scope.drives.filter((d) => d.companyId).map((d) => [d.companyId!, d.company])).entries()].map(([value, label]) => ({ value, label }))
            }
          >
            {cmp === 'students' ? (
              <CompareStudents students={picks.students.map((id) => scope.students.find((x) => x.userId === id)).filter((x): x is Student => !!x)} drives={data.drives} driveKept={() => true} />
            ) : cmp === 'drives' ? (
              <CompareDrives drives={picks.drives.map((id) => scope.driveById.get(id)).filter((d): d is Drive => !!d)} pairs={scope.pairs} />
            ) : (
              <CompareCompanies companies={picks.companies.map((id) => ({ id, name: scope.drives.find((d) => d.companyId === id)?.company ?? id }))} pairs={scope.pairs} />
            )}
          </CompareView>
        )}
      </div>
    </>
  );
}

// ───────────────────────────── Overall ─────────────────────────────

function Overall({ students, pairs, drives, onDrive, onStudent, onDepartment }: { students: Student[]; pairs: Pair[]; drives: Drive[]; onDrive: (id: string) => void; onStudent: (id: string) => void; onDepartment: (id: string) => void }) {
  const c = (test: (x: Student) => boolean) => students.filter(test).length;
  const total = students.length;
  const interested = c((x) => x.interest === 'INTERESTED');
  const registered = c((x) => x.confirmed);
  const attended = c((x) => x.drives.some((e) => e.attended));
  const placed = c((x) => x.status === 'PLACED');
  const offers = students.flatMap((x) => x.offers);
  const pk = packages(offers);
  const multi = c((x) => x.offers.length > 1);
  const companies = new Set(drives.map((d) => d.companyId ?? d.company)).size;
  const driveById = new Map(drives.map((d) => [d.id, d]));

  // The season so far: offers and students placed, drive by drive (drives held, oldest first).
  const held = [...drives].filter((d) => d.status !== 'UPCOMING').sort((a, b) => a.heldFrom.localeCompare(b.heldFrom));
  const firstOffer = new Map<string, string>();
  for (const x of students)
    for (const of of x.offers) {
      const at = driveById.get(of.driveId)?.heldFrom;
      if (at && (!firstOffer.has(x.userId) || at < firstOffer.get(x.userId)!)) firstOffer.set(x.userId, at);
    }
  const progress = held.map((d) => ({
    key: d.id,
    label: day(d.heldFrom),
    sub: d.company,
    values: [offers.filter((of) => (driveById.get(of.driveId)?.heldFrom ?? '') <= d.heldFrom).length, [...firstOffer.values()].filter((at) => at <= d.heldFrom).length],
  }));

  const byCompany = groupBy(offers, (of) => driveById.get(of.driveId)?.company ?? 'Other')
    .map(([k, v]) => ({ key: k, label: k, value: v.length }))
    .sort((a, b) => b.value - a.value);
  const companyParts: SharePart[] = (byCompany.length > 5 ? [...byCompany.slice(0, 4), { key: 'other', label: `Other (${byCompany.length - 4})`, value: byCompany.slice(4).reduce((n, x) => n + x.value, 0) }] : byCompany).map((x, i) => ({
    ...x,
    color: x.key === 'other' ? NEUTRAL : SERIES[i]!,
  }));

  const standingRows = (key: (x: Student) => string, label: (k: string, xs: Student[]) => { label: string; sub?: string; onClick?: () => void }) =>
    groupBy(students, key)
      .map(([k, xs]) => ({ key: k, ...label(k, xs), values: STANDING.map((s) => xs.filter(s.test).length) }))
      .sort((a, b) => pct(b.values[0]!, b.values.reduce((m, n) => m + n, 0)) - pct(a.values[0]!, a.values.reduce((m, n) => m + n, 0)));

  const dots: Dot[] = students
    .filter((x) => x.cgpa != null && standingOf(x) !== 'off' && standingOf(x) !== 'reg')
    .map((x) => ({ key: x.userId, value: x.cgpa!, group: standingOf(x), label: `${x.name} (${x.roll})` }));

  const perDrive = drives.map((d) => driveStats(d, pairs));
  const bestRate: ChartBar[] = perDrive
    .filter((s) => s.attended)
    .sort((a, b) => b.selected / b.attended - a.selected / a.attended || b.selected - a.selected)
    .slice(0, 8)
    .map((s) => ({ key: s.d.id, label: s.d.company, sub: driveName(s.d), value: s.selected, note: `${pct(s.selected, s.attended)}% of ${s.attended}`, tip: `${s.d.company}: ${s.selected} selected of ${s.attended} who attended` }));

  return (
    <>
      <StatTiles label="Placement at a glance" className="grid-cols-6! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="person" label="Students" value={total} meta={`${fmt.int(interested)} interested`} />
        <StatTile index={1} tone="indigo" icon="file" label="Registered" value={registered} ratio={interested ? registered / interested : 0} ratioLabel={`${pct(registered, interested)}% of the interested`} />
        <StatTile index={2} tone="cyan" icon="bag" label="Drives" value={drives.length} meta={plural(companies, 'company', 'companies')} />
        <StatTile index={3} tone="green" icon="sparkle" label="Placed" value={placed} ratio={interested ? placed / interested : 0} ratioLabel={`${pct(placed, interested)}% of the interested`} />
        <StatTile index={4} tone="orange" icon="tag" label="Offers" value={offers.length} meta={multi ? `${multi} with 2 or more` : undefined} />
        <StatTile index={5} tone="slate" icon="chart" label="Highest package (LPA)" meta={pk.high != null ? `${lpa(pk.high)} · avg ${lpa(pk.avg)}` : 'no packages yet'} value={pk.high != null ? Math.round(pk.high) : 0} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Placement rate" sub="of the interested students">
          <div className="flex flex-1 flex-col items-center justify-center gap-4 py-1">
            <Gauge value={placed} of={interested} label="Placed" color={SERIES[2]} size={160} />
            <div className="grid w-full grid-cols-3 gap-2 text-center">
              <Fact label="Highest" value={pk.high != null ? lpa(pk.high)! : '—'} />
              <Fact label="Average" value={pk.avg != null ? lpa(pk.avg)! : '—'} />
              <Fact label="Lowest" value={pk.low != null ? lpa(pk.low)! : '—'} />
            </div>
          </div>
        </ChartCard>
        <ChartCard title="Where every student stands">
          <Pie parts={STANDING.map((s) => ({ key: s.key, label: s.label, color: s.color, value: c(s.test) }))} unit="students" empty="No students." size={150} />
        </ChartCard>
        <ChartCard title="Placement funnel" sub="students">
          <Funnel
            stages={[
              { key: 'all', label: 'All students', value: total },
              { key: 'int', label: 'Interested', value: interested },
              { key: 'reg', label: 'Registered', sub: 'confirmed by the PC', value: registered },
              { key: 'att', label: 'Attended a drive', value: attended },
              { key: 'placed', label: 'Placed', value: placed },
            ]}
            empty="No students."
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Season so far" sub="running total, drive by drive" className="col-span-2 max-[1100px]:col-span-1">
          <LineChart
            series={[
              { key: 'offers', label: 'Offers', color: SERIES[0] },
              { key: 'placed', label: 'Students placed', color: SERIES[2] },
            ]}
            points={progress}
            empty="No drives held yet."
          />
        </ChartCard>
        <ChartCard title="Offers by company">
          <Pie parts={companyParts} unit={offers.length === 1 ? 'offer' : 'offers'} empty="No offers yet." size={150} donut={false} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Departments" sub="where their students stand — % placed · click one to filter" className="col-span-2 max-[1100px]:col-span-1">
          <StackedBars
            series={STANDING.map((s) => ({ key: s.key, label: s.label, color: s.color }))}
            rows={standingRows(deptOf, (_, xs) => ({ label: deptOf(xs[0]!), sub: xs[0]!.degree, onClick: () => onDepartment(xs[0]!.departmentId) }))}
            share
            total="students"
            empty="No students."
          />
        </ChartCard>
        <ChartCard title="Packages offered" sub="offers by LPA">
          <Columns
            items={PACKAGE_BANDS.map((b) => {
              const n = offers.filter((x) => x.ctc != null && b.test(x.ctc)).length;
              return { key: b.key, label: b.label, value: n, tip: `${b.label} LPA: ${plural(n, 'offer', 'offers')}` };
            })}
            empty="No packages recorded yet."
            height={190}
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="CGPA and result" sub="each dot a student in placement" className="col-span-2 max-[1100px]:col-span-1">
          <DotPlot dots={dots} groups={STANDING.filter((s) => s.key !== 'off' && s.key !== 'reg').map((s) => ({ key: s.key, label: s.label, color: s.color }))} empty="No CGPA recorded." />
        </ChartCard>
        <ChartCard title="Batches and gender" sub="% placed">
          <div className="flex flex-col gap-5">
            <Legend items={STANDING.map((s) => ({ label: s.label, color: s.color }))} />
            <ShareRows rows={standingRows((x) => x.batch, (k, xs) => ({ label: k, sub: xs[0]!.degree }))} />
            <ShareRows rows={standingRows((x) => x.gender || 'Not recorded', (k) => ({ label: k }))} />
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Every drive" sub="click one to open it" className="col-span-2 max-[1100px]:col-span-1">
          <DriveTable stats={perDrive} onDrive={onDrive} />
        </ChartCard>
        <ChartCard title="Best selection rate" sub="selected of those who attended">
          <HBars items={bestRate} empty="Nobody has attended a drive yet." />
        </ChartCard>
      </div>

      <CodingPractice students={students} />

      <ChartCard title="Top students" sub="most offers and rounds cleared — click one to open them">
        <StudentTable students={topStudents(students).slice(0, 10)} onStudent={onStudent} />
      </ChartCard>
    </>
  );
}

/**
 * Coding practice: how many interested students added a coding username (LeetCode, Codeforces…), how many practised in
 * the last 30 days, and by department. Counts students only — platforms' numbers are never added up.
 */
function CodingPractice({ students }: { students: Student[] }) {
  const pool = students.filter((x) => x.interest === 'INTERESTED');
  const connected = pool.filter((x) => x.coding?.platforms.length);
  const active = connected.filter((x) => (x.coding?.activeDays30 ?? 0) > 0);
  const lc = connected.map((x) => x.coding!.platforms.find((p) => p.platform === 'leetcode')?.solved).filter((v): v is number => v != null).sort((a, b) => a - b);
  const median = lc.length ? lc[Math.floor((lc.length - 1) / 2)]! : null;
  const byDept: ChartBar[] = groupBy(pool, deptOf)
    .map(([k, xs]) => {
      const n = xs.filter((x) => x.coding?.platforms.length).length;
      const a = xs.filter((x) => (x.coding?.activeDays30 ?? 0) > 0).length;
      return { key: k, label: k, sub: xs[0]!.degree, value: n, note: `${pct(n, xs.length)}% of ${xs.length} · ${a} active`, tip: `${k}: ${n} of ${xs.length} interested students added a coding username, ${a} practised in the last 30 days` };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  return (
    <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
      <ChartCard title="Coding practice" sub="interested students with a coding username">
        {connected.length ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 py-1">
            <Gauge value={connected.length} of={pool.length} label="Added a username" color={SERIES[0]} size={150} />
            <div className="grid w-full grid-cols-2 gap-2 text-center">
              <Fact label="Active, last 30 days" value={`${fmt.int(active.length)} of ${fmt.int(connected.length)}`} />
              <Fact label="LeetCode solved (median)" value={median != null ? fmt.int(median) : '—'} />
            </div>
          </div>
        ) : (
          <ChartEmpty>No coding usernames added yet — students add LeetCode, Codeforces and others in registration step 4.</ChartEmpty>
        )}
      </ChartCard>
      <ChartCard title="Coding practice by department" sub="interested students with a coding username" className="col-span-2 max-[1100px]:col-span-1">
        <HBars items={byDept} empty="No coding usernames added yet." />
      </ChartCard>
    </div>
  );
}

/** Rows of "% placed": one thin bar split into where the students stand. */
function ShareRows({ rows }: { rows: Array<{ key: string; label: string; sub?: string; values: number[] }> }) {
  if (!rows.length) return null;
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => {
        const sum = r.values.reduce((a, b) => a + b, 0);
        return (
          <li key={r.key} className="flex flex-col gap-1" title={STANDING.map((s, i) => `${s.label}: ${r.values[i]}`).join('\n')}>
            <span className="flex items-baseline gap-2 text-13">
              <span className="truncate font-medium text-ink">{r.label}</span>
              {r.sub && <span className="truncate text-11 text-ink-4">{r.sub}</span>}
              <b className="num ml-auto font-semibold text-ink">{pct(r.values[0]!, sum)}%</b>
              <span className="num text-11 text-ink-4">of {sum}</span>
            </span>
            <span className="flex h-2.5 gap-[2px]">
              {r.values.map((v, i) => (v ? <span key={i} className="h-full first:rounded-l-[4px] last:rounded-r-[4px]" style={{ flex: `${v} 1 0`, minWidth: 3, background: STANDING[i]!.color }} /> : null))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A drive's numbers among these students. */
function driveStats(d: Drive, pairs: Pair[]) {
  const mine = pairs.filter((p) => p.d.id === d.id);
  const c = (test: (p: Pair) => boolean) => mine.filter(test).length;
  return { d, eligible: c((p) => p.e.eligible), accepted: c((p) => p.e.response === 'ACCEPTED'), attended: c((p) => p.e.attended), selected: c((p) => !!p.e.offer), pk: packages(mine.filter((p) => p.e.offer).map((p) => p.e.offer!)) };
}

function DriveTable({ stats, active, onDrive }: { stats: Array<ReturnType<typeof driveStats>>; active?: string; onDrive: (id: string) => void }) {
  return (
    <Table
      heads={['Drive', 'Held on', 'Eligible', 'Attended', 'Selected', 'Selection rate']}
      nums={[2, 3, 4]}
      minWidth={680}
      rows={stats.map((s) => ({
        key: s.d.id,
        active: active === s.d.id,
        onClick: () => onDrive(s.d.id),
        cells: [
          <span key="d" className="flex flex-col">
            <b className="font-medium text-ink">{s.d.company}</b>
            <span className="text-12 text-ink-4">
              {driveName(s.d)} · <span className="font-mono">{s.d.code}</span>
            </span>
          </span>,
          <span key="h" className="flex flex-col">
            <span>{day(s.d.heldFrom)}</span>
            <DriveStatus d={s.d} small />
          </span>,
          fmt.int(s.eligible),
          fmt.int(s.attended),
          <b key="s" className={cx('font-semibold', s.selected ? 'text-accent-ink' : 'text-ink-4')}>{fmt.int(s.selected)}</b>,
          <span key="r" className="flex min-w-[120px] items-center gap-2">
            <span className="h-2 flex-1 rounded-full bg-shell">
              <span className="block h-full rounded-full" style={{ width: `${pct(s.selected, s.attended)}%`, background: SERIES[2] }} />
            </span>
            <span className="num w-9 text-right text-12 text-ink-3">{s.attended ? `${pct(s.selected, s.attended)}%` : '—'}</span>
          </span>,
        ],
      }))}
    />
  );
}

const DriveStatus = ({ d, small }: { d: Drive; small?: boolean }) =>
  small ? (
    <span className={cx('text-11', d.status === 'ONGOING' ? 'text-link' : d.status === 'UPCOMING' ? 'text-ink-4' : 'text-ink-4')}>{d.status === 'COMPLETED' ? 'Completed' : d.status === 'ONGOING' ? 'Ongoing' : 'Upcoming'}</span>
  ) : (
    <Status tone={d.status === 'COMPLETED' ? 'neutral' : d.status === 'ONGOING' ? 'progress' : 'warn'}>{d.status === 'COMPLETED' ? 'Completed' : d.status === 'ONGOING' ? 'Ongoing' : 'Upcoming'}</Status>
  );

// ───────────────────────────── One drive ─────────────────────────────

function DriveView({ d, drives, pairs, onDrive, onStudent }: { d: Drive; drives: Drive[]; pairs: Pair[]; onDrive: (id: string) => void; onStudent: (id: string) => void }) {
  const n = (test: (p: Pair) => boolean) => pairs.filter(test).length;
  const eligible = n((p) => p.e.eligible);
  const invited = n((p) => p.e.invited);
  const accepted = n((p) => p.e.response === 'ACCEPTED');
  const attended = n((p) => p.e.attended);
  const selected = n((p) => !!p.e.offer);
  const pk = packages(pairs.filter((p) => p.e.offer).map((p) => p.e.offer!));
  const cleared = (i: number) => n((p) => p.e.attended && p.e.cells[i] === 'SELECTED');
  const index = drives.findIndex((x) => x.id === d.id);
  const options: SearchOption[] = drives.map((x) => ({ value: x.id, label: `${x.company} · ${driveName(x)}`, hint: `${x.code} · ${x.duration}`, groups: [x.status === 'COMPLETED' ? 'Completed' : x.status === 'ONGOING' ? 'Ongoing' : 'Upcoming'] }));

  const rounds = d.rounds.map((r, i) => {
    const cells = pairs.filter((p) => p.e.attended).map((p) => p.e.cells[i]).filter((c) => c && c !== 'NOT_PARTICIPATED');
    return { key: String(r.no), label: `Round ${r.no}`, sub: r.name, values: [cells.length, cells.filter((c) => c === 'SELECTED').length, cells.filter((c) => c === 'NOT_SELECTED').length, cells.filter((c) => c === 'NOT_ATTENDED').length] };
  });
  const invitedPairs = pairs.filter((p) => p.e.invited);
  const selectedByDept = groupBy(
    pairs.filter((p) => p.e.offer),
    (p) => deptOf(p.x),
  )
    .map(([k, v]) => ({ key: k, label: k, value: v.length }))
    .sort((a, b) => b.value - a.value)
    .map((x, i) => ({ ...x, color: i < 4 ? SERIES[i]! : NEUTRAL }));
  const deptRows = groupBy(pairs, (p) => deptOf(p.x))
    .map(([k, ps]) => ({ key: k, label: k, values: OUTCOME.map((o) => ps.filter((p) => outcomeOf(p.e) === o.key).length) }))
    .sort((a, b) => b.values.reduce((m, v) => m + v, 0) - a.values.reduce((m, v) => m + v, 0));
  const dots: Dot[] = pairs.filter((p) => p.x.cgpa != null && p.e.attended).map((p) => ({ key: p.x.userId, value: p.x.cgpa!, group: outcomeOf(p.e), label: `${p.x.name} (${p.x.roll})` }));
  const candidates = [...pairs].sort((a, b) => OUTCOME.findIndex((o) => o.key === outcomeOf(a.e)) - OUTCOME.findIndex((o) => o.key === outcomeOf(b.e)) || (b.x.cgpa ?? 0) - (a.x.cgpa ?? 0));

  return (
    <>
      <Picker
        label="Drive"
        value={d.id}
        options={options}
        groups={['Ongoing', 'Completed', 'Upcoming']}
        onChange={onDrive}
        prev={index > 0 ? () => onDrive(drives[index - 1]!.id) : undefined}
        next={index < drives.length - 1 ? () => onDrive(drives[index + 1]!.id) : undefined}
        position={`${index + 1} of ${drives.length}`}
      />
      <section className="flex flex-wrap items-center gap-4 rounded-12 border border-card bg-white p-4" aria-label="Drive">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-10 bg-accent-row text-15 font-semibold text-accent-ink" aria-hidden="true">
          {initials(d.company)}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[17px] font-semibold text-ink">{d.company}</b>
          <span className="text-13 text-ink-3">
            {driveName(d)} · <span className="font-mono">{d.code}</span> · {d.duration}
          </span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-13">
          <Fact label="Package" value={d.package ?? 'Not disclosed'} />
          <Fact label="Type" value={[d.type, d.mode].filter(Boolean).join(' · ') || '—'} />
          <Fact label="Rounds" value={d.rounds.map((r) => r.name).join(' → ') || 'None yet'} />
          <DriveStatus d={d} />
        </span>
      </section>

      <StatTiles label="The drive at a glance" className="grid-cols-5! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="person" label="Eligible" value={eligible} meta={`${fmt.int(invited)} invited`} />
        <StatTile index={1} tone="indigo" icon="check" label="Accepted" value={accepted} ratio={invited ? accepted / invited : 0} ratioLabel={`${pct(accepted, invited)}% of the invited`} />
        <StatTile index={2} tone="cyan" icon="history" label="Attended" value={attended} ratio={accepted ? attended / accepted : 0} ratioLabel={`${pct(attended, accepted)}% of those who accepted`} />
        <StatTile index={3} tone="green" icon="sparkle" label="Selected" value={selected} ratio={attended ? selected / attended : 0} ratioLabel={`${pct(selected, attended)}% of those who attended`} />
        <StatTile index={4} tone="orange" icon="tag" label="Best package" value={pk.high != null ? Math.round(pk.high) : 0} meta={pk.high != null ? `${lpa(pk.high)} · avg ${lpa(pk.avg)}` : 'none yet'} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="From eligible to selected" sub="round by round" className="col-span-2 max-[1100px]:col-span-1">
          <Funnel
            stages={[
              { key: 'eligible', label: 'Eligible', value: eligible },
              { key: 'invited', label: 'Invited', value: invited },
              { key: 'accepted', label: 'Accepted', value: accepted },
              { key: 'attended', label: 'Approved to attend', value: attended },
              ...d.rounds.map((r, i) => ({ key: `r${r.no}`, label: `Cleared round ${r.no}`, sub: r.name, value: cleared(i) })),
              { key: 'selected', label: 'Selected', sub: 'offer made', value: selected },
            ]}
            empty="Nobody is eligible for this drive in these filters."
          />
        </ChartCard>
        <div className="flex min-w-0 flex-col gap-4">
          <ChartCard title="How it went" sub="everyone counted">
            <Pie parts={outcomeParts(pairs.map((p) => p.e))} unit="students" empty="Nobody in this drive yet." size={130} />
          </ChartCard>
          <ChartCard title="Answers to the invite">
            <Pie
              parts={[
                { key: 'yes', label: 'Accepted', color: SERIES[2], value: invitedPairs.filter((p) => p.e.response === 'ACCEPTED').length },
                { key: 'none', label: 'No answer yet', color: SERIES[3], value: invitedPairs.filter((p) => p.e.response === 'PENDING').length },
                { key: 'no', label: 'Declined', color: SERIES[4], value: invitedPairs.filter((p) => p.e.response === 'DECLINED').length },
              ]}
              unit="invited"
              empty="Nobody invited yet."
              size={130}
            />
          </ChartCard>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Round by round" sub="how each round went for those who took it" className="col-span-2 max-[1100px]:col-span-1">
          <StackedBars
            series={[
              { key: 'cleared', label: 'Cleared', color: SERIES[2] },
              { key: 'out', label: 'Not selected', color: SERIES[4] },
              { key: 'absent', label: 'Absent', color: SERIES[3] },
              { key: 'pending', label: 'Result not in yet', color: NEUTRAL },
            ]}
            rows={rounds.map((r) => ({ key: r.key, label: r.label, sub: r.sub, values: [r.values[1]!, r.values[2]!, r.values[3]!, r.values[0]! - r.values[1]! - r.values[2]! - r.values[3]!] }))}
            total="took part"
            empty="No round results recorded yet."
          />
        </ChartCard>
        <ChartCard title="Selected by department">
          <Pie parts={selectedByDept} unit="selected" empty="Nobody selected yet." size={140} donut={false} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-2 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Departments" sub="how it went for each">
          <StackedBars series={OUTCOME.map((o) => ({ key: o.key, label: o.label, color: o.color }))} rows={deptRows} total="students" empty="Nobody in this drive yet." />
        </ChartCard>
        <ChartCard title="CGPA and result" sub="those who attended">
          <DotPlot dots={dots} groups={OUTCOME.filter((o) => o.key !== 'stopped').map((o) => ({ key: o.key, label: o.label, color: o.color }))} empty="Nobody has attended yet." />
        </ChartCard>
      </div>

      <ChartCard title="Every candidate" sub={`${plural(pairs.length, 'student', 'students')} — click one to open them`}>
        <Table
          heads={['Student', 'Department', 'CGPA', 'Rounds', 'Result']}
          nums={[2]}
          minWidth={720}
          rows={candidates.map((p) => {
            const r = resultOf(p.e);
            return {
              key: p.x.userId,
              onClick: () => onStudent(p.x.userId),
              cells: [
                <Person key="n" x={p.x} />,
                <span key="d" className="flex flex-col">
                  <span>{deptOf(p.x)}</span>
                  <span className="text-12 text-ink-4">{p.x.batch}</span>
                </span>,
                p.x.cgpa != null ? p.x.cgpa.toFixed(2) : '—',
                <Rounds key="r" d={d} cells={p.e.cells} attended={p.e.attended} />,
                <span key="s" className="flex flex-col items-start gap-0.5">
                  <Status tone={r.tone}>{r.label}</Status>
                  {p.e.offer ? (
                    <span className="text-12 text-ink-3">
                      {p.e.offer.role || '—'}
                      {p.e.offer.ctc != null ? ` · ${lpa(p.e.offer.ctc)}` : ''}
                    </span>
                  ) : null}
                </span>,
              ],
            };
          })}
        />
      </ChartCard>
    </>
  );
}

// ───────────────────────────── One student ─────────────────────────────

/** The students worth going through: most offers, then rounds cleared, then CGPA. */
const topStudents = (xs: Student[]) => [...xs].sort((a, b) => b.offers.length - a.offers.length || b.roundsCleared - a.roundsCleared || (b.cgpa ?? 0) - (a.cgpa ?? 0) || a.name.localeCompare(b.name));

function StudentView({ x, students, ranked, driveById, onStudent, onDrive }: { x: Student; students: Student[]; ranked: Student[]; driveById: Map<string, Drive>; onStudent: (id: string) => void; onDrive: (id: string) => void }) {
  const mine = x.drives
    .filter(counted)
    .map((e) => ({ e, d: driveById.get(e.driveId) }))
    .filter((v): v is { e: DriveEntry; d: Drive } => !!v.d)
    .sort((a, b) => b.d.heldFrom.localeCompare(a.d.heldFrom));
  const n = (test: (v: (typeof mine)[number]) => boolean) => mine.filter(test).length;
  const best = packages(x.offers).high;
  const peers = students.filter((s) => s.departmentId === x.departmentId && s.batchId === x.batchId);
  const index = ranked.findIndex((s) => s.userId === x.userId);
  const reg = x.confirmed ? 'Confirmed by the PC' : x.verified ? 'Verified by the department' : x.registered ? 'Registered' : 'Not registered';

  // Against their classmates and the college: averages over the students in placement.
  const inPlacement = (xs: Student[]) => xs.filter((s) => standingOf(s) !== 'off');
  const avg = (xs: Student[], of: (s: Student) => number | null) => {
    const v = xs.map(of).filter((k): k is number => k != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  const attendedOf = (s: Student) => s.drives.filter((e) => e.attended).length;
  const clearOf = (s: Student) => (s.roundsAttended ? (s.roundsCleared / s.roundsAttended) * 100 : null);
  const P = inPlacement(peers);
  const A = inPlacement(students);
  const benchmarks = [
    { key: 'cgpa', label: 'CGPA', value: x.cgpa ?? 0, peers: avg(P, (s) => s.cgpa), all: avg(A, (s) => s.cgpa), max: 10, format: (v: number) => v.toFixed(2) },
    { key: 'eligible', label: 'Drives eligible', value: n((v) => v.e.eligible), peers: avg(P, (s) => s.drives.filter((e) => e.eligible).length), all: avg(A, (s) => s.drives.filter((e) => e.eligible).length), max: 0 },
    { key: 'attended', label: 'Drives attended', value: attendedOf(x), peers: avg(P, attendedOf), all: avg(A, attendedOf), max: 0 },
    { key: 'clear', label: 'Rounds cleared', value: clearOf(x) ?? 0, peers: avg(P, clearOf), all: avg(A, clearOf), max: 100, format: (v: number) => `${Math.round(v)}%` },
    { key: 'offers', label: 'Offers', value: x.offers.length, peers: avg(P, (s) => s.offers.length), all: avg(A, (s) => s.offers.length), max: 0 },
  ].map((b) => ({ ...b, max: b.max || Math.max(1, b.value, b.peers, b.all) * 1.15 }));

  const whyBars: ChartBar[] = groupBy(
    mine.filter((v) => !v.e.offer),
    (v) => reasonOf(v.e),
  )
    .map(([k, v]) => ({ key: k, label: k, value: v.length, note: `${pct(v.length, mine.length)}%`, tip: `${k}: ${plural(v.length, 'drive', 'drives')}` }))
    .sort((a, b) => b.value - a.value);
  const dots: Dot[] = peers
    .filter((s) => s.cgpa != null && standingOf(s) !== 'off' && standingOf(s) !== 'reg')
    .map((s) => ({ key: s.userId, value: s.cgpa!, group: standingOf(s), label: `${s.name} (${s.roll})`, mark: s.userId === x.userId }));
  const options: SearchOption[] = ranked.map((s) => ({ value: s.userId, label: s.name, hint: `${s.roll} · ${deptOf(s)} · ${s.batch}`, groups: [deptOf(s)] }));

  return (
    <>
      <Picker
        label="Student"
        value={x.userId}
        options={options}
        groups={[...new Set(ranked.map(deptOf))].sort()}
        onChange={onStudent}
        prev={index > 0 ? () => onStudent(ranked[index - 1]!.userId) : undefined}
        next={index < ranked.length - 1 ? () => onStudent(ranked[index + 1]!.userId) : undefined}
        position={`#${index + 1} of ${ranked.length} by record`}
      />
      <section className="flex flex-wrap items-center gap-4 rounded-12 border border-card bg-white p-4" aria-label="Student">
        <PersonPhoto name={x.name} src={x.image} size={48} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[17px] font-semibold text-ink">{x.name}</b>
          <span className="text-13 text-ink-3">
            <span className="font-mono">{x.roll}</span> · {deptOf(x)} · {x.degree}
            {x.section && x.section !== '—' ? ` · Section ${x.section}` : ''} · {x.batch}
          </span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-13">
          <Fact label="CGPA" value={x.cgpa != null ? x.cgpa.toFixed(2) : '—'} />
          <Fact label="Arrears" value={x.arrears != null ? String(x.arrears) : '—'} />
          <Fact label="Interest" value={x.interest === 'INTERESTED' ? 'Interested' : x.interest === 'NOT_INTERESTED' ? 'Not interested' : x.interest === 'NO_RESPONSE' ? 'No response' : 'Not in a season'} />
          <Fact label="Registration" value={reg} />
          <Status tone={STATUS_TONE[x.status]}>{STATUS_LABEL[x.status]}</Status>
        </span>
      </section>

      <StatTiles label="Their placement at a glance" className="grid-cols-5! max-[1100px]:grid-cols-3!">
        <StatTile index={0} tone="teal" icon="bag" label="Drives" value={mine.length} meta={`${n((v) => v.e.eligible)} eligible`} />
        <StatTile index={1} tone="indigo" icon="check" label="Accepted" value={n((v) => v.e.response === 'ACCEPTED')} meta={n((v) => v.e.response === 'DECLINED') ? `${n((v) => v.e.response === 'DECLINED')} declined` : undefined} />
        <StatTile index={2} tone="cyan" icon="history" label="Attended" value={n((v) => v.e.attended)} />
        <StatTile index={3} tone="slate" icon="chart" label="Rounds cleared" value={x.roundsCleared} ratio={x.roundsAttended ? x.roundsCleared / x.roundsAttended : 0} ratioLabel={`${x.roundsCleared} of ${x.roundsAttended} rounds`} />
        <StatTile index={4} tone="green" icon="sparkle" label="Offers" value={x.offers.length} meta={best != null ? `best ${lpa(best)}` : undefined} />
      </StatTiles>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Rounds cleared" sub="of the rounds they sat">
          <div className="flex flex-1 items-center justify-center py-2">
            <Gauge value={x.roundsCleared} of={x.roundsAttended} label={x.roundsAttended ? 'Cleared' : 'No rounds sat yet'} color={SERIES[0]} size={160} />
          </div>
        </ChartCard>
        <ChartCard title="How their drives went">
          <Pie parts={outcomeParts(mine.map((v) => v.e))} unit="drives" empty="No drives yet." size={140} />
        </ChartCard>
        <ChartCard title="Against others" sub={`${deptOf(x)} ${x.batch} · the college`}>
          <Benchmarks rows={benchmarks} peers={`${deptOf(x)} average`} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChartCard title="Every drive, round by round" sub="click one to open the drive" className="col-span-2 max-[1100px]:col-span-1">
          {mine.length ? (
            <ol className="relative flex flex-col">
              {mine.map(({ e, d }) => {
                const r = resultOf(e);
                const o = OUTCOME.find((k) => k.key === outcomeOf(e))!;
                return (
                  <li key={d.id}>
                    <button type="button" onClick={() => onDrive(d.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-8 px-2 py-2.5 text-left hover:bg-hover">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.color }} title={o.label} />
                      <span className="flex min-w-[200px] flex-1 flex-col">
                        <b className="text-13 font-medium text-ink">{d.company}</b>
                        <span className="text-12 text-ink-4">
                          {driveName(d)} · {d.duration}
                        </span>
                      </span>
                      <Rounds d={d} cells={e.cells} attended={e.attended} />
                      <span className="flex w-[230px] flex-col items-end gap-0.5 text-right">
                        <Status tone={r.tone}>{r.label}</Status>
                        {e.offer ? (
                          <span className="text-12 text-ink-3">
                            {e.offer.role || '—'}
                            {e.offer.ctc != null ? ` · ${lpa(e.offer.ctc)}` : ''}
                          </span>
                        ) : (
                          whyNot(e) && whyNot(e)!.toLowerCase() !== r.label.toLowerCase() && <span className="text-12 text-ink-3">{whyNot(e)}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : (
            <ChartEmpty>No drives for {x.name} yet.</ChartEmpty>
          )}
        </ChartCard>
        <ChartCard title="Why not selected" sub="their other drives, by reason">
          <HBars items={whyBars} empty={x.offers.length ? 'Selected in every drive they took.' : 'No drives yet.'} />
        </ChartCard>
      </div>

      <ChartCard title="Among their classmates" sub={`${deptOf(x)} · ${x.batch} — CGPA and result, ${x.name.split(' ')[0]} ringed`}>
        <DotPlot dots={dots} groups={STANDING.filter((s) => s.key !== 'off' && s.key !== 'reg').map((s) => ({ key: s.key, label: s.label, color: s.color }))} empty="No CGPA recorded for this class." />
      </ChartCard>
    </>
  );
}

// ───────────────────────────── Compare ─────────────────────────────

const NOUN: Record<CompareKind, [string, string]> = { students: ['student', 'students'], drives: ['drive', 'drives'], companies: ['company', 'companies'] };

function CompareView({ kind, onKind, picked, onPick, options, children }: { kind: CompareKind; onKind: (k: CompareKind) => void; picked: string[]; onPick: (v: string[]) => void; options: MultiOption[]; children: ReactNode }) {
  const [, many] = NOUN[kind];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-12 border border-card bg-white p-3">
        <span className="text-13 font-medium text-ink-2">Compare</span>
        <div role="radiogroup" aria-label="Compare" className="inline-flex h-[30px] items-center gap-0.5 rounded-8 border border-hairline bg-white p-0.5">
          {(Object.keys(NOUN) as CompareKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => onKind(k)} className={cx('h-full rounded-6 px-3 text-12 font-medium capitalize transition-colors', kind === k ? 'bg-ink text-white' : 'text-ink-3 hover:bg-shell hover:text-ink')}>
              {NOUN[k][1]}
            </button>
          ))}
        </div>
        <div className="w-[320px] max-w-full">
          <MultiSelect icon={kind === 'students' ? 'person' : kind === 'drives' ? 'bag' : 'building'} label={`Pick ${many}`} allLabel={`Pick 2–${COMPARE_MAX} ${many}`} options={options} value={picked} onChange={onPick} searchable max={COMPARE_MAX} panelWidth={340} className="min-w-0" />
        </div>
        {picked.length > 0 && (
          <button type="button" onClick={() => onPick([])} className="inline-flex h-[26px] items-center gap-1 rounded-7 px-2 text-12 font-medium text-link hover:bg-shell">
            <Icon name="x" size={12} />
            Clear
          </button>
        )}
      </div>
      {picked.length ? (
        children
      ) : (
        <ChartCard title={`No ${many} picked`}>
          <ChartEmpty>
            Pick 2 to {COMPARE_MAX} {many} above to see them side by side.
          </ChartEmpty>
        </ChartCard>
      )}
    </>
  );
}

// ───────────────────────────── Pieces ─────────────────────────────

function StudentTable({ students, onStudent }: { students: Student[]; onStudent: (id: string) => void }) {
  return (
    <Table
      heads={['Student', 'Department', 'CGPA', 'Attended', 'Rounds cleared', 'Offers', 'Best package', 'Status']}
      nums={[2, 3, 4, 5, 6]}
      rows={students.map((x) => {
        const best = packages(x.offers).high;
        return {
          key: x.userId,
          onClick: () => onStudent(x.userId),
          cells: [
            <Person key="n" x={x} />,
            <span key="d" className="flex flex-col">
              <span>{deptOf(x)}</span>
              <span className="text-12 text-ink-4">{x.batch}</span>
            </span>,
            x.cgpa != null ? x.cgpa.toFixed(2) : '—',
            fmt.int(x.drives.filter((e) => e.attended).length),
            `${x.roundsCleared} of ${x.roundsAttended}`,
            <b key="o" className={cx('font-semibold', x.offers.length ? 'text-accent-ink' : 'text-ink-4')}>{fmt.int(x.offers.length)}</b>,
            best != null ? lpa(best) : '—',
            <Status key="s" tone={STATUS_TONE[x.status]}>{STATUS_LABEL[x.status]}</Status>,
          ],
        };
      })}
    />
  );
}

const Person = ({ x }: { x: Student }) => (
  <span className="flex items-center gap-2.5">
    <PersonPhoto name={x.name} src={x.image} size={32} />
    <span className="flex flex-col">
      <b className="font-medium text-ink">{x.name}</b>
      <span className="font-mono text-12 text-ink-4">{x.roll}</span>
    </span>
  </span>
);

/** A drive's rounds as dots: cleared, went out, absent, not taken — each says which round on hover. */
function Rounds({ d, cells, attended }: { d: Drive; cells: string[]; attended: boolean }) {
  if (!d.rounds.length) return <span className="text-12 text-ink-4">No rounds yet</span>;
  const look = (c: string | undefined) =>
    !attended || !c || c === 'NOT_PARTICIPATED'
      ? { style: { border: '1px dashed var(--color-ink-5)' }, label: 'not taken' }
      : c === 'SELECTED'
        ? { style: { background: SERIES[2] }, label: 'cleared' }
        : c === 'NOT_SELECTED'
          ? { style: { background: SERIES[4] }, label: 'not selected' }
          : c === 'NOT_ATTENDED'
            ? { style: { background: SERIES[3] }, label: 'absent' }
            : { style: { border: '1px solid var(--color-ink-5)', background: 'var(--color-shell)' }, label: 'not updated yet' };
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={d.rounds.map((r, i) => `Round ${r.no} ${r.name}: ${look(cells[i]).label}`).join(', ')}>
      {d.rounds.map((r, i) => {
        const l = look(cells[i]);
        return (
          <span key={r.no} title={`Round ${r.no} · ${r.name}: ${l.label}`} className="flex flex-col items-center gap-0.5">
            <span className="h-3.5 w-3.5 rounded-full" style={l.style} />
            <span className="text-[10px] text-ink-4">R{r.no}</span>
          </span>
        );
      })}
    </span>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <span className="flex flex-col">
    <span className="text-11 text-ink-4">{label}</span>
    <b className="font-medium text-ink">{value}</b>
  </span>
);
