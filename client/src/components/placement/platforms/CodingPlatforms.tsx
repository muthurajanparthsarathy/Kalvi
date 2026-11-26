'use client';

/**
 * Placement → Coding platforms: the students' coding profiles alone, on three tabs. Dashboard: every student as charts,
 * with no filters; click a slice or a bar and Student analytics opens with those students. Student analytics: every
 * filter, the numbers for the students they leave, and the list. Report: the same filters, generated like every
 * other report, then Preview to pick columns, print or download. Filter rows are the Reports page's; the coding row is
 * the drive candidates' own filters with a score for each platform added.
 */
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ErrorState, MultiSelect, Skeleton, type MultiOption } from '@/components/ui';
import { CodingFilters } from '@/components/placement/drives/workspace/CodingFilters';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PageTabs } from '@/components/placement/PageTabs';
import { FilterRows } from '@/components/placement/reports/Frame';
import { BATCH_GROUPS, classOptions, useReportOptions, useStructure } from '@/components/placement/reports/data';
import reports from '@/components/placement/reports/reports.module.css';
import { keepPicked, narrow, optionsFrom } from '@/components/reports/facets';
import { PageBar } from '@/components/shell/PageBar';
import { CodingDashboard } from './Dashboard';
import { CodingReport } from './Report';
import { StudentAnalytics } from './Students';
import { filterWords, languagesOf, matcher, NO_FILTERS, PROFILE_LABEL, PROFILE_ORDER, RECENCY_LABEL, RECENCY_ORDER, recencyOf, profileState, useCodingData, type CodingGroup, type CodingStudent, type FilterKey, type Filters } from './data';
import styles from './platforms.module.css';

type Tab = 'dashboard' | 'students' | 'report';
const TABS: Tab[] = ['dashboard', 'students', 'report'];

