'use client';

/**
 * Placement → Reports: every placement report in one place — Batch summary · Students · Registrations · Participation ·
 * Drives · Companies. Related reports share a tab: Drives = Drive list · Drive candidates · Round-wise results;
 * Companies = Company-wise results · Company history · Company list. "Year" is the passing-out batch everywhere. Each
 * report: related filters, Generate report, the table, then Preview to pick columns, print or download. Registrations,
 * Participation and the drive / company lists are the same reports as on their own pages, shown only to people who may
 * see that data. A count in Batch summary or Company-wise results opens those students in the Students tab.
 */
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PageBar } from '@/components/shell/PageBar';
import { PageTabs } from '@/components/placement/PageTabs';
import type { IconName } from '@/lib/icons';
import { useCan } from '@/lib/session';
import { BatchSummary } from './BatchSummary';
import { CompaniesReports, DrivesReports, RegistrationsReports, type CompaniesKind, type DrivesKind } from './HubReports';
import { ParticipationReport } from './ParticipationReport';
import { StudentsReport } from './StudentsReport';
import type { StudentFilters } from './data';
import styles from './reports.module.css';

type Tab = 'batch' | 'students' | 'registrations' | 'participation' | 'drives' | 'companies';
/** Tabs in order, with who may see each (the page itself needs Reports → View). */
const TAB_LIST: Array<{ value: Tab; label: string; icon: IconName; perm?: string }> = [
  { value: 'batch', label: 'Batch summary', icon: 'chart' },
  { value: 'students', label: 'Students', icon: 'person' },
  { value: 'registrations', label: 'Registrations', icon: 'file', perm: 'placement.registration.view' },
  { value: 'participation', label: 'Participation', icon: 'check', perm: 'placement.participation.view' },
  { value: 'drives', label: 'Drives', icon: 'bag' },
  { value: 'companies', label: 'Companies', icon: 'building' },
];
/** Older links (?tab=rounds / history / directory) open the tab those reports now live in. */
const MOVED: Record<string, { tab: Tab; sub: string }> = {
  rounds: { tab: 'drives', sub: 'rounds' },
  history: { tab: 'companies', sub: 'history' },
  directory: { tab: 'companies', sub: 'list' },
};

export function ReportsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const can = useCan();
  const tabs = useMemo(() => TAB_LIST.filter((t) => !t.perm || can(t.perm)), [can]);
  const asked = params.get('tab');
  const moved = asked ? MOVED[asked] : undefined;
  const [tab, setTabState] = useState<Tab>(() => (TAB_LIST.some((t) => t.value === asked) ? (asked as Tab) : (moved?.tab ?? 'batch')));
  // Tabs keep their filters and report while you switch; each is drawn once it's been opened.
  const [seen, setSeen] = useState<Set<Tab>>(() => new Set([tab]));
  // A count clicked elsewhere: the Students tab opens with those filters and the report already generated.
  const [preset, setPreset] = useState<{ n: number; f: Partial<StudentFilters> } | null>(null);
  const setTab = (t: Tab) => {
    setTabState(t);
    setSeen((cur) => new Set(cur).add(t));
    router.replace(t === 'batch' ? pathname : `${pathname}?tab=${t}`, { scroll: false });
  };
  const openStudents = (f: Partial<StudentFilters>) => {
    setPreset((cur) => ({ n: (cur?.n ?? 0) + 1, f }));
    setTab('students');
  };
  const allowed = (t: Tab) => tabs.some((x) => x.value === t);

  return (
    <div className={styles.page}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Reports']} />
      <PageTabs label="Reports" value={tab} onChange={setTab} items={tabs.map(({ value, label, icon }) => ({ value, label, icon }))} />
      <div className={styles.content}>
        {seen.has('batch') && <div role="tabpanel" aria-label="Batch summary" hidden={tab !== 'batch'}><BatchSummary onOpenStudents={openStudents} /></div>}
        {seen.has('students') && <div role="tabpanel" aria-label="Students" hidden={tab !== 'students'}><StudentsReport key={preset?.n ?? 0} preset={preset?.f} /></div>}
        {seen.has('registrations') && allowed('registrations') && <div role="tabpanel" aria-label="Registrations" hidden={tab !== 'registrations'}><RegistrationsReports /></div>}
        {seen.has('participation') && allowed('participation') && <div role="tabpanel" aria-label="Participation" hidden={tab !== 'participation'}><ParticipationReport /></div>}
        {seen.has('drives') && <div role="tabpanel" aria-label="Drives" hidden={tab !== 'drives'}><DrivesReports initial={moved?.tab === 'drives' ? (moved.sub as DrivesKind) : undefined} /></div>}
        {seen.has('companies') && <div role="tabpanel" aria-label="Companies" hidden={tab !== 'companies'}><CompaniesReports initial={moved?.tab === 'companies' ? (moved.sub as CompaniesKind) : undefined} onOpenStudents={openStudents} /></div>}
      </div>
    </div>
  );
}
