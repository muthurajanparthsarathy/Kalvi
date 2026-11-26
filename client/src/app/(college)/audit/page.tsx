'use client';

/**
 * Logs — everything anyone has done, across the modules this person works in.
 *
 * Who did it, what they did (added, changed, removed, signed in, signed out …), to which record, when and from where.
 * The server only ever sends rows from modules the reader holds a permission in, and never sends any to a student, so
 * the module filter here narrows what they already may read rather than deciding it.
 *
 * Filters: the modules (several at once), the action, the person, the kind of record, and a window of time set to the
 * minute — today, the last 7 or 30 days, or a from / to of your own. All of them narrow together.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, ErrorState, FilterToken, Input, Inspector, InspectorSection, KV, MultiSelect, Pager, SearchInput, Select, Table, type Column } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';

type Row = {
  id: string;
  actorName: string | null;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  before: unknown;
  after: unknown;
  source: string;
  ip: string | null;
  createdAt: string;
  /** Worked out from the record's type — lms · placement · hall · … · core (the institution's own). */
  module: string;
};
type Page = {
  items: Row[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** The modules this person may read — what the module filter offers. */
  modules: Array<{ key: string; label: string }>;
  actions: Array<{ value: string; count: number }>;
  actors: Array<{ id: string; name: string; count: number }>;
  /** The kinds of record there are to filter by, within the modules on show. */
  records: Array<{ value: string; module: string; count: number }>;
};

/** A record type named for people, not for the database — `lms_course` reads as "course". */
const recordName = (t: string) => t.replace(/^(lms|placement|hall|hostel|leave|events?)_/, '').replace(/_/g, ' ');
const sentence = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
/** What an action did, in words — anything not listed reads as it was written. */
const ACTION: Record<string, { label: string; tone: string }> = {
  create: { label: 'Added', tone: 'bg-ok-wash/60 text-ok' },
  update: { label: 'Changed', tone: 'bg-ask-wash text-ask' },
  delete: { label: 'Removed', tone: 'bg-danger-wash text-danger' },
  sign_in: { label: 'Signed in', tone: 'bg-accent-row text-accent-ink' },
  sign_out: { label: 'Signed out', tone: 'bg-shell text-ink-2' },
};
const actionOf = (a: string) => ACTION[a] ?? { label: a.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()), tone: 'bg-shell text-ink-2' };

