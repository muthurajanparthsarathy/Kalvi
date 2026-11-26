'use client';

/**
 * Activity — everything logged at one college, for the Super Admin: what its own people did (the rows its Logs page
 * reads) and what the Kalvi team did to it. Filters: search, module, action and person; Report opens every match in
 * the shared Preview & print. A row opens what changed.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { printable, type PrintColumn } from '@/components/lms/printable';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { Button, Dialog, ErrorState, KV, Pager, SearchInput, Table, useToast, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { CollegeActivity } from '@/lib/platform';
import { SingleSelect } from '../CollegeFilters';

type Row = CollegeActivity['items'][number];
/** What the Report reads: every entry the filters match (GET …/activity/report). */
type ActivityReport = { college: { name: string; shortName: string | null; code: string }; total: number; items: Array<Omit<Row, 'before' | 'after'>> };

/** The Report's columns: the table's, in its order, then Source and IP (off until ticked in Fields). */
const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'name', label: 'Name', w: 1.6 },
  { key: 'module', label: 'Module' },
  { key: 'action', label: 'Action' },
  { key: 'details', label: 'Details', w: 3 },
  { key: 'at', label: 'Created At', w: 1.4 },
  { key: 'source', label: 'Source', w: 0.8 },
  { key: 'ip', label: 'IP' },
];
const OFF_BY_DEFAULT = ['source', 'ip'];

const ACTION: Record<string, { label: string; tone: string }> = {
  create: { label: 'Added', tone: 'bg-ok-wash/60 text-ok' },
  update: { label: 'Changed', tone: 'bg-ask-wash text-ask' },
  delete: { label: 'Removed', tone: 'bg-danger-wash text-danger' },
  sign_in: { label: 'Signed in', tone: 'bg-accent-row text-accent-ink' },
  sign_out: { label: 'Signed out', tone: 'bg-shell text-ink-2' },
};
const actionOf = (a: string) => ACTION[a] ?? { label: a.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()), tone: 'bg-shell text-ink-2' };

