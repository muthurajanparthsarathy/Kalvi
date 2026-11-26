'use client';

import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Menu,
  MenuItem,
  SearchInput,
  Status,
  Table,
  useConfirm,
  useToast,
  type Column,
} from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { INSTITUTION_LABEL, type CollegeList, type CollegeRow } from '@/lib/platform';
import { AdminLogin, EditCollege, MODS } from './shared';
import { CollegesReport } from './CollegesReport';
import { ColumnsMenu, FilterBar, NO_FILTERS, filterCount, filterParams, type CollegeFilters } from './CollegeFilters';

type View = 'all' | 'live' | 'onboarding';
/** The view tabs above the list; each count sits in a black badge. */
const VIEW_TABS = [
  ['all', 'All'],
  ['live', 'Live'],
  ['onboarding', 'Onboarding'],
] as const;

/**
 * The Columns menu, like LMS Client Management's: every column in table order. Always-on ones can't be switched off;
 * `extra` ones start off. The choice is remembered in this browser.
 */
const COLUMN_CHOICES: Array<{ key: string; label: string; always?: boolean; extra?: boolean }> = [
  { key: 'sno', label: 'S.No', always: true },
  { key: 'name', label: 'College', always: true },
  { key: 'code', label: 'Code', extra: true },
  { key: 'city', label: 'City', extra: true },
  { key: 'workspace', label: 'Workspace', extra: true },
  { key: 'created', label: 'Created Year' },
  { key: 'institution', label: 'Institution' },
  { key: 'stage', label: 'Stage' },
  { key: 'modules', label: 'Modules' },
  { key: 'students', label: 'Licensed users' },
  { key: 'acv', label: 'Annual value' },
  { key: 'renewal', label: 'Renewal' },
  { key: 'owner', label: 'Account owner', extra: true },
  { key: 'setup', label: 'Setup', extra: true },
  { key: 'activity', label: 'Last activity', extra: true },
  { key: 'actions', label: 'Actions', always: true },
];
const DEFAULT_COLUMNS = COLUMN_CHOICES.filter((c) => !c.extra).map((c) => c.key);
const ALWAYS_COLUMNS = COLUMN_CHOICES.filter((c) => c.always).map((c) => c.key);
const COLUMNS_KEY = 'kalvi.platform.colleges.columns';
const sameColumns = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));

