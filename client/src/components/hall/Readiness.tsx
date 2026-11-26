'use client';

/**
 * Getting the hall ready for a booking: each job's task (cleaning, electrical / AV, AC, security) with who's on it,
 * "Mark ready" → "✓ Ready 9:12 AM · Ravi", and the after-event step (cleaned up, switched off, locked up). Shown on a
 * booking and in My duties; only the people of a job mark it, from their own login (a job nobody looks after is the
 * in-charge's); the in-charge and whoever approves the hall see every job's progress. The person
 * who booked can send a job's people (or the whole team) a note — on their own booked hall, before it's over.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, Textarea, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { t12, thingOf, tintOfThing, type Booking, type Duty } from '@/lib/hall';

/** The college's date and time now ("2026-10-15", "09:40"). */
export function nowIn(tz: string | undefined, nowIso: string | undefined) {
  const d = nowIso ? new Date(nowIso) : new Date();
  const zone = tz || 'Asia/Kolkata';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(/^24/, '00');
  return { date, time };
}

export function ReadyList({ b, mineFirst, className }: { b: Booking; mineFirst?: boolean; className?: string }) {
  // A note to the team: the jobs it's for (none = everyone), while the dialog is open.
  const [note, setNote] = useState<{ roles: string[]; who: string } | null>(null);
  const canNote = canNoteTeam(b);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const now = nowIn(me?.college?.timezone, me?.now);
  const started = b.date < now.date || (b.date === now.date && b.startsAt <= now.time);
  const mark = useMutation({
    mutationFn: (v: { roles: string[]; step: 'ready' | 'done'; undo?: boolean }) => api.post<Booking>(`/hall/bookings/${b.id}/duties`, v),
    onSuccess: (r, v) => {
      void qc.invalidateQueries({ queryKey: ['hall'] });
      const labels = r.duties.filter((x) => v.roles.includes(x.role)).map((x) => x.label);
      const one = r.duties.find((x) => x.role === v.roles[0]);
      if (!v.undo)
        toast({
          message:
            r.allReady && v.step === 'ready'
              ? `Hall ready ✓ — ${r.hall.name} is set for ${r.title}`
              : `${labels.length > 1 ? `${labels.length} things` : (one?.label ?? 'Task')} marked ${v.step === 'ready' ? 'ready' : (one?.afterLabel ?? 'done').toLowerCase()}`,
        });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  // Support staff see only their part; the in-charge and approvers see it all (each still marks only their own).
  const ownOnly = b.duties.some((d) => d.mine) && !b.oversees;
  const shown = ownOnly ? b.duties.filter((d) => d.mine) : b.duties;
  const list = mineFirst ? [...shown].sort((x, y) => Number(y.mine) - Number(x.mine)) : shown;
  const ready = shown.filter((d) => d.readyAt).length;
  const allShownReady = shown.length > 0 && ready === shown.length;
  // Everything of mine still to get ready — one tap for a person who looks after several things.
  const mineOpen = b.duties.filter((d) => d.mine && d.can && !d.readyAt).map((d) => d.role);
  if (!b.duties.length) return null;
  return (
    <div className={cx('flex flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {(ownOnly ? allShownReady : b.allReady) ? (
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-accent-row px-2.5 text-12 font-semibold text-accent-ink">
            <Icon name="check" size={12} strokeWidth={2.6} />
            {ownOnly ? 'Your part is ready' : 'Hall ready'}
          </span>
        ) : (
          <span className="num text-12 font-medium text-ink-2">
            {ownOnly ? `Your task${shown.length === 1 ? '' : 's'} · ready by ${t12(b.readyTime)}` : `${ready} of ${shown.length} ready · by ${t12(b.readyTime)}`}
          </span>
        )}
        {!ownOnly && (
          <span className="flex h-1.5 min-w-[80px] max-w-[160px] flex-1 overflow-hidden rounded-full bg-shell" aria-hidden="true">
            <span className="block h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(ready / shown.length) * 100}%` }} />
          </span>
        )}
        {canNote && (
          <Button size="sm" icon="mail" className={mineOpen.length > 1 ? undefined : 'ml-auto'} onClick={() => setNote({ roles: [], who: 'everyone getting the hall ready' })}>
            Message the team
          </Button>
        )}
        {mineOpen.length > 1 && !b.over && (
          <Button
            size="sm"
            variant="primary"
            icon="check"
            className="ml-auto"
            loading={mark.isPending && (mark.variables?.roles.length ?? 0) > 1}
            onClick={() => mark.mutate({ roles: mineOpen, step: 'ready' })}
          >
            Mark all mine ready ({mineOpen.length})
          </Button>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-line bg-white">
        {list.map((d) => (
          <DutyRow
            key={d.role}
            d={d}
            b={b}
            started={started}
            busy={mark.isPending && mark.variables?.roles.length === 1 && mark.variables.roles[0] === d.role}
            onMark={(step, undo) => mark.mutate({ roles: [d.role], step, undo })}
            onNote={canNote ? () => setNote({ roles: [d.role], who: d.people.length ? d.people.join(', ') : `the in-charge (for ${d.label.toLowerCase()})` }) : undefined}
          />
        ))}
      </ul>
      {note && <NoteDialog b={b} roles={note.roles} who={note.who} onClose={() => setNote(null)} />}
    </div>
  );
}

/** Whether this person can send the hall's team a note: their own booking, booked or waiting for approval, not over. */
export const canNoteTeam = (b: Booking) => b.mine && (b.status === 'CONFIRMED' || b.status === 'PENDING') && !b.over;

/** Write the note and send it to the people of the jobs picked (or everyone on the team). */
export function NoteDialog({ b, roles, who, onClose }: { b: Booking; roles: string[]; who: string; onClose: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () => api.post<{ sent: number }>(`/hall/bookings/${b.id}/note`, { roles, message: text.trim() }),
    onSuccess: (r) => (toast({ message: `Note sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}` }), onClose()),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Send a note"
      description={`To ${who} · ${b.title}, ${b.hall.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon="mail" loading={send.isPending} disabled={text.trim().length < 2} onClick={() => send.mutate()}>
            Send note
          </Button>
        </>
      }
    >
      <Textarea autoFocus rows={4} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Please keep 20 extra chairs near the stage" aria-label="Note" />
      <span className="mt-1 block text-right text-115 text-ink-4">{text.length} / 500</span>
    </Dialog>
  );
}

function DutyRow({ d, b, started, busy, onMark, onNote }: { d: Duty; b: Booking; started: boolean; busy: boolean; onMark: (step: 'ready' | 'done', undo?: boolean) => void; onNote?: () => void }) {
  const r = thingOf(d.role);
  const tint = tintOfThing(d.role);
  const tz = useMe().data?.college?.timezone;
  const at = (iso: string) => t12(nowIn(tz, iso).time);
  const late = !d.readyAt && started;
  return (
    <li className={cx('flex flex-col gap-2 px-3 py-2.5', d.mine && 'bg-accent-sel')}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-9" style={{ background: tint.bg, color: tint.ink }} aria-hidden="true">
          {r && <Icon d={r.icon} size={15} />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <b className="text-13 font-semibold text-ink">{d.label}</b>
            {d.mine && <span className="rounded-full bg-accent-row px-1.5 text-115 font-medium text-accent-ink">You</span>}
            <span className={cx('truncate text-12', d.people.length ? 'text-ink-3' : 'text-warn-text')}>
              {d.people.length ? d.people.join(', ') : 'Nobody looks after this — the in-charge sees to it'}
            </span>
          </span>
          <span className="text-13 text-ink-2">{d.before}</span>
          <span className={cx('num text-12', late ? 'font-medium text-danger' : 'text-ink-3')}>{d.readyAt ? '' : late ? 'Not marked ready — it has started' : `Ready by ${t12(b.readyTime)}`}</span>
          {onNote && (
            <button type="button" onClick={onNote} className="mt-0.5 inline-flex w-fit items-center gap-1 text-12 font-medium text-link hover:underline">
              <Icon name="mail" size={12} />
              Send note
            </button>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {d.readyAt ? (
            <>
              <span className="inline-flex h-7 items-center gap-1 rounded-full bg-accent-row px-2.5 text-12 font-semibold text-accent-ink">
                <Icon name="check" size={12} strokeWidth={2.6} />
                Ready
              </span>
              <span className="num text-115 text-ink-4">
                {at(d.readyAt)}
                {d.readyBy ? ` · ${d.readyBy}` : ''}
                {d.can && !b.over && (
                  <button type="button" onClick={() => onMark('ready', true)} className="ml-1.5 text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                    Undo
                  </button>
                )}
              </span>
            </>
          ) : d.can && !b.over ? (
            <Button size="sm" variant={d.mine ? 'primary' : 'default'} icon="check" loading={busy} onClick={() => onMark('ready')}>
              Mark ready
            </Button>
          ) : (
            <span className={cx('inline-flex h-7 items-center rounded-full px-2.5 text-12 font-medium', late ? 'bg-danger-wash text-danger' : 'bg-warn-wash text-warn-text')}>
              {late ? 'Not ready' : 'Waiting'}
            </span>
          )}
        </div>
      </div>
      {d.after && (
        <div className="ml-11 flex flex-wrap items-center justify-between gap-2 rounded-8 bg-subtle px-2.5 py-1.5">
          <span className="text-12 text-ink-2">After: {d.after}</span>
          {d.doneAt ? (
            <span className="num inline-flex items-center gap-1 text-12 font-medium text-accent-ink">
              <Icon name="check" size={12} strokeWidth={2.6} />
              {d.afterLabel} · {at(d.doneAt)}
              {d.doneBy ? ` · ${d.doneBy}` : ''}
              {d.can && (
                <button type="button" onClick={() => onMark('done', true)} className="ml-1 font-normal text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                  Undo
                </button>
              )}
            </span>
          ) : d.can && started ? (
            <Button size="sm" icon="check" loading={busy} onClick={() => onMark('done')}>
              {d.afterLabel}
            </Button>
          ) : (
            <span className="text-12 text-ink-4">{started ? 'Not yet' : 'After the event'}</span>
          )}
        </div>
      )}
    </li>
  );
}
