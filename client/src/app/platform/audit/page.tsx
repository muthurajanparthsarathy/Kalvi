'use client';

/**
 * Platform → Platform audit: everything the Kalvi team did — in every college (pricing, modules, renewals, logins,
 * invoices, support) and on the platform itself (the team, plans). Laid out like a college's Activity tab: S.No, Name,
 * College, Module, Action, Details, Created At; filters Search · College · Action · Person; a row opens what changed.
 * Report: every entry the filters match, in the shared Preview & print. Server: GET /platform/audit(/report).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { printable, type PrintColumn } from '@/components/lms/printable';
import { Button, Dialog, ErrorState, KV, Pager, SearchInput, Table, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { AuditRow, PlatformAuditList } from '@/lib/platform';
import { SingleSelect } from '../colleges/CollegeFilters';
import { ListPage, ReportAction, filtersLine, useDebounced } from '../_components/ListPage';

type Row = PlatformAuditList['items'][number];

/** An action as a short label: "invoice.issued" → "Invoice issued". */
const actionLabel = (a: string) => ({ create: 'Added', update: 'Changed', delete: 'Removed', sign_in: 'Signed in', sign_out: 'Signed out' })[a] ?? a.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase());
const tone = (a: string) => (/delete|removed|void|ended/.test(a) ? 'bg-danger-wash text-danger' : /create|added|issued|enabled|paid/.test(a) ? 'bg-ok-wash/60 text-ok' : 'bg-ask-wash text-ask');

const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'name', label: 'Name', w: 1.3 },
  { key: 'college', label: 'College', w: 1.4 },
  { key: 'module', label: 'Module' },
  { key: 'action', label: 'Action' },
  { key: 'details', label: 'Details', w: 3 },
  { key: 'at', label: 'Created At', w: 1.4 },
];

export default function PlatformAuditPage() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [college, setCollege] = useState('');
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Row | null>(null);
  useEffect(() => setPage(1), [dq, college, action, actor]);
  const filters = { q: dq || undefined, collegeId: college || undefined, action: action || undefined, actorId: actor || undefined };
  const query = { ...filters, page, pageSize: 50 };
  const list = useQuery({ queryKey: ['platform', 'audit', query], queryFn: () => api.get<PlatformAuditList>('/platform/audit', query), placeholderData: keepPreviousData });
  const d = list.data;
  const filtering = !!(dq || college || action || actor);
  const start = d ? (d.page - 1) * d.pageSize : 0;

  const columns: Column<Row>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{start + (d?.items.indexOf(r) ?? 0) + 1}</span> },
    { key: 'who', header: 'Name', width: 'minmax(0,1fr)', render: (r) => <span className="truncate font-medium">{r.who}</span> },
    { key: 'college', header: 'College', width: 'minmax(0,1.1fr)', render: (r) => <span className={cx('truncate text-125', r.collegeId ? 'text-ink-2' : 'text-ink-3')}>{r.college}</span> },
    { key: 'module', header: 'Module', width: '110px', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2">{r.module}</span> },
    { key: 'action', header: 'Action', width: '130px', render: (r) => <span className={cx('inline-flex h-5 max-w-full items-center truncate rounded-full px-2 text-115 font-medium', tone(r.action))}>{actionLabel(r.action)}</span> },
    { key: 'what', header: 'Details', width: 'minmax(0,2.4fr)', render: (r) => <span className="truncate">{r.summary}</span> },
    { key: 'when', header: 'Created At', width: '140px', render: (r) => <span className="text-125 text-ink-3">{fmt.dayTime(r.at)}</span> },
  ];

  const buildReport = async () => {
    const r = await api.get<{ items: AuditRow[] }>('/platform/audit/report', filters);
    return printable({
      id: 'platform-audit',
      title: 'Platform audit report',
      columns: REPORT_COLUMNS,
      rows: r.items.map((it, i) => ({ sno: i + 1, name: it.who, college: it.college, module: it.module, action: actionLabel(it.action), details: it.summary, at: `${fmt.date(it.at)}, ${fmt.time12(it.at)}` })),
      filters: filtersLine([
        dq && `Search "${dq}"`,
        college && `College: ${d?.colleges.find((c) => c.id === college)?.name ?? 'one college'}`,
        action && `Action: ${actionLabel(action)}`,
        actor && `Person: ${d?.actors.find((a) => a.id === actor)?.name ?? 'one person'}`,
      ]),
      counts: `${fmt.int(r.items.length)} ${r.items.length === 1 ? 'entry' : 'entries'}`,
      filename: 'platform-audit',
      rowNoun: ['entry', 'entries'],
      empty: 'Nothing matches these filters.',
      meta: 'Platform console',
      signatory: 'Authorised signatory',
    });
  };

  return (
    <ListPage title="Platform audit" meta={d ? `${fmt.int(d.total)} ${d.total === 1 ? 'entry' : 'entries'}` : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} label="Search the audit" placeholder="Search person or change" className="h-9! min-w-[200px] flex-[2] rounded-8! bg-white px-3!" />
        <SingleSelect label="College" options={[['', 'Every college'], ...(d?.colleges ?? []).map((c) => [c.id, c.name] as const)]} value={college} onChange={setCollege} fill matchField />
        <SingleSelect label="Action" options={[['', 'Any action'], ...(d?.actions ?? []).map((a) => [a.value, actionLabel(a.value), a.count] as const)]} value={action} onChange={setAction} fill matchField />
        <SingleSelect label="Person" options={[['', 'Anyone'], ...(d?.actors ?? []).map((a) => [a.id, a.name, a.count] as const)]} value={actor} onChange={setActor} fill matchField />
        <ReportAction build={buildReport} disabled={!d} />
        {filtering && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCollege('');
              setAction('');
              setActor('');
            }}
            className="h-9 shrink-0 rounded-7 px-2 text-13 font-medium text-ink-3 hover:bg-shell hover:text-ink"
          >
            Clear all
          </button>
        )}
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : (
        <div className="overflow-hidden rounded-12 border border-card bg-white">
          <Table
            label="Platform audit"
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
            <KV k="Name">{open.who}</KV>
            <KV k="College">{open.college}</KV>
            <KV k="Module">{open.module}</KV>
            <KV k="Action">{actionLabel(open.action)}</KV>
            <KV k="Created At">{fmt.dayTime(open.at)}</KV>
            <KV k="IP">{open.ip ?? '—'}</KV>
            {(open.before != null || open.after != null) && (
              <pre className="mono mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-8 bg-subtle p-3 text-115 leading-[1.5] text-ink-2">{JSON.stringify({ before: open.before, after: open.after }, null, 2)}</pre>
            )}
          </div>
        </Dialog>
      )}
    </ListPage>
  );
}
