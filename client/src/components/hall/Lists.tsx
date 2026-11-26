'use client';

/**
 * Hall booking → Approvals (requests waiting for this person's halls, then what they decided), Duties (for a hall's
 * team: coming bookings they're told about, by day) and Schedule (every hall × slot of a day, bookings spanning their
 * slots).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Avatar, Button, ButtonLink, Dialog, EmptyState, ErrorState, Field, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, contactLine, dayLabel, need, relDay, span, t12, tShort, useHallVocab, type Booking, type Day, type DayCount, type DayEvent, type HallMe } from '@/lib/hall';
import { approvedToast, BookingDetail } from './BookingDetail';
import { BookingRow } from './MyBookings';
import { runsOf, todayIn } from './BookHall';
import { DateStrip } from './Dates';
import { HallDetail } from './HallDetail';
import { nowIn, ReadyList } from './Readiness';
import { ApprovalChain, DateBlock, HallCover } from './Visuals';

function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string; count?: number; tone?: 'warn' }> }) {
  return (
    <div className="flex gap-1 border-b border-line" role="tablist">
      {items.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx('relative -mb-px inline-flex h-10 items-center gap-1.5 px-3 text-13 first:pl-0', value === t.value ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
        >
          {t.label}
          {t.count != null && <span className={cx('num rounded-full px-1.5 text-115', t.tone === 'warn' && t.count ? 'bg-warn-wash font-medium text-warn-text' : 'text-ink-4')}>{t.count}</span>}
          <span aria-hidden="true" className={cx('absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-ink transition-transform duration-300', value === t.value ? 'scale-x-100' : 'scale-x-0')} />
        </button>
      ))}
    </div>
  );
}

const NeedChips = ({ needs, mark }: { needs: string[]; mark?: (n: string) => boolean }) =>
  needs.length ? (
    <span className="flex flex-wrap gap-1">
      {needs.map((n) => {
        const x = need(n);
        const on = mark?.(n);
        return (
          <span key={n} className={cx('inline-flex h-6 items-center gap-1 rounded-full pl-2 pr-2.5 text-12', on ? 'bg-accent-row font-medium text-accent-ink' : 'bg-shell text-ink-2')}>
            {x && <Icon d={x.icon} size={12} />}
            {x?.label ?? n}
          </span>
        );
      })}
    </span>
  ) : null;

// ───────────── Approvals ─────────────

export function Approvals() {
  useHallVocab();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const [view, setView] = useState<'waiting' | 'decided' | 'rejected'>('waiting');
  // A notice links here with ?open=<booking>.
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const waiting = useQuery({ queryKey: ['hall', 'approvals', 'waiting'], queryFn: () => api.get<{ items: Booking[] }>('/hall/approvals', { view: 'waiting' }) });
  const decided = useQuery({ queryKey: ['hall', 'approvals', 'decided'], queryFn: () => api.get<{ items: Booking[] }>('/hall/approvals', { view: 'decided' }), enabled: view === 'decided' });
  // Turned down by you — with the reason you gave.
  const rejected = useQuery({ queryKey: ['hall', 'approvals', 'rejected'], queryFn: () => api.get<{ items: Booking[] }>('/hall/approvals', { view: 'rejected' }) });
  const q = view === 'waiting' ? waiting : view === 'decided' ? decided : rejected;
  const approve = useMutation({
    mutationFn: (b: Booking) => api.post<Booking>(`/hall/bookings/${b.id}/decide`, { decision: 'APPROVE' }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: approvedToast(r) });
      setChecking(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const reject = useMutation({
    mutationFn: (v: { b: Booking; note: string }) => api.post<Booking>(`/hall/bookings/${v.b.id}/decide`, { decision: 'REJECT', note: v.note }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({ message: `“${v.b.title}” not approved — ${v.b.bookedBy.name} is told why` });
      setChecking(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  // Events (the day's academic calendar) or Approve: one window — what's on that day, then approve or not.
  const [checking, setChecking] = useState<{ b: Booking; approving: boolean } | null>(null);
  const items = q.data?.items ?? [];
  return (
    <>
      <PageBar crumbs={['Hall booking', 'Approvals']} />
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Approvals</h1>
          <p className="text-13 text-ink-3">
            Requests waiting on you — for the halls you approve, or at your step where a hall approves in steps. The slots stay held until it’s decided; requests not decided before they start expire.
          </p>
        </header>
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: 'waiting', label: 'Waiting', count: waiting.data?.items.length, tone: 'warn' },
            { value: 'decided', label: 'Decided by you' },
            { value: 'rejected', label: 'Not approved', count: rejected.data?.items.length },
          ]}
        />
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={6} />
        ) : !items.length ? (
          <EmptyState title={view === 'waiting' ? 'Nothing waiting' : view === 'rejected' ? 'Nothing turned down' : 'Nothing decided yet'} compact>
            {view === 'waiting'
              ? 'New requests for your halls show up here — you’re told as they come.'
              : view === 'rejected'
                ? 'Requests you don’t approve show here, with the reason you gave.'
                : 'Requests you approve or turn down show here.'}
          </EmptyState>
        ) : view === 'rejected' ? (
          <ul className="flex flex-col gap-2.5">
            {items.map((b) => (
              <BookingRow
                key={b.id}
                b={b}
                onOpen={() => setOpen(b.id)}
                extra={
                  <span className="flex flex-col gap-0.5 text-12 text-ink-4">
                    <span>
                      Asked by {b.bookedBy.name}
                      {b.bookedBy.department ? ` (${b.bookedBy.department})` : ''}
                      {b.decidedAt ? ` · not approved ${fmt.ago(b.decidedAt, me?.now ?? new Date()).toLowerCase()}` : ''}
                    </span>
                    {b.decisionNote && <span className="text-danger">Your reason: “{b.decisionNote}”</span>}
                  </span>
                }
              />
            ))}
          </ul>
        ) : view === 'decided' ? (
          <ul className="flex flex-col gap-2.5">
            {items.map((b) => (
              <BookingRow
                key={b.id}
                b={b}
                onOpen={() => setOpen(b.id)}
                extra={
                  <span className="text-12 text-ink-4">
                    Asked by {b.bookedBy.name}
                    {b.bookedBy.department ? ` (${b.bookedBy.department})` : ''}
                  </span>
                }
              />
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((b) => (
              <li key={b.id} className="flex gap-4 rounded-14 border border-hairline bg-white p-4 max-[700px]:flex-col">
                <DateBlock date={b.date} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <b className="truncate text-15 font-semibold text-ink">{b.title}</b>
                      <span className="num text-12 text-ink-3">
                        {b.hall.name} · {span(b.startsAt, b.endsAt)} · {b.slotCount} slot{b.slotCount === 1 ? '' : 's'} · {b.attendees} of {b.hall.capacity} seats
                      </span>
                    </span>
                    <span className="text-12 text-ink-4">asked {fmt.ago(b.createdAt, me?.now ?? new Date()).toLowerCase()}</span>
                  </div>
                  {b.purpose && <p className="text-13 text-ink-2">{b.purpose}</p>}
                  <NeedChips needs={b.needs} />
                  {b.approval && <ApprovalChain steps={b.approval.steps} you={b.approval.yourTurn} />}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3">
                    <span className="flex items-center gap-2 text-12 text-ink-3">
                      <Avatar initials={fmt.initials(b.bookedBy.name)} size={24} />
                      <span>
                        <b className="font-medium text-ink-2">{b.bookedBy.name}</b>
                        {[b.bookedBy.designation, b.bookedBy.department].filter(Boolean).length ? ` · ${[b.bookedBy.designation, b.bookedBy.department].filter(Boolean).join(' · ')}` : ''}
                        {b.contacts.length ? ` · ${b.contacts.map(contactLine).join(' · ')}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Button size="sm" onClick={() => setOpen(b.id)}>
                        Open
                      </Button>
                      {/* What's on the academic calendar that day — warns when an entry blocks this hall. */}
                      <Button
                        size="sm"
                        icon="calendar"
                        onClick={() => setChecking({ b, approving: false })}
                        className={cx(b.events?.some((e) => e.blocksThisHall) ? 'border-warn/40! bg-warn-wash! text-warn-text!' : b.events?.length ? 'border-accent-soft! bg-accent-row/60! text-accent-ink!' : undefined)}
                      >
                        Events{b.events?.length ? ` · ${b.events.length}` : ''}
                      </Button>
                      {b.can.decide ? (
                        <Button size="sm" variant="primary" icon="check" loading={approve.isPending && approve.variables?.id === b.id} onClick={() => setChecking({ b, approving: true })}>
                          Approve
                        </Button>
                      ) : (
                        <span className="text-12 text-ink-4">Started — it expires</span>
                      )}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && (
        <BookingDetail
          id={open}
          onClose={() => {
            setOpen(null);
            if (params.get('open')) router.replace('/hall/approvals', { scroll: false });
          }}
        />
      )}
      {checking && (
        <DayCheck
          b={checking.b}
          approving={checking.approving}
          approvePending={approve.isPending}
          rejectPending={reject.isPending}
          onApprove={() => approve.mutate(checking.b)}
          onReject={(note) => reject.mutate({ b: checking.b, note })}
          onClose={() => setChecking(null)}
        />
      )}
    </>
  );
}

