'use client';

/**
 * Hall booking → Halls & settings: the halls (details, photo, facilities, how bookings are confirmed, its support team),
 * the college's time slots, closed days, and notices (reminder time, email). Hall names, types, facilities and what a
 * booking can ask for come from Settings → Dynamic fields → Hall (types and facilities also on this page's own tab). Every form starts empty — nothing chosen for you;
 * closing with changes asks first.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import {
  Avatar,
  Button,
  CreatedStamp,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Menu,
  MultiSelect,
  MenuItem,
  Notice,
  Pager,
  SearchSelect,
  Select,
  SkeletonLines,
  Textarea,
  TimeInput,
  Toggle,
  useConfirm,
  useToast,
} from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Structure } from '@/lib/structure';
import {
  facilitiesList,
  kindLabel,
  kindsList,
  PAUSE,
  roleLabel,
  ruleText,
  span,
  STEP_KINDS,
  SUPPORT_TITLES,
  t12,
  THING_GROUPS,
  thingsList,
  useHallVocab,
  type Approval,
  type Closure,
  type Hall,
  type HallMe,
  type HallSettings,
  type Slot,
  type StepKind,
  type TeamRole,
  type ThingGroup,
  type ThingInfo,
} from '@/lib/hall';
import { Facilities, HallCover } from './Visuals';

type Tab = 'halls' | 'slots' | 'closed' | 'notices';

export function Manage() {
  const [tab, setTab] = useState<Tab>('halls');
  return (
    <>
      <PageBar crumbs={['Hall booking', 'Halls & settings']} />
      <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Halls & settings</h1>
          <p className="text-13 text-ink-3">The halls people book, how each is confirmed and who keeps it ready — plus the day’s slots, closed days and notices.</p>
        </header>
        <div className="flex gap-1 border-b border-line" role="tablist">
          {(
            [
              ['halls', 'Halls'],
              ['slots', 'Time slots'],
              ['closed', 'Closed days'],
              ['notices', 'Notices'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cx('relative -mb-px inline-flex h-10 items-center px-3 text-13 first:pl-0', tab === k ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
            >
              {label}
              <span aria-hidden="true" className={cx('absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-ink transition-transform duration-300', tab === k ? 'scale-x-100' : 'scale-x-0')} />
            </button>
          ))}
        </div>
        {tab === 'halls' ? (
          <HallsTab />
        ) : tab === 'slots' ? <SlotsTab /> : tab === 'closed' ? <ClosedTab /> : <NoticesTab />}
      </div>
    </>
  );
}

/**
 * The hall form's "Add a facility": a name typed here joins the college's Facilities list (Settings → Dynamic fields
 * → Hall) and is ticked on this hall, for its count.
 */
function NewFacility({ onAdded }: { onAdded: (code: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const add = useMutation({
    mutationFn: (label: string) => api.post<{ items: Array<{ label: string; code?: string | null }> }>('/fields', { kind: 'hall_facility', label }),
    onSuccess: async (r, label) => {
      const code = r.items.find((x) => x.label.trim().toLowerCase() === label.toLowerCase())?.code;
      await qc.invalidateQueries({ queryKey: ['hall', 'vocab'] });
      void qc.invalidateQueries({ queryKey: ['fields'] });
      setName('');
      if (code) onAdded(code);
      toast({ message: `Added “${label}” to the facilities` });
    },
    onError: (e) => toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : (e as Error).message, tone: 'error' }),
  });
  const submit = () => name.trim().length >= 2 && add.mutate(name.trim());
  return (
    <div className="mt-2 flex items-center gap-2">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), submit())}
        placeholder="Add a facility this hall has, e.g. Generator backup"
        aria-label="A new facility"
        maxLength={80}
        className="max-w-[360px]"
      />
      <Button size="sm" icon="plus" loading={add.isPending} disabled={name.trim().length < 2} onClick={submit}>
        Add facility
      </Button>
    </div>
  );
}

// ───────────── Halls ─────────────

/** Halls on one page of the list. */
const PAGE = 5;
const COLS = 'grid grid-cols-[44px_minmax(230px,1.7fr)_56px_minmax(0,1.2fr)_minmax(0,1fr)_120px_36px] items-center gap-3';

function HallsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  useHallVocab();
  const q = useQuery({ queryKey: ['hall', 'halls'], queryFn: () => api.get<{ items: Hall[] }>('/hall/halls') });
  const [edit, setEdit] = useState<Hall | 'new' | null>(null);
  const [removing, setRemoving] = useState<Hall | null>(null);
  const [pausing, setPausing] = useState<Hall | null>(null);
  // Add / edit / remove follow Halls & settings → Create / Edit / Delete.
  const me = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me') });
  const may = { add: !!me.data?.addHalls, edit: !!me.data?.editHalls, remove: !!me.data?.removeHalls };
  const reopen = useMutation({
    mutationFn: (h: Hall) => api.post(`/hall/halls/${h.id}/active`, { active: true }),
    onSuccess: (_r, h) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: `${h.name} open for bookings` });
    },
  });
  const all = q.data?.items ?? [];
  // Filters: hall name, type, status (Active / Inactive) — each lists what the other two leave, with how many.
  const [names, setNames] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const statusOf = (h: Hall) => (h.active ? 'active' : 'inactive');
  const pass = (h: Hall, skip?: 'name' | 'kind' | 'status') =>
    (skip === 'name' || !names.length || names.includes(h.id)) && (skip === 'kind' || !kinds.length || kinds.includes(h.kind)) && (skip === 'status' || !statuses.length || statuses.includes(statusOf(h)));
  const items = all.filter((h) => pass(h));
  const filtered = names.length + kinds.length + statuses.length > 0;
  const nameOpts = all.filter((h) => pass(h, 'name') || names.includes(h.id)).map((h) => ({ value: h.id, label: h.name, hint: [kindLabel(h.kind), h.building].filter(Boolean).join(' · ') }));
  const kindOpts = [...new Set([...all.map((h) => h.kind), ...kinds])]
    .map((k) => ({ value: k, label: kindLabel(k), count: all.filter((h) => pass(h, 'kind') && h.kind === k).length }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const statusOpts = [
    { value: 'active', label: 'Active', hint: 'Open for bookings', count: all.filter((h) => pass(h, 'status') && h.active).length },
    { value: 'inactive', label: 'Inactive', hint: 'Paused — not taking bookings', count: all.filter((h) => pass(h, 'status') && !h.active).length },
  ];
  const clear = () => (setNames([]), setKinds([]), setStatuses([]));
  // Five halls a page; a page that's gone (a hall removed, a filter) falls back to the last one.
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE));
  const at = Math.min(page, pageCount);
  const shown = items.slice((at - 1) * PAGE, at * PAGE);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {all.length > 0 && (
          <>
            {/* One line: each filter in its own fixed-width box (a MultiSelect fills its box). */}
            <div className="w-[230px] max-[600px]:w-full">
              <MultiSelect icon="building" label="Hall" allLabel="All halls" options={nameOpts} value={names} onChange={(v) => (setNames(v), setPage(1))} searchable panelWidth={300} />
            </div>
            <div className="w-[190px] max-[600px]:w-full">
              <MultiSelect icon="tag" label="Type" allLabel="All types" options={kindOpts} value={kinds} onChange={(v) => (setKinds(v), setPage(1))} panelWidth={240} />
            </div>
            <div className="w-[190px] max-[600px]:w-full">
              <MultiSelect icon="check" label="Status" allLabel="Active & inactive" options={statusOpts} value={statuses} onChange={(v) => (setStatuses(v), setPage(1))} panelWidth={260} />
            </div>
            {filtered && (
              <button type="button" onClick={() => (clear(), setPage(1))} className="text-12 font-medium text-link underline-offset-2 hover:underline">
                Clear filters
              </button>
            )}
          </>
        )}
        <span className="num ml-auto text-13 text-ink-3">{all.length ? (filtered ? `${items.length} of ${all.length} halls` : `${all.length} hall${all.length === 1 ? '' : 's'}`) : ''}</span>
        {may.add && (
          <Button variant="primary" icon="plus" onClick={() => setEdit('new')}>
            Add hall
          </Button>
        )}
      </div>
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonLines rows={6} />
      ) : all.length > 0 && !items.length ? (
        <EmptyState title="No hall matches" compact actions={<Button onClick={() => (clear(), setPage(1))}>Clear filters</Button>}>
          No hall has that name, type and status together — change or clear the filters.
        </EmptyState>
      ) : !items.length ? (
        <EmptyState
          title="No halls yet"
          actions={
            may.add ? (
              <Button variant="primary" icon="plus" onClick={() => setEdit('new')}>
                Add the first hall
              </Button>
            ) : undefined
          }
        >
          Add the seminar halls, auditorium and labs people can book — with their seats, facilities and who keeps them ready.
        </EmptyState>
      ) : (
        <div role="table" aria-label="Halls" className="overflow-x-auto rounded-12 border border-hairline bg-white">
          <div className="min-w-[760px]">
            <div role="row" className={cx(COLS, 'h-[36px] border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
              <span role="columnheader">S.No</span>
              <span role="columnheader">Hall</span>
              <span role="columnheader" className="text-right">
                Seats
              </span>
              <span role="columnheader">Bookings</span>
              <span role="columnheader">Team</span>
              <span role="columnheader">Status</span>
              <span />
            </div>
            {shown.map((h, i) => (
              <div key={h.id} role="row" className={cx(COLS, 'min-h-[60px] border-b border-line-soft px-4 py-2 last:border-b-0 hover:bg-hover', !h.active && 'bg-subtle/60')}>
                <span className="num text-13 text-ink-4">{(at - 1) * PAGE + i + 1}</span>
                <button type="button" onClick={() => may.edit && setEdit(h)} className={cx('flex min-w-0 items-center gap-3 text-left', !may.edit && 'cursor-default')}>
                  <span className="h-10 w-14 shrink-0 overflow-hidden rounded-8">
                    <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} />
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <b className="truncate text-13 font-semibold text-ink hover:underline underline-offset-2">{h.name}</b>
                    <span className="truncate text-12 text-ink-3">
                      {[kindLabel(h.kind), h.building, h.floor].filter(Boolean).join(' · ')}
                      {h.department ? ` · ${h.department.code}’s` : ''}
                    </span>
                    <Facilities list={h.facilities} max={5} className="mt-1" />
                  </span>
                </button>
                <span className="num text-right text-13 font-semibold text-ink">{h.capacity}</span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="line-clamp-2 text-13 text-ink-2">{ruleText(h)}</span>
                  <span className="num text-12 text-ink-4">{h.upcoming ? `${h.upcoming} coming up` : 'None coming up'}</span>
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  {h.team.length ? (
                    <>
                      <span className="flex -space-x-1.5">
                        {[...new Map(h.team.map((t) => [t.user.id, t])).values()].slice(0, 3).map((t) => (
                          <Avatar
                            key={t.user.id}
                            initials={fmt.initials(t.user.name)}
                            size={24}
                            tone={h.team.some((x) => x.user.id === t.user.id && x.role === 'INCHARGE') ? 'accent' : 'neutral'}
                            className="ring-2 ring-white"
                          />
                        ))}
                      </span>
                      <span className="truncate text-12 text-ink-3">
                        {h.team.find((t) => t.role === 'INCHARGE')?.user.name ?? fmt.plural(new Set(h.team.map((t) => t.user.id)).size, 'person', 'people')}
                      </span>
                    </>
                  ) : (
                    <span className="text-12 text-warn-text">No team yet</span>
                  )}
                </span>
                <span className="flex min-w-0 flex-col items-start gap-0.5">
                  <span className={cx('inline-flex h-6 w-fit items-center gap-1 rounded-full px-2 text-12 font-medium', h.active ? 'bg-accent-row text-accent-ink' : 'bg-warn-wash text-warn-text')}>
                    {!h.active && <Icon d={PAUSE} size={11} strokeWidth={2.6} />}
                    {h.active ? 'Active' : 'Inactive'}
                  </span>
                  {!h.active && h.pauseNote && (
                    <span className="max-w-full truncate text-115 text-ink-4" title={h.pauseNote}>
                      {h.pauseNote}
                    </span>
                  )}
                </span>
                {(may.edit || may.remove) && (
                <Menu
                  align="right"
                  trigger={({ toggle }) => (
                    <Button size="icon" variant="ghost" aria-label={`${h.name} options`} onClick={toggle}>
                      <Icon name="dots" size={15} />
                    </Button>
                  )}
                >
                  {(close) => (
                    <>
                      {may.edit && (
                        <MenuItem icon="edit" onClick={() => (close(), setEdit(h))}>
                          Edit hall
                        </MenuItem>
                      )}
                      {may.edit && (
                        <MenuItem icon={h.active ? 'lock' : 'check'} onClick={() => (close(), h.active ? setPausing(h) : reopen.mutate(h))}>
                          {h.active ? 'Make inactive' : 'Make active'}
                        </MenuItem>
                      )}
                      {may.remove && (
                        <MenuItem icon="trash" danger onClick={() => (close(), setRemoving(h))}>
                          Remove hall
                        </MenuItem>
                      )}
                    </>
                  )}
                </Menu>
                )}
              </div>
            ))}
          </div>
          {items.length > PAGE && (
            <div className="border-t border-line">
              <Pager page={at} pageCount={pageCount} total={items.length} shown={shown.length} from={(at - 1) * PAGE + 1} onPage={setPage} />
            </div>
          )}
        </div>
      )}
      {edit && <HallForm hall={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {removing && <RemoveHall hall={removing} onClose={() => setRemoving(null)} />}
      {pausing && <PauseHall hall={pausing} onClose={() => setPausing(null)} />}
    </div>
  );
}