/** The ready-made windows, and `custom` for a from / to of your own. */
type Span = 'any' | 'today' | '7d' | '30d' | 'custom';
const SPANS: Array<{ value: Span; label: string }> = [
  { value: 'any', label: 'Any time' },
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom…' },
];
/** A `datetime-local` value for a moment, in this browser's own time. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

export default function LogsPage() {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [modules, setModules] = useState<string[]>([]);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [record, setRecord] = useState('');
  const [span, setSpan] = useState<Span>('any');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  // The window asked for, as the server wants it. A custom span is only sent once something is typed in it.
  const window_ = useMemo(() => {
    if (span === 'today') return { from: startOfToday().toISOString(), to: undefined };
    if (span === '7d') return { from: daysAgo(7).toISOString(), to: undefined };
    if (span === '30d') return { from: daysAgo(30).toISOString(), to: undefined };
    if (span === 'custom') return { from: from ? new Date(from).toISOString() : undefined, to: to ? new Date(to).toISOString() : undefined };
    return { from: undefined, to: undefined };
  }, [span, from, to]);

  useEffect(() => setPage(1), [dq, modules, action, actor, record, span, from, to]);
  const query = {
    q: dq || undefined,
    modules: modules.length ? modules.join(',') : undefined,
    action: action || undefined,
    actorId: actor || undefined,
    entityType: record || undefined,
    from: window_.from,
    to: window_.to,
    page,
    pageSize: 50,
  };
  const list = useQuery({ queryKey: ['audit', query], queryFn: () => api.get<Page>('/audit', query), placeholderData: keepPreviousData });
  const d = list.data;
  const selected = d?.items.find((r) => r.id === sel);
  const moduleLabel = (key: string) => d?.modules.find((m) => m.key === key)?.label ?? (key === 'core' ? 'Institution' : key);
  const filtering = !!(dq || modules.length || action || actor || record || span !== 'any');
  const clearAll = () => {
    setQ('');
    setModules([]);
    setAction('');
    setActor('');
    setRecord('');
    setSpan('any');
    setFrom('');
    setTo('');
  };

  const columns: Column<Row>[] = [
    { key: 'when', header: 'When', width: '150px', render: (r) => <span className="mono text-125 text-ink-3">{fmt.dayTime(r.createdAt)}</span> },
    { key: 'who', header: 'Who', width: 'minmax(0,1fr)', render: (r) => <span className="truncate font-medium">{r.actorName ?? 'System'}</span> },
    {
      key: 'action',
      header: 'Action',
      width: '120px',
      render: (r) => {
        const a = actionOf(r.action);
        return <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-115 font-medium', a.tone)}>{a.label}</span>;
      },
    },
    { key: 'what', header: 'What', width: 'minmax(0,2.4fr)', render: (r) => <span className="truncate">{r.summary ?? r.action}</span> },
    { key: 'module', header: 'Module', width: '130px', hideOnMobile: true, render: (r) => <span className="truncate text-125 text-ink-2">{moduleLabel(r.module)}</span> },
    { key: 'type', header: 'Record', width: 'minmax(0,1fr)', hideOnMobile: true, render: (r) => <span className="truncate text-12 text-ink-3">{sentence(recordName(r.entityType))}</span> },
    { key: 'source', header: 'Source', width: '110px', hideOnMobile: true, render: (r) => <span className="text-125 text-ink-2">{r.source.replace(/_/g, ' ')}</span> },
  ];

  return (
    <>
      <PageBar crumbs={['Logs']} meta={d ? `${fmt.int(d.total)} ${d.total === 1 ? 'entry' : 'entries'}` : undefined} />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-5 py-2.5">
            <SearchInput value={q} onChange={setQ} label="Search the logs" placeholder="Person, change or record" className="w-[230px]" />
            {/* Only the modules this person works in — picked one at a time or several together. */}
            <MultiSelect
              label="Modules"
              allLabel={d && d.modules.length ? `All modules (${d.modules.length})` : 'All modules'}
              icon="layers"
              options={(d?.modules ?? []).map((m) => ({ value: m.key, label: m.key === 'core' ? 'Institution' : m.label }))}
              value={modules}
              onChange={setModules}
              empty="No modules to read"
            />
            <Select aria-label="Action" value={action} onChange={(e) => setAction(e.target.value)} className="h-[30px] w-[150px]">
              <option value="">Any action</option>
              {(d?.actions ?? []).map((a) => (
                <option key={a.value} value={a.value}>
                  {actionOf(a.value).label} ({a.count})
                </option>
              ))}
            </Select>
            <Select aria-label="Person" value={actor} onChange={(e) => setActor(e.target.value)} className="h-[30px] w-[170px]">
              <option value="">Anyone</option>
              {(d?.actors ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.count})
                </option>
              ))}
            </Select>
            {/* The kind of record it happened to — courses, activities, people, roles … — from what's actually there. */}
            <Select aria-label="Record" value={record} onChange={(e) => setRecord(e.target.value)} className="h-[30px] w-[170px]">
              <option value="">Any record</option>
              {(d?.records ?? []).map((r) => (
                <option key={r.value} value={r.value}>
                  {sentence(recordName(r.value))} ({r.count})
                </option>
              ))}
            </Select>
            <Select aria-label="When" value={span} onChange={(e) => setSpan(e.target.value as Span)} className="h-[30px] w-[140px]">
              {SPANS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
            {/* A window of your own, to the minute. */}
            {span === 'custom' && (
              <span className="flex flex-wrap items-center gap-1.5 rounded-8 border border-line-soft bg-subtle px-2 py-1">
                <span className="text-115 text-ink-3">From</span>
                <Input aria-label="From" type="datetime-local" value={from} max={to || localInput(new Date())} onChange={(e) => setFrom(e.target.value)} className="h-7 w-[185px] text-12" />
                <span className="text-115 text-ink-3">to</span>
                <Input aria-label="To" type="datetime-local" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-7 w-[185px] text-12" />
              </span>
            )}
            {filtering && (
              <Button size="sm" variant="ghost" icon="x" className="text-ink-3" onClick={clearAll}>
                Clear
              </Button>
            )}
          </div>
          {/* What's narrowing the list now, each one removable. */}
          {filtering && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-5 py-2">
              {modules.map((m) => (
                <FilterToken key={m} field="Module" value={moduleLabel(m)} onRemove={() => setModules(modules.filter((x) => x !== m))} />
              ))}
              {action && <FilterToken field="Action" value={actionOf(action).label} onRemove={() => setAction('')} />}
              {actor && <FilterToken field="Person" value={d?.actors.find((a) => a.id === actor)?.name ?? 'Someone'} onRemove={() => setActor('')} />}
              {record && <FilterToken field="Record" value={sentence(recordName(record))} onRemove={() => setRecord('')} />}
              {span !== 'any' && (
                <FilterToken
                  field="When"
                  value={span === 'custom' ? [from ? fmt.dayTime(new Date(from).toISOString()) : 'the start', to ? fmt.dayTime(new Date(to).toISOString()) : 'now'].join(' → ') : (SPANS.find((s) => s.value === span)?.label ?? span)}
                  onRemove={() => (setSpan('any'), setFrom(''), setTo(''))}
                />
              )}
            </div>
          )}
          {list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : (
            <Table
              label="Logs"
              columns={columns}
              rows={d?.items ?? []}
              rowKey={(r) => r.id}
              loading={list.isLoading}
              rowHeight={44}
              focusedKey={sel}
              onFocusRow={(r) => setSel(r.id)}
              empty={
                <EmptyState title={filtering ? 'Nothing matches' : 'Nothing logged yet'} compact>
                  {filtering ? 'Widen the window, or clear a filter.' : 'Every add, change and removal lands here — and every sign in and out — with who, when and from where.'}
                </EmptyState>
              }
            />
          )}
          {d && d.total > 0 && <Pager page={d.page} pageCount={d.pageCount} total={d.total} shown={d.items.length} onPage={setPage} />}
        </div>
        {selected && (
          <Inspector label="What happened" width={380}>
            <InspectorSection>
              <b className="text-15 font-semibold">{selected.summary ?? selected.action}</b>
              <KV k="Who">{selected.actorName ?? 'System'}</KV>
              <KV k="When">{fmt.dayTime(selected.createdAt)}</KV>
              <KV k="Action">{actionOf(selected.action).label}</KV>
              <KV k="Module">{moduleLabel(selected.module)}</KV>
              <KV k="Record">
                <span className="mono text-12">
                  {selected.entityType}
                  {selected.entityId ? ` · ${selected.entityId.slice(-8)}` : ''}
                </span>
              </KV>
              <KV k="Source">{selected.source.replace(/_/g, ' ')}</KV>
              <KV k="IP">{selected.ip ?? '—'}</KV>
            </InspectorSection>
            {(selected.before != null || selected.after != null) && (
              <InspectorSection last>
                <span className="lbl">Before → after</span>
                <pre className="mono overflow-x-auto whitespace-pre-wrap rounded-8 bg-subtle p-3 text-115 leading-[1.5] text-ink-2">{JSON.stringify({ before: selected.before, after: selected.after }, null, 2)}</pre>
              </InspectorSection>
            )}
          </Inspector>
        )}
      </div>
    </>
  );
}
