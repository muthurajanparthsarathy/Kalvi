'use client';

/**
 * Platform → Subscriptions: every activated college's subscription — status, plan, modules (trial ones marked), billing
 * cycle, term, when it renews, its annual value and what each invoice comes to. Soonest renewal first. A row opens the
 * college's Subscription tab. Report: every row the filters show, in the shared Preview & print.
 * Server: GET /platform/subscriptions.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { printable, type PrintColumn } from '@/components/lms/printable';
import { ErrorState, SearchInput, Status, Table, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { SubscriptionList } from '@/lib/platform';
import { SingleSelect, type Opt } from '../colleges/CollegeFilters';
import { ListPage, ReportAction, filtersLine, useDebounced } from '../_components/ListPage';

type Row = SubscriptionList['items'][number];

/** Active = paying; Free trial = using it free until the trial's end date (billing starts then); Expired / Cancelled. */
const STATUS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'Active', color: '#2F7A4D' },
  TRIAL: { label: 'Free trial', color: '#B26B00' },
  EXPIRED: { label: 'Expired', color: '#B42318' },
  CANCELLED: { label: 'Cancelled', color: '#A3A6AC' },
};
/** The status in words, a free trial with its end date: "Free trial · ends 29 Nov 2026" / "Trial ended 29 Nov 2026". */
const statusText = (r: Row) => (r.status === 'TRIAL' && r.trialEndsOn ? (r.trialEnded ? `Trial ended ${fmt.date(r.trialEndsOn)}` : `Free trial · ends ${fmt.date(r.trialEndsOn)}`) : (STATUS[r.status]?.label ?? r.status));
const CYCLE: Record<string, string> = { ANNUAL: 'Annual', SEMESTER: 'Half-yearly', MONTHLY: 'Monthly' };
const STATUSES: Opt[] = [['', 'Any status'], ['ACTIVE', 'Active'], ['TRIAL', 'Free trial'], ['EXPIRED', 'Expired'], ['CANCELLED', 'Cancelled']];
const CYCLES: Opt[] = [['', 'Any billing'], ['ANNUAL', 'Annual'], ['SEMESTER', 'Half-yearly'], ['MONTHLY', 'Monthly']];
const RENEWALS: Opt[] = [['', 'Any renewal'], ['30', 'Next 30 days'], ['60', 'Next 60 days'], ['90', 'Next 90 days'], ['overdue', 'Overdue']];
const renews = (n: number) => (n < 0 ? `${-n} ${n === -1 ? 'day' : 'days'} overdue` : n === 0 ? 'Today' : `${n} ${n === 1 ? 'day' : 'days'}`);
const moduleList = (r: Row) => r.modules.map((m) => `${m.name}${m.trial ? ' (trial)' : ''}`).join(', ');

const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'college', label: 'College', w: 1.8 },
  { key: 'status', label: 'Status' },
  { key: 'plan', label: 'Plan' },
  { key: 'modules', label: 'Modules', w: 2 },
  { key: 'cycle', label: 'Billing' },
  { key: 'starts', label: 'Starts' },
  { key: 'renews', label: 'Renews' },
  { key: 'renewsIn', label: 'Renews in' },
  { key: 'acv', label: 'Annual value', num: true, w: 1.2 },
  { key: 'per', label: 'Per invoice', num: true, w: 1.2 },
];

