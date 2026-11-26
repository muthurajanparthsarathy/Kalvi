'use client';

/**
 * The hall, opened from Book a hall (like the seat screen of a movie booking): its photo and seat picture on the left —
 * seats fill as the number of people grows — and the event on the right. Before anything is sent it says whether it's
 * confirmed right away or needs approval (and from whom, and why). Slots someone else booked turn it into an ask to
 * move: it says whom you're asking and what happens next, and needs your reason. Nothing is chosen for you; closing
 * with something typed asks first. Booked → the ticket.
 * `more`: other sessions picked in the hall's week (several days, several sessions) — each is checked and booked as its
 * own booking with the same details; the list shows how each one goes, and any can be dropped before sending.
 */
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button, ButtonLink, CreatedStamp, Dialog, Drawer, Field, Input, Notice, Skeleton, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { calType } from '@/lib/calendar';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import {
  dayLabel,
  expandTeam,
  facility,
  heldSlot,
  kindLabel,
  needsList,
  relDay,
  roleLabel,
  ruleText,
  span,
  sessionName,
  SWAP,
  teamFor,
  useHallVocab,
  type AskTarget,
  type Booking,
  type Check,
  type DayHall,
  type HallDateEntry,
  type HeldEvent,
} from '@/lib/hall';
import { ApprovalChain, HallCover, SeatMap, Ticket } from './Visuals';

/** `needCounts`: how many of each equipment need, as typed (up to what the hall has). */
/** `contacts`: the people the team can reach — name, phone and email (up to MAX_CONTACTS). */
type Contact = { name: string; phone: string; email: string };
type Form = {
  askReason: string;
  title: string;
  attendees: string;
  needs: string[];
  needCounts: Record<string, string>;
  purpose: string;
  contacts: Contact[];
  notes: string;
};
const NO_CONTACT: Contact = { name: '', phone: '', email: '' };
/** One booking's worth of back-to-back sessions on one day. */
export type SessionRun = { date: string; startsAt: string; endsAt: string; lastStartsAt: string; slotCount: number };
type ManyResult = { booked: Booking[]; failed: Array<{ run: SessionRun; message: string }> };
const MAX_CONTACTS = 5;
const EMPTY: Form = {
  askReason: '',
  title: '',
  attendees: '',
  needs: [],
  needCounts: {},
  purpose: '',
  contacts: [NO_CONTACT],
  notes: '',
};