const EVENT_TYPE: Record<string, { label: string; cls: string }> = {
  HOLIDAY: { label: 'Holiday', cls: 'bg-danger-wash text-danger' },
  VACATION: { label: 'Vacation', cls: 'bg-warn-wash text-warn-text' },
  EVENT: { label: 'Event', cls: 'bg-accent-row text-accent-ink' },
};

/**
 * Before approving (or from Events): what the academic calendar has on the request's day — each entry, and whether it
 * blocks this hall — then Approve, or Not approve with a reason (the booker is told why).
 */
function DayCheck({
  b,
  approving,
  approvePending,
  rejectPending,
  onApprove,
  onReject,
  onClose,
}: {
  b: Booking;
  approving: boolean;
  approvePending: boolean;
  rejectPending: boolean;
  onApprove: () => void;
  onReject: (note: string) => void;
  onClose: () => void;
}) {
  const events: DayEvent[] = b.events ?? [];
  const blocking = events.filter((e) => e.blocksThisHall);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const range = (e: DayEvent) => (e.fromDate === e.toDate ? dayLabel(e.fromDate) : `${dayLabel(e.fromDate)} – ${dayLabel(e.toDate)}`);
  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={approving ? `Approve “${b.title}”?` : `On ${dayLabel(b.date)}`}
      description={`${b.hall.name} · ${dayLabel(b.date)} · ${span(b.startsAt, b.endsAt)} · ${b.attendees} people · asked by ${b.bookedBy.name}`}
      footer={
        b.can.decide ? (
          rejecting ? (
            <>
              <Button onClick={() => setRejecting(false)} className="mr-auto">
                Back
              </Button>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="danger" icon="x" disabled={note.trim().length < 3} loading={rejectPending} onClick={() => onReject(note.trim())}>
                Not approve
              </Button>
            </>
          ) : (
            <>
              <Button icon="x" onClick={() => setRejecting(true)} className="mr-auto">
                Not approve
              </Button>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" icon="check" loading={approvePending} onClick={onApprove}>
                {blocking.length ? 'Approve anyway' : 'Approve'}
              </Button>
            </>
          )
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <span className="text-12 font-semibold uppercase tracking-[.04em] text-ink-3">Academic calendar that day</span>
      {events.length ? (
        <ul className="flex flex-col gap-2">
          {events.map((e) => {
            const t = EVENT_TYPE[e.type] ?? EVENT_TYPE.EVENT!;
            return (
              <li key={e.id} className={cx('flex flex-col gap-1 rounded-10 border px-3.5 py-2.5', e.blocksThisHall ? 'border-warn/40 bg-warn-wash/50' : 'border-hairline bg-white')}>
                <span className="flex flex-wrap items-center gap-2">
                  <span className={cx('rounded-full px-2 py-px text-11 font-semibold', t.cls)}>{t.label}</span>
                  <b className="text-13 font-semibold text-ink">{e.title}</b>
                  <span className="text-12 text-ink-4">{range(e)}</span>
                </span>
                {e.note && <span className="text-12 text-ink-3">{e.note}</span>}
                <span className={cx('text-12 font-medium', e.blocksThisHall ? 'text-warn-text' : 'text-ink-4')}>
                  {e.blocksThisHall ? `Blocks ${e.allHalls ? 'every hall' : b.hall.name} that day — it’s an ask request` : e.blocks ? 'Blocks other halls, not this one' : 'Doesn’t block bookings'}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-10 border border-hairline bg-subtle px-3.5 py-3 text-13 text-ink-3">Nothing on the academic calendar that day.</p>
      )}
      {rejecting && (
        <Field label="Why it’s not approved" required help={`${b.bookedBy.name} sees this`}>
          {(id) => <Textarea id={id} data-autofocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={blocking.length ? `e.g. ${blocking[0]!.title} is on that day` : 'e.g. The hall is needed for another event'} maxLength={300} />}
        </Field>
      )}
    </Dialog>
  );
}

// ───────────── My duties ─────────────

type DutyItem = Booking & { myRoles: string[]; myRoleLabels: string[] };

/**
 * My duties — for a hall's team (and all that support staff see): the bookings they're told about, by day, each with
 * the tasks to get the hall ready. "To do" keeps what's still open for them; the in-charge sees and can mark every job.
 */
export function Duties() {
  useHallVocab();
  const { data: me } = useMe();
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<'todo' | 'all'>('todo');
  const q = useQuery({ queryKey: ['hall', 'duties'], queryFn: () => api.get<{ halls: Array<{ id: string; name: string; roles: string[] }>; items: DutyItem[] }>('/hall/duties') });
  const today = todayIn(me?.college?.timezone, me?.now);
  const now = nowIn(me?.college?.timezone, me?.now);
  const items = q.data?.items ?? [];
  // Still open for this person: their jobs (every job, for the in-charge) not ready — or, once it has started, not done after.
  const openFor = (d: DutyItem) => {
    const started = d.date < now.date || (d.date === now.date && d.startsAt <= now.time);
    return d.duties.some((x) => (x.mine || d.myRoles.includes('INCHARGE')) && (!x.readyAt || (!!x.after && !x.doneAt && started)));
  };
  const todo = items.filter(openFor);
  const shown = view === 'todo' ? todo : items;
  const groups = useMemo(() => {
    const m = new Map<string, DutyItem[]>();
    for (const d of shown) m.set(d.date, [...(m.get(d.date) ?? []), d]);
    return [...m.entries()];
  }, [shown]);
  return (
    <>
      <PageBar crumbs={['Hall booking', 'My duties']} />
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">My duties</h1>
          <p className="text-13 text-ink-3">
            Your tasks in the halls you look after. Mark each one ready when it’s done — the in-charge and the person who booked see it. You’re reminded the day before.
          </p>
        </header>
        {q.data && q.data.halls.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-12 font-medium text-ink-3">You look after</span>
            {q.data.halls.map((h) => (
              <span key={h.id} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-white px-2.5 text-12 text-ink-2">
                <b className="font-medium text-ink">{h.name}</b>
                <span className="text-ink-4">· {h.roles.length > 3 ? `${h.roles.slice(0, 2).join(', ')} +${h.roles.length - 2}` : h.roles.join(', ')}</span>
              </span>
            ))}
          </div>
        )}
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: 'todo', label: 'To do', count: q.data ? todo.length : undefined, tone: 'warn' },
            { value: 'all', label: 'All coming up', count: q.data ? items.length : undefined },
          ]}
        />
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={6} />
        ) : !groups.length ? (
          <EmptyState title={view === 'todo' && items.length ? 'All done' : 'Nothing coming up'} compact>
            {view === 'todo' && items.length ? 'Every task of yours is marked ready. New bookings show up here — and you’re told.' : 'When someone books your halls, it shows here — and you’re told.'}
          </EmptyState>
        ) : (
          groups.map(([date, list]) => (
            <section key={date} className="flex flex-col gap-2.5">
              <h2 className="flex items-baseline gap-2 text-14 font-semibold text-ink">
                {relDay(date, today)}
                {relDay(date, today) !== dayLabel(date) && <span className="text-12 font-normal text-ink-3">{dayLabel(date)}</span>}
                <span className="num text-12 font-normal text-ink-4">
                  · {list.length} booking{list.length === 1 ? '' : 's'}
                </span>
              </h2>
              <ul className="flex flex-col gap-3">
                {list.map((d) => (
                  <DutyCard key={d.id} d={d} onOpen={() => setOpen(d.id)} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      {open && <BookingDetail id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function DutyCard({ d, onOpen }: { d: DutyItem; onOpen: () => void }) {
  return (
    <li className={cx('flex flex-col gap-3 rounded-14 border bg-white p-4', d.allReady ? 'border-accent-soft' : 'border-hairline')}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <span className="flex w-[96px] shrink-0 flex-col">
          <b className="num text-15 font-semibold text-ink">{t12(d.startsAt)}</b>
          <span className="num text-12 text-ink-3">to {t12(d.endsAt)}</span>
        </span>
        <button type="button" onClick={onOpen} className="group flex min-w-0 flex-1 flex-col gap-1 text-left">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <b className="text-15 font-semibold text-ink underline-offset-2 group-hover:underline">{d.hall.name}</b>
            <span className="text-13 text-ink-2">{d.title}</span>
            <span className="num text-12 text-ink-4">· {d.attendees} people</span>
          </span>
          <span className="text-12 text-ink-3">
            Booked by {d.bookedBy.name}
            {d.bookedBy.department ? ` (${d.bookedBy.department})` : ''}
            {d.contacts.length ? ` · call ${d.contacts.map(contactLine).join(' · ')}` : ''}
          </span>
          {d.notes && <span className="text-12 text-ink-2">Note: {d.notes}</span>}
        </button>
        <span className="flex shrink-0 flex-wrap justify-end gap-1">
          {(d.myRoleLabels.length > 3 ? [...d.myRoleLabels.slice(0, 2), `+${d.myRoleLabels.length - 2} more`] : d.myRoleLabels).map((r) => (
            <span key={r} className="inline-flex h-6 items-center rounded-full bg-accent-row px-2 text-12 font-medium text-accent-ink">
              {r}
            </span>
          ))}
        </span>
      </div>
      {d.duties.length ? <ReadyList b={d} mineFirst /> : <span className="text-12 text-ink-3">You’re told about this booking — there’s no task for your job.</span>}
    </li>
  );
}

// ───────────── Schedule ─────────────

/** The schedule's colours: free, booked by you, booked by others — and anything over, plain and disabled. */
const SCHEDULE_TONE = { free: 'bg-[#EAF7EF]', mine: 'border-[#7FA6EC] bg-[#DCE7FD] text-[#1D4ED8]', others: 'border-[#E9A39A] bg-[#FBE2DF] text-[#A42D22]' } as const;
const ENDED = 'border-transparent bg-[#EEEFF1] text-ink-4';
const ENDED_CELL = 'bg-[#F4F5F6]';
function ScheduleLegend() {
  const items: Array<[string, string]> = [
    ['border-[#B9E2C8] bg-[#EAF7EF]', 'Free'],
    [SCHEDULE_TONE.mine, 'Booked by you'],
    [SCHEDULE_TONE.others, 'Booked by others'],
    [`${ENDED} border-[#E1E3E6]`, 'Ended'],
    ['border-accent bg-accent', 'Your pick'],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-12 text-ink-2">
      {items.map(([cls, label]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cx('h-4 w-5 rounded-5 border', cls)} />
          {label}
        </span>
      ))}
    </div>
  );
}

export function Schedule() {
  useHallVocab();
  const { data: me } = useMe();
  const router = useRouter();
  const today = todayIn(me?.college?.timezone, me?.now);
  const [date, setDate] = useState('');
  const day = date || today;
  const [open, setOpen] = useState<string | null>(null);
  const [hallOpen, setHallOpen] = useState<string | null>(null);
  // Free slots picked to book — any of one hall's; Book hall opens Book a hall on that hall with them picked.
  const [sel, setSel] = useState<{ hallId: string; slots: number[] } | null>(null);
  const pickDay = (v: string) => (setDate(v), setSel(null));
  const toggle = (hallId: string, i: number) =>
    setSel((cur) => {
      if (!cur || cur.hallId !== hallId) return { hallId, slots: [i] };
      const slots = cur.slots.includes(i) ? cur.slots.filter((x) => x !== i) : [...cur.slots, i].sort((a, b) => a - b);
      return slots.length ? { hallId, slots } : null;
    });
  const perms = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me') });
  const stripFrom = day > addDays(today, 27) ? addDays(day, -3) : today;
  const strip = useQuery({ queryKey: ['hall', 'days', stripFrom], queryFn: () => api.get<{ items: DayCount[] }>('/hall/days', { from: stripFrom, count: 28 }), enabled: !!me });
  const q = useQuery({ queryKey: ['hall', 'day', day], queryFn: () => api.get<Day>('/hall/day', { date: day }), enabled: !!me });
  const d = q.data;
  const cols = d ? `minmax(190px,1.3fr) repeat(${d.slots.length}, minmax(76px,1fr))` : '';
  const booked = d ? new Set(d.halls.flatMap((h) => h.cells.filter((c) => c.booking).map((c) => c.booking!.id))).size : 0;
  const selHall = sel && d ? d.halls.find((h) => h.id === sel.hallId) : undefined;
  const bookSel = () => sel && d && router.push(`/hall?date=${day}&hall=${sel.hallId}&slots=${sel.slots.map((i) => d.slots[i]!.id).join(',')}`);
  return (
    <>
      <PageBar
        crumbs={['Hall booking', 'Schedule']}
        actions={
          perms.data?.book ? (
            <ButtonLink href="/hall" size="sm" variant="primary" icon="plus">
              Book a hall
            </ButtonLink>
          ) : undefined
        }
      />
      <div className={cx('flex w-full flex-col gap-5 px-7 pt-5 max-[900px]:px-4', sel ? 'pb-32' : 'pb-16')}>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">Schedule</h1>
            <p className="text-13 text-ink-3">Every hall and slot of a day. Open a booking for its details; tap free slots of a hall to pick them, then Book hall.</p>
          </div>
          {d && (
            <span className="num text-12 text-ink-3">
              {relDay(day, today)} · {booked} booking{booked === 1 ? '' : 's'}
            </span>
          )}
        </header>
        <DateStrip today={today} from={stripFrom} value={day} days={strip.data?.items} onChange={pickDay} />
        <ScheduleLegend />
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={8} />
        ) : !d.halls.length ? (
          <EmptyState title="No halls yet" compact>
            Halls appear here once they’re set up.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-12 border border-[#D5D9DF] bg-white">
            <div className="grid min-w-[760px]" style={{ gridTemplateColumns: cols }} role="table" aria-label={`Halls on ${relDay(day, today)}`}>
              <div role="columnheader" className="sticky left-0 z-[1] border-b border-[#D5D9DF] bg-subtle px-4 py-2.5 text-115 font-medium text-group">
                Hall
              </div>
              {d.slots.map((s) => (
                <div key={s.id} role="columnheader" className="num border-b border-l border-[#D5D9DF] bg-subtle px-2 py-2.5 text-center text-115 font-medium text-group">
                  {tShort(s.startsAt)}
                  <span className="block text-[10.5px] font-normal text-ink-4">{s.label ?? `to ${tShort(s.endsAt)}`}</span>
                </div>
              ))}
              {d.halls.map((h) => {
                // Back-to-back slots of one booking merge into one block.
                const parts: Array<{ from: number; to: number; cell: (typeof h.cells)[number] }> = [];
                h.cells.forEach((c, i) => {
                  const last = parts[parts.length - 1];
                  if (last && c.booking && last.cell.booking?.id === c.booking.id) last.to = i;
                  else parts.push({ from: i, to: i, cell: c });
                });
                return (
                  <Fragment key={h.id}>
                    <button
                      type="button"
                      role="rowheader"
                      onClick={() => setHallOpen(h.id)}
                      title={`View details of ${h.name}`}
                      className="group sticky left-0 z-[1] flex items-center gap-2.5 border-b border-[#D5D9DF] bg-white px-3 py-2 text-left hover:bg-hover"
                    >
                      <span className="h-9 w-12 shrink-0 overflow-hidden rounded-7">
                        <HallCover name={h.name} kind={h.kind} photoUrl={h.photoUrl} />
                      </span>
                      <span className="flex min-w-0 flex-col leading-tight">
                        <b className="truncate text-13 font-semibold text-ink underline-offset-2 group-hover:underline">{h.name}</b>
                        <span className="num truncate text-115 text-ink-4">
                          {h.capacity} seats{h.closed ? ` · ${h.closed}` : ''}
                        </span>
                      </span>
                    </button>
                    {parts.map((p) => {
                      const c = p.cell;
                      const style = { gridColumn: `span ${p.to - p.from + 1}` };
                      if (c.booking && (c.over || c.state === 'past'))
                        return (
                          <div key={c.slotId} style={style} className="border-b border-l border-[#D5D9DF] p-1">
                            <div className={cx('flex h-full min-h-[44px] w-full cursor-default flex-col justify-center rounded-8 border px-2.5 py-1', ENDED)} aria-disabled="true" title={`${c.booking.title} — ended`}>
                              <span className="truncate text-12 font-medium">{c.booking.title}</span>
                            </div>
                          </div>
                        );
                      if (c.booking) {
                        const pending = c.booking.status === 'PENDING';
                        const asking = c.booking.status === 'ASKING';
                        return (
                          <div key={c.slotId} style={style} className="border-b border-l border-[#D5D9DF] p-1">
                            <button
                              type="button"
                              onClick={() => setOpen(c.booking!.id)}
                              title={`${c.booking.title}${c.booking.by ? ` · ${c.booking.by}` : ''}`}
                              className={cx(
                                'relative flex h-full min-h-[44px] w-full flex-col justify-center rounded-8 border px-2.5 py-1 text-left transition-shadow hover:shadow-[0_6px_16px_-10px_rgba(23,24,27,.5)]',
                                c.booking.mine ? SCHEDULE_TONE.mine : SCHEDULE_TONE.others,
                              )}
                            >
                              {c.booking.asked && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-ask" title="Someone asked to move it" />}
                              <b className="truncate text-12 font-semibold">{c.booking.title}</b>
                              <span className="truncate text-[11px] opacity-80">
                                {asking
                                    ? 'Asked to move — held'
                                    : pending
                                      ? 'Waiting for approval'
                                      : c.booking.mine
                                        ? 'You booked'
                                        : `${c.booking.by}${c.booking.dept ? ` · ${c.booking.dept}` : ''}`}
                              </span>
                            </button>
                          </div>
                        );
                      }
                      const free = c.state === 'free';
                      const on = sel?.hallId === h.id && sel.slots.includes(p.from);
                      const cellBody: ReactNode = <span className="text-[11px]">{c.state === 'closed' ? 'Closed' : c.state === 'later' ? 'Not yet' : ''}</span>;
                      return (
                        <div
                          key={c.slotId}
                          style={{ ...style, ...(c.state === 'closed' ? { backgroundImage: 'repeating-linear-gradient(135deg, #F1F1F3 0 6px, #F8F8F9 6px 12px)' } : {}) }}
                          className={cx('flex items-center justify-center border-b border-l border-[#D5D9DF] text-ink-4', c.state === 'past' && ENDED_CELL, free && SCHEDULE_TONE.free)}
                          aria-disabled={c.state === 'past' || undefined}
                        >
                          {free && !c.over && perms.data?.book && h.canBook ? (
                            <button
                              type="button"
                              onClick={() => toggle(h.id, p.from)}
                              aria-pressed={on}
                              aria-label={`${on ? 'Unpick' : 'Pick'} ${h.name} at ${tShort(c.startsAt)}`}
                              className={cx('group flex h-full min-h-[44px] w-full items-center justify-center transition-colors', on ? 'bg-accent text-white' : 'text-ink-5 hover:bg-accent-row/50 hover:text-accent-ink')}
                            >
                              <Icon name={on ? 'check' : 'plus'} size={14} strokeWidth={on ? 2.6 : undefined} className={on ? undefined : 'opacity-0 transition-opacity group-hover:opacity-100'} />
                            </button>
                          ) : (
                            cellBody
                          )}
                        </div>
                      );
                    })}
                  </Fragment>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {/* What's picked: Book hall opens Book a hall on this hall with these slots. */}
      {sel && selHall && d && (
        <div
          role="region"
          aria-label="Your pick"
          className="fixed bottom-5 left-1/2 z-40 flex w-[min(760px,calc(100%-24px))] -translate-x-1/2 animate-up items-center gap-3 rounded-14 bg-ink py-2.5 pl-2.5 pr-3 text-white shadow-bulk"
        >
          <span className="h-11 w-14 shrink-0 overflow-hidden rounded-9">
            <HallCover name={selHall.name} kind={selHall.kind} photoUrl={selHall.photoUrl} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <b className="truncate text-14 font-semibold">{selHall.name}</b>
            <span className="num truncate text-12 text-white/70">
              {relDay(day, today)} · {runsOf(sel.slots).map(([a, b]) => span(d.slots[a]!.startsAt, d.slots[b]!.endsAt)).join(', ')} · {sel.slots.length} slot{sel.slots.length === 1 ? '' : 's'}
            </span>
          </span>
          <button type="button" onClick={() => setSel(null)} className="h-9 rounded-8 px-3 text-13 text-white/75 hover:bg-white/10 hover:text-white">
            Clear
          </button>
          <button
            type="button"
            onClick={bookSel}
            className="inline-flex h-10 items-center gap-2 rounded-9 bg-accent px-5 text-14 font-semibold text-white shadow-[0_0_0_3px_rgba(255,255,255,.18),0_8px_20px_-8px_rgba(0,0,0,.6)] transition-all hover:-translate-y-px hover:brightness-110 active:translate-y-0"
          >
            <Icon name="calendar" size={15} />
            Book hall
            <Icon name="chevRight" size={14} />
          </button>
        </div>
      )}
      {open && <BookingDetail id={open} onClose={() => setOpen(null)} />}
      {hallOpen && <HallDetail id={hallOpen} today={today} onClose={() => setHallOpen(null)} />}
    </>
  );
}
