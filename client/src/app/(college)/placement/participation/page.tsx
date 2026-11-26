'use client';

/**
 * Placement → Participation: each eligible student's placement decision this season. The invitation band shows how
 * the participation email went and how long the opt-in window has left; the tiles split the students by decision
 * (click one to filter); the table lists them with search, multi-select filters and sortable headings — S.No, student,
 * degree, department, the student's decision (Interested / Not interested / Pending), registration progress and the
 * date registration is open until. A row opens
 * the student's details; ticked rows get the bulk bar at the bottom of the window. Nobody is removed when they opt
 * out — they keep every other module.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar, BulkButton, Button, Checkbox, EmptyState, ErrorState, MultiSelect, PersonPhoto, Skeleton, Status, useToast, type MultiGroup, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ClearFilters, ListPager, RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator, SearchField } from '@/components/placement/ListControls';
import { FiltersToggle, matchesPerson, PAGE_SIZES, SortButton, SortPair, TableLoading, useTableSort } from '@/components/placement/drives/workspace/shared';
import { ChangeDialog, SeasonDrawer, WindowDialog } from '@/components/placement/participation/Dialogs';
import { ParticipationDrawer } from '@/components/placement/participation/ParticipationDrawer';
import { SendNoticeDialog, useCanSendNotices } from '@/components/people/SendNotice';
import { INTERESTED, REG_KEY, REG_LABEL, REG_TONE, SOURCE_LABEL, type ListResp, type Row, type Source, type Summary } from '@/components/placement/participation/model';
import styles from '@/components/placement/participation/participation.module.css';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { REASONS, type PStatus } from '@/lib/placement';
import { completionColor, WINDOW_TONE } from '@/lib/placementHub';
import { useCan, useMe, useTerm } from '@/lib/session';

// ── The student's decision: Interested (at any step after saying yes) · Not interested · Pending ──

type Decision = 'INTERESTED' | 'NOT_INTERESTED' | 'NOT_DECIDED';
const decisionOf = (s: PStatus): Decision => (s === 'NOT_INTERESTED' || s === 'NOT_DECIDED' ? s : 'INTERESTED');
const DECISION_VIEW: Array<{ value: Decision; label: string; hint: string; tone: 'ok' | 'neutral' | 'warn' }> = [
  { value: 'INTERESTED', label: 'Interested', hint: 'Said yes — registering or registered', tone: 'ok' },
  { value: 'NOT_INTERESTED', label: 'Not interested', hint: 'Opted out of placement', tone: 'neutral' },
  { value: 'NOT_DECIDED', label: 'Pending', hint: 'Hasn’t answered yet', tone: 'warn' },
];
const DECISION_OF = Object.fromEntries(DECISION_VIEW.map((d) => [d.value, d])) as Record<Decision, (typeof DECISION_VIEW)[number]>;
const DECISION_ORDER: Record<Decision, number> = { INTERESTED: 0, NOT_DECIDED: 1, NOT_INTERESTED: 2 };
/** A decision as the statuses behind it (for the export). */
const statusesOf = (d: string): PStatus[] => (d === 'INTERESTED' ? INTERESTED : [d as PStatus]);

// ── Filters: any value within a filter, every filter across ──

type Filters = { decision: string[]; reason: string[]; source: string[]; reg: string[]; window: string[]; batch: string[]; degree: string[]; department: string[]; section: string[]; roll: string[] };
type Key = keyof Filters;
const NONE: Filters = { decision: [], reason: [], source: [], reg: [], window: [], batch: [], degree: [], department: [], section: [], roll: [] };
const KEYS = Object.keys(NONE) as Key[];
const valueOf: Record<Key, (x: Row) => string> = {
  decision: (x) => decisionOf(x.status),
  reason: (x) => x.reasonCode ?? '',
  source: (x) => x.sourceCode ?? '',
  reg: (x) => REG_KEY[x.registration],
  window: (x) => x.window.state,
  batch: (x) => x.batchId ?? '—',
  degree: (x) => x.degreeId ?? '—',
  department: (x) => x.departmentId ?? '—',
  section: (x) => x.sectionId ?? '—',
  roll: (x) => x.roll ?? '—',
};
const passes = (x: Row, f: Filters, skip?: Key) => KEYS.every((k) => k === skip || !f[k].length || f[k].includes(valueOf[k](x)));

