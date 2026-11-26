'use client';

/** Hall booking visuals: a hall's cover, its seat picture, its slots as seats, status pills and the booking ticket. */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { contactLine, dayParts, facility, kindLabel, need, span, STATUS, SWAP, t12, tShort, type Booking, type BookingStatus, type Cell, type Slot, type StepState } from '@/lib/hall';

const KIND_TINT: Record<string, { from: string; to: string; ink: string; icon: string }> = {
  SEMINAR: { from: '#E6F2EF', to: '#F6FAF9', ink: '#1D5D52', icon: 'M3 18h18M5 18v-5h14v5M8 13V8l4-3 4 3v5' },
  AUDITORIUM: { from: '#EEE8F7', to: '#F8F6FB', ink: '#5B3F8C', icon: 'M2 20h20M4 20v-6a8 8 0 0 1 16 0v6M8 20v-4M12 20v-4M16 20v-4' },
  LAB: { from: '#E7EEF8', to: '#F6F8FC', ink: '#2D5287', icon: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3' },
  CONFERENCE: { from: '#F7EEE3', to: '#FBF8F3', ink: '#8A5A1E', icon: 'M4 14h16M6 14v6M18 14v6M7 10a2 2 0 1 0 0-.01M12 10a2 2 0 1 0 0-.01M17 10a2 2 0 1 0 0-.01' },
  CLASSROOM: { from: '#EAF3E5', to: '#F7FAF5', ink: '#3E6B2A', icon: 'M3 4h18v12H3zM8 20h8M12 16v4' },
  OTHER: { from: '#EEEFF1', to: '#F8F8F9', ink: '#4A4E55', icon: 'M5 21V3h14v18M2 21h20' },
};
export const tintOf = (kind: string) => KIND_TINT[kind] ?? KIND_TINT.OTHER!;

/** Stock photos (Unsplash) a hall shows until its own photo is added — picked by its kind, and by its name when a kind has several. */
const U = (id: string, w = 900) => `https://images.unsplash.com/photo-${id}?w=${w}&q=75&auto=format&fit=crop`;
const STOCK: Record<string, string[]> = {
  AUDITORIUM: ['1505373877841-8d25f7d46678'],
  SEMINAR: ['1524178232363-1fb2b075b655'],
  LAB: ['1519389950473-47ba0277781c', '1522071820081-009f0129c71c'],
  CONFERENCE: ['1431540015161-0bf868a2d407'],
  CLASSROOM: ['1580582932707-520aed937b7b'],
  OTHER: ['1517457373958-b7bdd4587205'],
};
export const stockPhoto = (kind: string, name: string, w?: number) => {
  const list = STOCK[kind] ?? STOCK.OTHER!;
  const h = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  return U(list[h % list.length]!, w);
};

/** The hall's photo — or a stock photo of its kind. */
export function HallCover({ name, kind, photoUrl, className, big }: { name: string; kind: string; photoUrl: string | null; className?: string; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = photoUrl ?? (broken ? null : stockPhoto(kind, name));
  if (src) return <img src={src} alt={name} loading="lazy" onError={() => setBroken(true)} className={cx('h-full w-full object-cover', className)} />;
  const t = tintOf(kind);
  return (
    <div
      className={cx('relative flex h-full w-full items-center justify-center overflow-hidden', className)}
      style={{ background: `linear-gradient(135deg, ${t.from}, ${t.to})` }}
      role="img"
      aria-label={`${name} — ${kindLabel(kind)}`}
    >
      <span className="absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-40" style={{ background: t.from }} aria-hidden="true" />
      <Icon d={t.icon} size={big ? 46 : 30} style={{ color: t.ink }} strokeWidth={1.4} />
    </div>
  );
}

/** Facility icons in a row (hover for the name). */
export function Facilities({ list, max = 6, className }: { list: string[]; max?: number; className?: string }) {
  const shown = list.slice(0, max);
  return (
    <span className={cx('flex flex-wrap items-center gap-1', className)}>
      {shown.map((f) => {
        const x = facility(f);
        return x ? (
          <span key={f} title={x.label} className="inline-flex h-6 w-6 items-center justify-center rounded-6 bg-shell text-ink-3">
            <Icon d={x.icon} size={13} />
            <span className="sr-only">{x.label}</span>
          </span>
        ) : null;
      })}
      {list.length > max && <span className="num text-115 text-ink-4">+{list.length - max}</span>}
    </span>
  );
}

/**
 * The hall seen from the back: a stage and its seats. As the number of people grows, seats fill from the front;
 * past the capacity they turn red. Big halls draw one dot for a few seats.
 */
export function SeatMap({ capacity, people, kind, className }: { capacity: number; people: number; kind: string; className?: string }) {
  const per = capacity > 240 ? Math.ceil(capacity / 240) : 1;
  const dots = Math.ceil(capacity / per);
  const cols = Math.min(24, Math.max(8, Math.round(Math.sqrt(dots * 2.4) / 2) * 2));
  const rows = Math.ceil(dots / cols);
  const W = 360;
  const gap = 10; // aisle
  const cell = Math.min(15, (W - 40 - gap) / cols);
  const r = Math.max(2.4, cell * 0.33);
  const top = 46;
  const H = top + rows * cell + 18;
  const filled = Math.min(dots, Math.ceil(people / per));
  const over = people > capacity;
  const x0 = (W - (cols * cell + gap)) / 2;
  const t = tintOf(kind);
  return (
    <figure className={cx('flex flex-col items-center gap-1.5', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[440px]" role="img" aria-label={`${capacity} seats, ${people} people`}>
        <defs>
          <linearGradient id="stage" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={t.ink} stopOpacity="0.9" />
            <stop offset="1" stopColor={t.ink} stopOpacity="0.65" />
          </linearGradient>
        </defs>
        <path d={`M ${W * 0.2} 30 Q ${W / 2} 6 ${W * 0.8} 30 L ${W * 0.8} 34 L ${W * 0.2} 34 Z`} fill="url(#stage)" />
        <text x={W / 2} y={26} textAnchor="middle" fontSize="8.5" fontWeight="600" letterSpacing="2.5" fill="#fff">
          STAGE
        </text>
        {Array.from({ length: dots }, (_, i) => {
          const row = Math.floor(i / cols);
          const col = i % cols;
          const x = x0 + col * cell + (col >= cols / 2 ? gap : 0) + cell / 2;
          const y = top + row * cell + cell / 2;
          const on = i < filled;
          return <circle key={i} cx={x} cy={y} r={r} fill={on ? (over ? '#C2412D' : '#1D5D52') : '#E4E5E8'} style={{ transition: 'fill .25s ease', transitionDelay: `${Math.min(i, 120) * 2}ms` }} />;
        })}
      </svg>
      <figcaption className={cx('num text-12', over ? 'font-medium text-danger' : 'text-ink-3')}>
        {over ? `${people} people — ${people - capacity} more than its ${capacity} seats` : `${people ? `${people} of ` : ''}${capacity} seats${per > 1 ? ` · one dot = ${per} seats` : ''}`}
      </figcaption>
    </figure>
  );
}

/**
 * Seat colours — one meaning each, the same everywhere (seats, a hall's week, the schedule, legends): free = white ·
 * your pick = teal · you booked = blue · booked by someone = rose · waiting for approval = amber (dashed) · asked to
 * move = violet (dashed) · completed = slate · over / not open yet = faint · closed = hatched.
 */
export const TONE = {
  free: 'border-control bg-white text-ink',
  picked: 'border-accent bg-accent text-white shadow-[0_6px_14px_-8px_rgba(29,93,82,.8)]',
  pickedAsk: 'border-ask bg-ask text-white shadow-[0_6px_14px_-8px_rgba(91,63,140,.8)]',
  mine: 'border-[#7FA6EC] bg-[#DCE7FD] text-[#1D4ED8]',
  booked: 'border-[#E9A39A] bg-[#FBE2DF] text-[#A42D22]',
  pending: 'border-dashed border-[#D9A24A] bg-[#FBEDD3] text-warn-text',
  asking: 'border-dashed border-[#B9A1DE] bg-[#EDE4F8] text-ask',
  done: 'border-[#CBD1DA] bg-[#E8EBEF] text-[#4B5563]',
  event: 'border-dashed border-[#E9A39A] bg-[#FDEDEB] text-[#A42D22]',
  heldMine: 'border-dashed border-[#7FA6EC] bg-[#EEF3FE] text-[#1D4ED8]',
  past: 'border-transparent bg-subtle text-ink-5',
  later: 'border-transparent bg-subtle text-ink-4',
  closed: 'border-transparent text-ink-4',
} as const;
export type Tone = keyof typeof TONE;
export const HATCH: CSSProperties = { backgroundImage: 'repeating-linear-gradient(135deg, #F1F1F3 0 6px, #F8F8F9 6px 12px)' };

/** What a seat is, as a colour (see TONE). */
export function toneOf(c: Cell): Tone {
  if (c.booking && c.over) return 'done';
  if (c.booking?.status === 'ASKING' || c.ask?.mine || (c.ask && c.booking?.mine)) return 'asking';
  if (c.state === 'booked') return c.booking?.mine ? 'mine' : 'booked';
  // Held by an academic-calendar event (holiday, college event …) — shown as taken; an ask request can still ask. The
  // one who added it sees it as theirs (still free for them to book).
  if (c.state === 'free' && c.event) return c.event.mine ? 'heldMine' : 'event';
  return c.state;
}

/** The seat colours, explained (Book a hall, a hall's details). */
export function SeatLegend({ hint, compact, className }: { hint?: boolean; compact?: boolean; className?: string }) {
  const items: Array<[Tone, string]> = [
    ['free', 'Free'],
    ['picked', 'Your pick'],
    ['mine', 'You booked'],
    ['booked', 'Booked'],
    ['pending', 'Waiting for approval'],
    ['asking', 'Asked to move'],
    ['event', 'Academic event'],
    ['heldMine', 'Held by you'],
    ['done', 'Completed'],
    ['closed', 'Closed'],
  ];
  return (
    <div className={cx('flex flex-wrap items-center text-ink-2', compact ? 'gap-x-3 gap-y-1 text-11' : 'gap-x-3.5 gap-y-1.5 text-12', className)}>
      {items.map(([t, label]) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cx('rounded-5 border shadow-none!', compact ? 'h-3 w-4' : 'h-4 w-5', TONE[t])} style={t === 'closed' ? HATCH : undefined} />
          {label}
        </span>
      ))}
      {hint && (
        <span className={cx('inline-flex items-center gap-1.5 font-medium text-ask', compact ? 'ml-auto' : 'basis-full')}>
          <Icon d={SWAP} size={13} />
          {compact ? 'Tap a booked slot to ask to move' : 'Urgent? Tap a booked slot to ask its booker to move.'}
        </span>
      )}
    </div>
  );
}

/** Someone else's booking (booked or waiting) that nobody has asked to move yet — you can ask its booker to move. */
export const askable = (c: Cell) => !c.over && (c.state === 'booked' || c.state === 'pending') && !!c.booking && !c.booking.mine && c.booking.status !== 'ASKING' && !c.booking.asked && !c.ask;

/** What a seat says: Free, Booked, Yours, Requested, Held … (`on` = picked; `ask` = someone else's, picked to ask). */
function wordOf(c: Cell, on: boolean, ask: boolean, labels?: Record<string, string>) {
  if (on) return ask ? 'Request' : 'Picked';
  if (labels?.[c.slotId]) return labels[c.slotId]!;
  const held = c.booking?.status === 'ASKING';
  const asked = !!c.ask || !!c.booking?.asked;
  if (c.booking && c.over) return 'Completed';
  if (held) return c.booking?.mine ? 'Your ask' : 'Held';
  if (c.state === 'free' && c.event) return c.event.mine ? `Yours · ${c.event.title}` : c.event.title;
  if (c.state === 'free') return 'Free';
  if (c.state === 'booked' || c.state === 'pending') {
    if (c.booking?.mine) return asked ? 'Asked' : c.state === 'booked' ? 'Yours' : 'Your request';
    return c.ask?.mine ? 'You asked' : c.state === 'booked' ? 'Booked' : 'Requested';
  }
  return c.state === 'closed' ? 'Closed' : c.state === 'later' ? 'Not yet' : 'Over';
}

/**
 * One hall's day as seats: tap a free slot, then another to take the ones between. Breaks show as a gap. With `canAsk`,
 * someone else's booked slots can be picked too (to ask them to move). `pickable` / `labels` let a caller decide
 * which seats can be picked and what they say (moving a booking). With `group`, the back-to-back slots of one booking
 * show as one block (time span, who booked it); tapping someone else's block picks all of it (`onPickRange`).
 */
export function SlotSeats({
  cells,
  slots,
  picked,
  onPick,
  onPickRange,
  disabled,
  dense,
  canAsk,
  pickable,
  labels,
  group,
  ticks,
}: {
  cells: Cell[];
  slots: Slot[];
  picked?: [number, number] | null;
  onPick?: (i: number) => void;
  onPickRange?: (from: number, to: number) => void;
  disabled?: boolean;
  dense?: boolean;
  canAsk?: boolean;
  pickable?: (c: Cell, i: number) => boolean;
  labels?: Record<string, string>;
  group?: boolean;
  /** Custom: a checkbox on each session — `on` the ticked ones, `can` the ones that may be ticked; a tap ticks. */
  ticks?: { on: number[]; can: (c: Cell) => boolean; onTick: (i: number) => void };
}) {
  const out: ReactNode[] = [];
  const size = (n: number): CSSProperties | undefined =>
    n > 1 ? (dense ? { width: n * 64 + (n - 1) * 6 } : { flexGrow: n, minWidth: n * 62 + (n - 1) * 6, maxWidth: n * 74 + (n - 1) * 6 }) : undefined;
  for (let i = 0; i < cells.length; ) {
    const c = cells[i]!;
    const prev = slots[i - 1];
    if (prev && prev.endsAt !== c.startsAt)
      out.push(
        <span key={`gap-${i}`} title={`Break ${t12(prev.endsAt)} – ${t12(c.startsAt)}`} className="flex w-2 shrink-0 items-center justify-center self-stretch" aria-hidden="true">
          <span className="h-6 w-px bg-line" />
        </span>,
      );
    // One booking's back-to-back slots → one block.
    let j = i;
    if (group && c.booking && !labels?.[c.slotId]) while (j + 1 < cells.length && cells[j + 1]!.booking?.id === c.booking.id) j++;
    // An academic-calendar event's back-to-back slots → one block too.
    else if (group && c.state === 'free' && c.event && !labels?.[c.slotId]) while (j + 1 < cells.length && cells[j + 1]!.state === 'free' && cells[j + 1]!.event?.title === c.event.title) j++;
    const run = cells.slice(i, j + 1);
    const n = run.length;
    // This block's own first seat — `i` moves on to the next block before a click runs.
    const seat = i;
    const tickOn = !!ticks && n === 1 && ticks.on.includes(i);
    const tickCan = !!ticks && n === 1 && ticks.can(c);
    const on = ticks ? tickOn : !!picked && picked[0] <= j && picked[1] >= i;
    const firstAsk = canAsk ? run.findIndex(askable) : -1;
    const ask = firstAsk >= 0;
    const lead = run.find((x) => !x.over) ?? c;
    const asked = !!lead.ask || !!lead.booking?.asked;
    const kind: Tone = on ? (ask ? 'pickedAsk' : 'picked') : labels?.[c.slotId] && pickable?.(c, i) ? 'free' : toneOf(lead);
    let word = wordOf(lead, on, ask, labels);
    if (on && n > 1) {
      const got = Math.min(j, picked![1]) - Math.max(i, picked![0]) + 1;
      if (got < n) word = `${word} · ${got} of ${n}`;
    }
    const b = c.booking;
    const by = b && !b.mine && b.by ? `${b.by}${b.dept ? ` (${b.dept})` : ''}` : '';
    const who = b && b.title !== 'Booked' ? ` — ${b.title}${b.by ? ` · ${b.by}${b.dept ? ` (${b.dept})` : ''}` : ''}` : '';
    const from = run[0]!.startsAt;
    const to = run[n - 1]!.endsAt;
    const ev = !on && lead.state === 'free' ? lead.event : undefined;
    const held = !ev
      ? ''
      : ev.mine
        ? ` · you hold it for “${ev.title}” on the academic calendar — it’s yours (see My bookings)`
        : ev.yours
          ? ` · held for “${ev.title}” on the academic calendar${ev.by ? ` by ${ev.by}` : ''} — you may book it`
          : ` · held for “${ev.title}” on the academic calendar${ev.by ? ` by ${ev.by}` : ''} — tap to send ${ev.by ? 'them' : 'its approver'} an ask request`;
    const tip = `${span(from, to)}${n > 1 ? ` · ${n} sessions` : ''} · ${word}${who}${held}${ask && !disabled ? ' · tap to send an ask request (ask them to move)' : ''}${asked && b?.mine ? ' · someone asked you to move it' : ''}`;
    const clickable = ticks ? !disabled && (tickOn || tickCan) : !disabled && (on || (pickable ? pickable(c, i) : (c.state === 'free' && !c.event?.mine) || ask));
    // `i` moves on to the next block below — the click needs this block's own first seat.
    const at = i + Math.max(0, firstAsk);
    const pick = () => {
      if (!clickable) return;
      if (ticks) return ticks.onTick(seat);
      if (n > 1 && onPickRange) onPickRange(at, j);
      else onPick?.(at);
    };
    out.push(
      <button
        key={c.slotId}
        type="button"
        disabled={!clickable}
        aria-pressed={ticks ? undefined : on}
        role={ticks ? 'checkbox' : undefined}
        aria-checked={ticks ? tickOn : undefined}
        title={tip}
        aria-label={tip}
        onClick={pick}
        style={{ ...(kind === 'closed' ? HATCH : {}), ...size(n) }}
        className={cx(
          'relative flex shrink-0 flex-col items-center justify-center rounded-9 border text-center transition-all duration-150 disabled:cursor-default',
          n > 1 ? (dense ? 'h-11 px-2' : 'h-[52px] px-2.5') : dense ? 'h-11 w-[64px]' : 'h-[52px] min-w-[62px] max-w-[74px] flex-1',
          TONE[kind],
          clickable && !on && (ask ? 'cursor-pointer hover:border-ask-line hover:bg-ask-wash hover:text-ask' : 'cursor-pointer hover:border-accent hover:bg-accent-row/50'),
          on && 'cursor-pointer',
          on && n === 1 && 'scale-[1.03]',
          ticks && (tickCan || tickOn) && 'pl-[18px]',
        )}
      >
        {asked && !on && <span aria-hidden="true" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-ask" />}
        {ticks && (tickCan || tickOn) && (
          <span aria-hidden="true" className={cx('absolute left-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border-[1.5px]', tickOn ? 'border-white bg-white text-accent' : 'border-check bg-white')}>
            {tickOn && (
              <svg viewBox="0 0 12 12" width="9" height="9">
                <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
        )}
        <span className={cx('num max-w-full truncate leading-tight', dense ? 'text-12' : 'text-13', on || kind === 'free' ? 'font-semibold' : 'font-medium')}>
          {n > 1 ? `${tShort(from)} – ${tShort(to)}` : tShort(c.startsAt)}
        </span>
        <span className={cx('max-w-full truncate leading-tight', dense ? 'text-[10.5px]' : 'text-115', on ? 'text-white/85' : 'opacity-80')}>
          {word}
          {n > 1 && by ? ` · ${by}` : ''}
        </span>
      </button>,
    );
    i = j + 1;
  }
  return <div className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5 [scrollbar-color:var(--color-card)_transparent] [scrollbar-width:thin]">{out}</div>;
}

const STEP_TONE: Record<StepState, string> = {
  WAITING: 'border-line bg-white text-ink-2',
  CURRENT: 'border-[#E3B66B] bg-warn-wash text-warn-text',
  APPROVED: 'border-accent-soft bg-accent-row text-accent-ink',
  SKIPPED: 'border-dashed border-line text-ink-4',
  REJECTED: 'border-[#F0B4AD] bg-danger-wash text-danger',
};
/**
 * A request's approval steps in a row: 1 HOD · CSE ✓ → 2 Principal (its turn, amber) → … Skipped steps are struck
 * through (hover says why). `you` marks the step that waits on the viewer.
 */
export function ApprovalChain({
  steps,
  you,
  className,
}: {
  steps: Array<{ label: string; names: string[]; state: StepState; why?: string | null; by?: string | null }>;
  you?: boolean;
  className?: string;
}) {
  let n = 0;
  return (
    <ol className={cx('flex flex-wrap items-center gap-x-1 gap-y-1', className)} aria-label="Approval steps">
      {steps.map((s, i) => {
        const skipped = s.state === 'SKIPPED';
        if (!skipped) n++;
        const who = s.state === 'APPROVED' || s.state === 'REJECTED' ? s.by : s.names.length === 1 ? s.names[0] : s.names.length ? `${s.names[0]} +${s.names.length - 1}` : null;
        return (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <Icon name="chevRight" size={12} className="text-ink-4" />}
            <span title={skipped ? (s.why ?? 'Skipped') : s.names.join(', ')} className={cx('inline-flex h-6 max-w-[320px] items-center gap-1 rounded-full border px-2 text-115', STEP_TONE[s.state])}>
              {s.state === 'APPROVED' ? (
                <Icon name="check" size={11} strokeWidth={3} />
              ) : s.state === 'REJECTED' ? (
                <Icon name="x" size={11} strokeWidth={3} />
              ) : (
                !skipped && <span className="num font-semibold">{n}</span>
              )}
              <span className={cx('shrink-0 font-medium', skipped && 'line-through')}>{s.label}</span>
              {!skipped && who && <span className="truncate opacity-80">· {s.state === 'CURRENT' && you ? 'you' : who}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function StatusPill({ status, over, className }: { status: BookingStatus; over?: boolean; className?: string }) {
  const s = over && status === 'CONFIRMED' ? { label: 'Completed', cls: 'bg-[#EEF0F3] text-[#5B6472]' } : STATUS[status];
  return <span className={cx('inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-12 font-medium', s.cls, className)}>{s.label}</span>;
}

/** Big date block: "16 / OCT / Thu". */
export function DateBlock({ date, dim, className }: { date: string; dim?: boolean; className?: string }) {
  const p = dayParts(date);
  return (
    <span
      className={cx(
        'flex w-[54px] shrink-0 flex-col items-center justify-center rounded-10 border py-1.5 leading-none',
        dim ? 'border-line bg-subtle text-ink-3' : 'border-line bg-white text-ink',
        className,
      )}
    >
      <span className="text-[10.5px] font-semibold uppercase tracking-[.08em] text-ink-4">{p.mon}</span>
      <span className="num mt-0.5 text-[21px] font-semibold tracking-[-.02em]">{p.day}</span>
      <span className="mt-0.5 text-[10.5px] text-ink-4">{p.wd}</span>
    </span>
  );
}

/** The booking as a ticket: a date stub with its code, then the hall, time, event and who's told. */
export function Ticket({ b, className }: { b: Booking; className?: string }) {
  const p = dayParts(b.date);
  const cut =
    'radial-gradient(circle at 0 0, transparent 9px, #fff 9.5px) top left / 100% 51% no-repeat, radial-gradient(circle at 0 100%, transparent 9px, #fff 9.5px) bottom left / 100% 51% no-repeat';
  return (
    <div className={cx('flex overflow-hidden rounded-14 shadow-[0_1px_2px_rgba(23,24,27,.06),0_18px_40px_-28px_rgba(23,24,27,.45)] max-[560px]:flex-col', className)}>
      <div className="relative flex w-[132px] shrink-0 flex-col items-center justify-center gap-1 bg-ink px-3 py-5 text-white max-[560px]:w-full max-[560px]:flex-row max-[560px]:justify-between max-[560px]:px-5 max-[560px]:py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-white/60">{p.wd}</span>
        <span className="num text-[34px] font-semibold leading-none tracking-[-.03em]">{p.day}</span>
        <span className="text-12 font-medium uppercase tracking-[.12em] text-white/80">
          {p.mon} {p.year}
        </span>
        <span className="num mt-2 rounded-6 bg-white/10 px-2 py-1 text-[11px] font-semibold tracking-[.12em] max-[560px]:mt-0">{b.code}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 bg-white py-4 pl-6 pr-5 max-[560px]:pl-5" style={{ background: cut }}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <b className="truncate text-15 font-semibold text-ink">{b.hall.name}</b>
            <span className="truncate text-12 text-ink-3">{[kindLabel(b.hall.kind), b.hall.building, b.hall.floor].filter(Boolean).join(' · ')}</span>
          </div>
          <StatusPill status={b.status} over={b.over} />
        </div>
        <div className="grid grid-cols-3 gap-3 border-y border-dashed border-line py-3 max-[560px]:grid-cols-2">
          <TicketFact label="Time" value={span(b.startsAt, b.endsAt)} />
          <TicketFact label="Slots" value={String(b.slotCount)} />
          <TicketFact label="People" value={`${b.attendees} / ${b.hall.capacity}`} />
        </div>
        <div className="flex flex-col gap-1">
          <b className="text-14 font-semibold text-ink">{b.title}</b>
          {b.purpose && <span className="text-12 text-ink-3">{b.purpose}</span>}
        </div>
        {b.needs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {b.needs.map((n) => {
              const x = need(n);
              return (
                <span key={n} className="inline-flex h-6 items-center gap-1 rounded-full bg-shell pl-2 pr-2.5 text-12 text-ink-2">
                  {x && <Icon d={x.icon} size={12} />}
                  {x?.label ?? n}
                </span>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-ink-3">
          <span>
            {b.ask && !['MOVED', 'GAVE_UP', 'FREED'].includes(b.ask.outcome ?? '') ? 'Asked by' : 'Booked by'} <b className="font-medium text-ink-2">{b.bookedBy.name}</b>
            {b.bookedBy.department && ` · ${b.bookedBy.department}`}
          </span>
          {b.contacts.map((c, i) => (
            <span key={i} className="num">
              {contactLine(c)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function TicketFact({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[10.5px] font-semibold uppercase tracking-[.1em] text-ink-4">{label}</span>
      <span className="num truncate text-13 font-semibold text-ink">{value}</span>
    </span>
  );
}