export function CodingPlatforms() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTabState] = useState<Tab>(() => TABS.find((t) => t === params.get('tab')) ?? 'dashboard');
  const setTab = (t: Tab) => {
    setTabState(t);
    router.replace(t === 'dashboard' ? pathname : `${pathname}?tab=${t}`, { scroll: false });
  };

  const data = useCodingData();
  const structure = useStructure();
  const opts = useReportOptions();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  // What the shown report was generated with; filters changed since then wait for Update report.
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const generate = (next: Filters = f) => {
    setF(next);
    setApplied(next);
    setGeneratedAt(new Date());
  };
  // From the dashboard: just these students, whatever was picked before.
  const openStudents = (patch: Partial<Filters>) => {
    setF((cur) => ({ ...NO_FILTERS, groupBy: cur.groupBy, ...patch }));
    setTab('students');
  };

  const everyone = useMemo(() => data.data?.students ?? [], [data.data]);
  const now = useMemo(() => (data.data ? Date.parse(data.data.generatedAt) : 0), [data.data]);
  const match = useMemo(() => matcher(f, now), [f, now]);
  const kept = useMemo(() => everyone.filter((x) => match(x)), [everyone, match]);
  // Who the coding filters choose from.
  const people = useMemo(() => everyone.filter((x) => match(x, 'coding')), [everyone, match]);

  // Related filters: each lists what the others leave, counted.
  const counts = useMemo(() => {
    const count = (key: FilterKey, values: (x: CodingStudent) => string | string[]) => {
      const out = new Map<string, number>();
      for (const x of everyone) {
        if (!match(x, key)) continue;
        for (const v of ([] as string[]).concat(values(x))) if (v) out.set(v, (out.get(v) ?? 0) + 1);
      }
      return out;
    };
    return {
      batches: count('batches', (x) => x.batchId),
      degrees: count('degrees', (x) => x.degreeId),
      departments: count('departments', (x) => x.departmentId),
      sections: count('sections', (x) => x.sectionId),
      rolls: count('rolls', (x) => x.roll),
      profiles: count('profiles', (x) => profileState(x, f.coding.sites)),
      recency: count('recency', (x) => recencyOf(x, now)),
      languages: count('languages', languagesOf),
    };
  }, [everyone, match, f.coding.sites, now]);
  const base = classOptions(structure.data, opts.data, f);
  const o = data.data
    ? { batches: narrow(base.batches, counts.batches, f.batches), degrees: narrow(base.degrees, counts.degrees, f.degrees), departments: narrow(base.departments, counts.departments, f.departments), sections: narrow(base.sections, counts.sections, f.sections) }
    : base;
  const allRolls = useMemo<MultiOption[]>(() => everyone.filter((x) => x.roll).sort((p, q) => p.roll.localeCompare(q.roll, undefined, { numeric: true })).map((x) => ({ value: x.roll, label: x.roll, hint: x.name })), [everyone]);
  const rollOptions = narrow(allRolls, counts.rolls, f.rolls);
  const profileOptions: MultiOption[] = PROFILE_ORDER.map((v) => ({ value: v, label: PROFILE_LABEL[v], count: counts.profiles.get(v) ?? 0 }));
  const recencyOptions: MultiOption[] = RECENCY_ORDER.map((v) => ({ value: v, label: RECENCY_LABEL[v], count: counts.recency.get(v) ?? 0 }));
  const languageOptions = keepPicked(optionsFrom(counts.languages), f.languages);

  const { groupBy: _picked, ...chosen } = f;
  const { groupBy: _none, ...none } = NO_FILTERS;
  const filtering = JSON.stringify(chosen) !== JSON.stringify(none);
  const reset = () => setF((cur) => ({ ...NO_FILTERS, groupBy: cur.groupBy }));

  const codingRow = {
    label: 'Coding',
    content: (
      <>
        <CodingFilters people={people} value={f.coding} onChange={set('coding')} platformPage className={styles.inline} />
        <MultiSelect icon="check" label="Profile status" allLabel="All profile statuses" options={profileOptions} value={f.profiles} onChange={set('profiles')} panelWidth={280} />
        <MultiSelect icon="clock" label="Last solved" allLabel="Any last solved" options={recencyOptions} value={f.recency} onChange={set('recency')} panelWidth={280} />
        <MultiSelect icon="tag" label="Language" allLabel="All languages" options={languageOptions} value={f.languages} onChange={set('languages')} searchable empty="No languages in these filters" />
      </>
    ),
  };
  const studentsRow = {
    label: 'Students',
    content: (
      <>
        <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={o.batches} groups={BATCH_GROUPS} value={f.batches} onChange={set('batches')} />
        <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={o.degrees} value={f.degrees} onChange={set('degrees')} />
        <MultiSelect icon="building" label="Department" allLabel="All departments" options={o.departments} value={f.departments} onChange={set('departments')} searchable />
        <MultiSelect icon="columns" label="Section" allLabel="All sections" options={o.sections} value={f.sections} onChange={set('sections')} />
        <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={f.rolls} onChange={set('rolls')} searchable empty={data.data ? 'No students in these filters' : 'Loading students…'} />
        {tab === 'report' && (
          <ToolbarSelect icon="columns" label="Group the report" value={f.groupBy} onChange={(v) => set('groupBy')(v as CodingGroup)}>
            <option value="department">Group by department</option>
            <option value="section">Group by section</option>
            <option value="batch">Group by batch</option>
            <option value="degree">Group by degree</option>
            <option value="none">No grouping</option>
          </ToolbarSelect>
        )}
      </>
    ),
  };
  const filterRows = <FilterRows rows={tab === 'students' ? [studentsRow, codingRow] : [codingRow, studentsRow]} />;

  return (
    <div className={reports.page}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Coding platforms']} />
      <PageTabs
        label="Coding platforms"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'dashboard', label: 'Dashboard', icon: 'chart' },
          { value: 'students', label: 'Student analytics', icon: 'person' },
          { value: 'report', label: 'Report', icon: 'file' },
        ]}
      />
      <div className={reports.content}>
        <section className={reports.panel} aria-label="Coding platforms">
          {data.isError ? (
            <ErrorState message={(data.error as Error).message} onRetry={() => data.refetch()} />
          ) : tab === 'report' ? (
            <>
              {filterRows}
              <CodingReport data={data.data} loading={data.isLoading} f={f} applied={applied} generatedAt={generatedAt} filtering={filtering} now={now} structure={structure.data} onReset={reset} onGenerate={() => generate()} />
            </>
          ) : !data.data ? (
            <div className={reports.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
          ) : tab === 'students' ? (
            <StudentAnalytics kept={kept} total={everyone.length} f={f} words={filterWords(f, structure.data)} filters={filterRows} now={now} weekStarts={data.data.weekStarts} onReset={reset} />
          ) : (
            <CodingDashboard everyone={everyone} now={now} weekStarts={data.data.weekStarts} onOpen={openStudents} />
          )}
        </section>
      </div>
    </div>
  );
}
