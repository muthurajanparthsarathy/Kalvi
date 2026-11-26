'use client';

/**
 * Hall booking → My bookings: Upcoming (booked, waiting, or asking someone to move), Completed and Cancelled (cancelled,
 * not approved or expired), each as a ticket row — open an upcoming one to Cancel or Rebook it; bookings someone asked you to move are marked, with a count to answer. ?open=<id> opens one. Halls
 * your academic-calendar entries hold are yours too — listed first, cancellable any time.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button, ButtonLink, EmptyState, ErrorState, SkeletonLines, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { sessionsLabel, rangeLabel } from '@/lib/calendar';
import { span, SWAP, useHallVocab, type Booking, type HallHold } from '@/lib/hall';
import { BookingDetail } from './BookingDetail';
import { DateBlock, HallCover, StatusPill } from './Visuals';

export function MyBookings() {
  useHallVocab();
  const params = useSearchParams();
  const router = useRouter();
  const [view, setView] = useState<'upcoming' | 'completed' | 'cancelled'>('upcoming');
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const up = useQuery({ queryKey: ['hall', 'mine', 'upcoming'], queryFn: () => api.get<{ items: Booking[] }>('/hall/bookings/mine', { view: 'upcoming' }) });
  // Past and cancelled come together; Completed is what was held, Cancelled the rest (cancelled, not approved, expired).
  const past = useQuery({ queryKey: ['hall', 'mine', 'past'], queryFn: () => api.get<{ items: Booking[] }>('/hall/bookings/mine', { view: 'past' }) });
  const ended = (b: Booking) => b.status === 'CONFIRMED';
  const holds = useQuery({ queryKey: ['hall', 'holds', 'mine'], queryFn: () => api.get<{ items: HallHold[] }>('/hall/holds/mine') });
  const q = view === 'upcoming' ? up : past;
  const items = (q.data?.items ?? []).filter((b) => view === 'upcoming' || (view === 'completed' ? ended(b) : !ended(b)));
  const held = view === 'upcoming' ? (holds.data?.items ?? []) : [];
  const waiting = (up.data?.items ?? []).filter((b) => b.status === 'PENDING').length;
  const toAnswer = (up.data?.items ?? []).filter((b) => b.askedBy && b.can.reply).length;
  return (
    <>
      <PageBar
        crumbs={['Hall booking', 'My bookings']}
        actions={
          <ButtonLink href="/hall" size="sm" variant="primary" icon="plus">
            Book a hall
          </ButtonLink>
        }
      />
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-7 pb-16 pt-5 max-[900px]:px-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">My bookings</h1>
          <p className="text-13 text-ink-3">Your halls — open an upcoming one for its ticket and who’s told, or to cancel or rebook it.</p>
        </header>
        <div className="flex gap-1 border-b border-line" role="tablist">
          {(
            [
              ['upcoming', 'Upcoming', up.data ? up.data.items.length + (holds.data?.items.length ?? 0) : undefined],
              ['completed', 'Completed', past.data ? past.data.items.filter(ended).length : undefined],
              ['cancelled', 'Cancelled', past.data ? past.data.items.filter((b) => !ended(b)).length : undefined],
            ] as const
          ).map(([k, label, n]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={cx('relative -mb-px inline-flex h-10 items-center gap-1.5 px-3 text-13 first:pl-0', view === k ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
            >
              {label}
              {n != null && <span className="num text-115 text-ink-4">{n}</span>}
              {k === 'upcoming' && toAnswer > 0 && <span className="num rounded-full bg-ask-wash px-1.5 text-115 font-medium text-ask">{toAnswer} to answer</span>}
              {k === 'upcoming' && waiting > 0 && <span className="num rounded-full bg-warn-wash px-1.5 text-115 font-medium text-warn-text">{waiting} waiting</span>}
              <span aria-hidden="true" className={cx('absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-ink transition-transform duration-300', view === k ? 'scale-x-100' : 'scale-x-0')} />
            </button>
          ))}
        </div>
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={6} />
        ) : !items.length && !held.length ? (
          <EmptyState
            title={view === 'upcoming' ? 'Nothing booked yet' : view === 'completed' ? 'Nothing completed yet' : 'Nothing cancelled'}
            actions={
              view === 'upcoming' ? (
                <ButtonLink href="/hall" variant="primary" icon="plus">
                  Book a hall
                </ButtonLink>
              ) : undefined
            }
          >
            {view === 'upcoming' ? 'Pick a day and a hall’s free slots — it takes a minute.' : view === 'completed' ? 'Bookings that were held show here.' : 'Bookings cancelled, not approved or expired show here.'}
          </EmptyState>
        ) : (
          <>
            {held.length > 0 && (
              <section className="flex flex-col gap-2.5" aria-label="Held on the academic calendar">
                <h2 className="text-12 font-medium uppercase tracking-[.04em] text-ink-4">Held on the academic calendar</h2>
                <ul className="flex flex-col gap-2.5">
                  {held.map((x) => (
                    <HoldRow key={`${x.entryId}-${x.hall.id}`} x={x} />
                  ))}
                </ul>
              </section>
            )}
            {items.length > 0 && (
              <section className="flex flex-col gap-2.5" aria-label="Bookings">
                {held.length > 0 && <h2 className="text-12 font-medium uppercase tracking-[.04em] text-ink-4">Bookings</h2>}
                <ul className="flex flex-col gap-2.5">
                  {items.map((b) => (
                    <BookingRow key={b.id} b={b} onOpen={() => setOpen(b.id)} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
      {open && (
        <BookingDetail
          id={open}
          onClose={() => {
            setOpen(null);
            if (params.get('open')) router.replace('/hall/bookings', { scroll: false });
          }}
        />
      )}
    </>
  );
}

/** A hall your academic-calendar entry holds: when, which sessions, and Cancel (lets the hall go — the entry stays). */
function HoldRow({ x }: { x: HallHold }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const cancel = useMutation({
    mutationFn: () => api.post<{ ok: boolean; approved: number }>(`/hall/holds/${x.entryId}/cancel`, { hallId: x.hall.id }),
    onSuccess: (r) => {
      toast({ message: `${x.hall.name} is free now${r.approved ? ` — ${r.approved} waiting request${r.approved === 1 ? '' : 's'} approved` : ''}` });
      void qc.invalidateQueries({ queryKey: ['hall'] });
      void qc.invalidateQueries({ queryKey: ['calendar'] });
    },
    onError: (e) => toast({ message: e instanceof Error ? e.message : 'Could not cancel', tone: 'error' }),
  });
  return (
    <li className="flex items-center gap-4 rounded-12 border border-dashed border-[#7FA6EC] bg-[#F5F8FF] p-3">
      <DateBlock date={x.fromDate} />
      <span className="hidden h-[54px] w-[78px] shrink-0 overflow-hidden rounded-9 min-[640px]:block">
        <HallCover name={x.hall.name} kind={x.hall.kind} photoUrl={x.hall.photoUrl} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="truncate text-14 font-semibold text-ink">{x.title}</b>
        <span className="num truncate text-12 text-ink-3">
          {x.hall.name} · {x.slots.length ? sessionsLabel(x.slots) : 'Whole day'} · {rangeLabel(x.fromDate, x.toDate)}
        </span>
        <span className="text-12 text-[#1D4ED8]">Others send you an ask request for it — cancel to free the hall</span>
      </span>
      <span className="hidden rounded-full bg-[#DCE7FD] px-2.5 py-1 text-12 font-medium text-[#1D4ED8] min-[560px]:inline">Held by you</span>
      <Button
        size="sm"
        variant="danger"
        loading={cancel.isPending}
        onClick={async () =>
          (await confirm({
            title: `Cancel the hold on ${x.hall.name}?`,
            body: `“${x.title}” stays on the academic calendar, but ${x.hall.name} is free to book then. Ask requests waiting on you for it are approved.`,
            action: 'Cancel hold',
          })) && cancel.mutate()
        }
      >
        Cancel
      </Button>
    </li>
  );
}