export function BookingPanel({
  hall,
  date,
  today,
  startsAt,
  endsAt,
  lastStartsAt,
  slotCount,
  sessions,
  more,
  onClose,
  onBooked,
}: {
  hall: DayHall;
  date: string;
  today: string;
  startsAt: string;
  endsAt: string;
  /** Start of the last session picked — says FN / AN the way the session chips do. */
  lastStartsAt?: string;
  slotCount: number;
  /** Asking someone to move: the sessions you picked, and which of them (`from`–`to`) you need — all, or just some. */
  sessions?: {
    slots: Array<{ startsAt: string; endsAt: string }>;
    from: number;
    to: number;
    onChange: (from: number, to: number) => void;
  };
  /** More sessions to book with the same details (picked across the hall's week) — one booking each. */
  more?: SessionRun[];
  onClose: () => void;
  onBooked: () => void;
}) {
  const { data: me } = useMe();
  // "I'm a contact" fills in their own phone and email too.
  const mine = useQuery({ queryKey: ['me', 'details'], queryFn: () => api.get<{ email: string; phone: string }>('/me/details'), enabled: me?.kind === 'college', staleTime: 300_000 });
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(EMPTY);
  const [err, setErr] = useState<Record<string, string>>({});
  const [confirmClose, setConfirmClose] = useState(false);
  const [done, setDone] = useState<Booking | null>(null);
  useHallVocab();
  // What it needs: equipment only when the hall has it (with how many), stage setup only with a stage; chairs, water,
  // cleaning always.
  const needs = needsList().filter((n) => (n.group === 'equipment' || n.value === 'stage' ? hall.facilities.includes(n.value) : true));
  const countHere = (v: string) => (hall.facilities.includes(v) ? (hall.facilityCounts?.[v] ?? 1) : null);
  // How many to ask for: equipment up to what the hall has; extra chairs, water … any number; stage setup and
  // cleaning are just yes / no.
  const counted = (n: { value: string; group: string }) => (n.group === 'equipment' ? countHere(n.value) != null : n.group === 'ready' && n.value !== 'stage');
  const overCount = f.needs.find((v) => {
    const max = countHere(v);
    return max != null && (Number(f.needCounts[v]) || 1) > max;
  });
  const set = (p: Partial<Form>) => (setF((x) => ({ ...x, ...p })), setErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in p)))));
  const people = Number(f.attendees) || 0;
  const check = useQuery({
    queryKey: ['hall', 'check', hall.id, date, startsAt, endsAt],
    queryFn: () =>
      api.get<Check>('/hall/check', {
        hallId: hall.id,
        date,
        startsAt,
        endsAt,
      }),
    // Changing the sessions you need keeps the last answer on screen until the new one is in.
    placeholderData: (prev) => prev,
    refetchInterval: 60_000,
  });
  const c = check.data;
  // Several sessions: the others, each checked on its own (any can be dropped here).
  const [extra, setExtra] = useState<SessionRun[]>(more ?? []);
  const extraChecks = useQueries({
    queries: extra.map((r) => ({
      queryKey: ['hall', 'check', hall.id, r.date, r.startsAt, r.endsAt],
      queryFn: () => api.get<Check>('/hall/check', { hallId: hall.id, date: r.date, startsAt: r.startsAt, endsAt: r.endsAt }),
      refetchInterval: 60_000,
    })),
  });
  const many = extra.length > 0;
  const first: SessionRun = { date, startsAt, endsAt, lastStartsAt: lastStartsAt ?? startsAt, slotCount };
  const runs = [first, ...extra];
  const checks = [c, ...extraChecks.map((x) => x.data)];
  // Every session free and bookable (an ask to move is one booking at a time — not here).
  const allOk = checks.every((x) => x?.ok && !x.ask);
  const anyApproval = checks.some((x) => x?.ok && x.instant === false);
  const [doneMany, setDoneMany] = useState<ManyResult | null>(null);
  // Someone else's slots: an ask to move.
  const asking = c?.ok ? c.ask : undefined;
  // Slots the academic calendar holds for someone else: an ask request to whoever added the entry (they approve or reject).
  const held = !asking && c?.ok && c.instant === false ? hall.cells.find((x) => heldSlot(x) && x.startsAt < endsAt && x.endsAt > startsAt)?.event : undefined;
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY);
  const ready = !!c?.ok && f.title.trim().length >= 3 && people > 0 && people <= hall.capacity && !overCount && (!asking || f.askReason.trim().length >= 5) && (!many || allOk);
  // The details every booking gets (one per session run).
  const body = (r: SessionRun) => ({
    hallId: hall.id,
    date: r.date,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    title: f.title.trim(),
    attendees: people,
    needs: f.needs,
    needCounts: Object.fromEntries(f.needs.filter((v) => needs.some((n) => n.value === v && counted(n))).map((v) => [v, Number(f.needCounts[v]) || 1])),
    purpose: f.purpose.trim() || null,
    contacts: f.contacts
      .map((c) => ({
        name: c.name.trim(),
        phone: c.phone.trim(),
        email: c.email.trim(),
      }))
      .filter((c) => c.name || c.phone || c.email),
    notes: f.notes.trim() || null,
    askReason: asking ? f.askReason.trim() : null,
  });
  const book = useMutation({
    mutationFn: () => api.post<Booking>('/hall/bookings', body(first)),
    onSuccess: (b) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      setDone(b);
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErr(e.fieldErrors);
      else setErr({ _: e.message });
      void check.refetch();
    },
  });
  // Several sessions: booked one after another; any that fails (taken meanwhile …) is listed with why.
  const bookMany = useMutation({
    mutationFn: async (): Promise<ManyResult> => {
      const out: ManyResult = { booked: [], failed: [] };
      for (const r of runs) {
        try {
          out.booked.push(await api.post<Booking>('/hall/bookings', body(r)));
        } catch (e) {
          out.failed.push({ run: r, message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : (e as Error).message });
        }
      }
      return out;
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      if (r.booked.length) setDoneMany(r);
      else setErr({ _: r.failed[0]?.message ?? 'None of the sessions could be booked' });
    },
  });
  const sending = book.isPending || bookMany.isPending;
  const close = () => (dirty && !sending ? setConfirmClose(true) : onClose());
  // Who's told — live, as needs are ticked (an AC tick brings in the AC in-charge, a projector electrical / AV).
  const told = teamFor(hall.team, { needs: f.needs, startsAt, date });
  const base = teamFor(hall.team, { needs: [], startsAt, date });
  const brought = told.filter((t) => !base.some((x) => x.user.id === t.user.id && x.role === t.role));
  // Asked for, but nobody on this hall looks after it — the in-charge sees to it.
  const looked = new Set(expandTeam(hall.team).map((m) => m.role));
  const unlooked = needs.filter((n) => f.needs.includes(n.value) && !looked.has(n.thing));

  if (done) return <BookedDialog b={done} onClose={onBooked} />;
  if (doneMany) return <BookedManyDialog r={doneMany} today={today} onClose={onBooked} />;

  return (
    <>
      <Drawer
        open
        onClose={close}
        confirmDiscard={false}
        width={1040}
        title={hall.name}
        subtitle={
          many ? (
            <span className="num">
              <b className="font-semibold">{runs.length} sessions</b> on {new Set(runs.map((r) => r.date)).size} day{new Set(runs.map((r) => r.date)).size === 1 ? '' : 's'} · {runs.reduce((n, r) => n + r.slotCount, 0)} slots · one booking each
            </span>
          ) : (
            <span className="num">
              {relDay(date, today)} · <b className="font-semibold">{sessionName(startsAt, endsAt, lastStartsAt)}</b> · {span(startsAt, endsAt)} · {slotCount} slot
              {slotCount === 1 ? '' : 's'}
            </span>
          )
        }
        stamp={<CreatedStamp live />}
        footer={
          <>
            {/* Always there (empty once it's ready), so Cancel and Book stay on the right. */}
            <span className="mr-auto text-12 text-ink-3">
              {!ready &&
                (!c
                  ? 'Checking…'
                  : !c.ok || (many && !allOk)
                    ? many
                      ? 'Drop the sessions that can’t be booked'
                      : 'Pick other slots'
                    : asking && f.askReason.trim().length < 5
                      ? 'Say why you need it'
                      : f.title.trim().length < 3
                        ? 'Name the event'
                        : !people
                          ? 'Say how many people'
                          : people > hall.capacity
                            ? `It seats ${hall.capacity}`
                            : overCount
                              ? `${hall.name} has ${countHere(overCount)} of that`
                              : '')}
            </span>
            <Button onClick={close}>Cancel</Button>
            {many ? (
              <Button variant="primary" icon={anyApproval ? 'mail' : 'check'} disabled={!ready} loading={bookMany.isPending} onClick={() => bookMany.mutate()} className={cx(ready && 'save-due')}>
                {anyApproval ? `Send ${runs.length} requests` : `Book ${runs.length} sessions`}
              </Button>
            ) : (
              <Button variant="primary" icon={c?.instant && !asking && !held ? 'check' : 'mail'} disabled={!ready} loading={book.isPending} onClick={() => book.mutate()} className={cx(ready && 'save-due')}>
                {asking || held ? 'Send ask request' : c?.instant === false ? 'Send request' : 'Book now'}
              </Button>
            )}
          </>
        }
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-7 px-6 pb-10 pt-5 max-[900px]:grid-cols-1 max-[700px]:px-4">
            {/* The hall */}
            <section className="flex min-w-0 flex-col gap-4" aria-label="The hall">
              <div className="relative h-[190px] overflow-hidden rounded-12">
                <HallCover name={hall.name} kind={hall.kind} photoUrl={hall.photoUrl} big />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-12 text-ink-3">{[kindLabel(hall.kind), hall.building, hall.floor, hall.department ? `${hall.department.code}’s` : null].filter(Boolean).join(' · ')}</span>
                {hall.description && <p className="text-13 text-ink-2">{hall.description}</p>}
              </div>
              <div className="rounded-12 border border-hairline bg-white px-4 pb-3 pt-4">
                <SeatMap capacity={hall.capacity} people={people} kind={hall.kind} />
              </div>
              {hall.facilities.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {hall.facilities.map((v) => {
                    const x = facility(v);
                    return x ? (
                      <span key={v} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-white px-2.5 text-12 text-ink-2">
                        <Icon d={x.icon} size={13} />
                        {x.label}
                      </span>
                    ) : null;
                  })}
                </div>
              )}
              {told.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-12 bg-subtle px-4 py-3">
                  <span className="text-12 font-medium text-ink-2">They’re told when it’s booked — each gets their task to get the hall ready</span>
                  <ul className="flex flex-col gap-1">
                    {[...new Map(told.map((t) => [t.user.id, t.user])).values()].map((u) => (
                      <li key={u.id} className="flex items-baseline justify-between gap-3 text-12">
                        <span className="shrink-0 font-medium text-ink">{u.name}</span>
                        <span className="truncate text-right text-ink-3">
                          {told
                            .filter((t) => t.user.id === u.id)
                            .map((t) => roleLabel(t.role))
                            .join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <span className="text-115 text-ink-4">Whoever looks after the projector, AC, chairs… joins when you ask for it.</span>
                </div>
              )}
            </section>

            {/* The event */}
            <section className="flex min-w-0 flex-col gap-4" aria-label="Your event">
              {c?.ok && !!c.calendar?.length && <DayNotes entries={c.calendar} />}
              {many && <SessionList runs={runs} checks={checks} today={today} onDrop={(i) => setExtra((x) => x.filter((_, j) => j !== i - 1))} />}
              {asking ? (
                <AskOutcome a={asking} c={c!} hall={hall} date={date} />
              ) : held ? (
                <HeldOutcome e={held} c={c!} />
              ) : (
                <Outcome c={c} loading={check.isLoading} hall={hall} />
              )}
              {err._ && err._ !== c?.problem && <Notice tone="danger">{err._}</Notice>}
              {asking && sessions && <SessionsNeeded {...sessions} />}
              {asking && (
                <Field label="Why you need it" required error={err.askReason} help={`Sent to ${asking.by} with your ask`}>
                  {(id) => (
                    <Textarea
                      id={id}
                      value={f.askReason}
                      onChange={(e) => set({ askReason: e.target.value })}
                      placeholder="e.g. The NAAC team visits that day and the principal needs this hall for the briefing"
                      maxLength={300}
                      className="min-h-[72px]!"
                      data-autofocus
                    />
                  )}
                </Field>
              )}
              <Field label="Name of the event" required error={err.title}>
                {(id) => <Input id={id} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Workshop on AI" maxLength={120} data-autofocus={!asking || undefined} />}
              </Field>
              <Field label="Description" optional>
                {(id) => (
                  <Textarea
                    id={id}
                    value={f.purpose}
                    onChange={(e) => set({ purpose: e.target.value })}
                    placeholder="What it’s about — guests, the audience, the programme"
                    maxLength={500}
                    className="min-h-[68px]!"
                  />
                )}
              </Field>
              <Field label="People expected" required error={err.attendees ?? (people > hall.capacity ? `${hall.name} seats ${hall.capacity}` : undefined)}>
                {(id) => (
                  <div className="flex items-center gap-3">
                    <Input
                      id={id}
                      inputMode="numeric"
                      value={f.attendees}
                      onChange={(e) =>
                        set({
                          attendees: e.target.value.replace(/\D/g, '').slice(0, 4),
                        })
                      }
                      placeholder="How many?"
                      className="w-[110px]!"
                    />
                    <input
                      type="range"
                      min={0}
                      max={hall.capacity}
                      value={Math.min(people, hall.capacity)}
                      onChange={(e) =>
                        set({
                          attendees: e.target.value === '0' ? '' : e.target.value,
                        })
                      }
                      aria-label="People expected"
                      className="h-1.5 flex-1 cursor-pointer accent-[#1D5D52]"
                    />
                    <span className="num w-12 text-right text-12 text-ink-4">{hall.capacity}</span>
                  </div>
                )}
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="text-125 font-medium text-[#2B2D31]">
                  What it needs <span className="font-normal text-ink-3">· optional</span>
                </span>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-1.5" role="group" aria-label="What it needs">
                  {needs.map((n) => {
                    const on = f.needs.includes(n.value);
                    const takesCount = counted(n);
                    const max = takesCount && n.group === 'equipment' ? countHere(n.value)! : null;
                    const count = f.needCounts[n.value] ?? '1';
                    const over = on && max != null && (Number(count) || 1) > max;
                    const toggle = () =>
                      setF((x) => {
                        const has = x.needs.includes(n.value);
                        const counts = { ...x.needCounts };
                        if (has) delete counts[n.value];
                        else if (takesCount) counts[n.value] = '1';
                        return {
                          ...x,
                          needs: has ? x.needs.filter((y) => y !== n.value) : [...x.needs, n.value],
                          needCounts: counts,
                        };
                      });
                    return (
                      <div
                        key={n.value}
                        className={cx(
                          'flex items-center gap-2 rounded-9 border px-2.5 py-1.5 text-12 transition-colors',
                          over ? 'border-danger bg-danger-wash' : on ? 'border-accent bg-accent-row text-accent-ink' : 'border-control bg-white text-ink-2 hover:border-control-hover',
                        )}
                      >
                        <button type="button" role="checkbox" aria-checked={on} onClick={toggle} className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left">
                          <span
                            className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-accent bg-accent text-white' : 'border-check bg-white')}
                            aria-hidden="true"
                          >
                            {on && <Icon name="check" size={11} strokeWidth={3} />}
                          </span>
                          <Icon d={n.icon} size={14} className="shrink-0" />
                          <span className="flex min-w-0 flex-col leading-tight">
                            <span className="truncate font-medium">{n.label}</span>
                            {max != null && <span className={cx('text-11', over ? 'text-danger' : 'text-ink-4')}>{max} here</span>}
                          </span>
                        </button>
                        {on && takesCount && (
                          <Input
                            type="number"
                            min={1}
                            max={max ?? 9999}
                            inputMode="numeric"
                            value={count}
                            onChange={(e) => {
                              const v = e.target.value.replace(/\D/g, '').slice(0, 4);
                              setF((x) => ({
                                ...x,
                                needCounts: {
                                  ...x.needCounts,
                                  [n.value]: v && max != null && Number(v) > max ? String(max) : v,
                                },
                              }));
                            }}
                            onBlur={() =>
                              !Number(count) &&
                              setF((x) => ({
                                ...x,
                                needCounts: { ...x.needCounts, [n.value]: '1' },
                              }))
                            }
                            aria-label={`How many ${n.label}`}
                            invalid={over}
                            className="h-7! w-14! shrink-0 px-1.5! text-center"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
                {brought.length > 0 && <span className="text-12 text-ink-3">Told to set these up: {brought.map((t) => `${roleLabel(t.role)} (${t.user.name})`).join(', ')}.</span>}
                {unlooked.length > 0 && (
                  <span className="text-12 text-warn-text">
                    Nobody here looks after {unlooked.map((n) => n.label.toLowerCase()).join(', ')} — the hall’s in-charge sees to {unlooked.length === 1 ? 'it' : 'them'}.
                  </span>
                )}
              </div>
              <Field label="Notes for the team" optional>
                {(id) => (
                  <Textarea id={id} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="e.g. 10 extra chairs near the stage" maxLength={500} className="min-h-[60px]!" />
                )}
              </Field>
              <div className="flex flex-col gap-2">
                <span className="text-125 font-medium text-[#2B2D31]">
                  Contact details <span className="font-normal text-ink-3">· optional</span>
                </span>
                {f.contacts.map((c, i) => {
                  const nameErr = err[`contacts.${i}.name`];
                  const emailErr = err[`contacts.${i}.email`];
                  const put = (p: Partial<Contact>) => (
                    setF((x) => ({
                      ...x,
                      contacts: x.contacts.map((y, k) => (k === i ? { ...y, ...p } : y)),
                    })),
                    setErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('contacts'))))
                  );
                  return (
                    <div key={i} className="flex flex-col gap-2 rounded-12 border border-hairline bg-white p-3">
                      <span className="flex items-center justify-between text-12 font-medium text-ink-3">
                        {f.contacts.length > 1 ? `Contact person ${i + 1}` : 'Contact person'}
                        {f.contacts.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setF((x) => ({
                                ...x,
                                contacts: x.contacts.filter((_, k) => k !== i),
                              }))
                            }
                            className="flex h-6 w-6 items-center justify-center rounded-full text-ink-4 hover:bg-shell hover:text-danger"
                            aria-label={`Remove contact person ${i + 1}`}
                          >
                            <Icon name="x" size={13} />
                          </button>
                        )}
                      </span>
                      <div className="grid grid-cols-3 gap-2 max-[640px]:grid-cols-1">
                        <Field label="Name" error={nameErr}>
                          {(id) => <Input id={id} value={c.name} onChange={(e) => put({ name: e.target.value })} placeholder="Who the team calls" maxLength={80} invalid={!!nameErr} />}
                        </Field>
                        <Field label="Phone">
                          {(id) => (
                            <Input
                              id={id}
                              inputMode="tel"
                              value={c.phone}
                              onChange={(e) =>
                                put({
                                  phone: e.target.value.replace(/[^\d+ ]/g, '').slice(0, 16),
                                })
                              }
                              placeholder="98xxx xxxxx"
                            />
                          )}
                        </Field>
                        <Field label="Email" error={emailErr}>
                          {(id) => (
                            <Input
                              id={id}
                              type="email"
                              inputMode="email"
                              value={c.email}
                              onChange={(e) => put({ email: e.target.value })}
                              placeholder="name@example.com"
                              maxLength={120}
                              invalid={!!emailErr}
                            />
                          )}
                        </Field>
                      </div>
                    </div>
                  );
                })}
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {me && !f.contacts.some((c) => c.name.trim() === me.user.name) && (
                    <button
                      type="button"
                      onClick={() =>
                        setF((x) => {
                          const self: Contact = {
                            name: me.user.name,
                            phone: (mine.data?.phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 16),
                            email: mine.data?.email ?? me.user.email,
                          };
                          // An empty row takes it (anything already typed in it stays).
                          const free = x.contacts.findIndex((c) => !c.name.trim());
                          if (free >= 0)
                            return {
                              ...x,
                              contacts: x.contacts.map((c, k) => (k === free ? { name: self.name, phone: c.phone.trim() || self.phone, email: c.email.trim() || self.email } : c)),
                            };
                          return x.contacts.length < MAX_CONTACTS ? { ...x, contacts: [...x.contacts, self] } : x;
                        })
                      }
                      className="text-12 font-medium text-link hover:underline underline-offset-2"
                    >
                      I’m a contact
                    </button>
                  )}
                  {f.contacts.length < MAX_CONTACTS && (
                    <button
                      type="button"
                      onClick={() =>
                        setF((x) => ({
                          ...x,
                          contacts: [...x.contacts, NO_CONTACT],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-12 font-medium text-link hover:underline underline-offset-2"
                    >
                      <Icon name="plus" size={12} />
                      Add another contact
                    </button>
                  )}
                </span>
              </div>
            </section>
          </div>
        </div>
      </Drawer>
      <Dialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        width={420}
        title={asking ? 'Discard this ask?' : 'Discard this booking?'}
        description={asking ? 'Nothing is sent — what you entered is cleared.' : 'What you entered is cleared — the slots stay free for others.'}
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

/**
 * Asking someone to move: which of the picked sessions you need — all of them (the default), or the ones you tap. With
 * all of them on, a tap picks just that session; after that the choice stays back to back: tapping one outside takes
 * the ones up to it, tapping the first or last lets it go, one in the middle ends the choice there. They keep the rest.
 */
function SessionsNeeded({ slots, from, to, onChange }: NonNullable<Parameters<typeof BookingPanel>[0]['sessions']>) {
  const n = slots.length;
  const all = from === 0 && to === n - 1;
  const tap = (i: number) => {
    if (all) return onChange(i, i);
    if (i < from) return onChange(i, to);
    if (i > to) return onChange(from, i);
    if (from === to) return;
    if (i === from) return onChange(from + 1, to);
    if (i === to) return onChange(from, to - 1);
    onChange(from, i);
  };
  const card = (on: boolean) =>
    cx(
      'flex items-center gap-2.5 rounded-10 border px-3 py-2 text-left transition-colors',
      on ? 'border-ask bg-ask text-white' : 'border-control bg-white text-ink-2 hover:border-ask-line hover:bg-ask-wash hover:text-ask',
    );
  /** A tick box: on a dark (picked) card it's white; ticked on a white card, it's filled. */
  const box = (on: boolean, dark: boolean) =>
    cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', dark ? 'border-white bg-white text-ask' : on ? 'border-ask bg-ask text-white' : 'border-check bg-white');
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">
        Sessions you need{' '}
        <span className="num font-normal text-ink-3">
          · {to - from + 1} of {n} · {span(slots[from]!.startsAt, slots[to]!.endsAt)}
        </span>
      </span>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5" role="group" aria-label="Sessions you need">
        <button type="button" aria-pressed={all} onClick={() => onChange(0, n - 1)} className={card(all)}>
          <span className={box(all, all)} aria-hidden="true">
            {all && <Icon name="check" size={11} strokeWidth={3} />}
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-12 font-semibold">All {n} sessions</span>
            <span className={cx('num text-115', all ? 'text-white/85' : 'text-ink-4')}>{span(slots[0]!.startsAt, slots[n - 1]!.endsAt)}</span>
          </span>
        </button>
        {slots.map((s, i) => {
          const on = i >= from && i <= to;
          return (
            <button key={s.startsAt} type="button" aria-pressed={on} onClick={() => tap(i)} className={card(on && !all)}>
              <span className={box(on, on && !all)} aria-hidden="true">
                {on && <Icon name="check" size={11} strokeWidth={3} />}
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-12 font-semibold">Session {i + 1}</span>
                <span className={cx('num text-115', on && !all ? 'text-white/85' : 'text-ink-4')}>{span(s.startsAt, s.endsAt)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <span className="text-12 text-ink-3">Tap the sessions you need — they stay back to back. If they agree, they keep the rest of their booking.</span>
    </div>
  );
}

/**
 * Slots someone else booked, set out plainly: who booked it, their event, the date, time and sessions, what the
 * academic calendar has that day, and who decides — in order — before it's yours.
 */
function AskOutcome({ a, c, hall, date }: { a: AskTarget; c: Check; hall: DayHall; date: string }) {
  const many = (c.approvers?.length ?? 0) > 1;
  const approvers = c.approvers?.length ? c.approvers.join(', ') : 'the hall’s approver';
  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 py-1.5 text-13 max-[520px]:grid-cols-1 max-[520px]:gap-0.5">
      <span className="text-12 font-medium text-ask/70">{label}</span>
      <span className="min-w-0 text-ink">{value}</span>
    </div>
  );
  const sessions = sessionName(a.startsAt, a.endsAt);
  return (
    <div className="flex flex-col gap-3 rounded-12 border border-ask-line bg-ask-wash px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ask text-white">
          <Icon d={SWAP} size={14} />
        </span>
        <b className="text-14 font-semibold text-ask">Already booked — you’re asking them to move</b>
      </div>
      <div className="flex flex-col divide-y divide-ask-line/70 rounded-10 bg-white/70 px-3.5">
        {row(
          'Booked by',
          <>
            <b className="font-semibold">{a.by}</b>
            {a.dept ? <span className="text-ink-3"> · {a.dept}</span> : null}
          </>,
        )}
        {row(
          'Their event',
          <>
            {a.title ? <b className="font-semibold">“{a.title}”</b> : <span className="text-ink-3">No name given</span>}
            {a.status === 'PENDING' && <span className="ml-2 rounded-full bg-warn-wash px-2 py-px text-11 font-semibold text-warn-text">Waiting for approval</span>}
          </>,
        )}
        {row('Date', dayLabel(date))}
        {row(
          'Time',
          <span className="num">
            {span(a.startsAt, a.endsAt)} <span className="text-ink-3">· {sessions === 'FN + AN' ? 'Forenoon + Afternoon' : sessions === 'FN' ? 'Forenoon' : 'Afternoon'}</span>
          </span>,
        )}
        {!!c.calendar?.length &&
          row(
            'That day',
            <span className="flex flex-col gap-0.5">
              {c.calendar.map((e) => (
                <span key={e.id}>
                  <b className="font-medium">{e.title}</b> <span className="text-ink-3">· {e.type === 'HOLIDAY' ? 'Holiday' : e.type === 'VACATION' ? 'Vacation' : 'Event'} on the academic calendar</span>
                </span>
              ))}
            </span>,
          )}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-12 font-semibold text-ask">Who decides, in order</span>
        <ol className="flex flex-col gap-1.5 text-13 text-ink-2">
          <li className="flex gap-2.5">
            <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ask text-11 font-semibold text-white">1</span>
            <span>
              <b className="font-semibold text-ink">{a.by}</b> is asked to move — they can agree, or say they can’t.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ask text-11 font-semibold text-white">2</span>
            {c.instant ? (
              <span>
                If they agree, it’s <b className="font-semibold text-ink">booked for you straight away</b> (this hall is instant for you). If they can’t, {many ? 'any one of ' : ''}
                <b className="font-semibold text-ink">{approvers}</b> decides.
              </span>
            ) : (
              <span>
                {many ? 'Any one of ' : ''}
                <b className="font-semibold text-ink">{approvers}</b> approves it — and can still move them for an important event if they said they can’t.
              </span>
            )}
          </li>
        </ol>
        <span className="text-12 text-ask/80">
          Until then the slots are held for you{hall.team.length ? ' — the hall’s team is told only once it’s yours' : ''}.
        </span>
      </div>
    </div>
  );
}

/** Before sending: confirmed right away, or who approves it and why. */
/** Held on the academic calendar: an ask request to whoever added the entry — they approve or reject it. */
function HeldOutcome({ e, c }: { e: HeldEvent; c: Check }) {
  const who = e.by ?? 'Whoever approves calendar-held halls';
  return (
    <div className="flex flex-col gap-2 rounded-12 border border-ask-line bg-ask-wash px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ask text-white">
          <Icon d={SWAP} size={14} />
        </span>
        <b className="text-14 font-semibold text-ask">Held on the academic calendar — you’re asking {e.by ?? 'to use it'}</b>
      </div>
      <span className="text-13 text-ink-2">
        “{e.title}” holds this hall then{e.by ? `, added by ${e.by}` : ''}. <b className="font-semibold text-ink">{who}</b> gets your ask request and approves or rejects it — you’re told
        either way, and the slots are held for you until then.
      </span>
      {!!c.steps && c.steps.length > 1 && <ApprovalChain steps={c.steps} className="mt-1" />}
    </div>
  );
}

function Outcome({ c, loading, hall }: { c?: Check; loading: boolean; hall: DayHall }) {
  if (loading || !c) return <Skeleton h={64} />;
  if (!c.ok) return <Notice tone="danger">{c.problem}</Notice>;
  if (c.instant)
    return (
      <div className="flex items-start gap-3 rounded-12 border border-accent-soft bg-accent-row/70 px-4 py-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-white">
          <Icon d="M13 2 4 14h7l-1 8 9-12h-7z" size={14} />
        </span>
        <span className="flex flex-col gap-0.5">
          <b className="text-14 font-semibold text-accent-ink">Confirmed right away</b>
          <span className="text-12 text-accent-ink/80">You get your ticket now, and {hall.team.length ? 'the hall’s team is told' : 'it’s yours'}.</span>
        </span>
      </div>
    );
  return (
    <div className="flex items-start gap-3 rounded-12 border border-[#EBCB95] bg-warn-wash px-4 py-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#C98A2B] text-white">
        <Icon d="M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" size={14} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-14 font-semibold text-warn-text">
          Needs approval
          {c.steps && c.steps.filter((x) => x.state !== 'SKIPPED').length > 1 ? ', step by step' : ''}
        </b>
        {c.steps ? (
          <>
            <span className="text-12 text-warn-text/90">It goes to each in turn — the slots are held for you until it’s decided.{hall.approval === 'RULES' ? ` ${ruleText(hall)}.` : ''}</span>
            <ApprovalChain steps={c.steps} className="mt-1" />
          </>
        ) : (
          <span className="text-12 text-warn-text/90">
            {c.approvers?.length
              ? `${c.approvers.slice(0, 2).join(', ')}${c.approvers.length > 2 ? ` +${c.approvers.length - 2}` : ''} decide${c.approvers.length === 1 ? 's' : ''}`
              : 'Whoever runs the hall decides'}{' '}
            — the slots are held for you until then.
            {hall.approval === 'RULES' ? ` ${ruleText(hall)}.` : ''}
          </span>
        )}
        {!!c.reasons?.length && <span className="text-12 text-warn-text/80">Why: {c.reasons.join(' · ')}</span>}
      </span>
    </div>
  );
}

/** Holidays / events in the college on the chosen day (from the academic calendar). */
export function DayNotes({ entries }: { entries: HallDateEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-12 border border-line bg-subtle/60 px-3.5 py-2.5">
      <span className="text-11 font-semibold uppercase tracking-wide text-ink-4">On this day</span>
      <ul className="flex flex-col gap-1">
        {entries.map((e) => {
          const t = calType(e.type);
          return (
            <li key={e.id} className="flex items-center gap-2 text-12 text-ink-2">
              <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-10 font-medium', t.cls)}>{t.label}</span>
              <span className="truncate">
                {e.title}
                {e.note ? <span className="text-ink-4"> — {e.note}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** After booking: the ticket, and what happens next. */
export function BookedDialog({ b, onClose }: { b: Booking; onClose: () => void }) {
  const confirmed = b.status === 'CONFIRMED';
  const asked = b.status === 'ASKING';
  return (
    <Dialog
      open
      onClose={onClose}
      width={640}
      title={
        <span className="flex items-center gap-2.5">
          <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-white', confirmed ? 'bg-accent' : asked ? 'bg-ask' : 'bg-[#C98A2B]')}>
            {asked ? <Icon d={SWAP} size={16} /> : <Icon name={confirmed ? 'check' : 'clock'} size={16} />}
          </span>
          {confirmed ? 'Booking confirmed' : asked ? 'Ask sent' : 'Request sent'}
        </span>
      }
      description={
        confirmed
          ? 'Here’s your ticket.'
          : asked
            ? `${b.ask?.with?.name ?? 'They'} ${b.ask?.with ? 'is' : 'are'} asked now. After they answer, the hall’s approver decides — you’re told at each step, and the slots are held for you until then.`
            : 'You’ll be told as soon as it’s decided — the slots are held for you.'
      }
      footer={
        <>
          <ButtonLink href="/hall/bookings" onClick={onClose}>
            My bookings
          </ButtonLink>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <Ticket b={b} />
      {confirmed && b.told.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-12 text-ink-3">
          <Icon name="check" size={13} className="text-accent" />
          Told now:
          {b.told.map((t, i) => (
            <span key={i} className="inline-flex h-6 items-center rounded-full bg-accent-row px-2 font-medium text-accent-ink">
              {t.roleLabel} · {t.name}
            </span>
          ))}
          <span>— and reminded the day before.</span>
        </div>
      )}
    </Dialog>
  );
}

/** Several sessions: each one with how it goes — confirmed right away, needs approval, or why it can't be booked. */
function SessionList({ runs, checks, today, onDrop }: { runs: SessionRun[]; checks: Array<Check | undefined>; today: string; onDrop: (i: number) => void }) {
  return (
    <section className="flex flex-col gap-2 rounded-12 border border-hairline bg-white p-3.5" aria-label="Sessions">
      <span className="text-13 font-semibold text-ink">
        {runs.length} sessions · one booking each, with the details below
      </span>
      <ul className="flex flex-col divide-y divide-line-soft">
        {runs.map((r, i) => {
          const c = checks[i];
          const bad = c && (!c.ok || !!c.ask);
          return (
            <li key={`${r.date}-${r.startsAt}`} className="flex items-center gap-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <b className="num text-13 font-medium text-ink">
                  {relDay(r.date, today)} · {sessionName(r.startsAt, r.endsAt, r.lastStartsAt)}
                </b>
                <span className="num text-12 text-ink-3">
                  {span(r.startsAt, r.endsAt)} · {r.slotCount} slot{r.slotCount === 1 ? '' : 's'}
                </span>
              </span>
              <span
                className={cx(
                  'shrink-0 rounded-full px-2 py-0.5 text-115 font-medium',
                  !c ? 'bg-subtle text-ink-3' : bad ? 'bg-danger-wash text-danger' : c.instant ? 'bg-accent-row text-accent-ink' : 'bg-warn-wash text-warn-text',
                )}
                title={bad ? (c?.ask ? 'Someone has booked it — pick it on its own to ask them to move' : c?.problem) : undefined}
              >
                {!c ? 'Checking…' : bad ? (c.ask ? 'Booked by someone' : 'Can’t book') : c.instant ? 'Confirmed right away' : 'Needs approval'}
              </span>
              {i > 0 && (
                <button type="button" onClick={() => onDrop(i)} aria-label={`Drop ${relDay(r.date, today)} ${span(r.startsAt, r.endsAt)}`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-4 hover:bg-hover hover:text-danger">
                  <Icon name="x" size={13} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {checks.some((c) => c && (!c.ok || c.ask)) && (
        <span className="text-12 text-danger">{checks.find((c) => c && !c.ok)?.problem ?? 'Some sessions can’t be booked'} — drop them to book the rest.</span>
      )}
    </section>
  );
}

/** Several sessions booked: each booking with its code and where it stands, and any that couldn't be booked. */
function BookedManyDialog({ r, today, onClose }: { r: ManyResult; today: string; onClose: () => void }) {
  const confirmed = r.booked.filter((b) => b.status === 'CONFIRMED').length;
  const waiting = r.booked.length - confirmed;
  return (
    <Dialog
      open
      onClose={onClose}
      width={600}
      title={
        <span className="flex items-center gap-2.5">
          <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-white', waiting ? 'bg-[#C98A2B]' : 'bg-accent')}>
            <Icon name={waiting ? 'clock' : 'check'} size={16} />
          </span>
          {r.booked.length} session{r.booked.length === 1 ? '' : 's'} booked
        </span>
      }
      description={[confirmed && `${confirmed} confirmed`, waiting && `${waiting} waiting for approval — you’ll be told as soon as each is decided`].filter(Boolean).join(' · ')}
      footer={
        <>
          <ButtonLink href="/hall/bookings" onClick={onClose}>
            My bookings
          </ButtonLink>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line">
        {r.booked.map((b) => (
          <li key={b.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <b className="num text-13 font-medium text-ink">
                {relDay(b.date, today)} · {span(b.startsAt, b.endsAt)}
              </b>
              <span className="num text-12 text-ink-3">{b.code}</span>
            </span>
            <span className={cx('rounded-full px-2 py-0.5 text-115 font-medium', b.status === 'CONFIRMED' ? 'bg-accent-row text-accent-ink' : 'bg-warn-wash text-warn-text')}>
              {b.status === 'CONFIRMED' ? 'Confirmed' : 'Waiting for approval'}
            </span>
          </li>
        ))}
      </ul>
      {r.failed.length > 0 && (
        <Notice tone="danger">
          <span className="flex flex-col gap-1">
            <b className="font-medium">Not booked</b>
            {r.failed.map((x, i) => (
              <span key={i} className="text-12">
                {relDay(x.run.date, today)} · {span(x.run.startsAt, x.run.endsAt)} — {x.message}
              </span>
            ))}
          </span>
        </Notice>
      )}
    </Dialog>
  );
}