export function ActivityTab({ id }: { id: string }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [actor, setActor] = useState('');
  const [module, setModule] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Row | null>(null);
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  const [reporting, setReporting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [dq, actor, module, action]);

  const filters = { q: dq || undefined, actorId: actor || undefined, module: module || undefined, action: action || undefined };
  const query = { ...filters, page, pageSize: 50 };
  const list = useQuery({ queryKey: ['platform', 'college', id, 'activity', query], queryFn: () => api.get<CollegeActivity>(`/platform/colleges/${id}/activity`, query), placeholderData: keepPreviousData });
  const d = list.data;
  const filtering = !!(dq || actor || module || action);
  const moduleLabel = (key: string) => d?.modules.find((m) => m.key === key)?.label ?? (key === 'core' ? 'Institution' : key);

  // Report: every entry the filters match (not just this page), in the shared Preview & print — letterhead, Fields,
  // Layout, Excel, PDF and Print, as every Kalvi report has them.
  const openReport = async () => {
    setReporting(true);
    try {
      const r = await api.get<ActivityReport>(`/platform/colleges/${id}/activity/report`, filters);
      const out = printable({
        id: 'platform-college-activity',
        title: 'Activity report',
        columns: REPORT_COLUMNS,
        rows: r.items.map((it, i) => ({
          sno: i + 1,
          name: it.role ? `${it.who} · ${it.role}` : it.who,
          module: moduleLabel(it.module),
          action: actionOf(it.action).label,
          details: it.summary,
          at: `${fmt.date(it.at)}, ${fmt.time12(it.at)}`,
          source: it.source.replace(/_/g, ' '),
          ip: it.ip ?? '—',
        })),
        filters: [
          r.college.name,
          dq && `Search "${dq}"`,
          module && `Module: ${moduleLabel(module)}`,
          action && `Action: ${actionOf(action).label}`,
          actor && `Person: ${d?.actors.find((a) => a.id === actor)?.name ?? 'one person'}`,
        ]
          .filter(Boolean)
          .join(' · '),
        counts: r.items.length < r.total ? `${fmt.int(r.items.length)} of ${fmt.int(r.total)} entries` : `${fmt.int(r.total)} ${r.total === 1 ? 'entry' : 'entries'}`,
        filename: 'activity-report',
        rowNoun: ['entry', 'entries'],
        empty: 'No activity matches these filters.',
        meta: 'Platform console',
        signatory: 'Authorised signatory',
      });
      out.spec.fields = out.spec.fields.map((f) => (OFF_BY_DEFAULT.includes(f.key) ? { ...f, on: false } : f));
      setPrint(out);
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setReporting(false);
    }
  };

  // S.No runs on across pages, as on the Colleges list.
  const start = d ? (d.page - 1) * d.pageSize : 0;
  const columns: Column<Row>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{start + (d?.items.indexOf(r) ?? 0) + 1}</span> },
    {
      key: 'who',
      header: 'Name',
      width: 'minmax(0,1.2fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.who}</span>
          {r.role && <span className="truncate text-115 text-ink-3">{r.role}</span>}
        </span>
      ),
    },
    // Name, its category (Module), the short label (Action), the long text (Details), and Created At last.
    { key: 'module', header: 'Module', width: '110px', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2">{moduleLabel(r.module)}</span> },
    {
      key: 'action',
      header: 'Action',
      width: '110px',
      render: (r) => {
        const a = actionOf(r.action);
        return <span className={cx('inline-flex h-5 max-w-full items-center truncate rounded-full px-2 text-115 font-medium', a.tone)}>{a.label}</span>;
      },
    },
    { key: 'what', header: 'Details', width: 'minmax(0,2.4fr)', render: (r) => <span className="truncate">{r.summary}</span> },
    { key: 'when', header: 'Created At', width: '140px', render: (r) => <span className="text-125 text-ink-3">{fmt.dayTime(r.at)}</span> },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* One line, edge to edge like the table below: search, then the dropdowns sharing the rest (each list as wide as its field). */}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} label="Search activity" placeholder="Search person or change" className="h-9! min-w-[200px] flex-[2] rounded-8! bg-white px-3!" />
        <SingleSelect label="Module" options={[['', 'All modules'], ...(d?.modules ?? []).map((m) => [m.key, m.label] as const)]} value={module} onChange={setModule} fill matchField />
        <SingleSelect label="Action" options={[['', 'Any action'], ...(d?.actions ?? []).map((a) => [a.value, actionOf(a.value).label, a.count] as const)]} value={action} onChange={setAction} fill matchField />
        <SingleSelect label="Person" options={[['', 'Anyone'], ...(d?.actors ?? []).map((a) => [a.id, a.name, a.count] as const)]} value={actor} onChange={setActor} fill matchField />
        <Button icon="file" loading={reporting} onClick={() => void openReport()} className="h-9! shrink-0">
          Report
        </Button>
        {filtering && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setActor('');
              setModule('');
              setAction('');
            }}
            className="h-9 shrink-0 rounded-7 px-2 text-13 font-medium text-ink-3 hover:bg-shell hover:text-ink"
          >
            Clear all
          </button>
        )}
        {d && <span className="num shrink-0 text-12 text-ink-3">{fmt.int(d.total)}</span>}
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : (
        <div className="overflow-hidden rounded-12 border border-card bg-white">
          <Table
            label="Activity"
            columns={columns}
            rows={d?.items ?? []}
            rowKey={(r) => r.id}
            loading={list.isLoading}
            rowHeight={48}
            onRowClick={setOpen}
            empty={<p className="py-8 text-center text-13 text-ink-3">{filtering ? 'Nothing matches' : 'Nothing logged yet'}</p>}
          />
        </div>
      )}
      {d && d.total > d.pageSize && <Pager page={d.page} pageCount={d.pageCount} total={d.total} shown={d.items.length} onPage={setPage} />}

      {open && (
        <Dialog open onClose={() => setOpen(null)} title={open.summary} width={560} footer={<Button onClick={() => setOpen(null)}>Close</Button>}>
          <div className="flex flex-col gap-1">
            <KV k="Name">{open.role ? `${open.who} · ${open.role}` : open.who}</KV>
            <KV k="Created At">{fmt.dayTime(open.at)}</KV>
            <KV k="Action">{actionOf(open.action).label}</KV>
            <KV k="Module">{moduleLabel(open.module)}</KV>
            <KV k="Source">{open.source.replace(/_/g, ' ')}</KV>
            <KV k="IP">{open.ip ?? '—'}</KV>
            {(open.before != null || open.after != null) && (
              <pre className="mono mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-8 bg-subtle p-3 text-115 leading-[1.5] text-ink-2">{JSON.stringify({ before: open.before, after: open.after }, null, 2)}</pre>
            )}
          </div>
        </Dialog>
      )}
      {print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />}
    </div>
  );
}
