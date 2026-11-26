'use client';

/**
 * One booking (from My bookings, Approvals, Duties or the Schedule): the ticket, what happened (requested → approved /
 * booked → moved → reminded), who was told, notes — and what this person can do: cancel (the booker, or whoever
 * approves the hall — with a reason), change its time, approve or turn down a request (with a reason).
 * Asks to move: the booker asked sees who asks and why, and answers — move it, give it up, or can't; the asker sees
 * their ask waiting (and can take it back), then how it went.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Avatar, Button, ButtonLink, Dialog, Drawer, ErrorState, Field, Notice, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { isDutyThing, span, SWAP, useHallVocab, type Booking } from '@/lib/hall';
import { DayNotes } from './BookingPanel';
import { MoveBooking } from './MoveBooking';
import { canNoteTeam, NoteDialog, ReadyList } from './Readiness';
import { Ticket } from './Visuals';

type Reason = 'cancel' | 'reject' | 'decline' | 'giveup' | 'withdraw';

/** `intent`: open straight at an answer to an ask to move (from the inbox) — when it can still be answered. */
export function BookingDetail({ id, onClose, intent }: { id: string; onClose: () => void; intent?: 'move' | 'giveup' | 'decline' }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['hall', 'booking', id], queryFn: () => api.get<Booking>(`/hall/bookings/${id}`) });
  useHallVocab();
  const b = q.data;
  const [ask, setAsk] = useState<Reason | null>(null);
  const [moving, setMoving] = useState(false);
  // A note to the hall's team (own booking): the roles it's for (none = everyone) while its dialog is open.
  const [teamNoteFor, setTeamNote] = useState<{ roles: string[]; who: string } | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (!intent || opened.current || !b?.can.reply) return;
    opened.current = true;
    if (intent === 'move') setMoving(true);
    else setAsk(intent);
  }, [intent, b]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['hall'] });
  const approve = useMutation({
    mutationFn: () => api.post<Booking>(`/hall/bookings/${id}/decide`, { decision: 'APPROVE' }),
    onSuccess: (r) => {
      refresh();
      toast({ message: approvedToast(r) });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const steps = b ? stepsOf(b, me?.college?.timezone) : [];
  const perms = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<{ book: boolean }>('/hall/me') });
  // Someone else's upcoming booking: ask its booker for the hall (an ask request from Book a hall, these slots picked).
  const special = !!b && !b.mine && !b.over && (b.status === 'CONFIRMED' || b.status === 'PENDING') && !b.askedBy && !!perms.data?.book;
  const footer =
    b && (b.can.cancel || b.can.decide || b.can.move || b.can.withdraw || special) ? (
      <>
        {special && (
          <ButtonLink href={`/hall?date=${b.date}&hall=${b.hall.id}&ask=${b.id}`} icon="swap" title="Ask the person who booked it to give you the hall — they can agree or say no" className="mr-auto border-ask! bg-ask! font-semibold text-white! shadow-[0_0_0_3px_rgba(91,63,140,.18),0_8px_18px_-8px_rgba(91,63,140,.7)]! hover:brightness-110">
            Special request
          </ButtonLink>
        )}
        {b.can.withdraw && (
          <Button variant="ghost" icon="x" onClick={() => setAsk('withdraw')} className="mr-auto text-danger!">
            Take back ask
          </Button>
        )}
        {b.can.cancel && !b.can.reply && (
          <Button icon="x" onClick={() => setAsk('cancel')} className="mr-auto border-danger! bg-danger! font-semibold text-white! hover:brightness-110">
            Cancel booking
          </Button>
        )}
        {b.can.move && !b.can.reply && (
          <Button variant="primary" icon="calendar" onClick={() => setMoving(true)} className="font-semibold" title="Same event and details — pick a new date and sessions">
            Rebook
          </Button>
        )}
        {b.can.decide && (
          <>
            <Button onClick={() => setAsk('reject')}>Not approve</Button>
            <Button variant="primary" icon="check" loading={approve.isPending} onClick={() => approve.mutate()}>
              Approve
            </Button>
          </>
        )}
      </>
    ) : undefined;
  return (
    <>
      <Drawer
        open
        onClose={onClose}
        width={720}
        title={b ? b.title : 'Booking'}
        subtitle={b ? <span className="num">{`${b.hall.name} · ${b.dateLabel} · ${span(b.startsAt, b.endsAt)}`}</span> : undefined}
        footer={footer}
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-6 px-6 pb-10 pt-5 max-[700px]:px-4">
            {q.isError ? (
              <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
            ) : !b ? (
              <SkeletonLines rows={8} />
            ) : (
              <>
                {b.askedBy && <AskedBanner b={b} now={me?.now} onMove={() => setMoving(true)} onGiveUp={() => setAsk('giveup')} onDecline={() => setAsk('decline')} />}
                {b.ask && <AskStatus b={b} />}
                <Ticket b={b} />
                <section className="flex flex-col gap-2">
                  <h3 className="text-135 font-semibold text-ink">What happened</h3>
                  <ol className="flex flex-col">
                    {steps.map((s, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="flex flex-col items-center">
                          <span
                            className={cx(
                              'mt-1 flex h-4 w-4 items-center justify-center rounded-full border',
                              !s.done
                                ? 'border-check bg-white'
                                : s.tone === 'skip'
                                  ? 'border-dashed border-check bg-white'
                                  : s.tone === 'ask'
                                    ? 'border-ask bg-ask text-white'
                                    : s.tone === 'bad'
                                      ? 'border-ink-4 bg-ink-4 text-white'
                                      : 'border-accent bg-accent text-white',
                            )}
                          >
                            {s.done && s.tone !== 'skip' && (s.tone === 'bad' ? <Icon name="x" size={10} strokeWidth={3} /> : <Icon name="check" size={10} strokeWidth={3} />)}
                          </span>
                          {i < steps.length - 1 && <span className="w-px flex-1 bg-line" />}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5 pb-3.5">
                          <span className="text-13 font-semibold text-ink">{s.label}</span>
                          {s.who && <span className="text-12 font-medium text-ink-2">{s.who}</span>}
                          {s.meta && <span className="num text-12 text-ink-3">{s.meta}</span>}
                          {s.quote && (
                            <span className="mt-1 rounded-8 bg-subtle px-2.5 py-1.5 text-12 text-ink-2">
                              <b className="font-medium text-ink-3">{s.quote.label}:</b> “{s.quote.text}”
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
                {b.calendar.length > 0 && <DayNotes entries={b.calendar} />}
                {b.duties.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-135 font-semibold text-ink">Getting the hall ready</h3>
                    <ReadyList b={b} />
                    {b.told.some((t) => !isDutyThing(t.role)) && (
                      <span className="text-12 text-ink-3">
                        Also told:{' '}
                        {b.told
                          .filter((t) => !isDutyThing(t.role))
                          .map((t) => `${t.name} (${t.roleLabel})`)
                          .join(', ')}
                      </span>
                    )}
                    <span className="text-12 text-ink-3">{teamNote(b)}</span>
                  </section>
                ) : (
                  b.told.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h3 className="flex items-center justify-between gap-2 text-135 font-semibold text-ink">
                        The hall’s team
                        {canNoteTeam(b) && (
                          <Button size="sm" icon="mail" onClick={() => setTeamNote({ roles: [], who: 'the hall’s team' })}>
                            Message the team
                          </Button>
                        )}
                      </h3>
                      <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line">
                        {b.told.map((t, i) => (
                          <li key={i} className="flex items-center justify-between gap-3 px-3.5 py-2 text-13">
                            <span className="text-ink-3">{t.roleLabel}</span>
                            <span className="flex items-center gap-3">
                              <span className="font-medium text-ink">{t.name}</span>
                              {canNoteTeam(b) && (
                                <button type="button" onClick={() => setTeamNote({ roles: [t.role], who: `${t.name} (${t.roleLabel})` })} className="inline-flex items-center gap-1 text-12 font-medium text-link hover:underline">
                                  <Icon name="mail" size={12} />
                                  Send note
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {teamNoteFor && <NoteDialog b={b} roles={teamNoteFor.roles} who={teamNoteFor.who} onClose={() => setTeamNote(null)} />}
                      <span className="text-12 text-ink-3">{teamNote(b)}</span>
                    </section>
                  )
                )}
                {b.notes && (
                  <section className="flex flex-col gap-1">
                    <h3 className="text-135 font-semibold text-ink">Notes for the team</h3>
                    <p className="text-13 text-ink-2">{b.notes}</p>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </Drawer>
      {b && ask && <ReasonDialog b={b} kind={ask} onClose={() => setAsk(null)} onDone={() => (setAsk(null), refresh())} />}
      {b && moving && <MoveBooking b={b} onClose={() => setMoving(false)} onDone={() => (setMoving(false), refresh())} />}
    </>
  );
}

/** Someone asks this booking's booker to move it: who, why, what they need — and the three answers. */
function AskedBanner({ b, now, onMove, onGiveUp, onDecline }: { b: Booking; now?: string; onMove: () => void; onGiveUp: () => void; onDecline: () => void }) {
  const a = b.askedBy!;
  return (
    <section className="flex flex-col gap-3 rounded-14 border border-ask-line bg-ask-wash p-4" aria-label="Asked to move">
      <div className="flex items-start gap-3">
        <Avatar initials={fmt.initials(a.by.name)} size={36} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-14 font-semibold text-ask">
            {a.by.name}
            {a.by.department ? ` (${a.by.department})` : ''} asks {b.mine ? 'you' : b.bookedBy.name} to move this booking
          </b>
          <span className="num text-12 text-ask/80">
            Needs {span(a.startsAt, a.endsAt)} for “{a.title}” · {a.attendees} people · asked {fmt.ago(a.createdAt, now ?? new Date()).toLowerCase()}
          </span>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ask text-white">
          <Icon d={SWAP} size={15} />
        </span>
      </div>
      {a.reason && <p className="rounded-10 bg-white/80 px-3.5 py-2.5 text-13 leading-relaxed text-ink-2">“{a.reason}”</p>}
      {b.can.reply ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon="calendar" onClick={onMove}>
            Move to another time
          </Button>
          <Button onClick={onGiveUp}>Agree to give it up</Button>
          <Button variant="ghost" onClick={onDecline}>
            Can’t move
          </Button>
          <span className="ml-auto text-12 text-ask/80 max-[760px]:ml-0 max-[760px]:basis-full">Whatever you answer, the hall’s approver decides next — if you agree, your booking stays until they approve.</span>
        </div>
      ) : (
        <span className="text-12 text-ask/80">Waiting for {b.bookedBy.name} to answer.</span>
      )}
    </section>
  );
}

/** The asker's side: waiting for an answer, or how it went. */
function AskStatus({ b }: { b: Booking }) {
  const a = b.ask!;
  const w = a.with?.name ?? 'The booker';
  if (b.status === 'ASKING')
    return (
      <section className="flex items-start gap-3 rounded-14 border border-ask-line bg-ask-wash p-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ask text-white">
          <Icon d={SWAP} size={15} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-14 font-semibold text-ask">Waiting for {w} to answer</b>
          <span className="text-12 text-ask/85">
            You asked them to move {a.theirCode ?? 'their booking'}
            {a.theirSpan ? ` (${a.theirSpan})` : ''}. Whatever they answer, it then goes to the hall’s approver, who decides — you’re told either way. It lapses if nobody answers before it starts.
          </span>
        </span>
      </section>
    );
  // The holder said no: the hall's approver decides (leave it, or move them for an important event).
  if (a.outcome === 'DECLINED' && (b.status === 'PENDING' || b.status === 'CONFIRMED'))
    return (
      <section className="flex items-start gap-3 rounded-14 border border-ask-line bg-ask-wash p-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ask text-white">
          <Icon d={SWAP} size={15} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-14 font-semibold text-ask">{b.status === 'CONFIRMED' ? `Approved — ${w}’s booking was moved for this` : `${w} can’t move — the hall’s approver decides`}</b>
          <span className="text-12 text-ask/85">
            {a.reply ? `“${a.reply}” · ` : ''}
            {b.status === 'CONFIRMED'
              ? 'This is an important event, so the approver took the slots.'
              : `Approving cancels ${w}’s booking${a.theirCode ? ` ${a.theirCode}` : ''} for this important event; turning it down leaves theirs as it is.`}
          </span>
        </span>
      </section>
    );
  if (a.outcome === 'DECLINED' || a.outcome === 'EXPIRED')
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-14 border border-line bg-subtle p-4">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-14 font-semibold text-ink">{a.outcome === 'DECLINED' ? `${w} can’t move` : 'No answer — the ask lapsed'}</b>
          <span className="text-12 text-ink-3">{a.reply ? `“${a.reply}”` : 'The hall stays theirs at that time. Try another time or hall.'}</span>
        </span>
        <ButtonLink href={`/hall?date=${b.date}`} size="sm" icon="search">
          Find another time
        </ButtonLink>
      </section>
    );
  return null;
}

/** One line of the story: what happened, who (name · job · department), when, and what they wrote. */
type Step = { done: boolean; label: string; meta: string; who?: string; quote?: { label: string; text: string }; tone?: 'ask' | 'bad' | 'skip' };
const whoOf = (p: { name: string; designation?: string | null; department?: string | null } | null | undefined) => (p ? [p.name, p.designation, p.department].filter(Boolean).join(' · ') : '');
/** "Approved · …" — or, with steps to go, who has it now. */
export const approvedToast = (r: Booking) => {
  const next = r.status === 'PENDING' && r.approval?.current != null ? r.approval.steps[r.approval.current] : null;
  return next
    ? `Approved your step — now with ${next.label}${next.names.length ? ` (${next.names.slice(0, 2).join(', ')})` : ''}`
    : `Approved · ${r.hall.name} · ${r.dateLabel} — ${r.bookedBy.name} and the team are told`;
};
/** The booking's story, in order. */
function stepsOf(b: Booking, tz?: string): Step[] {
  const at = (iso: string) => fmt.dayTime(iso, tz);
  const out: Step[] = [];
  const approval = () => {
    // In steps: one line per step — who approved and when, whose turn it is, what's after.
    if (b.approval) {
      let n = 0;
      for (const s of b.approval.steps) {
        const no = s.state === 'SKIPPED' ? '' : `${++n}. `;
        const who = s.names.join(', ');
        const note = s.note ? { label: 'Note', text: s.note } : undefined;
        if (s.state === 'APPROVED') out.push({ done: true, label: `${no}Approved by ${s.by ?? s.label}`, who: `Step: ${s.label}`, meta: s.at ? at(s.at) : '', quote: note });
        else if (s.state === 'REJECTED') out.push({ done: true, label: `${no}Not approved by ${s.by ?? s.label}`, who: `Step: ${s.label}`, meta: s.at ? at(s.at) : '', quote: s.note ? { label: 'Why', text: s.note } : undefined, tone: 'bad' });
        else if (s.state === 'SKIPPED') out.push({ done: true, label: `${s.label} — skipped`, meta: s.why ?? '', tone: 'skip' });
        else if (s.state === 'CURRENT')
          out.push({ done: false, label: `${no}Waiting for ${s.label} to approve`, who: who || undefined, meta: b.approval.yourTurn ? 'Your turn to approve — the slots are held' : 'The slots are held' });
        else if (b.status === 'PENDING') out.push({ done: false, label: `${no}Then ${s.label}`, meta: who });
      }
      return;
    }
    if (b.decidedAt)
      out.push({
        done: true,
        label: `${b.status === 'REJECTED' ? 'Not approved' : 'Approved'}${b.decidedBy ? ` by ${b.decidedBy}` : ''}`,
        meta: at(b.decidedAt),
        quote: b.decisionNote ? { label: b.status === 'REJECTED' ? 'Why' : 'Note', text: b.decisionNote } : undefined,
        tone: b.status === 'REJECTED' ? 'bad' : undefined,
      });
    else if (b.status === 'PENDING') out.push({ done: false, label: 'Waiting for the hall’s approver', meta: 'The slots are held' });
  };
  const asker = whoOf(b.bookedBy);
  const event = `${b.title} · ${b.attendees} people · ${span(b.startsAt, b.endsAt)}`;
  if (b.ask) {
    const k = b.ask;
    const w = k.with?.name ?? 'the booker';
    const theirs = [k.theirCode, k.theirTitle ? `“${k.theirTitle}”` : null, k.theirSpan].filter(Boolean).join(' · ');
    out.push({ done: true, label: `${b.bookedBy.name} asked for ${b.hall.name}`, who: asker, meta: `${at(b.createdAt)} · ${event}`, tone: 'ask' });
    out.push({
      done: true,
      label: `Asked ${w} to move their booking`,
      who: whoOf(k.with) || undefined,
      meta: theirs ? `Their booking: ${theirs}` : '',
      quote: k.reason ? { label: 'Reason', text: k.reason } : undefined,
      tone: 'ask',
    });
    const o = k.outcome;
    const when = k.repliedAt ? at(k.repliedAt) : '';
    const reply = k.reply ? { label: `${w} wrote`, text: k.reply } : undefined;
    const toApprover = b.status === 'PENDING' || b.status === 'CONFIRMED' || b.status === 'REJECTED';
    if (!o) out.push({ done: false, label: `Waiting for ${w} to answer`, meta: 'Then the hall’s approver decides · the slots are held for you' });
    else if (o === 'WITHDRAWN') out.push({ done: true, label: `${b.bookedBy.name} took the ask back`, meta: b.cancelledAt ? at(b.cancelledAt) : '', tone: 'bad' });
    else if (o === 'EXPIRED') out.push({ done: true, label: 'No answer — the ask lapsed', meta: 'Nobody answered before it would start', tone: 'bad' });
    else {
      const said =
        o === 'DECLINED' ? `${w} can’t move` : o === 'AGREED' ? `${w} agreed to give their booking up` : o === 'MOVED' ? `${w} moved their booking to another time` : o === 'GAVE_UP' ? `${w} gave their booking up` : 'The slots came free';
      out.push({ done: true, label: said, who: whoOf(k.with) || undefined, meta: when, quote: reply, tone: o === 'DECLINED' ? 'bad' : 'ask' });
      if (toApprover) {
        out.push({ done: true, label: 'Sent to the hall’s approver', meta: o === 'DECLINED' ? 'They decide: leave it, or move them for an important event' : 'They decide whether it’s booked for ' + b.bookedBy.name });
        approval();
      } else if (b.instant) out.push({ done: true, label: `Booked for ${b.bookedBy.name}`, meta: when });
    }
    if (b.status === 'CONFIRMED' && k.theirStatus === 'CANCELLED' && (o === 'AGREED' || o === 'DECLINED'))
      out.push({ done: true, label: `${w}’s booking ${k.theirCode ?? ''} cancelled`.trim(), meta: `${k.theirCancelledAt ? `${at(k.theirCancelledAt)} · ` : ''}${o === 'AGREED' ? 'Given up' : 'Moved for an important event'} — the hall is now ${b.bookedBy.name}’s`, tone: 'bad' });
    if (b.status === 'CONFIRMED' && !b.instant) out.push({ done: true, label: `Booked for ${b.bookedBy.name}`, who: asker, meta: b.decidedAt ? at(b.decidedAt) : '' });
  } else {
    out.push({ done: true, label: b.instant ? `Booked by ${b.bookedBy.name}` : `Requested by ${b.bookedBy.name}`, who: asker, meta: `${at(b.createdAt)} · ${event}` });
    if (!b.instant) approval();
  }
  if (b.moved) out.push({ done: true, label: `Moved from ${b.moved.from}`, meta: `${at(b.moved.at)}${b.moved.note ? ` — “${b.moved.note}”` : ''}` });
  // The other side: someone asked this booking's booker to move — what they answered, and what the approver did.
  if (b.gaveTo) {
    const g = b.gaveTo;
    out.push({ done: true, label: `${g.by.name} asked ${b.mine ? 'you' : b.bookedBy.name} to move`, who: whoOf(g.by), meta: `For “${g.title}” · ${span(g.startsAt, g.endsAt)}`, quote: g.reason ? { label: 'Reason', text: g.reason } : undefined, tone: 'ask' });
    const said = g.outcome === 'DECLINED' ? `${b.bookedBy.name} said they can’t move` : g.outcome === 'AGREED' ? `${b.bookedBy.name} agreed to give it up` : g.outcome === 'MOVED' ? `${b.bookedBy.name} moved it` : `${b.bookedBy.name} gave it up`;
    out.push({ done: true, label: said, meta: g.at ? at(g.at) : '', quote: g.reply ? { label: 'Note', text: g.reply } : undefined, tone: g.outcome === 'DECLINED' ? 'bad' : 'ask' });
    if (g.status === 'PENDING') out.push({ done: false, label: 'With the hall’s approver', meta: g.outcome === 'DECLINED' ? 'They may leave it, or move it for an important event' : 'This booking stays until they approve' });
    else if (g.status === 'CONFIRMED') out.push({ done: true, label: `Approved — the hall is now ${g.by.name}’s`, meta: '', tone: 'ask' });
    else if (g.status === 'REJECTED') out.push({ done: true, label: 'The approver turned it down — this booking stays', meta: '' });
  }
  if (b.status === 'CANCELLED' && b.cancelledAt && b.ask?.outcome !== 'WITHDRAWN')
    out.push({ done: true, label: 'Cancelled', meta: at(b.cancelledAt), quote: b.cancelNote ? { label: 'Reason', text: b.cancelNote } : undefined, tone: 'bad' });
  if (b.status === 'CONFIRMED') out.push({ done: !!b.remindedAt, label: b.remindedAt ? 'Team reminded' : 'Reminder the day before', meta: b.remindedAt ? at(b.remindedAt) : 'To the team and you' });
  return out;
}

const REASON: Record<
  Reason,
  { title: (b: Booking) => string; description: (b: Booking) => string; label: string; placeholder: string; button: string; danger: boolean; toast: (b: Booking) => string }
> = {
  cancel: {
    title: () => 'Cancel this booking?',
    description: (b) => `${b.hall.name} · ${b.dateLabel} · ${span(b.startsAt, b.endsAt)} — ${b.title}`,
    label: 'Reason',
    placeholder: 'e.g. The event moved',
    button: 'Cancel booking',
    danger: true,
    toast: (b) => `Cancelled · ${b.hall.name} · ${b.dateLabel}${b.status === 'CONFIRMED' ? ' — the team stands down' : ''}`,
  },
  reject: {
    title: () => 'Not approve this request?',
    description: (b) => `${b.hall.name} · ${b.dateLabel} · ${span(b.startsAt, b.endsAt)} — ${b.title}`,
    label: 'Why not',
    placeholder: 'e.g. The hall is needed for exams that day',
    button: 'Not approve',
    danger: true,
    toast: (b) => `Not approved — ${b.bookedBy.name} is told`,
  },
  decline: {
    title: () => 'Can’t move it?',
    description: (b) => `${b.askedBy?.by.name ?? 'They'} hears your booking stays as it is.`,
    label: 'Tell them why',
    placeholder: 'e.g. Guests are already invited for this time',
    button: 'Send answer',
    danger: false,
    toast: (b) => `${b.askedBy?.by.name ?? 'They'} is told you can’t move`,
  },
  giveup: {
    title: (b) => (b.askedBy?.special ? `Agree to give your booking to ${b.askedBy.by.name}?` : `Give your booking to ${b.askedBy?.by.name ?? 'them'}?`),
    description: (b) => {
      const kept = keptAfterAsk(b);
      if (b.askedBy?.special)
        return kept
          ? `It goes to the hall’s approver. Your booking ${b.code} stays until they approve — then ${b.askedBy.by.name} gets ${span(b.askedBy.startsAt, b.askedBy.endsAt)} and you keep ${kept}. If they turn it down, nothing changes.`
          : `It goes to the hall’s approver. Your booking ${b.code} stays until they approve — then it is cancelled and ${b.askedBy.by.name} gets the hall. If they turn it down, nothing changes.`;
      const asked = b.askedBy ? span(b.askedBy.startsAt, b.askedBy.endsAt) : 'the slots';
      return kept
        ? `${b.askedBy?.by.name ?? 'They'} gets ${asked}; you keep ${kept} for ${b.title}.`
        : `${b.title} (${b.dateLabel} · ${span(b.startsAt, b.endsAt)}) is cancelled and ${b.askedBy?.by.name ?? 'they'} gets ${asked}.`;
    },
    label: 'Note for them',
    placeholder: 'e.g. No problem — we’ll do ours next week',
    button: 'Give it up',
    danger: true,
    toast: (b) =>
      b.askedBy?.special
        ? 'Sent to the hall’s approver — your booking stays until they decide'
        : keptAfterAsk(b)
          ? `Given to ${b.askedBy?.by.name ?? 'them'} — you keep ${keptAfterAsk(b)}`
          : `Given to ${b.askedBy?.by.name ?? 'them'} — your booking is cancelled`,
  },
  withdraw: {
    title: () => 'Take back your ask?',
    description: (b) => `${b.ask?.with?.name ?? 'They'} hears it’s no longer needed — their booking stays as it is.`,
    label: 'Reason',
    placeholder: 'e.g. We found another hall',
    button: 'Take it back',
    danger: true,
    toast: () => 'Ask taken back',
  },
};

/**
 * An ask that needs only some of your booking: what you keep once you give it up ("10:00 AM – 11:00 AM", or two parts
 * when it asks for the middle), else null (it takes all of it).
 */
function keptAfterAsk(b: Booking) {
  const a = b.askedBy;
  if (!a || (a.startsAt <= b.startsAt && a.endsAt >= b.endsAt)) return null;
  return [a.startsAt > b.startsAt ? span(b.startsAt, a.startsAt) : null, a.endsAt < b.endsAt ? span(a.endsAt, b.endsAt) : null].filter(Boolean).join(' and ');
}

/** Cancel / give up / take back (a reason when it's someone else's), turn down a request (always a reason), or say you can't move. */
function ReasonDialog({ b, kind, onClose, onDone }: { b: Booking; kind: Reason; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const r = REASON[kind];
  const needed = kind === 'reject' || (kind === 'cancel' && !b.mine);
  const m = useMutation({
    mutationFn: () =>
      kind === 'reject'
        ? api.post(`/hall/bookings/${b.id}/decide`, { decision: 'REJECT', note: note.trim() })
        : kind === 'decline'
          ? api.post(`/hall/bookings/${b.id}/decline-ask`, { note: note.trim() || null })
          : kind === 'giveup' && b.askedBy?.special
            ? api.post(`/hall/bookings/${b.id}/agree-ask`, { note: note.trim() || null })
            : api.post(`/hall/bookings/${b.id}/cancel`, { note: note.trim() || null, ...(kind === 'giveup' ? { forAsk: true } : {}) }),
    onSuccess: () => {
      toast({ message: r.toast(b) });
      onDone();
    },
    onError: (e: Error) => setErr(e instanceof ApiError ? (e.fieldErrors.note ?? e.message) : e.message),
  });
  const sentTo = kind === 'decline' || kind === 'giveup' ? b.askedBy?.by.name : kind === 'withdraw' ? b.ask?.with?.name : needed ? b.bookedBy.name : undefined;
  return (
    <Dialog
      open
      onClose={onClose}
      width={460}
      title={r.title(b)}
      description={r.description(b)}
      footer={
        <>
          <Button onClick={onClose}>{kind === 'decline' ? 'Back' : 'Keep it'}</Button>
          <Button variant={r.danger ? 'danger' : 'primary'} disabled={needed && note.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>
            {r.button}
          </Button>
        </>
      }
    >
      {err && <Notice tone="danger">{err}</Notice>}
      <Field label={r.label} required={needed} optional={!needed} help={sentTo ? `Sent to ${sentTo}` : undefined}>
        {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder={r.placeholder} maxLength={300} data-autofocus />}
      </Field>
      {(kind === 'cancel' || kind === 'giveup') && b.status === 'CONFIRMED' && <p className="text-12 text-ink-3">The hall’s team is told that no setup is needed.</p>}
    </Dialog>
  );
}

/** What the hall's team hears about this booking, in words. */
function teamNote(b: Booking) {
  const wasBooked = b.instant || !!b.decidedAt;
  if (b.status === 'ASKING') return 'They’re told once it’s yours.';
  if (b.status === 'PENDING') return 'They’re told once it’s approved.';
  if (b.status === 'CONFIRMED')
    return b.over
      ? 'They were told about this booking.'
      : b.duties.length
        ? 'Each job was told its task and is reminded the day before — the in-charge is alerted if it isn’t ready an hour before.'
        : 'They’re told about this booking and reminded the day before.';
  if (b.status === 'CANCELLED')
    return b.ask?.outcome === 'WITHDRAWN'
      ? 'They weren’t told — it was never booked.'
      : wasBooked
        ? 'They were told it’s cancelled — no setup needed.'
        : 'They weren’t told — it was cancelled before approval.';
  return 'They weren’t told — it was never booked.';
}