export default function SubscriptionsPage() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [status, setStatus] = useState('');
  const [cycle, setCycle] = useState('');
  const [renewal, setRenewal] = useState('');
  const filters = { q: dq || undefined, status: status || undefined, cycle: cycle || undefined, renewal: renewal || undefined };
  const list = useQuery({ queryKey: ['platform', 'subscriptions', filters], queryFn: () => api.get<SubscriptionList>('/platform/subscriptions', filters), placeholderData: keepPreviousData });
  const d = list.data;
  const rows = d?.items ?? [];
  const filtering = !!(dq || status || cycle || renewal);

  const columns: Column<Row>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{rows.indexOf(r) + 1}</span> },
    {
      key: 'college',
      header: 'College',
      width: 'minmax(0,1.5fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.college}</span>
          <span className="truncate text-115 text-ink-3">
            {r.code}
            {r.city ? ` · ${r.city}` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: '130px',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <Status color={r.trialEnded ? '#B42318' : STATUS[r.status]?.color}>{r.trialEnded ? 'Trial ended' : (STATUS[r.status]?.label ?? r.status)}</Status>
          {r.status === 'TRIAL' && r.trialEndsOn && <span className={cx('num truncate text-115', r.trialEnded ? 'text-danger' : 'text-ink-3')}>{r.trialEnded ? 'on' : 'ends'} {fmt.date(r.trialEndsOn)}</span>}
        </span>
      ),
    },
    { key: 'plan', header: 'Plan', width: '100px', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2">{r.plan}</span> },
    { key: 'modules', header: 'Modules', width: 'minmax(0,1.4fr)', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2" title={moduleList(r)}>{moduleList(r) || '—'}</span> },
    { key: 'cycle', header: 'Billing', width: '92px', render: (r) => <span className="text-125">{CYCLE[r.cycle] ?? r.cycle}</span> },
    {
      key: 'term',
      header: 'Term',
      width: '180px',
      hideOnMobile: true,
      // The current term; a renewal agreed ahead shows as the next term under it.
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="num text-125 text-ink-2">
            {fmt.date(r.startsOn)} – {fmt.date(r.termEndsOn)}
          </span>
          {r.next && <span className="num truncate text-115 text-accent-ink">Renewed to {fmt.date(r.next.renewsOn)}</span>}
        </span>
      ),
    },
    { key: 'renews', header: 'Renews in', width: '120px', render: (r) => <span className={cx('num text-125', r.renewsIn < 0 ? 'font-medium text-danger' : r.renewsIn <= 30 ? 'font-medium text-warn' : 'text-ink-2')}>{renews(r.renewsIn)}</span> },
    { key: 'acv', header: 'Annual value', width: '116px', align: 'right', render: (r) => <span className="num font-medium">{fmt.inr(r.acv)}</span> },
    { key: 'per', header: 'Per invoice', width: '108px', align: 'right', hideOnMobile: true, render: (r) => <span className="num text-ink-2">{fmt.inr(r.perInvoice)}</span> },
  ];

  const buildReport = async () => {
    const out = printable({
      id: 'platform-subscriptions',
      title: 'Subscriptions report',
      columns: REPORT_COLUMNS,
      orientation: 'landscape',
      rows: rows.map((r, i) => ({
        sno: i + 1,
        college: r.college,
        status: statusText(r),
        plan: r.plan,
        modules: moduleList(r) || '—',
        cycle: CYCLE[r.cycle] ?? r.cycle,
        starts: fmt.date(r.startsOn),
        renews: fmt.date(r.renewsOn),
        renewsIn: renews(r.renewsIn),
        acv: fmt.inr(r.acv),
        per: fmt.inr(r.perInvoice),
      })),
      filters: filtersLine([dq && `Search "${dq}"`, status && `Status: ${STATUS[status]?.label}`, cycle && `Billing: ${CYCLE[cycle]}`, renewal && `Renewal: ${RENEWALS.find((o) => o[0] === renewal)?.[1]}`]),
      counts: `${fmt.int(rows.length)} ${rows.length === 1 ? 'subscription' : 'subscriptions'}`,
      summary: d ? [['Annual value', fmt.inr(d.summary.acv)], ['Active', d.summary.active], ['Free trial', d.summary.trial], ['Renewing in 60 days', d.summary.renewing]] : [],
      filename: 'subscriptions-report',
      rowNoun: ['subscription', 'subscriptions'],
      empty: 'No subscriptions match these filters.',
      meta: 'Platform console',
      signatory: 'Authorised signatory',
    });
    return out;
  };

  return (
    <ListPage
      title="Subscriptions"
      meta={d ? `${fmt.int(rows.length)} ${rows.length === 1 ? 'subscription' : 'subscriptions'}` : undefined}
      tiles={d ? [['Annual value', fmt.inr(d.summary.acv)], ['Active', fmt.int(d.summary.active)], ['Free trial', fmt.int(d.summary.trial)], ['Renewing in 60 days', fmt.int(d.summary.renewing)]] : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} label="Search subscriptions" placeholder="Search college or PO number" className="h-9! min-w-[200px] flex-[2] rounded-8! bg-white px-3!" />
        <SingleSelect label="Status" options={STATUSES} value={status} onChange={setStatus} fill matchField />
        <SingleSelect label="Billing" options={CYCLES} value={cycle} onChange={setCycle} fill matchField />
        <SingleSelect label="Renewal" options={RENEWALS} value={renewal} onChange={setRenewal} fill matchField />
        <ReportAction build={buildReport} disabled={!d} />
        {filtering && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setStatus('');
              setCycle('');
              setRenewal('');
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
            label="Subscriptions"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.collegeId}
            loading={list.isLoading}
            rowHeight={52}
            onRowClick={(r) => router.push(`/platform/colleges/${r.collegeId}?tab=subscription`)}
            empty={<p className="py-8 text-center text-13 text-ink-3">{filtering ? 'Nothing matches' : 'No subscriptions yet'}</p>}
          />
        </div>
      )}
    </ListPage>
  );
}
