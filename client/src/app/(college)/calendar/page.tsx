'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, ErrorState, Field, Input, MultiSelect, Select, SkeletonLines, Toggle, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useCan, useMe } from '@/lib/session';
import { CAL_TYPES, calType, rangeLabel, sessionsLabel, type CalendarData, type CalendarEntry, type CalendarHall, type CalendarSlot, type CalendarType } from '@/lib/calendar';
import { monthRange, t12, type MonthData } from '@/lib/hall';
import { BOOKING_TONE } from '@/components/hall/HallCalendar';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FILTERS: Array<{ v: 'all' | CalendarType; label: string }> = [{ v: 'all', label: 'All' }, ...CAL_TYPES.map((t) => ({ v: t.value, label: t.label }))];
const LOCK = 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z';
const pad = (n: number) => String(n).padStart(2, '0');

/** A 6-week (or fewer) grid of days for a month: each cell its iso date, day number and whether it's in this month. */
function buildMonth(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const start = first.getUTCDay();
  const inMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const weeks = Math.ceil((start + inMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(Date.UTC(year, month, 1 - start + i));
    return { iso: d.toISOString().slice(0, 10), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month };
  });
}

/**
 * Institution → Academic calendar: a month view of the college's holidays, vacations and events. Click a day to add one;
 * an entry can block hall bookings on those days — every hall, or only the ones chosen.
 */
