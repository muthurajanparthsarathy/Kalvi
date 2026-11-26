'use client';

/**
 * Platform → Support sessions: who is signed in to Kalvi — every college and the Kalvi team — on what device, from
 * where, since when and when last seen, so a support call can find a person's sign-ins and end one (that device is
 * signed out at once; logged in Platform audit). "Signed in" lists sessions that haven't expired; "Last 30 days" adds
 * the ones that have. This browser's own sign-in is marked "This device"; none of your own sign-ins can be ended here
 * (use Sign out). Report: what the filters show.
 * Server: GET /platform/support/sessions(/report), POST /platform/support/sessions/:id/end.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { printable, type PrintColumn } from '@/components/lms/printable';
import { Button, ErrorState, Pager, SearchInput, Status, Table, useConfirm, useToast, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import type { SessionList, SessionRow } from '@/lib/platform';
import { SingleSelect, type Opt } from '../colleges/CollegeFilters';
import { ListPage, ReportAction, filtersLine, useDebounced } from '../_components/ListPage';

const STATES: Opt[] = [['active', 'Signed in'], ['recent', 'Last 30 days']];

const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'name', label: 'Name', w: 1.4 },
  { key: 'role', label: 'Role' },
  { key: 'college', label: 'College', w: 1.4 },
  { key: 'device', label: 'Device', w: 1.2 },
  { key: 'ip', label: 'IP' },
  { key: 'signedIn', label: 'Signed in', w: 1.3 },
  { key: 'lastSeen', label: 'Last seen', w: 1.3 },
  { key: 'status', label: 'Status' },
];

export default function SupportSessionsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [college, setCollege] = useState('');
  const [state, setState] = useState<'active' | 'recent'>('active');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, college, state]);
  const filters = { q: dq || undefined, collegeId: college || undefined, state };
  const query = { ...filters, page, pageSize: 50 };
  const list = useQuery({ queryKey: ['platform', 'support', query], queryFn: () => api.get<SessionList>('/platform/support/sessions', query), placeholderData: keepPreviousData });
  // Which row is this browser's own sign-in: the list only knows which sign-ins are yours, so Better Auth is asked.
  const mine = useQuery({ queryKey: ['auth', 'session'], queryFn: () => api.get<{ session: { id: string } } | null>('/auth/get-session'), staleTime: Infinity, retry: false });
  const thisDevice = mine.data?.session.id;
  const d = list.data;
  const filtering = !!(dq || college || state !== 'active');
  const start = d ? (d.page - 1) * d.pageSize : 0;

  const end = useMutation({
    mutationFn: (id: string) => api.post(`/platform/support/sessions/${id}/end`, {}),
    onSuccess: () => {
      toast({ message: 'Signed out on that device', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['platform', 'support'] });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const askEnd = async (r: SessionRow) => {
    const ok = await confirm({ title: `End ${r.name}'s sign-in?`, body: `${r.device}${r.ip ? ` · ${r.ip}` : ''} is signed out at once and must sign in again.`, action: 'End sign-in' });
    if (ok) end.mutate(r.id);
  };

  const columns: Column<SessionRow>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{start + (d?.items.indexOf(r) ?? 0) + 1}</span> },
    {
      key: 'name',
      header: 'Name',
      width: 'minmax(0,1.3fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.name}</span>
          {r.role && <span className="truncate text-115 text-ink-3">{r.role}</span>}
        </span>
      ),
    },
    { key: 'college', header: 'College', width: 'minmax(0,1.2fr)', render: (r) => <span className="truncate text-125 text-ink-2">{r.college}</span> },
    { key: 'device', header: 'Device', width: '150px', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2">{r.device}</span> },
    { key: 'ip', header: 'IP', width: '120px', hideOnMobile: true, render: (r) => <span className="mono truncate text-115 text-ink-3">{r.ip ?? '—'}</span> },
    { key: 'signedIn', header: 'Signed in', width: '130px', render: (r) => <span className="text-125 text-ink-3">{fmt.dayTime(r.signedInAt)}</span> },
    { key: 'lastSeen', header: 'Last seen', width: '130px', hideOnMobile: true, render: (r) => <span className="text-125 text-ink-3">{fmt.dayTime(r.lastSeenAt)}</span> },
    { key: 'status', header: 'Status', width: '96px', render: (r) => <Status color={r.active ? '#2F7A4D' : '#A3A6AC'}>{r.active ? 'Signed in' : 'Expired'}</Status> },
    {
      key: 'act',
      header: '',
      width: '104px',
      align: 'right',
      render: (r) =>
        r.id === thisDevice ? (
          <span className="text-115 font-medium text-ink-3">This device</span>
        ) : r.active && !r.you ? (
          <Button
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              void askEnd(r);
            }}
            loading={end.isPending && end.variables === r.id}
          >
            End sign-in
          </Button>
        ) : null,
    },
  ];

  const buildReport = async () => {
    const r = await api.get<{ items: SessionRow[] }>('/platform/support/sessions/report', filters);
    return printable({
      id: 'platform-support-sessions',
      title: 'Support sessions report',
      columns: REPORT_COLUMNS,
      orientation: 'landscape',
      rows: r.items.map((s, i) => ({ sno: i + 1, name: s.name, role: s.role ?? '—', college: s.college, device: s.device, ip: s.ip ?? '—', signedIn: fmt.dayTime(s.signedInAt), lastSeen: fmt.dayTime(s.lastSeenAt), status: s.active ? 'Signed in' : 'Expired' })),
      filters: filtersLine([state === 'active' ? 'Signed in now' : 'Last 30 days', dq && `Search "${dq}"`, college && `College: ${college === 'kalvi' ? 'Kalvi team' : (d?.colleges.find((c) => c.id === college)?.name ?? 'one college')}`]),
      counts: `${fmt.int(r.items.length)} ${r.items.length === 1 ? 'sign-in' : 'sign-ins'}`,
      summary: d ? [['Signed in now', d.summary.signedIn], ['People', d.summary.people], ['Colleges', d.summary.colleges], ['Signed in today', d.summary.today]] : [],
      filename: 'support-sessions',
      rowNoun: ['sign-in', 'sign-ins'],
      empty: 'No sign-ins match these filters.',
      meta: 'Platform console',
      signatory: 'Authorised signatory',
    });
  };

  return (
    <ListPage
      title="Support sessions"
      meta={d ? `${fmt.int(d.total)} ${d.total === 1 ? 'sign-in' : 'sign-ins'}` : undefined}
      tiles={d ? [['Signed in now', fmt.int(d.summary.signedIn)], ['People', fmt.int(d.summary.people)], ['Colleges', fmt.int(d.summary.colleges)], ['Signed in today', fmt.int(d.summary.today)]] : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} label="Search people" placeholder="Search name or email" className="h-9! min-w-[200px] flex-[2] rounded-8! bg-white px-3!" />
        <SingleSelect label="College" options={[['', 'Every college'], ['kalvi', 'Kalvi team'], ...(d?.colleges ?? []).map((c) => [c.id, c.name] as const)]} value={college} onChange={setCollege} fill matchField />
        <SingleSelect label="Show" options={STATES} value={state} onChange={(v) => setState(v as 'active' | 'recent')} fill matchField />
        <ReportAction build={buildReport} disabled={!d} />
        {filtering && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCollege('');
              setState('active');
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
          <Table label="Support sessions" columns={columns} rows={d?.items ?? []} rowKey={(r) => r.id} loading={list.isLoading} rowHeight={52} empty={<p className="py-8 text-center text-13 text-ink-3">{filtering ? 'Nothing matches' : 'Nobody is signed in'}</p>} />
        </div>
      )}
      {d && d.total > d.pageSize && <Pager page={d.page} pageCount={d.pageCount} total={d.total} shown={d.items.length} onPage={setPage} />}
    </ListPage>
  );
}
