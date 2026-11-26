'use client';

/**
 * Drive workspace (requirements §9–10): identity row, then
 *   Overview · All candidates · Finalized candidates · Round schedule · Update round results · Final results · Report.
 * (`?tab=view` is Final results; Report builds a results report from any combination of filters.)
 * Student response and staff approval are separate columns; round outcomes are separate again. The header and tabs
 * stay put — only the area below them scrolls. `?tab=` picks the tab; `?f=` presets its filter (or the round).
 * Edit drive opens in a panel over the sidebar (`?edit=` opens it from other pages, on that section); the page sits beside
 * it and the candidate list shows what the unsaved criteria would do.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { Button, Dialog, Drawer, ErrorState, Notice, Skeleton, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { PageTabs, type PageTab } from '@/components/placement/PageTabs';
import { RowMenu, RowMenuButton, RowMenuLink } from '@/components/placement/ListControls';
import { DriveForm } from '@/components/placement/drives/DriveForm';
import { Candidates } from '@/components/placement/drives/workspace/Candidates';
import { Overview } from '@/components/placement/drives/workspace/Overview';
import { RoundSchedule } from '@/components/placement/drives/workspace/RoundSchedule';
import { ResultsReport } from '@/components/placement/drives/workspace/ResultsReport';
import { UpdateResults } from '@/components/placement/drives/workspace/UpdateResults';
import { ViewResults } from '@/components/placement/drives/workspace/ViewResults';
import { useDriveCandidates, type WorkspaceTab } from '@/components/placement/drives/workspace/shared';
import styles from '@/components/placement/drives/workspace/workspace.module.css';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DRIVE_STATUS_LABEL, type Candidate, type DriveDetail, type DriveStatus, type Preview } from '@/lib/placementDrives';
import { CompanyAvatar } from '../../companies/CompanyAvatar';

const TABS: WorkspaceTab[] = ['overview', 'candidates', 'finalized', 'schedule', 'results', 'view', 'report'];
/** These lists are about responses and approvals, so they belong to Finalized candidates (older links say candidates). */
const FINALIZED_PRESETS = ['accepted', 'waiting', 'declined', 'approved', 'rejected', 'flagged'];
const pillTone: Record<DriveStatus, string> = { UPCOMING: styles.pillUpcoming!, ONGOING: styles.pillOngoing!, COMPLETED: styles.pillCompleted! };

/** The candidates as they'd be with the unsaved criteria. */
function withChanges(list: Candidate[], changes: NonNullable<Preview['changes']>) {
  const changed = new Map(changes.map((c) => [c.userId, c]));
  return list.map((x) => ({ ...x, ...changed.get(x.userId) }));
}

