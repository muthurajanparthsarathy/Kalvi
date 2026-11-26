'use client';

/**
 * Move a booking to another date / time in the same hall — up to the length it was booked for. It stays as it was
 * (booked, or waiting for approval); the hall's team hears the new time. When someone asked for its slots, those seats
 * are kept free for them ("Needed") and they get them once it moves. Its own seats count as free ("Now").
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Notice, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { addDays, dayLabel, relDay, span, SWAP, type Booking, type Cell, type Day, type DayCount } from '@/lib/hall';
import { todayIn } from './BookHall';
import { DateStrip } from './Dates';
import { HallCover, SlotSeats } from './Visuals';

export function MoveBooking({ b, onClose, onDone }: { b: Booking; onClose: () => void; onDone: () => void }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const today = todayIn(me?.college?.timezone, me?.now);
  const [date, setDate] = useState(b.date);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  useEffect(() => setPick(null), [date]);
  const stripFrom = date > addDays(today, 27) ? addDays(date, -3) : today;
  const strip = useQuery({ queryKey: ['hall', 'days', stripFrom], queryFn: () => api.get<{ items: DayCount[] }>('/hall/days', { from: stripFrom, count: 28 }), enabled: !!me });
  const q = useQuery({ queryKey: ['hall', 'day', date], queryFn: () => api.get<Day>('/hall/day', { date }), enabled: !!me });
  const hall = q.data?.halls.find((h) => h.id === b.hall.id);
  const ask = b.askedBy;

  // Its own seats are free to keep; the ones someone asked for stay free for them.
  const isOwn = (c: Cell) => c.booking?.id === b.id;
  const needed = (c: Cell) => !!ask && date === b.date && c.startsAt < ask.endsAt && c.endsAt > ask.startsAt;
  const canTake = (c: Cell) => !needed(c) && (c.state === 'free' || isOwn(c));
  const labels: Record<string, string> = {};
  for (const c of hall?.cells ?? []) if (isOwn(c)) labels[c.slotId] = needed(c) ? 'Needed' : 'Now';

  const onPick = (i: number) => {
    if (!hall) return;
    setErr('');
    setPick((cur) => {
      if (!cur) return [i, i];
      // Tapping a picked slot lets go of it: the last or first just that one; one in the middle ends the pick before it.
      if (i >= cur[0] && i <= cur[1]) return cur[0] === cur[1] ? null : i === cur[0] ? [i + 1, cur[1]] : [cur[0], i - 1];
      const from = Math.min(cur[0], i);
      const to = Math.max(cur[1], i);
      return hall.cells.slice(from, to + 1).every(canTake) && to - from + 1 <= b.slotCount ? [from, to] : [i, i];
    });
  };
  const target = pick && q.data ? { startsAt: q.data.slots[pick[0]]!.startsAt, endsAt: q.data.slots[pick[1]]!.endsAt } : null;
  const same = !!target && date === b.date && target.startsAt === b.startsAt && target.endsAt === b.endsAt;
  const ready = !!target && !same;
  const dirty = !!pick || !!note.trim();

  const m = useMutation({
    mutationFn: () => api.post<Booking>(`/hall/bookings/${b.id}/move`, { date, startsAt: target!.startsAt, endsAt: target!.endsAt, note: note.trim() || null }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      toast({
        message: `Moved to ${r.dateLabel} · ${span(r.startsAt, r.endsAt)}${ask ? ` — ${ask.by.name} gets their slots` : r.status === 'CONFIRMED' && r.told.length ? ' — the team has the new time' : ''}`,
      });
      onDone();
    },
    onError: (e: Error) => setErr(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message),
  });
  const close = () => (dirty && !m.isPending ? setConfirmClose(true) : onClose());

  return (
    <>
      <Dialog
        open
        onClose={close}
        confirmDiscard={false}
        width={880}
        title={ask ? `Move your booking for ${ask.by.name}` : 'Rebook — pick a new date and sessions'}
        description={
          <span className="num">
            {b.title} · now {b.dateLabel} · {span(b.startsAt, b.endsAt)} · {b.hall.name}{ask ? '' : ' · the event and its details stay the same'}
          </span>
        }
        footer={
          <>
            {!ready && <span className="mr-auto text-12 text-ink-3">{same ? 'That’s where it is now — pick another time' : 'Pick the new day and slots'}</span>}
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" icon="check" disabled={!ready} loading={m.isPending} onClick={() => m.mutate()} className={cx(ready && 'save-due')}>
              Move booking
            </Button>
          </>
        }
      >
        {ask && (
          <div className="flex items-start gap-3 rounded-12 border border-ask-line bg-ask-wash px-4 py-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ask text-white">
              <Icon d={SWAP} size={14} />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 text-12 text-ask">
              <b className="text-13 font-semibold">
                {ask.by.name} needs {span(ask.startsAt, ask.endsAt)} on {b.dateLabel}
              </b>
              <span className="text-ask/85">Those seats are kept free for them — pick any other time. Once you move, they get them and you keep your booking.</span>
            </span>
          </div>
        )}

        <DateStrip today={today} from={stripFrom} value={date} days={strip.data?.items} onChange={setDate} />

        {q.isError ? (
          <Notice tone="danger">{(q.error as Error).message}</Notice>
        ) : !hall || !q.data ? (
          <SkeletonLines rows={3} />
        ) : (
          <div className="flex gap-4 rounded-14 border border-hairline bg-white p-3 max-[700px]:flex-col">
            <div className="h-[86px] w-[120px] shrink-0 overflow-hidden rounded-10 max-[700px]:hidden">
              <HallCover name={hall.name} kind={hall.kind} photoUrl={hall.photoUrl} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <b className="text-14 font-semibold text-ink">
                  {hall.name} · <span className="font-medium text-ink-2">{relDay(date, today)}</span>
                </b>
                <span className="text-12 text-ink-3">
                  Pick up to {b.slotCount} slot{b.slotCount === 1 ? '' : 's'} — tap one, then another to take the ones between
                </span>
              </div>
              {hall.closed ? (
                <div className="flex items-center gap-2 rounded-9 bg-subtle px-3 py-2.5 text-13 text-ink-3">
                  <Icon name="lock" size={14} />
                  Closed — {hall.closed}
                </div>
              ) : (
                <SlotSeats cells={hall.cells} slots={q.data.slots} picked={pick} onPick={onPick} pickable={canTake} labels={labels} />
              )}
            </div>
          </div>
        )}

        {/* From → to */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 max-[600px]:grid-cols-1">
          <Moment label="Now" value={`${b.dateLabel} · ${span(b.startsAt, b.endsAt)}`} />
          <Icon name="chevRight" size={16} className="text-ink-4 max-[600px]:hidden" />
          <Moment label="Moves to" value={target && !same ? `${dayLabel(date)} · ${span(target.startsAt, target.endsAt)}` : null} strong />
        </div>
        <p className="-mt-1 text-12 text-ink-3">
          {b.status === 'CONFIRMED' ? 'It stays booked — no new approval. The hall’s team gets the new time.' : 'It stays waiting for approval — at the new time.'}
        </p>

        {err && <Notice tone="danger">{err}</Notice>}
        <Field label="Note" optional help={ask ? `Sent to ${ask.by.name}` : undefined}>
          {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Moved to the afternoon — same guests" maxLength={300} className="min-h-[56px]!" />}
        </Field>
      </Dialog>
      <Dialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        width={420}
        title="Discard this change?"
        description="Your booking stays where it is."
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

function Moment({ label, value, strong }: { label: string; value: string | null; strong?: boolean }) {
  return (
    <div className={cx('flex flex-col gap-0.5 rounded-10 border px-3.5 py-2.5', strong && value ? 'border-accent-soft bg-accent-row' : 'border-line bg-white')}>
      <span className="text-12 text-ink-3">{label}</span>
      <span className={cx('num text-13', value ? (strong ? 'font-semibold text-accent-ink' : 'font-medium text-ink-2') : 'text-ink-4')}>{value ?? 'Pick a time'}</span>
    </div>
  );
}