/** Two filters hold more than one kind of value: Decision (decision · reason · responded via), Registration (progress · window). */
const PREFIX: Partial<Record<Key, string>> = { decision: 'd', reason: 'r', source: 's', reg: 'g', window: 'w' };
const joinOf = (f: Filters, keys: Key[]) => keys.flatMap((k) => f[k].map((v) => `${PREFIX[k]}:${v}`));
const splitOf = (v: string[], keys: Key[]) => Object.fromEntries(keys.map((k) => [k, v.filter((x) => x.startsWith(`${PREFIX[k]}:`)).map((x) => x.slice(2))])) as Partial<Filters>;
const DECISION_KEYS: Key[] = ['decision', 'reason', 'source'];
const REG_KEYS: Key[] = ['reg', 'window'];
const DECISION_GROUPS: MultiGroup[] = [
  { key: 'decision', label: 'Decision' },
  { key: 'reason', label: 'Reason · not interested', empty: 'No one has opted out' },
  { key: 'source', label: 'Responded via', empty: 'No responses yet' },
];
const REG_GROUPS: MultiGroup[] = [
  { key: 'reg', label: 'Registration' },
  { key: 'window', label: 'Registration window' },
];
const REG_OPTIONS: Array<[string, string]> = [['none', 'Not started'], ['draft', 'In progress'], ['submitted', 'Completed']];
const WINDOW_OPTIONS: Array<[string, string]> = [['OPEN', 'Window open now'], ['SCHEDULED', 'Window scheduled'], ['CLOSED', 'Window closed'], ['NONE', 'No window set']];
/** ?tab= from older links and the Overview. */
const PRESET: Record<string, Decision[]> = { nd: ['NOT_DECIDED'], int: ['INTERESTED'], not: ['NOT_INTERESTED'] };
const same = (a: string[], b: string[]) => a.length === b.length && b.every((v) => a.includes(v));
const csv = (v: string[]) => (v.length ? v.join(',') : undefined);
const pctOf = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

// ── Sorting (every heading) ──

const REG_RANK: Record<Row['registration'], number> = { NOT_STARTED: 0, DRAFT: 1, SUBMITTED: 2 };
const text = (a: string | null, b: string | null, dir: number) => (!a || !b ? (a === b ? 0 : a ? -1 : 1) : dir * a.localeCompare(b, undefined, { numeric: true }));
/** Registration progress: not interested lowest, then pending students who haven't started, then by how much is filled in. */
const progressOf = (x: Row) => (x.status === 'NOT_INTERESTED' ? -2 : x.status === 'NOT_DECIDED' && x.registration === 'NOT_STARTED' ? -1 : x.registration === 'NOT_STARTED' ? 0 : x.completion);
/** The date registration is open until — blank for students who opted out or have no window. */
const untilOf = (x: Row) => (x.status === 'NOT_INTERESTED' || x.window.state === 'NONE' ? null : x.window.closesAt);
const SORTS: Record<string, (a: Row, b: Row, dir: number) => number> = {
  name: (a, b, dir) => dir * a.name.localeCompare(b.name),
  roll: (a, b, dir) => text(a.roll, b.roll, dir),
  degree: (a, b, dir) => dir * a.degree.localeCompare(b.degree),
  dept: (a, b, dir) => dir * a.dept.localeCompare(b.dept),
  decision: (a, b, dir) => dir * (DECISION_ORDER[decisionOf(a.status)] - DECISION_ORDER[decisionOf(b.status)]),
  progress: (a, b, dir) => dir * (progressOf(a) - progressOf(b) || REG_RANK[a.registration] - REG_RANK[b.registration]),
  until: (a, b, dir) => text(untilOf(a), untilOf(b), dir),
};