function Workspace() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const toast = useToast();
  const preset = params.get('f');
  // The old Student status tab (?tab=status) now opens All candidates.
  const wanted = params.get('tab') === 'status' ? 'candidates' : params.get('tab');
  const asked = (wanted === 'candidates' && preset && FINALIZED_PRESETS.includes(preset) ? 'finalized' : wanted) as WorkspaceTab | null;
  const tab: WorkspaceTab = asked && TABS.includes(asked) ? asked : 'overview';
  const q = useQuery({ queryKey: ['placement', 'drives', 'detail', id], queryFn: () => api.get<DriveDetail>(`/placement/drives/${id}`) });
  const candidates = useDriveCandidates(id);
  const [unsaved, setUnsaved] = useState(0);
  const [leaveTo, setLeaveTo] = useState<{ tab: WorkspaceTab; preset?: string } | null>(null);
  const go = (t: WorkspaceTab, p?: string) => router.replace(`${pathname}?tab=${t}${p ? `&f=${encodeURIComponent(p)}` : ''}`, { scroll: false });
  // Unsaved round results ask before the tab changes.
  const open = (t: WorkspaceTab, p?: string) => (tab === 'results' && unsaved > 0 && t !== 'results' ? setLeaveTo({ tab: t, preset: p }) : go(t, p));
  // Edit drive: the section its panel opens on, and what its unsaved criteria would do to the list.
  const [editStep, setEditStep] = useState(() => Number(params.get('edit')) || null);
  const [draft, setDraft] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);
  const listed = useMemo(() => (draft?.changes?.length && candidates.data ? withChanges(candidates.data, draft.changes) : candidates.data), [candidates.data, draft]);
  const stopEdit = () => {
    setEditStep(null);
    setSaving(false);
    // Opened from a link: a reload shouldn't open it again.
    if (params.has('edit')) go(tab, preset ?? undefined);
  };
  const d = q.data;
  const crumbs = [{ label: 'Placement', href: '/placement' }, { label: 'Drives', href: '/placement/drives' }, d?.company ?? '…'];

  if (q.isError) {
    return (
      <div className={styles.screen}>
        <PageBar crumbs={crumbs} />
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      </div>
    );
  }
  if (!d) {
    return (
      <div className={styles.screen} aria-busy="true" aria-label="Loading drive">
        <PageBar crumbs={crumbs} />
        <div className={styles.head}>
          <Skeleton w={40} h={40} className="rounded-10!" />
          <div className={styles.headText}><Skeleton w={220} h={14} /><Skeleton w={380} h={10} /></div>
        </div>
        <div className="flex gap-6 border-b border-line px-6 pb-3">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} w={90} h={10} />)}</div>
        <div className="grid grid-cols-4 gap-2.5 px-6 py-5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={58} className="rounded-12!" />)}</div>
      </div>
    );
  }

  const editable = d.can.edit && d.hub;
  const editing = editable && editStep != null;
  const list = { ...candidates, data: listed } as typeof candidates;
  const tabs: Array<PageTab<WorkspaceTab>> = [
    { value: 'overview', label: 'Overview', icon: 'eye' },
    { value: 'candidates', label: 'All candidates', icon: 'user', count: d.counts.evaluated },
    { value: 'finalized', label: 'Finalized candidates', icon: 'check', count: d.counts.finalized },
    { value: 'schedule', label: 'Round schedule', icon: 'calendar', count: d.rounds.length },
    { value: 'results', label: 'Update round results', icon: 'edit' },
    { value: 'view', label: 'Final results', icon: 'chart' },
    { value: 'report', label: 'Report', icon: 'file' },
  ];

  return (
    <div className={cx(styles.screen, editing && styles.screenEditing)}>
      <PageBar crumbs={crumbs} />
      <header className={styles.head}>
        <CompanyAvatar company={{ name: d.company, logoUrl: d.logoUrl }} size={40} />
        <div className={styles.headText}>
          <div className={styles.titleRow}>
            <h1 className={styles.title} title={d.company}>{d.company}</h1>
            <span className={cx(styles.pill, pillTone[d.status])}>{DRIVE_STATUS_LABEL[d.status]}</span>
          </div>
          <div className={styles.meta}>
            <span className={styles.metaItem}><code>{d.code}</code></span>
            {d.role && <span className={styles.metaItem} title="Job roles"><Icon name="bag" size={12} />{d.role}</span>}
            {d.package && <span className={styles.metaItem} title="Package"><Icon name="tag" size={12} />{d.package}</span>}
            <span className={styles.metaItem}><Icon name="calendar" size={12} />{d.duration}</span>
            {d.location && <span className={styles.metaItem}><Icon name="pin" size={12} />{d.location}</span>}
            {(d.mode || d.type) && <span className={styles.metaItem}><Icon name="globe" size={12} />{[d.mode, d.type].filter(Boolean).join(' · ')}</span>}
          </div>
        </div>
        {!editing && (
          <div className={styles.headActions}>
            {editable && <Button variant="primary" icon="filter" onClick={() => setEditStep(2)}>Edit eligibility</Button>}
            {(d.companyId || editable) && (
              <RowMenu label="More drive actions">
                {(close) => (
                  <>
                    {editable && <RowMenuButton icon="edit" onClick={() => (close(), setEditStep(1))}>Edit drive</RowMenuButton>}
                    {d.companyId && <RowMenuLink href={`/placement/companies/${d.companyId}`} icon="building" onClick={close}>Company profile</RowMenuLink>}
                  </>
                )}
              </RowMenu>
            )}
          </div>
        )}
      </header>
      {!d.hub && <Notice tone="info" className={styles.notice}>This drive was added before the Placement Hub form, so it has no eligibility criteria or rounds. Create a new drive to choose students and mail them.</Notice>}
      <PageTabs label="Drive workspace" value={tab} onChange={(t) => open(t)} items={tabs} />

      <div key={tab} className={styles.body} role="tabpanel" aria-label={tabs.find((t) => t.value === tab)?.label}>
        {tab === 'overview' && <Overview d={d} candidates={candidates.data} onOpen={open} onEdit={setEditStep} />}
        {tab === 'candidates' && <Candidates key={preset ?? ''} d={d} list={list} preset={preset} editing={editing} draft={draft} onOpen={open} />}
        {tab === 'finalized' && <Candidates key={preset ?? ''} view="finalized" d={d} list={list} preset={preset} editing={editing} onOpen={open} />}
        {tab === 'schedule' && <RoundSchedule d={d} onOpen={open} />}
        {tab === 'results' && <UpdateResults key={preset ?? ''} d={d} initialRound={preset ? Number(preset) : undefined} onDirtyChange={setUnsaved} />}
        {tab === 'view' && <ViewResults key={preset ?? ''} d={d} preset={preset} />}
        {tab === 'report' && <ResultsReport d={d} />}
      </div>

      {editing && (
        // Closing during a save wouldn't stop it, and the page would still show the old drive, so it stays open.
        <Drawer open side="left" beside width="var(--drive-panel)" title={editStep === 2 ? 'Edit eligibility' : 'Edit drive'} subtitle={d.company} confirmDiscard={!saving} onClose={() => !saving && (setDraft(null), stopEdit())}>
          <DriveForm
            panel
            initial={d}
            startStep={editStep}
            onPreview={setDraft}
            onSaving={setSaving}
            onCancel={() => (setDraft(null), stopEdit())}
            onSaved={(r) => {
              toast({ message: r.criteriaChanged ? `Saved · ${r.drive.counts.eligible} eligible${r.result.flagged ? ` · ${r.result.flagged} flagged for review` : ''}` : 'Drive saved' });
              // What was saved, right away: Edit drive reads this copy, and the refetch below takes seconds.
              qc.setQueryData(['placement', 'drives', 'detail', id], r.drive);
              stopEdit();
              // The preview stays on the list until the saved one arrives, so the old students don't flash back.
              void qc.invalidateQueries({ queryKey: ['placement', 'drives'] }).finally(() => setDraft(null));
              if (r.criteriaChanged && tab !== 'candidates') open('candidates');
            }}
          />
        </Drawer>
      )}

      <Dialog
        open={!!leaveTo}
        onClose={() => setLeaveTo(null)}
        title={`Leave with ${fmt.int(unsaved)} unsaved result${unsaved === 1 ? '' : 's'}?`}
        description="The results you marked in this round haven’t been saved. Stay and save them, or leave and lose them."
        footer={
          <>
            <Button onClick={() => setLeaveTo(null)}>Stay</Button>
            <Button variant="danger" onClick={() => (leaveTo && go(leaveTo.tab, leaveTo.preset), setLeaveTo(null))}>Leave without saving</Button>
          </>
        }
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Workspace />
    </Suspense>
  );
}