/**
 * Make a hall inactive, asking why (a list, or "Other" to type it) — shown to people booking; its bookings stay.
 * From the hall form it only hands the reason back (`onReason`); from the list it saves it.
 */
function PauseHall({ hall, onClose, onReason }: { hall: { id?: string; name: string; upcoming?: number }; onClose: () => void; onReason?: (reason: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [pick, setPick] = useState<string>(PAUSE_REASONS[0]!);
  const [other, setOther] = useState('');
  const reason = pick === 'Other' ? other.trim() : pick;
  const m = useMutation({
    mutationFn: () => api.post(`/hall/halls/${hall.id}/active`, { active: false, note: reason || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: `${hall.name} is inactive — no new bookings` });
      onClose();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={480}
      title={`Make ${hall.name || 'this hall'} inactive?`}
      description="No new bookings until it’s made active again. People see it as inactive, with your reason."
      footer={
        <>
          <Button onClick={onClose}>Keep it active</Button>
          <Button variant="primary" loading={m.isPending} disabled={pick === 'Other' && !other.trim()} onClick={() => (onReason ? onReason(reason) : m.mutate())}>
            Make inactive
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Reason" help="Shown to people booking">
          {(id) => (
            <Select id={id} value={pick} onChange={(e) => setPick(e.target.value)} data-autofocus>
              {PAUSE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="Other">Other reason</option>
            </Select>
          )}
        </Field>
        {pick === 'Other' && (
          <Field label="Tell us the reason">
            {(id) => <Input id={id} value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. AC repair — back on 20 Oct" maxLength={120} />}
          </Field>
        )}
        {!!hall.upcoming && (
          <p className="text-12 text-warn-text">
            {hall.upcoming} booking{hall.upcoming === 1 ? '' : 's'} coming up stay{hall.upcoming === 1 ? 's' : ''} as {hall.upcoming === 1 ? 'it is' : 'they are'} — cancel them yourself if the hall
            can’t be used.
          </p>
        )}
      </div>
    </Dialog>
  );
}

function RemoveHall({ hall, onClose }: { hall: Hall; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState('');
  const m = useMutation({
    mutationFn: () => api.del(`/hall/halls/${hall.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: `${hall.name} removed` });
      onClose();
    },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={460}
      title={`Remove ${hall.name}?`}
      description="Its past bookings go with it. To stop bookings for a while, pause it instead."
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button variant="danger" icon="trash" loading={m.isPending} onClick={() => m.mutate()}>
            Remove hall
          </Button>
        </>
      }
    >
      {err ? <Notice tone="warn">{err}</Notice> : <p className="text-13 text-ink-2">This can’t be undone.</p>}
    </Dialog>
  );
}

type HallFormState = {
  name: string;
  kind: string;
  building: string;
  floor: string;
  capacity: string;
  description: string;
  facilities: string[];
  /** How many of each ticked facility this hall has (code → count as typed). */
  facilityCounts: Record<string, string>;
  owner: '' | 'college' | 'dept';
  departmentId: string;
  bookableBy: 'ALL' | 'DEPARTMENT';
  approval: Approval | '';
  instantMaxSlots: string;
  instantOwnDept: boolean;
  advanceDays: string;
  maxSlots: string;
  /** Open for bookings, or paused (with why). */
  status: '' | 'open' | 'paused';
  pauseNote: string;
  /** Who approves, in order (when it needs approval). */
  steps: StepRow[];
  /** Person by person: everything each one looks after (ticked). */
  team: Array<{ userId: string; name: string; meta: string; things: TeamRole[] }>;
};
/** `roleId` / `roleName`: the people of a "Chosen people" step were picked from this role (Principal …). */
type StepRow = { kind: StepKind | ''; people: Array<{ id: string; name: string; meta: string }>; roleId?: string; roleName?: string };

function stateOf(h: Hall | null): HallFormState {
  if (!h)
    return {
      name: '',
      kind: '',
      building: '',
      floor: '',
      capacity: '',
      description: '',
      facilities: [],
      facilityCounts: {},
      owner: '',
      departmentId: '',
      bookableBy: 'ALL',
      approval: '',
      instantMaxSlots: '',
      instantOwnDept: false,
      advanceDays: '',
      maxSlots: '',
      status: '',
      pauseNote: '',
      steps: [],
      team: [],
    };
  return {
    name: h.name,
    kind: h.kind,
    building: h.building ?? '',
    floor: h.floor ?? '',
    capacity: String(h.capacity),
    description: h.description ?? '',
    facilities: h.facilities,
    facilityCounts: Object.fromEntries(h.facilities.map((c) => [c, String(h.facilityCounts?.[c] ?? 1)])),
    owner: h.department ? 'dept' : 'college',
    departmentId: h.department?.id ?? '',
    bookableBy: h.bookableBy,
    approval: h.approval,
    instantMaxSlots: h.instantMaxSlots ? String(h.instantMaxSlots) : '',
    instantOwnDept: h.instantOwnDept,
    advanceDays: String(h.advanceDays),
    maxSlots: h.maxSlots ? String(h.maxSlots) : '',
    status: h.active ? 'open' : 'paused',
    pauseNote: h.pauseNote ?? '',
    // A hall that needed approval before steps existed went to its in-charge (else the Hall Manager) — step 1 says so.
    steps: h.approvalSteps.length
      ? h.approvalSteps.map((x) => ({
          kind: x.kind,
          people: x.people.map((u) => ({ id: u.id, name: u.name, meta: [u.designation, u.department].filter(Boolean).join(' · ') })),
          ...(x.role ? { roleId: x.role.id, roleName: x.role.name } : {}),
        }))
      : h.approval === 'INSTANT'
        ? []
        : [{ kind: 'INCHARGE', people: [] }],
    team: [...new Map(h.team.map((t) => [t.user.id, t.user])).values()].map((u) => ({
      userId: u.id,
      name: u.name,
      meta: [u.designation, u.department].filter(Boolean).join(' · '),
      things: h.team.filter((t) => t.user.id === u.id).map((t) => t.role),
    })),
  };
}

/** Add / edit a hall: details & photo, facilities, how bookings are confirmed, its team. */
function HallForm({ hall, onClose }: { hall: Hall | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  useHallVocab();
  const structure = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure') });
  const halls = useQuery({ queryKey: ['hall', 'halls'], queryFn: () => api.get<{ items: Hall[] }>('/hall/halls') });
  // Names other halls already have can't be picked again.
  const taken = useMemo(() => new Map((halls.data?.items ?? []).filter((h) => h.id !== hall?.id).map((h) => [h.name.trim().toLowerCase(), 'Already a hall'] as const)), [halls.data, hall?.id]);
  const start = useMemo(() => stateOf(hall), [hall]);
  const [v, setV] = useState<HallFormState>(start);
  const [err, setErr] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [askWhy, setAskWhy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<HallFormState>) => (setV((x) => ({ ...x, ...p })), setErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in p)))));
  const dirty = JSON.stringify(v) !== JSON.stringify(start) || !!photo;
  const deps = structure.data?.departments ?? [];

  const needsSteps = v.approval === 'APPROVAL' || v.approval === 'RULES';
  const missing = (() => {
    if (!v.kind) return 'Pick its type';
    if (!v.name.trim()) return 'Name the hall';
    if (taken.has(v.name.trim().toLowerCase())) return 'Another hall has this name';
    if (!Number(v.capacity)) return 'Enter its seats';
    // Every facility ticked needs its count (no default).
    const uncounted = facilitiesList(v.facilities).find((f) => v.facilities.includes(f.value) && !Number(v.facilityCounts[f.value]));
    if (uncounted) return `Enter how many ${uncounted.label}`;
    if (!v.status) return 'Pick its status';
    if (!v.approval) return 'Pick how bookings are confirmed';
    if (v.approval === 'RULES' && !Number(v.instantMaxSlots) && !v.instantOwnDept) return 'Pick a rule for instant booking';
    if (needsSteps && !v.steps.length) return 'Add who approves';
    const noKind = v.steps.findIndex((x) => !x.kind);
    if (needsSteps && noKind >= 0) return `Pick who approves at step ${noKind + 1}`;
    const noPeople = v.steps.findIndex((x) => x.kind === 'PEOPLE' && !x.people.length);
    if (needsSteps && noPeople >= 0) return `Pick the people for step ${noPeople + 1}`;
    if (v.team.some((t) => !t.things.length)) return 'Tick what each person looks after';
    return '';
  })();

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name: v.name.trim(),
        kind: v.kind,
        building: v.building.trim() || null,
        floor: v.floor.trim() || null,
        capacity: Number(v.capacity),
        description: v.description.trim() || null,
        facilities: v.facilities,
        facilityCounts: Object.fromEntries(v.facilities.map((c) => [c, Number(v.facilityCounts[c])])),
        departmentId: v.owner === 'dept' ? v.departmentId : null,
        bookableBy: v.owner === 'dept' ? v.bookableBy : 'ALL',
        approval: v.approval,
        instantMaxSlots: v.approval === 'RULES' && Number(v.instantMaxSlots) ? Number(v.instantMaxSlots) : null,
        instantOwnDept: v.approval === 'RULES' && v.owner === 'dept' ? v.instantOwnDept : false,
        advanceDays: Number(v.advanceDays) || 60,
        maxSlots: Number(v.maxSlots) || null,
        active: v.status === 'open',
        pauseNote: v.status === 'paused' ? v.pauseNote.trim() || null : null,
        approvalSteps: needsSteps ? v.steps.map((x) => ({ kind: x.kind, userIds: x.kind === 'PEOPLE' ? x.people.map((u) => u.id) : [], roleId: x.kind === 'PEOPLE' ? x.roleId ?? null : null })) : [],
      };
      const saved = hall ? await api.put<Hall>(`/hall/halls/${hall.id}`, body) : await api.post<Hall>('/hall/halls', body);
      if (JSON.stringify(v.team) !== JSON.stringify(start.team))
        await api.put(`/hall/halls/${saved.id}/team`, { members: v.team.flatMap((t) => t.things.map((role) => ({ userId: t.userId, role }))) });
      if (photo) {
        const fd = new FormData();
        fd.append('file', photo.file);
        await api.upload(`/hall/halls/${saved.id}/photo`, fd);
      }
      return saved;
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: hall ? `${saved.name} saved` : `${saved.name} added — people can book it now` });
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErr(e.fieldErrors);
      else setErr({ _: e.message });
    },
  });
  const close = () => (dirty && !save.isPending ? setConfirmClose(true) : onClose());
  const removePhoto = useMutation({
    mutationFn: () => api.del(`/hall/halls/${hall!.id}/photo`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hall'] }),
  });
  const shownPhoto = photo?.url ?? (removePhoto.isSuccess ? null : (hall?.photoUrl ?? null));

  return (
    <>
      <Drawer
        open
        onClose={close}
        confirmDiscard={false}
        width={940}
        title={hall ? `Edit ${hall.name}` : 'Add a hall'}
        subtitle={hall ? `${kindLabel(hall.kind)} · ${hall.capacity} seats${hall.active ? '' : ' · Paused'}` : 'Seats, facilities, how bookings are confirmed and who keeps it ready'}
        stamp={hall ? <CreatedStamp entity={{ type: 'hall', id: hall.id }} /> : <CreatedStamp live />}
        footer={
          <>
            {missing && <span className="mr-auto text-12 text-ink-3">{missing}</span>}
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" disabled={!!missing || !dirty} loading={save.isPending} onClick={() => save.mutate()} className={cx(!missing && dirty && 'save-due')}>
              {hall ? 'Save changes' : 'Add hall'}
            </Button>
          </>
        }
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-7 px-6 pb-10 pt-5 max-[700px]:px-4">
            {err._ && <Notice tone="danger">{err._}</Notice>}

            <Group title="Details">
              <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-5 max-[760px]:grid-cols-1">
                <div className="flex flex-col gap-2">
                  <div className="h-[132px] overflow-hidden rounded-12 border border-line">
                    <HallCover name={v.name || 'Hall'} kind={v.kind || 'OTHER'} photoUrl={shownPhoto} big />
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) setPhoto({ file, url: URL.createObjectURL(file) });
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()}>
                      {shownPhoto ? 'Change photo' : 'Add photo'}
                    </Button>
                    {photo ? (
                      <button type="button" onClick={() => setPhoto(null)} className="text-12 text-ink-3 hover:text-ink">
                        Undo
                      </button>
                    ) : (
                      hall?.photoUrl &&
                      !removePhoto.isSuccess && (
                        <button
                          type="button"
                          onClick={async () => (await confirm({ title: 'Remove the hall’s photo?', body: 'It’s removed straight away — the hall shows its picture by type until you add another.', action: 'Remove' })) && removePhoto.mutate()}
                          className="text-12 text-ink-3 hover:text-danger"
                        >
                          Remove
                        </button>
                      )
                    )}
                  </div>
                  <span className="text-115 text-ink-4">A wide photo of the hall · PNG, JPG or WebP</span>
                </div>
                <div className="grid grid-cols-2 content-start gap-3.5 max-[560px]:grid-cols-1">
                  <Field label="Hall type" required error={err.kind}>
                    {(id) => (
                      <Select id={id} value={v.kind} onChange={(e) => set({ kind: e.target.value })}>
                        <option value="" disabled>
                          Choose
                        </option>
                        {kindsList(hall?.kind).map((k) => (
                          <option key={k.value} value={k.value}>
                            {k.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field
                    label="Name of the hall"
                    required
                    error={err.name || (taken.has(v.name.trim().toLowerCase()) ? 'Another hall has this name' : undefined)}
                  >
                    {(id) => <Input id={id} value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Mechanical Seminar Hall" maxLength={80} invalid={!!err.name} />}
                  </Field>
                  <Field label="Description" optional className="col-span-2 max-[560px]:col-span-1">
                    {(id) => (
                      <Textarea
                        id={id}
                        value={v.description}
                        onChange={(e) => set({ description: e.target.value })}
                        placeholder="Anything people should know — seating, stage, sound"
                        maxLength={500}
                        className="min-h-[60px]!"
                      />
                    )}
                  </Field>
                  <Field label="Seats" required error={err.capacity}>
                    {(id) => (
                      <Input id={id} inputMode="numeric" value={v.capacity} onChange={(e) => set({ capacity: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="How many people it seats" />
                    )}
                  </Field>
                  <Field label="Building" optional>
                    {(id) => <Input id={id} value={v.building} onChange={(e) => set({ building: e.target.value })} placeholder="e.g. Block C" maxLength={60} />}
                  </Field>
                  <Field label="Floor" optional>
                    {(id) => <Input id={id} value={v.floor} onChange={(e) => set({ floor: e.target.value })} placeholder="e.g. 2nd floor" maxLength={30} />}
                  </Field>
                </div>
              </div>
            </Group>

            <Group title="Facilities" hint="What the hall has, and how many — people filter by these. Not listed? Add it below — it joins the Facilities list (Hall types & facilities)." error={err.facilityCounts}>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-1.5">
                {facilitiesList(hall?.facilities).map((f) => {
                  const on = v.facilities.includes(f.value);
                  const count = v.facilityCounts[f.value] ?? '';
                  const toggle = () =>
                    setV((x) => {
                      const has = x.facilities.includes(f.value);
                      const counts = { ...x.facilityCounts };
                      if (has) delete counts[f.value];
                      else counts[f.value] = '';
                      return { ...x, facilities: has ? x.facilities.filter((y) => y !== f.value) : [...x.facilities, f.value], facilityCounts: counts };
                    });
                  return (
                    <div
                      key={f.value}
                      className={cx(
                        'flex items-center gap-2 rounded-9 border px-2.5 py-1.5 text-13 transition-colors',
                        on ? 'border-accent bg-accent-row text-accent-ink' : 'border-control bg-white text-ink-2 hover:border-control-hover',
                      )}
                    >
                      <button type="button" role="checkbox" aria-checked={on} onClick={toggle} className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left">
                        <span
                          className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-accent bg-accent text-white' : 'border-check bg-white')}
                          aria-hidden="true"
                        >
                          {on && <Icon name="check" size={11} strokeWidth={3} />}
                        </span>
                        <Icon d={f.icon} size={14} />
                        <span className="truncate font-medium">{f.label}</span>
                      </button>
                      {on && (
                        <Input
                          inputMode="numeric"
                          value={count}
                          onChange={(e) => {
                            const n = e.target.value.replace(/\D/g, '').slice(0, 4);
                            setV((x) => ({ ...x, facilityCounts: { ...x.facilityCounts, [f.value]: n } }));
                          }}
                          placeholder="Count"
                          // Just ticked: type how many straight away.
                          autoFocus={count === ''}
                          aria-label={`How many ${f.label} in this hall`}
                          className="h-7! w-16! shrink-0 text-center"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <NewFacility
                onAdded={(code) => setV((x) => (x.facilities.includes(code) ? x : { ...x, facilities: [...x.facilities, code], facilityCounts: { ...x.facilityCounts, [code]: '' } }))}
              />
            </Group>

            <Group title="How bookings are confirmed" required error={err.approval} hint="On days the academic calendar blocks, every request here is a special request: if someone holds the hall they are asked first, then the people who approve special requests decide — whatever you pick below.">
              <div className="flex flex-col gap-3">
                <Choice
                  value={v.approval}
                  onChange={(a) => set({ approval: a as Approval, ...(a !== 'INSTANT' && !v.steps.length ? { steps: [{ kind: '', people: [] }] } : {}) })}
                  options={[
                    { value: 'INSTANT', title: 'Book instantly', hint: 'Confirmed as soon as it’s booked' },
                    { value: 'APPROVAL', title: 'Always needs approval', hint: 'Goes to the approvers you set, step by step' },
                    // "Instant within rules" is no longer offered for new setups — only shown while a hall still uses it.
                    ...(v.approval === 'RULES' ? [{ value: 'RULES', title: 'Instant within rules', hint: 'Instant when it fits the rules, else the approvers' }] : []),
                  ]}
                  cols={v.approval === 'RULES' ? 3 : 2}
                />
                {v.approval === 'RULES' && (
                  <div className="flex flex-col gap-2.5 rounded-10 bg-subtle p-3.5">
                    <span className="text-12 font-medium text-ink-2">Confirmed instantly when (others need approval):</span>
                    <label className="flex flex-wrap items-center gap-2 text-13 text-ink-2">
                      It’s up to
                      <Input
                        inputMode="numeric"
                        value={v.instantMaxSlots}
                        onChange={(e) => set({ instantMaxSlots: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                        placeholder="2"
                        className="h-8! w-16! text-center"
                        aria-label="Slots booked instantly"
                      />
                      slots
                    </label>
                    {v.owner === 'dept' && (
                      <label className="flex items-center gap-2.5 text-13 text-ink-2">
                        <Toggle checked={v.instantOwnDept} onChange={(on) => set({ instantOwnDept: on })} label="Only its department’s staff" />
                        The booker is from {deps.find((d) => d.id === v.departmentId)?.code ?? 'its department'}
                      </label>
                    )}
                  </div>
                )}
                {/* How far ahead it can be booked isn't asked: a new hall takes 60 days, an edited one keeps its own. */}
              </div>
            </Group>

            {needsSteps && (
              <Group title="Who approves, in order" required>
                <ApprovalSteps
                  steps={v.steps}
                  onChange={(fn) => (setV((x) => ({ ...x, steps: fn(x.steps) })), setErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('approvalSteps')))))}
                  hasInCharge={v.team.some((m) => m.things.includes('INCHARGE'))}
                  hallId={hall?.id ?? null}
                  department={v.owner === 'dept' && v.departmentId ? { id: v.departmentId, code: deps.find((d) => d.id === v.departmentId)?.code ?? '' } : null}
                  error={Object.entries(err).find(([k]) => k.startsWith('approvalSteps'))?.[1]}
                />
              </Group>
            )}

            <Group
              title="Support team"
              hint="Who keeps the hall ready, and each one’s jobs. Add people, then give them their jobs — one person can do several, or all of it. Each hears only about the bookings that need them."
            >
              <TeamEditor
                team={v.team}
                facilities={v.facilities}
                onChange={(fn) => setV((x) => ({ ...x, team: fn(x.team) }))}
                hallId={hall?.id ?? null}
                department={v.owner === 'dept' && v.departmentId ? { id: v.departmentId, code: deps.find((d) => d.id === v.departmentId)?.code ?? '' } : null}
              />
            </Group>

            <Group title="Status">
              <div className="flex flex-col gap-3">
                <label className="flex items-center gap-3">
                  <Toggle checked={v.status === 'open'} onChange={(on) => (on ? set({ status: 'open', pauseNote: '' }) : setAskWhy(true))} label="Active" />
                  <span className="flex flex-col leading-tight">
                    <b className="text-13 font-medium text-ink">{v.status === 'open' ? 'Active' : 'Inactive'}</b>
                    <span className="text-12 text-ink-3">{v.status === 'open' ? 'People can book it' : 'No new bookings — its existing bookings stay'}</span>
                  </span>
                </label>
                {v.status === 'paused' && (
                  <span className="flex items-center gap-2 rounded-10 bg-subtle px-3 py-2 text-13 text-ink-2">
                    <Icon d={PAUSE} size={13} strokeWidth={2.6} />
                    <span className="min-w-0 flex-1 truncate">Reason: {v.pauseNote.trim() || 'not given'}</span>
                    <button type="button" onClick={() => setAskWhy(true)} className="text-12 font-medium text-link underline-offset-2 hover:underline">
                      Change
                    </button>
                  </span>
                )}
                {hall?.active && v.status === 'paused' && !!hall.upcoming && (
                  <span className="text-12 text-warn-text">
                    {hall.upcoming} booking{hall.upcoming === 1 ? '' : 's'} coming up stay{hall.upcoming === 1 ? 's' : ''} as {hall.upcoming === 1 ? 'it is' : 'they are'} — cancel them yourself if the
                    hall can’t be used.
                  </span>
                )}
              </div>
            </Group>
          </div>
        </div>
      </Drawer>
      {askWhy && (
        <PauseHall
          hall={{ name: v.name, upcoming: 0 }}
          onClose={() => setAskWhy(false)}
          onReason={(reason) => {
            set({ status: 'paused', pauseNote: reason });
            setAskWhy(false);
          }}
        />
      )}
      <Dialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        width={420}
        title={hall ? 'Discard your changes?' : 'Discard this hall?'}
        description={hall ? `Your changes to ${hall.name} won’t be saved.` : 'What you entered is cleared.'}
        footer={
          <>
            <Button onClick={() => setConfirmClose(false)} data-autofocus>
              Keep editing
            </Button>
            <Button variant="danger" onClick={onClose}>
              Discard
            </Button>
          </>
        }
      />
    </>
  );
}

function Group({ title, hint, required, error, children }: { title: string; hint?: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-line-soft pt-5 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-14 font-semibold text-ink">
          {title}
          {required && <span className="text-danger"> *</span>}
        </h3>
        {hint && <p className="text-12 text-ink-3">{hint}</p>}
        {error && <p className="text-12 text-danger">{error}</p>}
      </div>
      {children}
    </section>
  );
}

function Choice({ value, onChange, options, cols = 2 }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; title: string; hint: string }>; cols?: 2 | 3 }) {
  return (
    <div role="radiogroup" className={cx('grid gap-2 max-[640px]:grid-cols-1', cols === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex items-start gap-2.5 rounded-10 border px-3.5 py-2.5 text-left transition-colors',
              on ? 'border-accent bg-accent-row/70 shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'border-control bg-white hover:border-control-hover',
            )}
          >
            <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', on ? 'border-accent bg-accent' : 'border-check bg-white')} aria-hidden="true">
              {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className={cx('text-13 font-medium', on ? 'text-accent-ink' : 'text-ink')}>{o.title}</span>
              <span className="text-12 text-ink-3">{o.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

type Staff = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  /** Their roles (approvers can be picked by role) and those roles' categories (Hall booking …). */
  roleList?: Array<{ id: string; name: string; categories?: string[] }>;
  roleCategories?: string[];
  designation: string | null;
  kind: string | null;
  employeeId: string | null;
  /** Hall tasks this person can do (from their People profile) — shown first under the matching task. */
  hallThings: string[];
  department: { id: string; code: string; name: string } | null;
  looksAfter: Array<{ hallId: string; hall: string; role: TeamRole }>;
};
type TeamState = HallFormState['team'];
const metaOf = (p: Pick<Staff, 'designation' | 'department'>) => [p.designation, p.department?.code].filter(Boolean).join(' · ');

/**
 * Who approves, in order: step 1, then 2 … Any one person of a step approves it; then the next step's people get it,
 * and the last approval books it. Whoever's turn it is can turn it down. For a booking, a step with nobody in it (no
 * HOD, no in-charge) or with the booker in it is skipped.
 */
function ApprovalSteps({
  steps,
  onChange,
  hasInCharge,
  hallId,
  department,
  error,
}: {
  steps: StepRow[];
  onChange: (fn: (s: StepRow[]) => StepRow[]) => void;
  hasInCharge: boolean;
  hallId: string | null;
  department: { id: string; code: string } | null;
  error?: string;
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const setStep = (i: number, p: Partial<StepRow>) => onChange((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // Every role in the college that someone holds — pick one, then who in it approves.
  const staff = useQuery({ queryKey: ['hall', 'staff', 'all'], queryFn: () => api.get<{ items: Staff[] }>('/hall/staff/all') });
  const roles = useMemo(() => {
    const m = new Map<string, { id: string; name: string; holders: Staff[] }>();
    for (const p of staff.data?.items ?? []) for (const r of p.roleList ?? []) m.set(r.id, { id: r.id, name: r.name, holders: [...(m.get(r.id)?.holders ?? []), p] });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [staff.data]);
  const pickRole = (i: number, roleId: string) => {
    const r = roles.find((x) => x.id === roleId);
    if (!r) return;
    // One person holds it (the Principal) → they're the step; several → choose who.
    setStep(i, { kind: 'PEOPLE', roleId: r.id, roleName: r.name, people: r.holders.length === 1 ? [{ id: r.holders[0]!.id, name: r.holders[0]!.name, meta: metaOf(r.holders[0]!) }] : [] });
    if (r.holders.length > 1) setPicking(i);
  };
  const move = (i: number, d: -1 | 1) =>
    onChange((s) => {
      const t = [...s];
      [t[i], t[i + d]] = [t[i + d]!, t[i]!];
      return t;
    });
  const word = (s: StepRow) =>
    s.kind === 'INCHARGE'
      ? 'In-charge'
      : s.kind === 'HOD'
        ? 'HOD'
        : s.kind === 'PEOPLE'
          ? s.roleName && s.people.length !== 1
            ? `${s.roleName}${s.people.length ? ` (${s.people.length})` : ''}`
            : s.people.length === 1
            ? s.people[0]!.name
            : s.people.length
              ? `${s.people.length} people`
              : 'Chosen people'
          : '…';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-12 text-ink-3">
          A request goes to step 1 first. Once anyone at a step approves, the next step gets it — the last approval books it. Whoever’s turn it is can turn it down.
        </span>
        {error && <span className="text-12 text-danger">{error}</span>}
      </div>
      {steps.length > 0 && (
        <ol className="flex flex-col" aria-label="Approval steps">
          {steps.map((s, i) => {
            const info = STEP_KINDS.find((k) => k.value === s.kind);
            return (
              <li key={i} className="flex gap-3">
                <span className="flex flex-col items-center">
                  <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-12 font-semibold text-white">{i + 1}</span>
                  {i < steps.length - 1 && <span className="my-1 w-px flex-1 bg-line" aria-hidden="true" />}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Searchable: a role (with how many hold it — then pick who in it) or chosen people. Hall in-charge and
                        Booker's HOD aren't offered for new steps; a hall that already has one still shows it. */}
                    <div className="w-[300px] max-[560px]:w-full">
                      <SearchSelect
                        label={`Who approves at step ${i + 1}`}
                        placeholder="Choose who approves"
                        value={s.kind === 'PEOPLE' && s.roleId ? `ROLE:${s.roleId}` : s.kind}
                        onChange={(v) => {
                          if (v.startsWith('ROLE:')) return pickRole(i, v.slice(5));
                          setStep(i, { kind: v as StepKind, people: [], roleId: undefined, roleName: undefined });
                          // Chosen people: the people list opens straight away.
                          if (v === 'PEOPLE') setPicking(i);
                        }}
                        groups={['Roles']}
                        options={[
                          ...STEP_KINDS.filter((k) => k.value === 'PEOPLE' || k.value === s.kind).map((k) => ({ value: k.value, label: k.label, hint: k.value === 'PEOPLE' ? 'Pick anyone' : undefined })),
                          ...roles.map((r) => ({ value: `ROLE:${r.id}`, label: `${r.name} · ${r.holders.length}`, groups: ['Roles'] })),
                        ]}
                      />
                    </div>
                    <span className="ml-auto flex items-center gap-0.5">
                      <Button size="icon" variant="ghost" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <Icon name="chevDown" size={15} className="rotate-180" />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                        <Icon name="chevDown" size={15} />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Remove step ${i + 1}`} onClick={() => onChange((x) => x.filter((_, j) => j !== i))}>
                        <Icon name="x" size={15} />
                      </Button>
                    </span>
                  </div>
                  {s.roleName ? (
                    <span className="text-12 text-ink-3">People who hold {s.roleName} — any one of those picked approves</span>
                  ) : (
                    info && <span className="text-12 text-ink-3">{info.hint}</span>
                  )}
                  {s.kind === 'INCHARGE' && !hasInCharge && (
                    <span className="text-12 text-warn-text">Nobody is ticked as Hall in-charge in the support team yet — tick someone below, or this step is skipped (the Hall Manager decides).</span>
                  )}
                  {s.kind === 'PEOPLE' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.people.map((p) => (
                        <span key={p.id} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-line bg-white pl-1 pr-1.5 text-12">
                          <Avatar initials={fmt.initials(p.name)} size={20} />
                          <b className="truncate font-medium text-ink">{p.name}</b>
                          {p.meta && <span className="truncate text-ink-4">{p.meta}</span>}
                          <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setStep(i, { people: s.people.filter((x) => x.id !== p.id) })} className="text-ink-4 hover:text-ink">
                            <Icon name="x" size={12} />
                          </button>
                        </span>
                      ))}
                      <Button size="sm" icon="plus" onClick={() => setPicking(i)}>
                        {s.people.length ? 'Add more' : 'Pick people'}
                      </Button>
                      {!s.people.length && <span className="text-12 font-medium text-danger">Pick who approves at this step</span>}
                      {s.roleId && (
                        <span className="text-12 text-ink-4">
                          From {s.roleName} ·{' '}
                          <button type="button" onClick={() => setStep(i, { roleId: undefined, roleName: undefined })} className="font-medium text-link underline-offset-2 hover:underline">
                            pick from everyone
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {steps.length < 4 && (
          <Button size="sm" icon="plus" onClick={() => onChange((s) => [...s, { kind: '', people: [] }])}>
            {steps.length ? 'Add a step' : 'Add the first step'}
          </Button>
        )}
        {steps.length > 0 && steps.every((s) => s.kind) && (
          <span className="text-12 text-ink-3">
            Requests go: <b className="font-medium text-ink-2">{steps.map(word).join(' → ')}</b> → booked
          </span>
        )}
      </div>
      {picking !== null && steps[picking] && (
        <PeoplePicker
          title={`Who approves at step ${picking + 1}${steps[picking]!.roleName ? ` — ${steps[picking]!.roleName}` : ''}`}
          description={
            steps[picking]!.roleName
              ? `Tick who in ${steps[picking]!.roleName} approves — any one of them approves this step.`
              : 'Tick the people — any one of them approves this step. Likely approvers (Principal, Dean, HOD …) come first.'
          }
          role={steps[picking]!.roleId ? { id: steps[picking]!.roleId!, name: steps[picking]!.roleName ?? '' } : undefined}
          already={new Set(steps[picking]!.people.map((p) => p.id))}
          alreadyLabel="In this step"
          fits={{ test: APPROVER_TITLES, title: 'Likely approvers', hint: 'Their job title fits' }}
          hallId={hallId}
          department={department}
          onClose={() => setPicking(null)}
          onAdd={(people) => {
            const at = picking;
            onChange((s) =>
              s.map((x, j) =>
                j === at ? { ...x, people: [...x.people, ...people.filter((p) => !x.people.some((y) => y.id === p.id)).map((p) => ({ id: p.id, name: p.name, meta: metaOf(p) }))] } : x,
              ),
            );
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * The hall's team, task by task (user, 2026-10-16): each task this hall needs (its facilities + the basics) lists the
 * people who do it; "Assign people" shows those who can do it (from their People profile) first. A task nobody does
 * falls to the in-charge.
 */
function TeamEditor({
  team,
  facilities,
  onChange,
  hallId,
  department,
}: {
  team: TeamState;
  /** This hall's facilities — the tasks shown are scoped to these (plus the basics). */
  facilities: string[];
  onChange: (fn: (t: TeamState) => TeamState) => void;
  hallId: string | null;
  department: { id: string; code: string } | null;
}) {
  const [assigning, setAssigning] = useState<ThingInfo | null>(null);

  // Tasks for this hall: the basics + the hall's facilities (as things), plus anything already given to someone.
  const allowed = new Set<string>([...BUILTIN_THINGS, ...facilities.map((f) => f.toUpperCase())]);
  const assigned = new Set(team.flatMap((m) => m.things));
  const seen = new Set<string>();
  const tasks: ThingInfo[] = [
    ...thingsList().filter((t) => allowed.has(t.value) || assigned.has(t.value)),
    // A thing given to someone that isn't in the standard list (legacy) — still shown so it can be seen and removed.
    ...[...assigned].map((v) => ({ value: v, label: roleLabel(v), group: 'equipment' as ThingGroup, when: '', icon: '' })),
  ].filter((t) => !seen.has(t.value) && seen.add(t.value));

  const peopleOf = (thing: string) => team.filter((m) => m.things.includes(thing));
  const assign = (thing: string, people: Staff[]) =>
    onChange((t) => {
      let next = t;
      for (const p of people) {
        if (next.some((x) => x.userId === p.id)) next = next.map((x) => (x.userId === p.id ? { ...x, things: x.things.includes(thing) ? x.things : [...x.things, thing] } : x));
        else next = [...next, { userId: p.id, name: p.name, meta: metaOf(p), things: [thing] as TeamRole[] }];
      }
      return next;
    });
  const unassign = (thing: string, userId: string) =>
    onChange((t) => t.map((m) => (m.userId === userId ? { ...m, things: m.things.filter((x) => x !== thing) } : m)).filter((m) => m.things.length));

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-line-soft rounded-12 border border-line bg-white" aria-label="Hall tasks and who does each">
        {tasks.map((task) => {
          const tint = THING_GROUPS.find((g) => g.key === task.group)?.tint ?? THING_GROUPS[0]!.tint;
          const people = peopleOf(task.value);
          return (
            <li key={task.value} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ background: tint.bg, color: tint.ink }} aria-hidden="true">
                {task.icon && <Icon d={task.icon} size={15} />}
              </span>
              <span className="flex w-[150px] min-w-0 flex-col leading-tight max-[700px]:w-auto">
                <b className="truncate text-13 font-semibold text-ink">{task.label}</b>
                {task.when && <span className="truncate text-12 text-ink-3">{task.when}</span>}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {people.length ? (
                  people.map((m) => (
                    <span key={m.userId} className="inline-flex h-6 items-center gap-1 rounded-full bg-subtle pl-2 pr-1 text-115 font-medium text-ink-2">
                      {m.name.replace(/^(Mr|Ms|Mrs|Dr)\.?\s+/i, '').split(' ')[0]}
                      <button
                        type="button"
                        aria-label={`Remove ${m.name} from ${task.label}`}
                        onClick={() => unassign(task.value, m.userId)}
                        className="grid h-4 w-4 place-items-center rounded-full text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger"
                      >
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                  ))
                ) : (
                  <span className="text-12 text-ink-4">{task.value === 'INCHARGE' ? 'Pick the hall in-charge' : 'Nobody yet — the in-charge sees to it'}</span>
                )}
              </span>
              <Button size="sm" icon="plus" onClick={() => setAssigning(task)}>
                Assign people
              </Button>
            </li>
          );
        })}
      </ul>

      <span className="text-12 text-ink-3">
        Assign the people for each task. Someone missing — a cleaner, electrician or guard? Add them in{' '}
        <a href="/people" target="_blank" rel="noreferrer" className="font-medium text-link underline-offset-2 hover:underline">
          People
        </a>{' '}
        as non-teaching staff and tick their Hall tasks.
      </span>

      {assigning && (
        <PeoplePicker
          title={`Assign people — ${assigning.label}`}
          description={`Who gets ${assigning.label.toLowerCase()} ready for bookings. People with a Hall booking role (and those who can do it, from their People profile) are listed — “Show people from other modules” for everyone else.`}
          already={new Set(peopleOf(assigning.value).map((m) => m.userId))}
          alreadyLabel={`On ${assigning.label}`}
          mapped={{ thing: assigning.value, label: assigning.label }}
          fits={{ test: SUPPORT_TITLES, title: 'Likely support staff', hint: 'Their job title fits' }}
          staffGroup
          category={{ key: 'hall', label: 'Hall booking' }}
          hallId={hallId}
          department={department}
          onClose={() => setAssigning(null)}
          onAdd={(people) => {
            assign(assigning.value, people);
            setAssigning(null);
          }}
        />
      )}
    </div>
  );
}

/** Why a hall is made inactive — picked from a list (or typed under "Other"). */
const PAUSE_REASONS = ['Maintenance', 'Repair work', 'Renovation', 'Cleaning / deep cleaning', 'Reserved for exams', 'Not available'];

/** The people table's columns: tick · name · email · role · designation · department. */
const PICK_COLS = 'grid grid-cols-[20px_minmax(190px,1.5fr)_minmax(150px,1.3fr)_minmax(90px,.9fr)_minmax(110px,1fr)_52px] items-center gap-3';

/** Always-there jobs — offered for every hall, on top of the hall's own facilities. */
const BUILTIN_THINGS = ['INCHARGE', 'CLEANING', 'SECURITY', 'OTHER'];

/** Job titles that suggest an approver (the approver picker lists them first). */
const APPROVER_TITLES = /principal|dean|director|\bhod\b|head|vice|manager|registrar|controller|in-?charge|secretary|correspondent|chairman|administrat|coordinator/i;

/**
 * Everyone who could be picked, to tick — no searching needed: those whose job title fits first, then (for a team)
 * non-teaching staff and the hall's department, then everyone else by department. Shows the halls each already looks after.
 */
function PeoplePicker({
  title,
  description,
  already,
  alreadyLabel,
  fits,
  mapped,
  staffGroup,
  role,
  category,
  hallId,
  department,
  onClose,
  onAdd,
}: {
  title: string;
  description: string;
  already: Set<string>;
  alreadyLabel: string;
  fits: { test: RegExp; title: string; hint: string };
  /** When set, people whose Hall tasks include this thing are shown first ("Can do <label>"). */
  mapped?: { thing: string; label: string };
  staffGroup?: boolean;
  /** Only the people holding this role (an approval step picked by role). */
  role?: { id: string; name: string };
  /** People with a role in this category come first; the rest show after "Show people from other modules". */
  category?: { key: string; label: string };
  hallId: string | null;
  department: { id: string; code: string } | null;
  onClose: () => void;
  onAdd: (people: Staff[]) => void;
}) {
  const q = useQuery({ queryKey: ['hall', 'staff', 'all'], queryFn: () => api.get<{ items: Staff[] }>('/hall/staff/all') });
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [roleSel, setRoleSel] = useState<string[]>([]);
  const [desSel, setDesSel] = useState<string[]>([]);
  // A hall task lists its category's people (and those who can do it) — "Show people from other modules" opens everyone.
  const [everyone, setEveryone] = useState(false);
  const only = (!!mapped || !!category) && !everyone;
  const inCategory = (p: Staff) => !!category && (p.roleCategories ?? []).includes(category.key);
  // The category's roles (Hall Incharge, Housekeeping …) — click one to see only its people.
  const [catRole, setCatRole] = useState('');
  const catRoles = useMemo(() => {
    if (!category) return [];
    const m = new Map<string, { id: string; name: string; people: Staff[] }>();
    for (const p of q.data?.items ?? [])
      for (const r of p.roleList ?? []) if ((r.categories ?? []).includes(category.key)) m.set(r.id, { id: r.id, name: r.name, people: [...(m.get(r.id)?.people ?? []), p] });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [q.data, category]);
  const groups = useMemo(() => {
    const needle = find.trim().toLowerCase();
    const all = (q.data?.items ?? []).filter(
      (p) =>
        (!needle || `${p.name} ${p.email} ${p.roles.join(' ')} ${p.designation ?? ''} ${p.department?.code ?? ''} ${p.department?.name ?? ''} ${p.employeeId ?? ''}`.toLowerCase().includes(needle)) &&
        (!roleSel.length || p.roles.some((r) => roleSel.includes(r))) &&
        (!desSel.length || desSel.includes(p.designation ?? '—')),
    );
    const used = new Set<string>();
    const take = (list: Staff[]) => list.filter((p) => !used.has(p.id) && used.add(p.id));
    if (role) {
      const holders = take(all.filter((p) => (p.roleList ?? []).some((r) => r.id === role.id)));
      return { out: holders.length ? [{ key: 'role', title: role.name, hint: 'Everyone holding this role', people: holders }] : [], shown: holders.filter((p) => !already.has(p.id)), total: holders.length };
    }
    const mappedP = mapped ? take(all.filter((p) => (p.hallThings ?? []).includes(mapped.thing))) : [];
    if (only) {
      const out: Array<{ key: string; title: string; hint?: string; people: Staff[] }> = [];
      // One role clicked → only its people.
      const picked = catRoles.find((r) => r.id === catRole);
      if (picked) {
        const ids = new Set(picked.people.map((p) => p.id));
        const holders = all.filter((p) => ids.has(p.id));
        if (holders.length) out.push({ key: `r-${picked.id}`, title: picked.name, hint: `Hold ${picked.name}`, people: holders });
        return { out, shown: holders.filter((p) => !already.has(p.id)), total: picked.people.length };
      }
      // The people who can do this task first, then each of the category's roles with its people.
      const mappedIn = category ? mappedP.filter(inCategory) : mappedP;
      if (mappedIn.length) out.push({ key: 'mapped', title: `Can do ${mapped!.label}`, hint: 'From their People profile', people: mappedIn });
      const seen = new Set(mappedIn.map((p) => p.id));
      for (const r of catRoles) {
        const ids = new Set(r.people.map((p) => p.id));
        const people = all.filter((p) => ids.has(p.id) && !seen.has(p.id));
        people.forEach((p) => seen.add(p.id));
        if (people.length) out.push({ key: `r-${r.id}`, title: r.name, hint: `${category!.label} role`, people });
      }
      if (!category && mappedP.length && !out.length) out.push({ key: 'mapped', title: `Can do ${mapped!.label}`, hint: 'From their People profile', people: mappedP });
      const shown = all.filter((p) => seen.has(p.id) || (!category && mappedP.some((x) => x.id === p.id)));
      const total = (q.data?.items ?? []).filter((p) => (category ? inCategory(p) : (p.hallThings ?? []).includes(mapped!.thing))).length;
      return { out, shown: shown.filter((p) => !already.has(p.id)), total };
    }
    const fit = take(all.filter((p) => fits.test.test(p.designation ?? '')));
    const staff = staffGroup ? take(all.filter((p) => p.kind === 'STAFF')) : [];
    const dept = department ? take(all.filter((p) => p.department?.id === department.id)) : [];
    const out: Array<{ key: string; title: string; hint?: string; people: Staff[] }> = [];
    if (mappedP.length) out.push({ key: 'mapped', title: mapped ? `Can do ${mapped.label}` : 'Can do it', hint: 'From their People profile', people: mappedP });
    if (fit.length) out.push({ key: 'fits', title: fits.title, hint: fits.hint, people: fit });
    if (staff.length) out.push({ key: 'staff', title: 'Non-teaching staff', people: staff });
    if (dept.length) out.push({ key: 'dept', title: `${department!.code} — the hall’s department`, people: dept });
    const byDept = new Map<string, Staff[]>();
    for (const p of take(all)) byDept.set(p.department?.code ?? '—', [...(byDept.get(p.department?.code ?? '—') ?? []), p]);
    for (const [code, people] of [...byDept.entries()].sort(([x], [y]) => x.localeCompare(y))) out.push({ key: `d-${code}`, title: code === '—' ? 'No department' : `Faculty — ${code}`, people });
    return { out, shown: all.filter((p) => !already.has(p.id)), total: q.data?.items.length ?? 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, find, department?.id, already.size, mapped?.thing, only, roleSel, desSel, role?.id, category?.key, catRole, catRoles]);
  const roleOpts = useMemo(() => [...new Set((q.data?.items ?? []).flatMap((p) => p.roles))].sort().map((r) => ({ value: r, label: r, count: (q.data?.items ?? []).filter((p) => p.roles.includes(r)).length })), [q.data]);
  const desOpts = useMemo(() => [...new Set((q.data?.items ?? []).map((p) => p.designation ?? '—'))].sort().map((d) => ({ value: d, label: d === '—' ? 'No designation' : d, count: (q.data?.items ?? []).filter((p) => (p.designation ?? '—') === d).length })), [q.data]);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const people = q.data?.items ?? [];
  return (
    <Dialog
      open
      onClose={onClose}
      width={980}
      title={title}
      description={description}
      footer={
        <>
          <span className="mr-auto text-12 text-ink-3">
            Pick one or more · <b className="num font-medium text-ink-2">{picked.length}</b> selected
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="plus" disabled={!picked.length} onClick={() => onAdd(people.filter((p) => picked.includes(p.id)))}>
            {picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'person' : 'people'}` : 'Add'}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <Input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Search name, email, role, designation or ID"
            aria-label="Narrow the list"
            className="h-[30px]! pl-8! text-13!"
            data-autofocus
          />
        </div>
        <div className="w-[170px]">
          <MultiSelect label="Role" allLabel="All roles" options={roleOpts} value={roleSel} onChange={setRoleSel} />
        </div>
        <div className="w-[190px]">
          <MultiSelect label="Designation" allLabel="All designations" options={desOpts} value={desSel} onChange={setDesSel} />
        </div>
        <span className="num text-12 text-ink-3">
          {find.trim() || roleSel.length || desSel.length
            ? `${groups.shown.length} of ${groups.total}`
            : role
              ? `${groups.total} in ${role.name}`
              : only
                ? category
                  ? `${groups.total} from ${category.label}`
                  : `${groups.total} can do ${mapped!.label}`
                : `${groups.total} staff`}
        </span>
        {only && !role && (
          <button type="button" onClick={() => setEveryone(true)} className="text-12 font-medium text-link underline-offset-2 hover:underline">
            Show people from other modules
          </button>
        )}
        {everyone && category && (
          <button type="button" onClick={() => setEveryone(false)} className="text-12 font-medium text-ink-3 hover:text-ink">
            Only {category.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => setPicked((cur) => [...new Set([...cur, ...groups.shown.map((p) => p.id)])])}
          disabled={!groups.shown.length}
          className="text-12 font-medium text-link underline-offset-2 hover:underline disabled:text-ink-4 disabled:no-underline"
        >
          Select all shown
        </button>
        <button type="button" onClick={() => setPicked([])} disabled={!picked.length} className="text-12 font-medium text-ink-3 hover:text-ink disabled:text-ink-5">
          Clear all
        </button>
      </div>
      {only && !role && catRoles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${category!.label} roles`}>
          <span className="mr-1 text-12 text-ink-3">{category!.label} roles:</span>
          {[{ id: '', name: `All`, people: catRoles.flatMap((r) => r.people) }, ...catRoles].map((r) => {
            const on = catRole === r.id;
            const n = new Set(r.people.map((p) => p.id)).size;
            return (
              <button
                key={r.id || 'all'}
                type="button"
                aria-pressed={on}
                onClick={() => setCatRole(r.id)}
                className={cx(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-12 font-medium transition-colors',
                  on ? 'border-accent bg-accent-row text-accent-ink' : 'border-line bg-white text-ink-2 hover:border-control-hover',
                )}
              >
                {r.name}
                <span className="num text-115 text-ink-4">{n}</span>
              </button>
            );
          })}
        </div>
      )}
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonLines rows={8} />
      ) : !groups.out.length ? (
        <EmptyState
          title={find.trim() ? 'Nobody matches' : role ? `Nobody holds ${role.name}` : only ? (category ? `Nobody has a ${category.label} role yet` : `Nobody is set up for ${mapped!.label}`) : 'No staff yet'}
          compact
          actions={only && !role && !find.trim() ? <Button onClick={() => setEveryone(true)}>Show people from other modules</Button> : undefined}
        >
          {find.trim()
            ? 'Try a different name or job title.'
            : role
              ? `Give ${role.name} to someone in Roles & access first.`
              : only
                ? category
                  ? `Give staff a role in ${category.label} (Roles & access), or tick ${mapped?.label ?? 'their Hall tasks'} on them in People — or show people from other modules.`
                  : `Tick ${mapped!.label} under Hall tasks on a person in People, and they’ll show here.`
                : 'Add teaching and non-teaching staff in People first.'}
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-4">
          <div role="row" className={cx(PICK_COLS, 'sticky top-0 z-10 rounded-8 bg-subtle px-3 py-1.5 text-115 font-semibold uppercase tracking-[.04em] text-ink-3')}>
            <span />
            <span>Name</span>
            <span>Email</span>
            <span>Role</span>
            <span>Designation</span>
            <span>Dept</span>
          </div>
          {groups.out.map((g) => (
            <section key={g.key} className="flex flex-col gap-1.5" aria-label={g.title}>
              <h4 className="flex items-baseline gap-2 text-125 font-semibold text-ink-2">
                {g.title}
                <span className="num text-115 font-normal text-ink-4">{g.people.length}</span>
                {g.hint && <span className="text-115 font-normal text-ink-4">· {g.hint}</span>}
              </h4>
              <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line">
                {g.people.map((p) => {
                  const added = already.has(p.id);
                  const on = added || picked.includes(p.id);
                  const elsewhere = [...new Map(p.looksAfter.filter((l) => l.hallId !== hallId).map((l) => [l.hallId, l])).values()];
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        disabled={added}
                        onClick={() => toggle(p.id)}
                        className={cx(PICK_COLS, 'w-full px-3 py-2 text-left transition-colors disabled:cursor-default', on ? 'bg-accent-row/60' : 'hover:bg-hover')}
                      >
                        <span
                          className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-accent bg-accent text-white' : 'border-check bg-white', added && 'opacity-60')}
                          aria-hidden="true"
                        >
                          {on && <Icon name="check" size={11} strokeWidth={3} />}
                        </span>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Avatar initials={fmt.initials(p.name)} size={28} />
                          <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
                            <b className="truncate text-13 font-medium text-ink">{p.name}</b>
                            {(p.employeeId || added || elsewhere.length > 0 || (p.hallThings ?? []).length > 0) && (
                              <span className="flex flex-wrap items-center gap-1">
                                {p.employeeId && <span className="num text-115 text-ink-4">{p.employeeId}</span>}
                                {added && <span className="inline-flex h-5 items-center rounded-full bg-accent-row px-2 text-115 font-medium text-accent-ink">{alreadyLabel}</span>}
                                {(p.hallThings ?? []).map((t) => (
                                  <span key={t} className={cx('inline-flex h-5 items-center rounded-full px-2 text-115 font-medium', t === mapped?.thing ? 'bg-accent-row text-accent-ink' : 'bg-shell text-ink-3')}>
                                    {roleLabel(t)}
                                  </span>
                                ))}
                                {elsewhere.slice(0, 2).map((l) => (
                                  <span key={l.hallId} title={`Looks after ${l.hall}`} className="inline-flex h-5 max-w-[160px] items-center truncate rounded-full bg-subtle px-2 text-115 text-ink-3">
                                    {l.hall}
                                  </span>
                                ))}
                                {elsewhere.length > 2 && <span className="num text-115 text-ink-4">+{elsewhere.length - 2}</span>}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="truncate text-12 text-ink-2" title={p.email}>
                          {p.email}
                        </span>
                        <span className="truncate text-12 text-ink-2" title={p.roles.join(', ')}>
                          {p.roles.length ? p.roles.join(', ') : <span className="text-ink-4">—</span>}
                        </span>
                        <span className="truncate text-12 text-ink-2" title={p.designation ?? ''}>
                          {p.designation ?? <span className="text-ink-4">{p.kind === 'STAFF' ? 'Staff' : 'Faculty'}</span>}
                        </span>
                        <span className="num truncate text-12 text-ink-3">{p.department?.code ?? '—'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}

// ───────────── Time slots ─────────────

function SlotsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['hall', 'slots'], queryFn: () => api.get<{ slots: Slot[] }>('/hall/slots') });
  const [rows, setRows] = useState<Array<{ startsAt: string; endsAt: string; label: string }> | null>(null);
  const start = useMemo(() => (q.data?.slots ?? []).map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, label: s.label ?? '' })), [q.data]);
  const list = rows ?? start;
  const dirty = !!rows && JSON.stringify(rows) !== JSON.stringify(start);
  const sorted = [...list].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const problem = list.some((r) => !r.startsAt || !r.endsAt)
    ? 'Fill each slot’s times'
    : list.find((r) => r.endsAt <= r.startsAt)
      ? 'A slot ends before it starts'
      : sorted.find((r, i) => sorted[i + 1] && sorted[i + 1]!.startsAt < r.endsAt)
        ? 'Two slots overlap'
        : '';
  const save = useMutation({
    mutationFn: () => api.put<{ slots: Slot[] }>('/hall/slots', { slots: sorted.map((r) => ({ startsAt: r.startsAt, endsAt: r.endsAt, label: r.label.trim() || null })) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      setRows(null);
      toast({ message: 'Time slots saved — new bookings use them' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const edit = (i: number, p: Partial<(typeof list)[number]>) => setRows(list.map((r, j) => (j === i ? { ...r, ...p } : r)));
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonLines rows={6} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-8 max-[1000px]:grid-cols-1">
      <div className="flex flex-col gap-3">
        <p className="text-13 text-ink-3">The slots a day is booked in — the same for every hall. Leave a gap for tea and lunch breaks. Changing them doesn’t move bookings already made.</p>
        <div className="rounded-12 border border-hairline bg-white">
          <div className="grid h-[36px] grid-cols-[44px_150px_150px_minmax(0,1fr)_36px] items-center gap-3 border-b border-line bg-subtle px-4 text-115 font-medium text-group">
            <span>S.No</span>
            <span>Starts</span>
            <span>Ends</span>
            <span>Label · optional</span>
            <span />
          </div>
          {list.map((r, i) => (
            <div key={i} className="grid grid-cols-[44px_150px_150px_minmax(0,1fr)_36px] items-center gap-3 border-b border-line-soft px-4 py-2 last:border-b-0">
              <span className="num text-13 text-ink-4">{i + 1}</span>
              <TimeInput value={r.startsAt} onChange={(t) => edit(i, { startsAt: t })} step={5} />
              <TimeInput value={r.endsAt} onChange={(t) => edit(i, { endsAt: t })} min={r.startsAt || undefined} step={5} />
              <Input value={r.label} onChange={(e) => edit(i, { label: e.target.value })} placeholder="e.g. Period 1" maxLength={30} />
              <Button size="icon" variant="ghost" aria-label={`Remove slot ${i + 1}`} disabled={list.length <= 1} onClick={() => setRows(list.filter((_, j) => j !== i))}>
                <Icon name="x" size={15} />
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button icon="plus" onClick={() => setRows([...list, { startsAt: '', endsAt: '', label: '' }])} disabled={list.length >= 16}>
            Add slot
          </Button>
          <span className="ml-auto flex items-center gap-3">
            {problem && dirty && <span className="text-12 text-danger">{problem}</span>}
            {dirty && <Button onClick={() => setRows(null)}>Undo changes</Button>}
            <Button variant="primary" disabled={!dirty || !!problem} loading={save.isPending} onClick={() => save.mutate()} className={cx(dirty && !problem && 'save-due')}>
              Save slots
            </Button>
          </span>
        </div>
      </div>
      <aside className="flex flex-col gap-2 self-start rounded-12 border border-hairline bg-white p-4">
        <span className="text-12 font-medium text-ink-2">How a day looks</span>
        <ol className="flex flex-col gap-1">
          {sorted.map((r, i) => {
            const prev = sorted[i - 1];
            return (
              <li key={i} className="flex flex-col gap-1">
                {prev && r.startsAt && prev.endsAt && prev.endsAt < r.startsAt && <span className="num pl-3 text-115 text-ink-4">Break · {span(prev.endsAt, r.startsAt)}</span>}
                <span className="num flex items-center justify-between rounded-8 bg-subtle px-3 py-1.5 text-13 text-ink">
                  {r.startsAt && r.endsAt ? span(r.startsAt, r.endsAt) : '—'}
                  <span className="text-12 text-ink-3">{r.label}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </aside>
    </div>
  );
}

// ───────────── Closed days ─────────────

function ClosedTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ['hall', 'closures'], queryFn: () => api.get<{ items: Closure[] }>('/hall/closures') });
  const halls = useQuery({ queryKey: ['hall', 'halls'], queryFn: () => api.get<{ items: Hall[] }>('/hall/halls') });
  const [adding, setAdding] = useState(false);
  const reopen = useMutation({
    mutationFn: (c: Closure) => api.del(`/hall/closures/${c.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: 'Reopened for bookings' });
    },
  });
  const items = q.data?.items ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-13 text-ink-3">Holidays, exams or repairs — no bookings on these days.</p>
        <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
          Close days
        </Button>
      </div>
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonLines rows={4} />
      ) : !items.length ? (
        <EmptyState title="No closed days" compact>
          Close all halls for a holiday, or one hall for repairs.
        </EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft rounded-12 border border-hairline bg-white">
          {items.map((c) => (
            <li key={c.id} className={cx('flex items-center gap-4 px-4 py-3', c.past && 'opacity-60')}>
              <span className="num w-[190px] shrink-0 text-13 font-semibold text-ink">
                {fmt.date(`${c.fromDate}T00:00:00Z`)}
                {c.toDate !== c.fromDate && ` – ${fmt.date(`${c.toDate}T00:00:00Z`)}`}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-13 text-ink">{c.reason}</span>
                <span className="text-12 text-ink-3">{c.hall ? c.hall.name : 'All halls'}</span>
              </span>
              {!c.past && (
                <Button size="sm" onClick={async () => (await confirm({ title: `Reopen ${c.hall ? c.hall.name : 'all halls'}?`, body: `This closed-day entry (${c.reason}) is removed, so people can book again.`, action: 'Reopen' })) && reopen.mutate(c)}>
                  Reopen
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && <CloseDays halls={halls.data?.items ?? []} onClose={() => setAdding(false)} />}
    </div>
  );
}

function CloseDays({ halls, onClose }: { halls: Hall[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState({ scope: '', fromDate: '', toDate: '', reason: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const ready = !!v.scope && !!v.fromDate && !!v.reason.trim() && (!v.toDate || v.toDate >= v.fromDate);
  const m = useMutation({
    mutationFn: () => api.post<{ affected: number }>('/hall/closures', { hallId: v.scope === 'all' ? null : v.scope, fromDate: v.fromDate, toDate: v.toDate || v.fromDate, reason: v.reason.trim() }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({
        message: r.affected ? `Closed — ${r.affected} booking${r.affected === 1 ? '' : 's'} already on those days stay; cancel them from the Schedule if needed` : 'Closed for bookings',
        duration: r.affected ? 9000 : undefined,
      });
      onClose();
    },
    onError: (e: Error) => setErr(e instanceof ApiError ? e.fieldErrors : { _: e.message }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={500}
      title="Close days"
      stamp={<CreatedStamp live />}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={m.isPending} onClick={() => m.mutate()} className={cx(ready && 'save-due')}>
            Close days
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      <Field label="Which halls" required>
        {(id) => (
          <Select id={id} value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value })}>
            <option value="" disabled>
              Choose
            </option>
            <option value="all">All halls</option>
            {halls.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" required error={err.fromDate}>
          {(id) => <Input id={id} type="date" value={v.fromDate} onChange={(e) => setV({ ...v, fromDate: e.target.value })} />}
        </Field>
        <Field label="To" optional error={err.toDate} help="Leave empty for one day">
          {(id) => <Input id={id} type="date" value={v.toDate} min={v.fromDate || undefined} onChange={(e) => setV({ ...v, toDate: e.target.value })} />}
        </Field>
      </div>
      <Field label="Why" required error={err.reason}>
        {(id) => <Input id={id} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="e.g. Diwali holiday, AC repairs" maxLength={120} />}
      </Field>
    </Dialog>
  );
}

// ───────────── Notices ─────────────

function NoticesTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['hall', 'settings'], queryFn: () => api.get<HallSettings>('/hall/settings') });
  const [v, setV] = useState<HallSettings | null>(null);
  const cur = v ?? q.data;
  const dirty = !!v && JSON.stringify(v) !== JSON.stringify(q.data);
  const save = useMutation({
    mutationFn: () => api.put<HallSettings>('/hall/settings', cur),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['hall', 'settings'] });
      setV(null);
      toast({ message: 'Notices saved' });
    },
  });
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!cur) return <SkeletonLines rows={4} />;
  const rows = [
    ['Booked (instantly or approved)', 'The person who booked · each team member, with their task — only for what the booking needs'],
    ['A request', 'Whoever approves the hall — its in-charge, or the Hall Manager'],
    ['Not approved / expired', 'The person who booked'],
    ['Cancelled or moved', 'The team members it concerned · the booker, if someone else cancelled'],
    [`The day before, from ${t12(cur.reminderAt)}`, 'The team and the booker — one notice each for all of tomorrow, with their tasks'],
    ['Everything ready', 'The person who booked and the in-charge — “Hall ready ✓”'],
    ['An hour before, not ready', 'The in-charge and whoever hasn’t marked their thing ready'],
  ];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-8 max-[1000px]:grid-cols-1">
      <div className="flex flex-col gap-5">
        <Field label="Day-before reminder at" required help="College time — reminders for tomorrow’s bookings go out then">
          {(id) => <TimeInput id={id} value={cur.reminderAt} onChange={(t) => setV({ ...cur, reminderAt: t })} step={15} className="max-w-[180px]" />}
        </Field>
        <label className="flex items-start gap-3 rounded-12 border border-hairline bg-white p-4">
          <Toggle checked={cur.email} onChange={(on) => setV({ ...cur, email: on })} label="Also email the notices" />
          <span className="flex flex-col gap-0.5">
            <b className="text-13 font-medium text-ink">Also email the notices</b>
            <span className="text-12 text-ink-3">In-app notices always go. Turn this on to email them too — useful for cleaning and electrical staff who don’t open the app.</span>
          </span>
        </label>
        <div className="flex justify-end gap-2">
          {dirty && <Button onClick={() => setV(null)}>Undo changes</Button>}
          <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()} className={cx(dirty && 'save-due')}>
            Save notices
          </Button>
        </div>
      </div>
      <aside className="flex flex-col gap-2 self-start rounded-12 border border-hairline bg-white p-4">
        <span className="text-12 font-medium text-ink-2">Who’s told what</span>
        <ul className="flex flex-col divide-y divide-line-soft">
          {rows.map(([when, who]) => (
            <li key={when} className="flex flex-col gap-0.5 py-2">
              <span className="text-13 font-medium text-ink">{when}</span>
              <span className="text-12 text-ink-3">{who}</span>
            </li>
          ))}
        </ul>
        <span className="text-115 text-ink-4">
          Whoever looks after the projector hears only of bookings that ask for one — and so on for each thing; security only of evenings and weekends. Things nobody looks after go to the in-charge.
        </span>
      </aside>
    </div>
  );
}