/** Every student in the season; the list endpoint pages at 200. */
async function allRows() {
  const get = (page: number) => api.get<ListResp>('/placement/participation', { page, pageSize: 200, sort: 'roll' });
  const first = await get(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => get(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}

function Participation() {
  const t = useTerm();
  const can = useCan();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [f, setF] = useState<Filters>(() => ({ ...NONE, decision: PRESET[params.get('tab') ?? ''] ?? [] }));
  const [showFilters, setShowFilters] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [person, setPerson] = useState<string | null>(params.get('person'));
  const [change, setChange] = useState<{ userId: string; name: string; status: PStatus } | null>(null);
  const [windowFor, setWindowFor] = useState<string[] | null>(null);
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState(params.get('settings') === '1');
  const { sort, toggle: onSort, ariaSort } = useTableSort({ key: 'roll', dir: 'asc' });
  useEffect(() => setPage(1), [search, f, sort, pageSize]);

  const summary = useQuery({ queryKey: ['placement', 'participation', 'summary'], queryFn: () => api.get<Summary>('/placement/participation/summary'), retry: false });
  const list = useQuery({ queryKey: ['placement', 'participation', 'rows'], queryFn: allRows, enabled: summary.isSuccess });
  const all = useMemo(() => list.data ?? [], [list.data]);
  const s = summary.data;

  const canEdit = can('placement.participation.edit');
  // DPC verification and PC confirmation happen in the registration review (documents, order, assigned reviewers).
  const canReview = can('placement.participation.approve') || can('placement.registration.approve');
  const canWindow = can('placement.registration.edit') && me?.user.kind !== 'STUDENT';
  const canSeason = canEdit && me?.scopes['placement.participation.edit'] === 'COLLEGE';

  const done = () => {
    setSel(new Set());
    void qc.invalidateQueries({ queryKey: ['placement'] });
    void qc.invalidateQueries({ queryKey: ['people'] });
  };
  const remindAll = useMutation({
    mutationFn: () => api.post<{ sent: number }>('/placement/participation/remind-undecided'),
    onSuccess: (r) => {
      toast({ message: `Reminder sent to ${fmt.int(r.sent)} undecided student${r.sent === 1 ? '' : 's'}` });
      void qc.invalidateQueries({ queryKey: ['placement'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const bulk = useMutation({
    mutationFn: (v: { action: 'remind' | 'interested'; ids: string[]; note?: string }) => api.post<{ updated: number; skipped: number }>('/placement/participation/bulk', v),
    onSuccess: (r, v) => {
      toast({ message: `${v.action === 'remind' ? 'Reminded' : 'Updated'} ${fmt.int(r.updated)}${r.skipped ? ` · ${fmt.int(r.skipped)} skipped (not at this step)` : ''}` });
      done();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const closeWindow = useMutation({
    mutationFn: (ids: string[]) => api.post<{ updated: number; skipped: string[] }>('/placement/participation/window', { action: 'close', ids }),
    onSuccess: (r) => {
      toast({ message: `Registration closed for ${r.updated} student${r.updated === 1 ? '' : 's'}${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]})` : ''}`, tone: !r.updated && r.skipped.length ? 'error' : undefined });
      done();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  // ── Rows ──
  const q = search.trim();
  // Tiles and the invitation band describe the students in the other filters; the decision is what the tiles split.
  const base = useMemo(() => all.filter((x) => passes(x, f, 'decision')), [all, f]);
  const filtered = useMemo(() => {
    const by = SORTS[sort.key] ?? SORTS.roll!;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return all.filter((x) => matchesPerson(q, x) && passes(x, f)).sort((a, b) => by(a, b, dir) || text(a.roll, b.roll, 1) || a.name.localeCompare(b.name));
  }, [all, f, q, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);

  // Faceted counts: each option counts the students matching the search and every OTHER filter.
  const facet = useMemo(() => {
    const out = {} as Record<Key, Map<string, number>>;
    for (const k of KEYS) {
      const m = new Map<string, number>();
      for (const x of all) if (matchesPerson(q, x) && passes(x, f, k)) m.set(valueOf[k](x), (m.get(valueOf[k](x)) ?? 0) + 1);
      out[k] = m;
    }
    return out;
  }, [all, f, q]);
  const n = (k: Key, v: string) => facet[k].get(v) ?? 0;

  // ── Filter options (only what exists in the season) ──
  const byId = <T extends string | null>(get: (x: Row) => T) => [...new Map(all.map((x) => [get(x) ?? '—', x] as const)).entries()];
  const underDegree = (x: Row) => !f.degree.length || f.degree.includes(valueOf.degree(x));
  const decisionOptions: MultiOption[] = [
    ...DECISION_VIEW.map((d) => ({ value: `d:${d.value}`, label: d.label, hint: d.hint, count: n('decision', d.value), group: 'decision' })),
    ...REASONS.filter(([code]) => all.some((x) => x.reasonCode === code)).map(([code, label]) => ({ value: `r:${code}`, label, count: n('reason', code), group: 'reason' })),
    ...(Object.keys(SOURCE_LABEL) as Source[]).filter((code) => all.some((x) => x.sourceCode === code)).map((code) => ({ value: `s:${code}`, label: SOURCE_LABEL[code], count: n('source', code), group: 'source' })),
  ];
  const regOptions: MultiOption[] = [
    ...REG_OPTIONS.map(([v, label]) => ({ value: `g:${v}`, label, count: n('reg', v), group: 'reg' })),
    ...WINDOW_OPTIONS.map(([v, label]) => ({ value: `w:${v}`, label, count: n('window', v), group: 'window' })),
  ];
  const batchOptions: MultiOption[] = byId((x) => x.batchId)
    .filter(([, x]) => underDegree(x))
    .sort(([, a], [, b]) => Number(a.batchPassedOut) - Number(b.batchPassedOut) || a.batch.localeCompare(b.batch, undefined, { numeric: true }) || a.degree.localeCompare(b.degree))
    .map(([id, x]) => ({ value: id, label: x.batch, hint: [x.degree, x.batchPassedOut && 'Passed out'].filter(Boolean).join(' · '), count: n('batch', id) }));
  const degreeOptions: MultiOption[] = byId((x) => x.degreeId)
    .sort(([, a], [, b]) => a.degree.localeCompare(b.degree))
    .map(([id, x]) => ({ value: id, label: x.degree, count: n('degree', id) }));
  const departmentOptions: MultiOption[] = byId((x) => x.departmentId)
    .filter(([, x]) => underDegree(x))
    .sort(([, a], [, b]) => a.dept.localeCompare(b.dept))
    .map(([id, x]) => ({ value: id, label: x.dept, hint: x.degree, count: n('department', id) }));
  const sectionOptions: MultiOption[] = byId((x) => x.sectionId)
    .filter(([, x]) => underDegree(x) && (!f.department.length || f.department.includes(valueOf.department(x))) && (!f.batch.length || f.batch.includes(valueOf.batch(x))))
    .sort(([, a], [, b]) => `${a.dept} ${a.batch} ${a.sec}`.localeCompare(`${b.dept} ${b.batch} ${b.sec}`, undefined, { numeric: true }))
    .map(([id, x]) => ({ value: id, label: x.sec === '—' ? 'No section' : `Section ${x.sec}`, hint: `${x.dept} · ${x.batch}`, count: n('section', id) }));
  // Roll numbers of the students in the other filters, with the name to tell them apart.
  const rollOptions: MultiOption[] = all
    .filter((x) => x.roll && passes(x, f, 'roll'))
    .sort((a, b) => text(a.roll, b.roll, 1))
    .map((x) => ({ value: x.roll!, label: x.roll!, hint: x.name }));
  // Narrowing the degree keeps only departments and batches under it; a narrower department keeps only its sections.
  const pickDegrees = (v: string[]) =>
    setF((cur) => {
      const inDegree = (key: 'department' | 'batch') => (id: string) => all.some((x) => valueOf[key](x) === id && v.includes(valueOf.degree(x)));
      return v.length ? { ...cur, degree: v, department: cur.department.filter(inDegree('department')), batch: cur.batch.filter(inDegree('batch')), section: [] } : { ...cur, degree: v };
    });
  const pickDepartments = (v: string[]) => setF((cur) => ({ ...cur, department: v, section: v.length ? cur.section.filter((id) => all.some((x) => valueOf.section(x) === id && v.includes(valueOf.department(x)))) : cur.section }));
  const activeFilters = [DECISION_KEYS, REG_KEYS, ['batch'], ['degree'], ['department'], ['section'], ['roll']].filter((keys) => keys.some((k) => f[k as Key].length)).length;
  const filtering = !!q || activeFilters > 0;
  const clearFilters = () => setF(NONE);
  const clearAll = () => (setSearch(''), setF(NONE));

  // ── Tiles and the invitation band ──
  const stat = useMemo(() => {
    const c = (pred: (x: Row) => boolean) => base.filter(pred).length;
    return {
      total: base.length,
      interested: c((x) => INTERESTED.includes(x.status)),
      approved: c((x) => x.status === 'APPROVED'),
      notInterested: c((x) => x.status === 'NOT_INTERESTED'),
      notDecided: c((x) => x.status === 'NOT_DECIDED'),
      sent: c((x) => x.invite.sent),
      delivered: c((x) => x.invite.delivered),
      opened: c((x) => x.invite.opened),
      bounced: c((x) => x.invite.bounced),
    };
  }, [base]);
  const responded = stat.total - stat.notDecided;
  const ready = !!list.data;
  const tile = (v: number) => (ready ? v : undefined);
  const ratio = (v: number) => (ready ? (stat.total ? v / stat.total : 0) : undefined);
  const pickTile = (decisions: Decision[]) => setF((cur) => ({ ...cur, decision: same(cur.decision, decisions) ? [] : decisions, reason: decisions.includes('NOT_INTERESTED') ? cur.reason : [] }));
  const isTile = (decisions: Decision[]) => same(f.decision, decisions);

  // ── Selection: bulk changes (Participation → Edit), and a notification to the ticked students (any staff) ──
  const canSend = useCanSendNotices();
  const canBulk = canEdit || canSend;
  const onPage = visible.map((x) => x.userId);
  const allOnPage = onPage.length > 0 && onPage.every((id) => sel.has(id));
  const someOnPage = onPage.some((id) => sel.has(id));
  const togglePage = () => setSel((cur) => {
    const next = new Set(cur);
    for (const id of onPage) if (allOnPage) next.delete(id); else next.add(id);
    return next;
  });
  const toggle = (id: string, on: boolean) => setSel((cur) => {
    const next = new Set(cur);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const ids = [...sel];
  const opened = all.find((x) => x.userId === person);

  if (summary.isError) {
    const e = summary.error as ApiError;
    return (
      <>
        <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Participation']} />
        <div className={styles.content}>
          {e.status === 404 ? (
            <EmptyState title="No placement season yet" className={styles.empty} actions={canEdit && <Button variant="primary" onClick={() => setSettings(true)}>Set up the season</Button>}>
              Pick the eligible {t('label.batch', { plural: true, lower: true })} and the opt-in window. Eligible {t('label.student', { plural: true, lower: true })} then get one participation email — Willing or Not willing.
            </EmptyState>
          ) : (
            <ErrorState message={e.message} onRetry={() => summary.refetch()} />
          )}
        </div>
        <SeasonDrawer open={settings} onClose={() => setSettings(false)} />
      </>
    );
  }

  const batchLabel = s && [...new Set(s.season.batches.map((b) => b.label))].join(', ');
  const exportUrl = api.url('/placement/participation/export', {
    statuses: csv(f.decision.flatMap(statusesOf)),
    reasons: csv(f.reason),
    sources: csv(f.source),
    regs: csv(f.reg),
    windows: csv(f.window),
    batchIds: csv(f.batch.filter((v) => v !== '—')),
    degreeIds: csv(f.degree.filter((v) => v !== '—')),
    departmentIds: csv(f.department.filter((v) => v !== '—')),
    sectionIds: csv(f.section.filter((v) => v !== '—')),
    rolls: csv(f.roll.filter((v) => v !== '—')),
    q: q || undefined,
    sort: 'roll',
  });

  return (
    <>
      <PageBar
        crumbs={[{ label: 'Placement', href: '/placement' }, 'Participation']}
        meta={s ? `Season ${s.season.name}${batchLabel ? ` · Batch ${batchLabel}` : ''}` : undefined}
        actions={canSeason && <Button icon="calendar" onClick={() => setSettings(true)}>Season settings</Button>}
      />
      <div className={styles.content}>
        {/* How the participation email went, and the opt-in window. */}
        <section className={styles.band} aria-label="Invitation email and opt-in window">
          <div className={styles.bandTitle} title="Invitation email — one per eligible student">
            <span className={styles.bandIcon} aria-hidden="true"><Icon name="mail" size={14} /></span>
            <span className={styles.bandName}>
              <b>Invitation email</b>
              <small>One per eligible student</small>
            </span>
          </div>
          {ready && s ? (
            <>
              <Metric label="Sent" value={stat.sent} />
              <Metric label="Delivered" value={stat.delivered} of={stat.sent} title="Of the emails sent" />
              <Metric label="Opened" value={stat.opened} of={stat.sent} title="Of the emails sent" />
              <Metric label="Bounced" value={stat.bounced} of={stat.sent} danger={stat.bounced > 0} title="Every copy bounced — check the student’s email address" />
              <Metric label="Responded" value={responded} of={stat.total} title="Students who answered — by the email link, the app, the portal or through staff" />
              <div className={styles.window} title={`Students can change their decision freely until ${fmt.day(s.season.closesAt)}; after that it becomes a request you approve`}>
                <span className={styles.windowTop}>
                  Opt-in window
                  <b className={cx(s.season.open && s.season.daysLeft <= 7 && styles.soon)}>{s.season.open ? `${s.season.daysLeft} day${s.season.daysLeft === 1 ? '' : 's'} left` : 'Closed'}</b>
                </span>
                <span className={styles.windowBottom}>
                  <span className={styles.windowDates}>{fmt.day(s.season.opensAt)} → {fmt.day(s.season.closesAt)}</span>
                  <span className={styles.track} role="progressbar" aria-label="Opt-in window elapsed" aria-valuenow={Math.round(s.season.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${s.season.progress * 100}%` }} />
                  </span>
                </span>
              </div>
            </>
          ) : (
            <div className={styles.bandSkeleton}>{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} w={64} h={22} />)}</div>
          )}
        </section>

        <StatTiles label="Decisions">
          <StatTile index={0} label="Total students" tone="orange" icon="person" value={tile(stat.total)} meta={batchLabel ? `Batch ${batchLabel}` : undefined} ratio={ratio(responded)} ratioLabel={`${pctOf(responded, stat.total)}% have responded`} onClick={() => setF((cur) => ({ ...cur, decision: [] }))} />
          <StatTile index={1} label="Interested" tone="green" icon="check" value={tile(stat.interested)} meta={ready ? `${fmt.int(stat.approved)} approved` : undefined} ratio={ratio(stat.interested)} ratioLabel={`${pctOf(stat.interested, stat.total)}% of students · ${fmt.int(stat.approved)} approved for drives`} onClick={() => pickTile(['INTERESTED'])} active={isTile(['INTERESTED'])} />
          <StatTile index={2} label="Not interested" tone="slate" icon="x" value={tile(stat.notInterested)} meta="Still active users" title="Opting out of placement removes no one — they keep every other module" ratio={ratio(stat.notInterested)} ratioLabel={`${pctOf(stat.notInterested, stat.total)}% of students`} onClick={() => pickTile(['NOT_INTERESTED'])} active={isTile(['NOT_INTERESTED'])} />
          <StatTile
            index={3}
            label="Pending"
            tone="indigo"
            icon="history"
            value={tile(stat.notDecided)}
            meta={s ? (s.season.open ? (s.lastReminderAt ? `Reminded ${fmt.ago(s.lastReminderAt, me?.now ?? new Date())} ago` : 'Not reminded yet') : `Window closed ${fmt.day(s.season.closesAt)}`) : undefined}
            ratio={ratio(stat.notDecided)}
            ratioLabel={`${pctOf(stat.notDecided, stat.total)}% of students`}
            onClick={() => pickTile(['NOT_DECIDED'])}
            active={isTile(['NOT_DECIDED'])}
          />
        </StatTiles>

        {/* Row 1: wide search, the filters toggle, then the actions. Row 2: every filter on one line. */}
        <div className={styles.toolbar}>
          <SearchField value={search} onChange={setSearch} label="Search students" placeholder="Search by student name or roll number" className={styles.search} />
          <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={activeFilters} controls="participation-filters" />
          <span className={styles.toolbarEnd}>
            {can('placement.participation.export') && (
              <Button icon="download" disabled={!filtered.length} onClick={() => window.location.assign(exportUrl)} title="Download the students in this view as CSV">
                Export
              </Button>
            )}
            {s?.season.open && canEdit && s.notDecided > 0 && (
              <Button variant="primary" icon="mail" loading={remindAll.isPending} onClick={() => remindAll.mutate()} className={styles.primary} title="Email every student who hasn’t decided yet">
                Remind undecided<span className={styles.primaryCount}>{fmt.int(s.notDecided)}</span>
              </Button>
            )}
          </span>
        </div>
        {showFilters && (
          <div id="participation-filters" className={styles.filterRow} role="group" aria-label="Filter students">
            <MultiSelect icon="check" label="Decision" allLabel="All decisions" options={decisionOptions} groups={DECISION_GROUPS} value={joinOf(f, DECISION_KEYS)} onChange={(v) => setF((cur) => ({ ...cur, ...splitOf(v, DECISION_KEYS) }))} panelWidth={290} className={styles.filter} />
            <MultiSelect icon="file" label="Registration" allLabel="All registrations" options={regOptions} groups={REG_GROUPS} value={joinOf(f, REG_KEYS)} onChange={(v) => setF((cur) => ({ ...cur, ...splitOf(v, REG_KEYS) }))} panelWidth={260} className={styles.filter} />
            <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={batchOptions} value={f.batch} onChange={(v) => setF((cur) => ({ ...cur, batch: v }))} panelWidth={260} className={styles.filter} />
            <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={f.degree} onChange={pickDegrees} className={styles.filter} />
            <MultiSelect icon="building" label="Department" allLabel="All departments" options={departmentOptions} value={f.department} onChange={pickDepartments} searchable panelWidth={300} className={styles.filter} />
            <MultiSelect icon="columns" label="Section" allLabel="All sections" options={sectionOptions} value={f.section} onChange={(v) => setF((cur) => ({ ...cur, section: v }))} searchable panelWidth={260} empty="No sections in this season" className={styles.filter} />
            <MultiSelect icon="tag" label="Roll number" allLabel="All roll numbers" options={rollOptions} value={f.roll} onChange={(v) => setF((cur) => ({ ...cur, roll: v }))} searchable panelWidth={260} empty="No students in these filters" className={styles.filter} />
            {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
          </div>
        )}

        {list.isError ? (
          <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
        ) : !list.data ? (
          <TableLoading label="Loading students" rows={8} />
        ) : !filtered.length ? (
          <EmptyState title={all.length ? 'No students match' : 'No students in this season yet'} className={styles.empty} actions={filtering ? <Button icon="x" onClick={clearAll}>Clear search and filters</Button> : undefined}>
            {all.length ? 'Try another search or change the filters.' : 'Students appear here once the season includes their batch.'}
          </EmptyState>
        ) : (
          <div className={styles.scroll} role="region" aria-label="Students table" tabIndex={0}>
            <table className={styles.table}>
              <caption className="sr-only">Students in the placement season with their decision, registration progress and the date registration is open until</caption>
              <colgroup>
                {canBulk && <col className={styles.colCheck} />}
                <col className={styles.colIndex} />
                <col />
                <col style={{ width: 80 }} />
                <col style={{ width: 104 }} />
                <col style={{ width: 148 }} />
                <col style={{ width: 204 }} />
                <col style={{ width: 168 }} />
                <col className={styles.colMenu} />
              </colgroup>
              <thead>
                <tr>
                  {canBulk && (
                    <th scope="col" className={styles.check}>
                      <Checkbox label="Select every student on this page" checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage} />
                    </th>
                  )}
                  <th scope="col" className={styles.index}>S.No</th>
                  <th scope="col" aria-sort={ariaSort('name', 'roll')}><SortPair top={{ key: 'name', label: 'Student' }} sub={{ key: 'roll', label: 'Roll no.' }} sort={sort} onSort={onSort} /></th>
                  {(
                    [
                      ['degree', 'Degree'],
                      ['dept', 'Department'],
                      ['decision', 'Student decision'],
                      ['progress', 'Registration progress'],
                      ['until', 'Registration until'],
                    ] as const
                  ).map(([key, label]) => (
                    <th key={key} scope="col" aria-sort={ariaSort(key)}>
                      <SortButton label={label} sortKey={key} sort={sort} onSort={onSort} />
                    </th>
                  ))}
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody key={`${current}-${pageSize}`}>
                {visible.map((x, i) => {
                  const on = sel.has(x.userId);
                  const windowSet = x.window.state === 'OPEN' || x.window.state === 'SCHEDULED';
                  return (
                    <tr
                      key={x.userId}
                      className={cx(styles.row, on && styles.rowOn, person === x.userId && styles.rowOpen)}
                      style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('a, button, input, label, [role="dialog"], [role="menu"]') || window.getSelection()?.toString()) return;
                        setPerson(x.userId);
                      }}
                    >
                      {canBulk && (
                        <td className={styles.check}>
                          <Checkbox label={`Select ${x.name}`} checked={on} onChange={(v) => toggle(x.userId, v)} />
                        </td>
                      )}
                      <td className={styles.index}>{(current - 1) * pageSize + i + 1}</td>
                      <td>
                        <div className={styles.studentRow}>
                          <PersonPhoto name={x.name} src={x.image} size={30} />
                          <div className={styles.student}>
                            <button type="button" className={styles.studentName} onClick={() => setPerson(x.userId)} title={`Open ${x.name}’s participation`}>{x.name}</button>
                            <span className={styles.sub}>{x.roll ? <code>{x.roll}</code> : 'No roll number'}</span>
                          </div>
                        </div>
                      </td>
                      <td>{x.degree}</td>
                      <td><span className="block truncate" title={x.departmentName ?? undefined}>{x.dept}</span></td>
                      <td><DecisionCell x={x} /></td>
                      <td><ProgressCell x={x} /></td>
                      <td><UntilCell x={x} /></td>
                      <td>
                        <div className={styles.actionsCell}>
                          <RowMenu label={`Actions for ${x.name}`}>
                            {(close) => (
                              <>
                                <RowMenuButton icon="eye" onClick={() => (close(), setPerson(x.userId))}>View details</RowMenuButton>
                                <RowMenuLink href={`/placement/registrations/${x.userId}`} icon="file" onClick={close}>
                                  {canReview && (x.status === 'REGISTERED' || x.status === 'VERIFIED') ? (x.status === 'REGISTERED' ? 'Review · DPC verification' : 'Review · PC confirmation') : 'Registration & documents'}
                                </RowMenuLink>
                                {(canEdit || canWindow) && <RowMenuSeparator />}
                                {canEdit && <RowMenuButton icon="swap" onClick={() => (close(), setChange({ userId: x.userId, name: x.name, status: x.status }))}>Change on behalf…</RowMenuButton>}
                                {canEdit && (x.status === 'NOT_DECIDED' || x.status === 'INTERESTED') && <RowMenuButton icon="mail" onClick={() => (close(), bulk.mutate({ action: 'remind', ids: [x.userId] }))}>Send reminder</RowMenuButton>}
                                {canWindow && x.status !== 'NOT_INTERESTED' && <RowMenuButton icon="calendar" onClick={() => (close(), setWindowFor([x.userId]))}>{windowSet ? 'Change registration dates…' : 'Open registration…'}</RowMenuButton>}
                                {canWindow && windowSet && <RowMenuButton icon="lock" onClick={() => (close(), closeWindow.mutate([x.userId]))}>Close registration</RowMenuButton>}
                              </>
                            )}
                          </RowMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.data && filtered.length > 0 && <ListPager total={filtered.length} page={current} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="student" many="students" />}
      </div>

      {/* Ticked rows: the bar sits at the bottom of the window (portalled so nothing can pin it to a panel). */}
      {canBulk && sel.size > 0 && typeof document !== 'undefined' && createPortal(
        <BulkBar count={sel.size} onClear={() => setSel(new Set())} noun={sel.size === 1 ? 'student selected' : 'students selected'}>
          {sel.size < filtered.length && <BulkButton icon="check" onClick={() => setSel(new Set(filtered.map((x) => x.userId)))}>Select all {fmt.int(filtered.length)}</BulkButton>}
          {canSend && <BulkButton icon="inbox" onClick={() => setSending(true)}>Send notification</BulkButton>}
          {canEdit && <BulkButton icon="mail" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: 'remind', ids })}>Remind</BulkButton>}
          {canEdit && <BulkButton disabled={bulk.isPending} onClick={() => bulk.mutate({ action: 'interested', ids, note: 'Bulk update by placement cell' })}>Mark interested</BulkButton>}
          {canWindow && <BulkButton icon="calendar" onClick={() => setWindowFor(ids)}>Open registration</BulkButton>}
          {canWindow && <BulkButton icon="lock" disabled={closeWindow.isPending} onClick={() => closeWindow.mutate(ids)}>Close registration</BulkButton>}
        </BulkBar>,
        document.body,
      )}

      <ParticipationDrawer
        userId={person}
        image={opened?.image}
        canReview={canReview}
        onClose={() => {
          setPerson(null);
          if (params.get('person')) router.replace('/placement/participation', { scroll: false });
        }}
        onChange={(d) => setChange({ userId: d.userId, name: d.name, status: d.status })}
        onWindow={(id) => setWindowFor([id])}
      />
      {change && <ChangeDialog open onClose={() => setChange(null)} userId={change.userId} name={change.name} status={change.status} />}
      {windowFor && <WindowDialog ids={windowFor} onClose={() => setWindowFor(null)} onDone={() => setSel(new Set())} />}
      {sending && (
        <SendNoticeDialog
          userIds={ids}
          names={all.filter((x) => sel.has(x.userId)).map((x) => x.name)}
          from="Placement → Participation"
          draft={{ href: '/me/placement', hrefLabel: 'their placement page' }}
          onClose={() => setSending(false)}
          onSent={() => setSel(new Set())}
        />
      )}
      <SeasonDrawer open={settings} onClose={() => { setSettings(false); if (params.get('settings')) router.replace('/placement/participation', { scroll: false }); }} />
    </>
  );
}

/** One number in the invitation band, with its share of `of` when given. */
function Metric({ label, value, of, danger, title }: { label: string; value: number; of?: number; danger?: boolean; title?: string }) {
  return (
    <div className={cx(styles.metric, danger && styles.metricDanger)} title={title}>
      <span>{label}</span>
      <span className={styles.metricValue}>
        <b>{fmt.int(value)}</b>
        {of !== undefined && <small>{pctOf(value, of)}%</small>}
      </span>
    </div>
  );
}

/** The student's decision only — Interested, Not interested or Pending (the details are in the row's drawer). */
function DecisionCell({ x }: { x: Row }) {
  const d = DECISION_OF[decisionOf(x.status)];
  const how = [x.date && `Answered ${fmt.day(x.date)}`, x.date && x.source, x.status === 'NOT_INTERESTED' && x.reason !== '—' && x.reason !== 'Hidden' && x.reason].filter(Boolean).join(' · ');
  return (
    <span className={styles.line} title={how || undefined}>
      <Status tone={d.tone}>{d.label}</Status>
      {x.request && (
        <span className={styles.asked} title={`Asked on ${fmt.day(x.request.at)} to change to ${x.request.label.toLowerCase()} — open the student to decide`}>
          <Icon name="swap" size={10} />Change asked
        </span>
      )}
    </span>
  );
}

/** Interested: Not started (red) · In progress · Completed over how much is filled in. Not interested: 0% in red. Pending: 0%, waiting for their answer. */
function ProgressCell({ x }: { x: Row }) {
  if (x.status === 'NOT_INTERESTED') {
    return (
      <div className={styles.stack} title="Opted out of placement — no registration">
        <Status tone="danger" className={styles.regNotStarted}>Not interested</Status>
        <span className={cx(styles.meter, styles.meterNone)}>
          <span className={styles.meterTrack} />
          <b>0%</b>
        </span>
      </div>
    );
  }
  if (x.status === 'NOT_DECIDED' && x.registration === 'NOT_STARTED') {
    return (
      <div className={styles.stack} title="They can register once they say they’re interested">
        <Status tone="neutral">Waiting for decision</Status>
        <span className={cx(styles.meter, styles.meterMuted)}>
          <span className={styles.meterTrack} />
          <b>0%</b>
        </span>
      </div>
    );
  }
  const notStarted = x.registration === 'NOT_STARTED';
  const pct = notStarted ? 0 : x.completion;
  return (
    <div className={styles.stack} title={x.registration === 'SUBMITTED' && x.submittedAt ? `Submitted ${fmt.day(x.submittedAt)} · ${pct}% of the profile filled in` : `${pct}% of the profile filled in`}>
      <Status tone={REG_TONE[x.registration]} className={cx(notStarted && styles.regNotStarted)}>{REG_LABEL[x.registration]}</Status>
      <span className={cx(styles.meter, notStarted && styles.meterNone)}>
        <span className={styles.meterTrack}><span style={{ width: `${pct}%`, background: completionColor(pct) }} /></span>
        <b>{pct}%</b>
      </span>
    </div>
  );
}

/** The date (and time) registration is open until, with whether it's open now. */
function UntilCell({ x }: { x: Row }) {
  const w = x.window;
  if (x.status === 'NOT_INTERESTED') return <span className={styles.none}>—</span>;
  if (w.state === 'NONE' || !w.closesAt) return <span className={styles.muted}>Not enabled</span>;
  return (
    <div className={styles.stack} title={`${fmt.dayTime(w.opensAt)} → ${fmt.dayTime(w.closesAt)}${w.setBy ? ` · set by ${w.setBy}` : ''}`}>
      <span className={cx(styles.until, w.state === 'CLOSED' && styles.muted)}>{fmt.date(w.closesAt)} · {fmt.time12(w.closesAt)}</span>
      <Status tone={WINDOW_TONE[w.state]} className={styles.untilState}>{w.state === 'OPEN' ? 'Open now' : w.state === 'SCHEDULED' ? `Opens ${fmt.day(w.opensAt)}` : 'Closed'}</Status>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Participation />
    </Suspense>
  );
}