function useDebounced<T>(v: T, ms = 200) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function Colleges() {
  const params = useSearchParams();
  const router = useRouter();
  const [view, setView] = useState<View>(() => {
    const v = params.get('view');
    return v === 'live' || v === 'onboarding' ? v : 'all';
  });
  const [section, setSection] = useState<'colleges' | 'reports'>(params.get('section') === 'reports' ? 'reports' : 'colleges');
  const pickSection = (v: 'colleges' | 'reports') => {
    setSection(v);
    router.replace(v === 'reports' ? '/platform/colleges?section=reports' : '/platform/colleges', { scroll: false });
  };
  const [search, setSearch] = useState('');
  // ?module= and ?stage= (from the Overview cards) open the list already filtered.
  const [filters, setFilters] = useState<CollegeFilters>(() => ({ ...NO_FILTERS, modules: params.get('module') ? [params.get('module')!] : [], stages: params.get('stage') ? [params.get('stage')!] : [] }));
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'activity', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [focused, setFocused] = useState<string | null>(null);
  const [shownCols, setShownCols] = useState<string[]>(DEFAULT_COLUMNS);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? 'null');
      if (Array.isArray(saved)) setShownCols([...new Set([...ALWAYS_COLUMNS, ...saved.filter((k): k is string => COLUMN_CHOICES.some((c) => c.key === k))])]);
    } catch {
      /* nothing saved, or storage is off — keep the default */
    }
  }, []);
  const saveCols = (next: string[]) => {
    setShownCols(next);
    try {
      if (sameColumns(next, DEFAULT_COLUMNS)) localStorage.removeItem(COLUMNS_KEY);
      else localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
    } catch {
      /* storage off: the choice lasts until the page reloads */
    }
  };
  const colsChanged = !sameColumns(shownCols, DEFAULT_COLUMNS);
  const [editing, setEditing] = useState<string | null>(null);
  const [loginFor, setLoginFor] = useState<string | null>(null);
  const q = useDebounced(search);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const discard = async (r: { id: string; name: string }) => {
    if (!(await confirm({ title: `Discard the draft for ${r.name}?`, body: 'The code and workspace address are released.', action: 'Discard draft' }))) return;
    try {
      await api.del(`/platform/drafts/${r.id}`);
      toast({ message: 'Draft discarded' });
      void qc.invalidateQueries({ queryKey: ['platform'] });
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };
  const actions = { view: (id: string, tab?: string) => router.push(`/platform/colleges/${id}${tab ? `?tab=${tab}` : ''}`), edit: setEditing, login: setLoginFor, discard };

  useEffect(() => setPage(1), [view, q, filters, pageSize]);
  const query = { view, q, ...filterParams(filters, view), sort: sort.key, dir: sort.dir, page, pageSize };
  const list = useQuery({ queryKey: ['platform', 'colleges', query], queryFn: () => api.get<CollegeList>('/platform/colleges', query), placeholderData: keepPreviousData });



  const columns: Column<CollegeRow>[] = useMemo(() => {
    const at = list.data ? (list.data.page - 1) * list.data.pageSize : 0;
    const cols: Column<CollegeRow>[] = [
      {
        key: 'sno',
        header: 'S.No',
        width: '44px',
        render: (r) => <span className="num text-ink-3">{at + (list.data?.items.indexOf(r) ?? 0) + 1}</span>,
      },
      {
        key: 'name',
        header: 'College',
        width: 'minmax(200px,2fr)',
        sortable: true,
        render: (r) => (
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-7 bg-shell text-105 font-semibold text-ink-2">{r.code.slice(0, 2)}</span>
            <span className="flex min-w-0 flex-col leading-[1.3]">
              <span className="truncate font-medium" title={r.name}>{r.name}</span>
              <span className="truncate text-12 text-ink-3">
                {r.code}
                {r.city ? ` · ${r.city}` : ''}
              </span>
            </span>
          </span>
        ),
      },
      {
        key: 'stage',
        header: 'Stage',
        width: '110px',
        render: (r) => <Status color={r.stage === 'LIVE' ? '#2F7A4D' : '#A3A6AC'} className={r.stage === 'LIVE' ? 'st-live' : undefined}>{r.stageLabel}</Status>,
      },
      {
        key: 'institution',
        header: 'Institution',
        width: '108px',
        hideOnMobile: true,
        render: (r) => <span className={r.institution ? 'text-ink-2' : 'text-ink-3'}>{r.institution ? INSTITUTION_LABEL[r.institution] : '—'}</span>,
      },
      { key: 'modules', header: 'Modules', width: 'minmax(150px,1.5fr)', hideOnMobile: true, render: (r) => <ModuleTags r={r} /> },
      { key: 'students', header: 'Licensed users', width: '96px', align: 'right', sortable: true, hideOnMobile: true, render: (r) => <span className="num">{r.students ? fmt.int(r.students) : '—'}</span> },
      {
        key: 'acv',
        header: 'Annual value',
        width: '104px',
        align: 'right',
        sortable: true,
        hideOnMobile: true,
        render: (r) => (r.acv ? <span className="num">{fmt.inr(r.acv)}</span> : <span className="text-ink-3">{r.stage === 'DRAFT' ? 'Not priced' : '—'}</span>),
      },
      {
        key: 'renewal',
        header: 'Renewal',
        width: '100px',
        align: 'right',
        sortable: true,
        render: (r) => <span className={r.renewSoon ? 'num font-medium text-ink' : 'num text-ink-2'}>{r.renewsOn ? ddMmmYyyy(r.renewsOn) : '—'}</span>,
      },
      {
        key: 'created',
        header: 'Created Year',
        width: '96px',
        sortable: true,
        hideOnMobile: true,
        render: (r) => <span className="num text-ink-2">{r.createdAt.slice(0, 4)}</span>,
      },
      { key: 'code', header: 'Code', width: '76px', render: (r) => <span className="mono text-12 text-ink-2">{r.code}</span> },
      { key: 'city', header: 'City', width: '120px', render: (r) => <span className={cx('block truncate', r.city ? 'text-ink-2' : 'text-ink-3')}>{r.city || '—'}</span> },
      { key: 'workspace', header: 'Workspace', width: 'minmax(150px,1fr)', render: (r) => <span className="mono block truncate text-12 text-ink-2" title={`${r.slug}.kalvi.app`}>{r.slug}.kalvi.app</span> },
      { key: 'owner', header: 'Account owner', width: '120px', render: (r) => <span className={cx('block truncate', r.accountOwner ? 'text-ink-2' : 'text-ink-3')}>{r.accountOwner || '—'}</span> },
      { key: 'setup', header: 'Setup', width: '64px', align: 'right', sortable: true, render: (r) => <span className="num text-ink-2">{r.setupDone}/8</span> },
      { key: 'activity', header: 'Last activity', width: '104px', align: 'right', sortable: true, render: (r) => <span className="num text-ink-2">{ddMmmYyyy(r.lastActivity)}</span> },
      { key: 'actions', header: '', width: '48px', align: 'right', render: (r) => <RowActions r={r} a={actions} /> },
    ];
    // Who → joined when → what kind → where they are → the contract (what, how many, how much, until when) → actions.
    const ORDER = COLUMN_CHOICES.map((c) => c.key);
    return cols
      .filter((c) => shownCols.includes(c.key))
      .map((c) => (colsChanged ? { ...c, hideOnMobile: false } : c))
      .sort((x, y) => ORDER.indexOf(x.key) - ORDER.indexOf(y.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, list.data, shownCols]);

  const d = list.data;
  return (
    <>
      {/* The tabs are the page's title: Colleges | Reports, actions on the right. */}
      <div className="flex h-[52px] shrink-0 items-stretch gap-3 border-b border-line px-7 max-[900px]:px-4">
        <div role="tablist" aria-label="Colleges sections" className="flex items-stretch gap-1">
          {(
            [
              ['colleges', 'Colleges'],
              ['reports', 'Reports'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={section === v}
              onClick={() => pickSection(v)}
              className={cx('-mb-px inline-flex items-center border-b-2 px-2.5 text-14', section === v ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-3 hover:text-ink')}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* New college belongs to the list, not to Reports. */}
          {section === 'colleges' && (
            <ButtonLink href="/platform/onboard/new" variant="primary" icon="plus">
              New college
            </ButtonLink>
          )}
        </div>
      </div>
      {section === 'reports' ? (
        <CollegesReport />
      ) : (
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* All · Live · Onboarding as tabs, spaced apart, each count in a small black badge. */}
          <div className="flex items-center gap-3 border-b border-line px-5">
            <div role="tablist" aria-label="College views" className="flex items-stretch gap-7">
              {VIEW_TABS.map(([v, l]) => {
                const on = view === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setView(v)}
                    className={cx('-mb-px inline-flex h-12 items-center gap-2 border-b-2 px-0.5 text-13 transition-colors', on ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-3 hover:text-ink')}
                  >
                    {v === 'live' && <span className="st st-live" aria-hidden="true" />}
                    {l}
                    <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-11 font-semibold leading-none text-white">{d?.counts[v] ?? '–'}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-4">
            <SearchInput value={search} onChange={setSearch} label="Search colleges" placeholder="Search colleges" className="h-9! min-w-[220px] flex-[2.4] rounded-8! bg-white px-3!" />
            <FilterBar value={filters} onChange={setFilters} view={view} modules={MODS} owners={d?.owners ?? []} years={d?.years ?? []} renewal={false} more={false} fill />
            <ColumnsMenu choices={COLUMN_CHOICES} shown={shownCols} defaults={DEFAULT_COLUMNS} onChange={saveCols} />
          </div>
          {list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : (
            // Hold a full page's height while there are more pages, so Previous / Next stay in the same place.
            <div style={d && d.pageCount > 1 ? { minHeight: 34 + pageSize * 64 } : undefined}>
            <Table
              label="Colleges"
              columns={columns}
              rows={d?.items ?? []}
              rowKey={(r) => r.id}
              loading={list.isLoading}
              rowHeight={64}
              focusedKey={focused}
              onFocusRow={(r) => setFocused(r.id)}
              onRowClick={(r) => router.push(`/platform/colleges/${r.id}`)}
              onOpenRow={(r) => router.push(`/platform/colleges/${r.id}`)}
              sort={sort}
              onSort={(k) => setSort((s) => ({ key: k, dir: s.key === k && s.dir === 'desc' ? 'asc' : 'desc' }))}
              empty={
                d?.counts.all === 0 ? (
                  <EmptyState title="No colleges yet" compact actions={<ButtonLink href="/platform/onboard/new" variant="primary" size="sm">New college</ButtonLink>} />
                ) : filterCount(filters) > 0 ? (
                  <EmptyState title="No colleges match these filters" compact actions={<Button size="sm" onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>} />
                ) : q ? (
                  <EmptyState title="No colleges match your search" compact actions={<Button size="sm" onClick={() => setSearch('')}>Clear search</Button>} />
                ) : (
                  <EmptyState title="No colleges in this tab" compact />
                )
              }
            />
            </div>
          )}
          {d && d.total > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 px-5 py-3 text-13 text-ink-3">
              <label className="flex items-center gap-2">
                Rows per page
                <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="h-8 rounded-7 border border-control bg-white px-2 text-13 text-ink">
                  {[5, 10, 25, 50].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <span className="num">
                {(d.page - 1) * d.pageSize + 1}–{(d.page - 1) * d.pageSize + d.items.length} of {d.total}
              </span>
              <span className="flex items-center gap-1">
                <button type="button" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)} className="inline-flex h-8 items-center gap-1 rounded-7 border border-control bg-white pl-2 pr-3 font-medium text-ink-2 hover:bg-hover disabled:opacity-35">
                  <Icon name="chevLeft" size={14} />
                  Previous
                </button>
                <span className="num min-w-[52px] text-center text-ink">
                  {d.page} / {d.pageCount}
                </span>
                <button type="button" disabled={d.page >= d.pageCount} onClick={() => setPage(d.page + 1)} className="inline-flex h-8 items-center gap-1 rounded-7 border border-control bg-white pl-3 pr-2 font-medium text-ink-2 hover:bg-hover disabled:opacity-35">
                  Next
                  <Icon name="chevRight" size={14} />
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
      )}
      {editing && <EditCollege id={editing} onClose={() => setEditing(null)} />}
      {loginFor && <AdminLogin id={loginFor} onClose={() => setLoginFor(null)} />}
    </>
  );
}

/** 21 Oct 2027 → "21 Oct 2027", 1 Dec 2026 → "01 Dec 2026". */
const ddMmmYyyy = (iso: string) => {
  const d = fmt.date(iso);
  return /^\d\s/.test(d) ? `0${d}` : d;
};

/** Module names as neutral tags — first three, then "+N". Draft modules are only picked, not switched on yet: dashed. */
function ModuleTags({ r }: { r: CollegeRow }) {
  const names = r.modules.map((k) => MODS.find((m) => m.key === k)?.name ?? k);
  if (!names.length) return <span className="text-ink-3">—</span>;
  const picked = r.stage === 'DRAFT';
  const shown = names.slice(0, 3);
  const rest = names.slice(3);
  const tag = cx('inline-flex h-[22px] items-center whitespace-nowrap rounded-6 border px-1.5 text-12 text-ink-2', picked ? 'border-dashed border-control bg-white' : 'border-transparent bg-shell');
  return (
    <span className="flex min-w-0 flex-wrap gap-1" title={picked ? `Selected, not active yet: ${names.join(', ')}` : names.join(', ')}>
      {shown.map((n) => (
        <span key={n} className={tag}>
          {n}
        </span>
      ))}
      {rest.length > 0 && (
        <span className={tag} title={rest.join(', ')}>
          +{rest.length} more
        </span>
      )}
    </span>
  );
}

type Actions = { view: (id: string, tab?: string) => void; edit: (id: string) => void; login: (id: string) => void; discard: (r: { id: string; name: string }) => void };

/** The ⋯ menu on each row. */
function RowActions({ r, a }: { r: CollegeRow; a: Actions }) {
  const draft = r.stage === 'DRAFT';
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="inline-flex">
      <Menu
        align="right"
        trigger={({ toggle }) => (
          <button type="button" aria-label={`Actions for ${r.name}`} onClick={toggle} className="inline-flex h-7 w-7 items-center justify-center rounded-7 text-ink-3 hover:bg-shell hover:text-ink">
            <Icon name="dots" size={15} />
          </button>
        )}
      >
        {(close) => (
          <>
            {!draft && (
              <MenuItem
                icon="chart"
                onClick={() => {
                  a.view(r.id);
                  close();
                }}
              >
                Overview
              </MenuItem>
            )}
            <MenuItem
              icon="building"
              onClick={() => {
                a.view(r.id, 'college');
                close();
              }}
            >
              Manage
            </MenuItem>
            {draft && (
              <MenuItem icon="chevRight" onClick={() => (window.location.href = `/platform/onboard/${r.id}`)}>
                Continue setup
              </MenuItem>
            )}
            <MenuItem
              icon="edit"
              onClick={() => {
                a.edit(r.id);
                close();
              }}
            >
              Edit details
            </MenuItem>
            {!draft && (
              <MenuItem
                icon="lock"
                onClick={() => {
                  a.login(r.id);
                  close();
                }}
              >
                Admin login
              </MenuItem>
            )}
            {draft && (
              <MenuItem
                icon="trash"
                onClick={() => {
                  close();
                  a.discard(r);
                }}
              >
                Discard draft
              </MenuItem>
            )}
          </>
        )}
      </Menu>
    </span>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Colleges />
    </Suspense>
  );
}