/** A booking as a row: date block, hall, time, event, status. */
export function BookingRow({ b, onOpen, extra }: { b: Booking; onOpen: () => void; extra?: React.ReactNode }) {
  const dim = b.over || ['CANCELLED', 'REJECTED', 'EXPIRED'].includes(b.status);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cx(
          'group flex w-full items-center gap-4 rounded-12 border border-hairline bg-white p-3 text-left transition-shadow hover:shadow-[0_10px_26px_-20px_rgba(23,24,27,.5)]',
          dim && 'bg-subtle/60',
        )}
      >
        <DateBlock date={b.date} dim={dim} />
        <span className="hidden h-[54px] w-[78px] shrink-0 overflow-hidden rounded-9 min-[640px]:block">
          <HallCover name={b.hall.name} kind={b.hall.kind} photoUrl={b.hall.photoUrl} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <b className={cx('truncate text-14 font-semibold', dim ? 'text-ink-2' : 'text-ink')}>{b.title}</b>
          </span>
          <span className="num truncate text-12 text-ink-3">
            {b.hall.name} · {span(b.startsAt, b.endsAt)} · {b.attendees} people
          </span>
          {b.askedBy && b.mine && !dim && (
            <span className="mt-0.5 inline-flex w-fit max-w-full items-center gap-1.5 truncate rounded-full bg-ask-wash px-2 py-0.5 text-12 font-medium text-ask">
              <Icon d={SWAP} size={12} />
              {b.askedBy.by.name} asks you to move this — answer
            </span>
          )}
          {b.status === 'ASKING' && b.ask?.with && <span className="truncate text-12 text-ask">Asked {b.ask.with.name} to move · waiting for their answer</span>}
          {b.status === 'CONFIRMED' && !b.over && b.duties.length > 0 && (
            <span className={cx('mt-0.5 inline-flex w-fit items-center gap-1 text-12 font-medium', b.allReady ? 'text-accent-ink' : 'text-ink-3')}>
              {b.allReady ? <Icon name="check" size={12} strokeWidth={2.6} /> : <Icon name="clock" size={12} />}
              {b.allReady ? 'Hall ready' : `Getting ready · ${b.duties.filter((d) => d.readyAt).length} of ${b.duties.length}`}
            </span>
          )}
          {extra}
        </span>
        <StatusPill status={b.status} over={b.over} />
        <Icon name="chevRight" size={15} className="shrink-0 text-ink-4 transition-transform group-hover:translate-x-0.5" />
      </button>
    </li>
  );
}