export default function CalendarPage() {
  const q = useQuery({ queryKey: ['calendar'], queryFn: () => api.get<CalendarData>('/calendar') });
  const { data: me } = useMe();
  const can = useCan();
  const canCreate = can('core.calendar.create');
  const canEdit = can('core.calendar.edit') || canCreate;
  const today = me?.now?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const [ym, setYm] = useState(() => ({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 }));
  const [filter, setFilter] = useState<'all' | CalendarType>('all');
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [dialog, setDialog] = useState<null | { kind: 'add'; date?: string } | { kind: 'edit'; entry: CalendarEntry }>(null);

  const items = q.data?.items ?? [];
  const cells = buildMonth(ym.y, ym.m);
  // Hall bookings on each day (read only) — when the college has Hall booking.
  const hasHall = (me?.modules ?? []).some((m) => m.key === 'hall');
  const [showBookings, setShowBookings] = useState(true);
  const range = monthRange(ym.y, ym.m);
  const hb = useQuery({ queryKey: ['hall', 'month', range.from, range.to], queryFn: () => api.get<MonthData>('/hall/month', range), enabled: hasHall && view === 'calendar', placeholderData: (prev) => prev });
  const hallName = new Map((hb.data?.halls ?? []).map((h) => [h.id, h.name]));
  const bookingsOn = (iso: string) => (showBookings && filter === 'all' ? (hb.data?.bookings ?? []).filter((b) => b.date === iso) : []);
  const onDay = (iso: string) => items.filter((e) => (filter === 'all' || e.type === filter) && e.fromDate <= iso && e.toDate >= iso);
  const baseY = +today.slice(0, 4);
  const years = [...new Set([...Array.from({ length: 9 }, (_, i) => baseY - 2 + i), ym.y])].sort((a, b) => a - b);

  return (
    <>
      <PageBar
        crumbs={['Institution', 'Academic calendar']}
        actions={canCreate ? <Button size="sm" icon="plus" onClick={() => setDialog({ kind: 'add' })}>Add to calendar</Button> : null}
      />
      <div className="w-full px-4 py-5 sm:px-6">
        <p className="mb-4 text-13 text-ink-3">
          Click a day to add a holiday, vacation or event. An entry can <b className="font-medium text-ink-2">block hall bookings</b> on those days — every hall, or only the ones you choose.
        </p>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={8} />
        ) : (
          <div className="flex gap-5 max-[860px]:flex-col">
            <aside className="w-[232px] shrink-0 max-[860px]:w-full">
              <MiniCalendar ym={ym} setYm={setYm} items={items} today={today} canCreate={canCreate} onAdd={(d) => setDialog({ kind: 'add', date: d })} />
            </aside>
            <main className="min-w-0 flex-1">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-8 border border-line">
                {([
                  { v: 'calendar' as const, label: 'Calendar', d: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4' },
                  { v: 'list' as const, label: 'List', d: 'M4 6h16M4 12h16M4 18h16' },
                ]).map((o, i) => (
                  <button
                    key={o.v}
                    type="button"
                    aria-pressed={view === o.v}
                    onClick={() => setView(o.v)}
                    className={cx(
                      'inline-flex h-8 items-center gap-1.5 px-3 text-13 font-medium transition-colors',
                      i > 0 && 'border-l border-line',
                      view === o.v ? 'bg-accent text-white' : 'bg-white text-ink-2 hover:bg-hover',
                    )}
                  >
                    <Icon d={o.d} size={14} />
                    {o.label}
                  </button>
                ))}
              </div>
              {view === 'calendar' && (
                <>
                  <Select value={ym.m} onChange={(e) => setYm((v) => ({ ...v, m: +e.target.value }))} aria-label="Month" className="w-auto!">
                    {MONTHS.map((mo, i) => (
                      <option key={mo} value={i}>
                        {mo}
                      </option>
                    ))}
                  </Select>
                  <Select value={ym.y} onChange={(e) => setYm((v) => ({ ...v, y: +e.target.value }))} aria-label="Year" className="w-auto!">
                    {years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" variant="ghost" onClick={() => setYm({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 })}>
                    Today
                  </Button>
                </>
              )}
              <div className="ml-auto flex flex-wrap gap-1">
                {hasHall && view === 'calendar' && (
                  <button
                    type="button"
                    aria-pressed={showBookings}
                    onClick={() => setShowBookings((v) => !v)}
                    title="Hall bookings on each day (read only) — book from Hall booking → Calendar"
                    className={cx('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-115 transition-colors', showBookings ? 'border-accent bg-accent-row font-medium text-accent-ink' : 'border-line bg-white text-ink-2 hover:border-control-hover')}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                    Hall bookings
                  </button>
                )}
                {FILTERS.map((f) => (
                  <button
                    key={f.v}
                    type="button"
                    aria-pressed={filter === f.v}
                    onClick={() => setFilter(f.v)}
                    className={cx('h-7 rounded-full border px-2.5 text-115 transition-colors', filter === f.v ? 'border-accent bg-accent-row font-medium text-accent-ink' : 'border-line bg-white text-ink-2 hover:border-control-hover')}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {view === 'calendar' ? (
              <>
                <div className="overflow-hidden rounded-12 border border-line bg-white">
              <div className="grid grid-cols-7 border-b border-line-soft bg-subtle/50">
                {WD.map((w) => (
                  <div key={w} className="px-2 py-1.5 text-center text-11 font-semibold uppercase tracking-wide text-ink-4">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((c) => {
                  const day = onDay(c.iso);
                  const bks = bookingsOn(c.iso);
                  const isToday = c.iso === today;
                  return (
                    <div
                      key={c.iso}
                      role={canCreate ? 'button' : undefined}
                      tabIndex={canCreate ? 0 : undefined}
                      onClick={() => canCreate && setDialog({ kind: 'add', date: c.iso })}
                      onKeyDown={(ev) => {
                        if ((ev.key === 'Enter' || ev.key === ' ') && canCreate && ev.target === ev.currentTarget) {
                          ev.preventDefault();
                          setDialog({ kind: 'add', date: c.iso });
                        }
                      }}
                      className={cx(
                        'flex min-h-[86px] flex-col items-stretch gap-1 border-b border-r border-line-soft p-1.5 text-left align-top transition-colors last:border-r-0',
                        c.inMonth ? 'bg-white hover:bg-hover' : 'bg-subtle/30 text-ink-4',
                        canCreate && 'cursor-pointer',
                      )}
                    >
                      <span className={cx('mx-0.5 inline-flex h-5 w-5 items-center justify-center self-end rounded-full text-12', isToday ? 'bg-accent font-semibold text-white' : c.inMonth ? 'text-ink-2' : 'text-ink-4')}>
                        {c.day}
                      </span>
                      <span className="flex flex-col gap-0.5">
                        {day.slice(0, 3).map((e) => {
                          const t = calType(e.type);
                          return (
                            <span
                              key={e.id}
                              role="button"
                              tabIndex={0}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                if (canEdit) setDialog({ kind: 'edit', entry: e });
                              }}
                              onKeyDown={(ev) => {
                                if ((ev.key === 'Enter' || ev.key === ' ') && canEdit) {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                  setDialog({ kind: 'edit', entry: e });
                                }
                              }}
                              title={`${t.label}: ${e.title}${e.blocks ? ' · blocks booking' : ''}`}
                              className={cx('flex items-center gap-1 truncate rounded px-1 py-0.5 text-11 font-medium', t.cls)}
                            >
                              {e.blocks && <Icon d={LOCK} size={9} />}
                              <span className="truncate">{e.title}</span>
                            </span>
                          );
                        })}
                        {bks.slice(0, Math.max(0, 3 - day.length)).map((b) => (
                          <span
                            key={b.id}
                            title={`${t12(b.startsAt)} – ${t12(b.endsAt)} ${hallName.get(b.hallId) ?? ''} · ${b.title} · ${(BOOKING_TONE[b.status] ?? BOOKING_TONE.CONFIRMED!).label}`}
                            className="flex min-w-0 items-center gap-1 px-0.5 text-11 text-ink-2"
                          >
                            <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', (BOOKING_TONE[b.status] ?? BOOKING_TONE.CONFIRMED!).dot)} />
                            <span className="num shrink-0 text-ink-4">{t12(b.startsAt)}</span>
                            <span className="truncate">{hallName.get(b.hallId)}</span>
                          </span>
                        ))}
                        {day.length + bks.length > 3 && <span className="px-1 text-10 text-ink-4">+{day.length + bks.length - 3} more</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-11 text-ink-3">
              {CAL_TYPES.map((t) => (
                <span key={t.value} className="inline-flex items-center gap-1.5">
                  <span className={cx('inline-block h-3 w-3 rounded-sm', t.cls)} />
                  {t.label}
                </span>
              ))}
              <span className="inline-flex items-center gap-1 text-ink-4">
                <Icon d={LOCK} size={11} /> blocks hall bookings
              </span>
            </div>
              </>
            ) : (
              <ListView items={items} today={today} filter={filter} canEdit={canEdit} onEdit={(e) => setDialog({ kind: 'edit', entry: e })} />
            )}
            </main>
          </div>
        )}
      </div>

      {dialog?.kind === 'add' && <EntryDialog date={dialog.date} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <EntryDialog entry={dialog.entry} onClose={() => setDialog(null)} />}
    </>
  );
}

/** A compact month navigator on the left: dots mark days with entries; click a day to add one. */
function MiniCalendar({
  ym,
  setYm,
  items,
  today,
  canCreate,
  onAdd,
}: {
  ym: { y: number; m: number };
  setYm: (updater: (v: { y: number; m: number }) => { y: number; m: number }) => void;
  items: CalendarEntry[];
  today: string;
  canCreate: boolean;
  onAdd: (iso: string) => void;
}) {
  const cells = buildMonth(ym.y, ym.m);
  const has = (iso: string) => items.some((e) => e.fromDate <= iso && e.toDate >= iso);
  const step = (n: number) =>
    setYm(({ y, m }) => {
      const i = y * 12 + m + n;
      return { y: Math.floor(i / 12), m: ((i % 12) + 12) % 12 };
    });
  return (
    <div className="rounded-12 border border-line bg-white p-2.5">
      <div className="mb-1.5 flex items-center gap-1">
        <b className="mr-auto pl-1 text-13 font-semibold text-ink">
          {MONTHS[ym.m]!.slice(0, 3)} <span className="num text-ink-3">{ym.y}</span>
        </b>
        <button type="button" onClick={() => step(-1)} aria-label="Previous month" className="grid h-6 w-6 place-items-center rounded text-ink-3 hover:bg-hover">
          <Icon name="chevLeft" size={14} />
        </button>
        <button type="button" onClick={() => step(1)} aria-label="Next month" className="grid h-6 w-6 place-items-center rounded text-ink-3 hover:bg-hover">
          <Icon name="chevRight" size={14} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
          <div key={i} className="pb-0.5 text-center text-10 font-medium text-ink-4">
            {w}
          </div>
        ))}
        {cells.map((c) => {
          const isToday = c.iso === today;
          const dot = has(c.iso);
          return (
            <button
              key={c.iso}
              type="button"
              disabled={!canCreate}
              onClick={() => canCreate && onAdd(c.iso)}
              className={cx(
                'relative mx-auto grid h-7 w-7 place-items-center rounded-full text-11',
                isToday ? 'bg-accent font-semibold text-white' : c.inMonth ? 'text-ink-2' : 'text-ink-5',
                !isToday && canCreate && 'hover:bg-hover',
                canCreate && 'cursor-pointer',
              )}
            >
              {c.day}
              {dot && <span className={cx('absolute bottom-0.5 h-1 w-1 rounded-full', isToday ? 'bg-white' : 'bg-accent')} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The entries as a list — holidays, vacations and events grouped into upcoming and earlier. */
function ListView({ items, today, filter, canEdit, onEdit }: { items: CalendarEntry[]; today: string; filter: 'all' | CalendarType; canEdit: boolean; onEdit: (e: CalendarEntry) => void }) {
  const shown = items.filter((e) => filter === 'all' || e.type === filter);
  const upcoming = shown.filter((e) => e.toDate >= today);
  const earlier = shown.filter((e) => e.toDate < today).reverse();
  if (!shown.length) return <p className="rounded-12 border border-dashed border-line px-4 py-10 text-center text-13 text-ink-3">Nothing{filter !== 'all' ? ' of this type' : ''} on the calendar yet.</p>;
  return (
    <div className="flex flex-col gap-5">
      <ListGroup title="Upcoming & ongoing" entries={upcoming} today={today} canEdit={canEdit} onEdit={onEdit} empty="Nothing coming up." />
      {earlier.length > 0 && <ListGroup title="Earlier" entries={earlier} today={today} dim canEdit={canEdit} onEdit={onEdit} />}
    </div>
  );
}

function ListGroup({ title, entries, today, dim, canEdit, onEdit, empty }: { title: string; entries: CalendarEntry[]; today: string; dim?: boolean; canEdit: boolean; onEdit: (e: CalendarEntry) => void; empty?: string }) {
  return (
    <section>
      <h2 className="mb-2 text-12 font-semibold uppercase tracking-wide text-ink-4">{title}</h2>
      {entries.length === 0 ? (
        <p className="rounded-12 border border-dashed border-line px-4 py-3 text-13 text-ink-3">{empty}</p>
      ) : (
        <ul className={cx('flex flex-col divide-y divide-line-soft rounded-12 border border-line bg-white', dim && 'opacity-70')}>
          {entries.map((e) => {
            const t = calType(e.type);
            const ongoing = e.fromDate <= today && e.toDate >= today;
            return (
              <li
                key={e.id}
                role={canEdit ? 'button' : undefined}
                tabIndex={canEdit ? 0 : undefined}
                onClick={() => canEdit && onEdit(e)}
                onKeyDown={(ev) => {
                  if ((ev.key === 'Enter' || ev.key === ' ') && canEdit) {
                    ev.preventDefault();
                    onEdit(e);
                  }
                }}
                className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5', canEdit && 'cursor-pointer hover:bg-hover')}
              >
                <span className={cx('inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-115 font-medium', t.cls)}>{t.label}</span>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <b className="truncate text-13 font-semibold text-ink">
                    {e.title}
                    {ongoing && <span className="ml-2 align-middle text-11 font-medium text-accent-ink">· on now</span>}
                  </b>
                  <span className="truncate text-12 text-ink-3">
                    {rangeLabel(e.fromDate, e.toDate)}
                    {e.note && <span className="text-ink-4"> · {e.note}</span>}
                  </span>
                </span>
                {e.blocks && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-11 text-ink-3" title="Blocks hall bookings">
                    <Icon d={LOCK} size={10} />
                    {e.slots?.length ? `${sessionsLabel(e.slots)} · ask request` : 'ask request only'}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function EntryDialog({ entry, date, onClose }: { entry?: CalendarEntry; date?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const [type, setType] = useState<CalendarType>(entry?.type ?? 'HOLIDAY');
  const [title, setTitle] = useState(entry?.title ?? '');
  const [from, setFrom] = useState(entry?.fromDate ?? date ?? '');
  const [to, setTo] = useState(entry?.toDate ?? date ?? '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [blocks, setBlocks] = useState(entry ? entry.blocks : true);
  // Which halls it blocks — none picked = every hall.
  const [hallIds, setHallIds] = useState<string[]>(entry?.hallIds ?? []);
  // Which sessions of those days — none picked = the whole day.
  const [slots, setSlots] = useState<string[]>(entry?.slots ?? []);
  const halls = useQuery({ queryKey: ['calendar', 'halls'], queryFn: () => api.get<{ items: CalendarHall[]; slots?: CalendarSlot[] }>('/calendar/halls') });
  const slotOpts = (halls.data?.slots ?? []).map((s) => ({ value: `${s.startsAt}-${s.endsAt}`, label: sessionsLabel([`${s.startsAt}-${s.endsAt}`]), hint: s.label ?? undefined }));
  const hallOpts = (halls.data?.items ?? []).map((h) => ({ value: h.id, label: h.name, hint: [h.building, `${h.capacity} seats`].filter(Boolean).join(' · ') }));
  const [errors, setErrors] = useState<Record<string, string>>({});


  const save = useMutation({
    mutationFn: () => {
      const body = {
        type,
        title: title.trim(),
        fromDate: from,
        toDate: to || from,
        note: note.trim() || null,
        blocks,
        hallIds: blocks ? hallIds : [],
        slots: blocks ? slots : [],
      };
      return entry ? api.patch<CalendarEntry>(`/calendar/${entry.id}`, body) : api.post<CalendarEntry>('/calendar', body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['calendar'] });
      toast({ message: entry ? 'Calendar updated' : 'Added to the calendar' });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else toast({ message: e instanceof Error ? e.message : 'Could not save', tone: 'error' });
    },
  });

  const del = useMutation({
    mutationFn: () => api.del(`/calendar/${entry!.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['calendar'] });
      toast({ message: 'Removed from the calendar' });
      onClose();
    },
    onError: (e) => toast({ message: e instanceof Error ? e.message : 'Could not remove', tone: 'error' }),
  });

  const submit = () => {
    const er: Record<string, string> = {};
    if (title.trim().length < 2) er.title = 'Give it a name';
    if (!from) er.fromDate = 'Pick the date';
    if (to && to < from) er.toDate = 'End on or after the start';
    setErrors(er);
    if (!Object.keys(er).length) save.mutate();
  };

  const canDelete = can('core.calendar.delete');
  const confirm = useConfirm();

  return (
    <Dialog
      open
      onClose={onClose}
      width={480}
      title={entry ? 'Edit calendar entry' : 'Add to the calendar'}
      footer={
        <>
          {entry && canDelete && (
            <Button variant="danger" className="mr-auto" loading={del.isPending} onClick={async () => (await confirm({ title: `Remove ${entry?.title ? `“${entry.title}”` : 'this entry'} from the calendar?`, body: 'It’s gone from the academic calendar for everyone.', action: 'Remove' })) && del.mutate()}>
              Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {entry ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Field label="Type">
          {(id) => (
            <Select
              id={id}
              value={type}
              onChange={(e) => {
                const v = e.target.value as CalendarType;
                setType(v);
                if (!entry) setBlocks(calType(v).blocks);
              }}
            >
              {CAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Title" required error={errors.title}>
          {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'EVENT' ? 'e.g. Annual Day' : 'e.g. Pongal'} data-autofocus maxLength={120} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" required error={errors.fromDate}>
            {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Field label="To" optional error={errors.toDate} help="Same day if left empty">
            {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}
          </Field>
        </div>

        <div className="rounded-10 border border-line bg-subtle/40 p-3">
          <div className="flex items-start gap-2.5">
            <Toggle checked={blocks} onChange={setBlocks} label="Block hall bookings on these days" />
            <span className="flex flex-col leading-tight">
              <b className="text-13 font-medium text-ink">Block hall bookings</b>
              <span className="text-12 text-ink-3">Halls can’t be booked normally on these days — only by an ask request to whoever added it.</span>
            </span>
          </div>
          {blocks && (
            <div className="mt-3 flex flex-col gap-2.5 border-t border-line-soft pt-3">
              <Field label="Which halls" optional help="Leave it as Every hall, or pick only the halls this closes">
                {(id) => <MultiSelect id={id} label="Which halls" allLabel="Every hall" size="lg" options={hallOpts} value={hallIds} onChange={setHallIds} empty="No halls yet" />}
              </Field>
              <Field label="Which sessions" optional help={slots.length ? `Only ${sessionsLabel(slots)} — the rest of the day books as usual` : 'Leave it as Whole day, or pick only the sessions this holds'}>
                {(id) => <MultiSelect id={id} label="Which sessions" allLabel="Whole day" size="lg" options={slotOpts} value={slots} onChange={setSlots} empty="No sessions set — Hall booking → Halls & settings" />}
              </Field>
              <p className="text-12 leading-relaxed text-ink-3">
                {hallIds.length ? `${hallIds.length === 1 ? 'This hall is' : `These ${hallIds.length} halls are`}` : 'Every hall is'} closed to normal booking{' '}
                {slots.length ? `from ${sessionsLabel(slots)} ` : ''}on these days. Anyone can still send an{' '}
                <b className="font-medium text-ink-2">ask request</b> — it comes to {entry ? 'whoever added this entry' : 'you (you’re adding this entry)'}, to approve or say no. If the hall is already
                held, its booker is asked first.
              </p>
            </div>
          )}
        </div>

        <Field label="Note" optional>
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — a short detail" maxLength={500} />}
        </Field>
      </div>
    </Dialog>
  );
}
