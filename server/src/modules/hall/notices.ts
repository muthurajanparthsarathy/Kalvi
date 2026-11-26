/**
 * Hall booking notices. In-app always (email too when the college turns it on in Manage halls → Notices):
 *  - booked (instantly or approved) → the booker, and the hall's team (in-charge, cleaning, electrical / AV when it
 *    needs power or sound, security for evenings / weekends);
 *  - a request → whoever approves the hall; rejected / expired → the booker; cancelled → the team (and the booker when
 *    someone else cancelled);
 *  - the day before (at the college's reminder time) → the team and the booker, one notice each for all of tomorrow;
 *  - an ask to move → the booker asked; their answer (moved / gave it up / can't) → the asker; moved → the team;
 *  - getting it ready: each team notice says the person's task; every job ready → the booker and the in-charge
 *    ("Hall ready ✓"); an hour before the start, jobs not ready yet → the in-charge and those jobs' people.
 * The scan runs every 15 minutes (manifest schedule); it also lets requests nobody decided — and asks nobody
 * answered — in time expire.
 */
import { prisma } from '../../db/prisma.js';
import { enabledModules } from '../../core/permissions/access.js';
import { notify } from '../../core/notifications.js';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { sendSimpleEmail } from '../../services/emails.js';
import {
  addDays,
  addMinutes,
  contactsOf,
  contactsText,
  dayLabel,
  dutyOf,
  expandTeam,
  isDuty,
  isoOf,
  jobsFor,
  localNow,
  readyTime,
  settingsOf,
  span,
  t12,
  teamFor,
  timezoneOf,
  uncovered,
  vocabOf,
  type HallVocab,
} from './common.js';

type Person = { id: string; name: string; email: string; status: string; deletedAt: Date | null };
export type NoticeBooking = {
  id: string;
  collegeId: string;
  code: string;
  date: Date;
  startsAt: string;
  endsAt: string;
  title: string;
  attendees: number;
  needs: string[];
  contactName: string | null;
  contactPhone: string | null;
  contacts: unknown;
  status: string;
  decisionNote: string | null;
  cancelNote: string | null;
  /** Who approved its steps, who made the final decision, who it waits on now, who cancelled it. */
  deciderIds?: string[];
  decidedById?: string | null;
  approverIds?: string[];
  cancelledById?: string | null;
  bookedBy: Person & { department: { code: string } | null };
  hall: { id: string; name: string; building: string | null; team: Array<{ role: string; user: Person }> };
};
export const NOTICE_INCLUDE = {
  bookedBy: { select: { id: true, name: true, email: true, status: true, deletedAt: true, department: { select: { code: true } } } },
  hall: { select: { id: true, name: true, building: true, team: { select: { role: true, user: { select: { id: true, name: true, email: true, status: true, deletedAt: true } } } } } },
} as const;

const live = (p: Person) => !p.deletedAt && p.status !== 'DISABLED';
/** "CSE Seminar Hall · Thu 16 Oct · 10:00 AM – 12:15 PM" */
export const where = (b: NoticeBooking) => `${b.hall.name} · ${dayLabel(isoOf(b.date))} · ${span(b.startsAt, b.endsAt)}`;
const facts = (b: NoticeBooking, v: HallVocab) =>
  [
    `${b.title} · ${b.attendees} people`,
    b.needs.length ? `Needs: ${b.needs.map((n) => v.needLabel(n)).join(', ')}` : null,
    `Booked by ${b.bookedBy.name}${b.bookedBy.department ? ` (${b.bookedBy.department.code})` : ''}`,
    contactsOf(b).length ? `Contact: ${contactsText(contactsOf(b))}` : null,
  ].filter(Boolean) as string[];

/** A team member's tasks for a booking, in words — the in-charge also gets what nobody looks after. */
function tasksOf(b: NoticeBooking, roles: string[], v: HallVocab) {
  const things = roles.filter(isDuty);
  if (roles.includes('INCHARGE')) for (const x of uncovered(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: isoOf(b.date) })) if (!things.includes(x)) things.push(x);
  return things.map((r) => dutyOf(r, b, v.thingInfo(r)).before);
}

/** The hall's team members who hear about this booking (one entry per person, with their roles). */
export function teamOf(b: NoticeBooking) {
  const map = new Map<string, { user: Person; roles: string[] }>();
  for (const m of teamFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: isoOf(b.date) })) {
    if (!live(m.user)) continue;
    const cur = map.get(m.user.id) ?? { user: m.user, roles: [] };
    cur.roles.push(m.role);
    map.set(m.user.id, cur);
  }
  return [...map.values()];
}

async function tell(collegeId: string, people: Person[], n: { eventKey: string; title: string; body: string; href: string; subject: string; lines: string[] }) {
  const to = people.filter(live);
  if (!to.length) return;
  await notify({ collegeId, moduleKey: 'hall', userIds: to.map((p) => p.id), eventKey: n.eventKey, title: n.title, body: n.body, href: n.href });
  if (!(await settingsOf(collegeId)).email) return;
  for (const p of to)
    await sendSimpleEmail({
      collegeId,
      userId: p.id,
      to: p.email,
      name: p.name,
      subject: n.subject,
      lines: n.lines,
      template: n.eventKey,
      cta: { label: 'Open', url: `${env.appUrl}${n.href}` },
    }).catch(() => null);
}

/** Booked — instantly or by approval: the booker and the hall's team (`skipBooker` when they hear it another way). */
export async function onConfirmed(b: NoticeBooking, how: 'instant' | 'approved', opts: { skipBooker?: boolean } = {}) {
  const v = await vocabOf(b.collegeId);
  if (!opts.skipBooker)
    await tell(b.collegeId, [b.bookedBy], {
      eventKey: 'hall.booked',
      title: `${how === 'approved' ? 'Approved' : 'Booked'} · ${where(b)}`,
      body: `${b.title} · booking ${b.code}`,
      href: `/hall/bookings?open=${b.id}`,
      subject: `${how === 'approved' ? 'Approved' : 'Booked'}: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
      lines: [`${where(b)} is yours — booking ${b.code}.`, ...facts(b, v)],
    });
  for (const t of teamOf(b)) {
    const tasks = tasksOf(b, t.roles, v);
    const by = t12(readyTime(b.startsAt));
    await tell(b.collegeId, [t.user], {
      eventKey: 'hall.team',
      title: `New booking · ${where(b)}`,
      body: tasks.length ? `Your task: ${tasks.join('; ')} — ready by ${by} · ${facts(b, v)[0]}` : `${facts(b, v).join(' · ')} — you’re told as ${t.roles.map((r) => v.thingLabel(r)).join(', ')}`,
      href: '/hall/duties',
      subject: `New booking: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
      lines: [
        `${where(b)}`,
        ...facts(b, v),
        ...(tasks.length ? [`Your task: ${tasks.join('; ')} — ready by ${by}. Mark it ready in My duties.`] : []),
        `You’re told as ${t.roles.map((r) => v.thingLabel(r)).join(', ')}. You’ll get a reminder the day before.`,
      ],
    });
  }
}

/** Every job is ready: the booker and the hall's in-charge hear it. */
export async function onHallReady(b: NoticeBooking, jobs: string[]) {
  const n = {
    eventKey: 'hall.ready',
    title: `Hall ready ✓ · ${where(b)}`,
    body: `${jobs.join(', ')} — all ready for ${b.title}`,
    subject: `Hall ready: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
    lines: [`${where(b)} is ready for ${b.title}.`, `Ready: ${jobs.join(', ')}.`],
  };
  await tell(b.collegeId, [b.bookedBy], { ...n, href: `/hall/bookings?open=${b.id}` });
  const inCharge = b.hall.team.filter((m) => m.role === 'INCHARGE' && m.user.id !== b.bookedBy.id).map((m) => m.user);
  await tell(b.collegeId, inCharge, { ...n, href: '/hall/duties' });
}

/** A request waiting — whoever approves the hall, and a note to the booker. */
/** A request for approvers — with steps, those of the step it waits on ("Step 2 of 3 · HOD · CSE approved (…)"). */
export async function onRequested(b: NoticeBooking, approvers: Person[], opts: { skipBooker?: boolean; extra?: string; step?: { n: number; of: number; label: string; prev: string | null } } = {}) {
  const v = await vocabOf(b.collegeId);
  const st = opts.step && opts.step.of > 1 ? `Step ${opts.step.n} of ${opts.step.of} (${opts.step.label})${opts.step.prev ? ` — ${opts.step.prev}` : ''}` : null;
  await tell(b.collegeId, approvers, {
    eventKey: 'hall.request',
    title: `Hall request · ${where(b)}`,
    body: [opts.extra, st, ...facts(b, v)].filter(Boolean).join(' · '),
    href: `/hall/approvals?open=${b.id}`,
    subject: `Hall request: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
    lines: [`${b.bookedBy.name} asks for ${where(b)}.`, ...(opts.extra ? [opts.extra] : []), ...(st ? [`${st}. It’s your turn to approve.`] : []), ...facts(b, v)],
  });
  if (opts.skipBooker) return;
  await tell(b.collegeId, [b.bookedBy], {
    eventKey: 'hall.request_sent',
    title: `Request sent · ${where(b)}`,
    body: `Waiting for approval · booking ${b.code}`,
    href: `/hall/bookings?open=${b.id}`,
    subject: `Request sent: ${b.hall.name}`,
    lines: [`Your request for ${where(b)} is waiting for approval.`],
  });
}

/** A step approved, more to go: the booker hears who approved and who has it now. */
export async function onStepApproved(b: NoticeBooking, done: string, next: { label: string; names: string[] }) {
  const now = `${next.label}${next.names.length ? ` (${next.names.slice(0, 2).join(', ')}${next.names.length > 2 ? ' …' : ''})` : ''}`;
  await tell(b.collegeId, [b.bookedBy], {
    eventKey: 'hall.step',
    title: `${done} · ${where(b)}`,
    body: `Now with ${now} · booking ${b.code}`,
    href: `/hall/bookings?open=${b.id}`,
    subject: `Approval moving: ${b.hall.name}`,
    lines: [`Your request for ${where(b)}: ${done}.`, `It’s now with ${now}. You’re told when it’s decided.`],
  });
}

export async function onRejected(b: NoticeBooking) {
  await tell(b.collegeId, [b.bookedBy], {
    eventKey: 'hall.decided',
    title: `Not approved · ${where(b)}`,
    body: b.decisionNote ?? 'Your request wasn’t approved',
    href: `/hall/bookings?open=${b.id}`,
    subject: `Not approved: ${b.hall.name}`,
    lines: [`Your request for ${where(b)} wasn’t approved.`, ...(b.decisionNote ? [`Reason: ${b.decisionNote}`] : [])],
  });
}

/** Cancelled — the team stands down; the booker hears if someone else cancelled it. */
/** Cancelled: the hall's team (no setup needed), the booker (when someone else cancelled), and whoever approved it —
 *  or, while it waited, whoever it waited on — just so they know (nothing to decide). `pending` = it was still waiting. */
export async function onCancelled(b: NoticeBooking, wasConfirmed: boolean, byBooker: boolean, pending = false) {
  if (wasConfirmed)
    await tell(
      b.collegeId,
      teamOf(b).map((t) => t.user),
      {
        eventKey: 'hall.cancelled',
        title: `Cancelled · ${where(b)}`,
        body: `${b.title} — no setup needed`,
        href: '/hall/duties',
        subject: `Cancelled: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
        lines: [`${where(b)} — ${b.title} is cancelled. No setup needed.`],
      },
    );
  if (!byBooker)
    await tell(b.collegeId, [b.bookedBy], {
      eventKey: 'hall.cancelled',
      title: `Your booking was cancelled · ${where(b)}`,
      body: b.cancelNote ?? 'Cancelled by whoever runs the hall',
      href: `/hall/bookings?open=${b.id}`,
      subject: `Cancelled: ${b.hall.name}`,
      lines: [`Your booking ${b.code} for ${where(b)} was cancelled.`, ...(b.cancelNote ? [`Reason: ${b.cancelNote}`] : [])],
    });
  // Approvers (they may have started getting it ready): told, not asked. Not whoever cancelled, nor those told above.
  const toldAlready = new Set([...(wasConfirmed ? teamOf(b).map((t) => t.user.id) : []), b.bookedBy.id]);
  const ids = [...new Set([...(b.deciderIds ?? []), ...(b.decidedById ? [b.decidedById] : []), ...(pending ? (b.approverIds ?? []) : [])])].filter(
    (id) => id !== b.cancelledById && !toldAlready.has(id),
  );
  if (!ids.length) return;
  const [approvers, by] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, status: true, deletedAt: true } }),
    b.cancelledById ? prisma.user.findUnique({ where: { id: b.cancelledById }, select: { name: true } }) : null,
  ]);
  const who = by?.name ?? (byBooker ? b.bookedBy.name : 'whoever runs the hall');
  await tell(b.collegeId, approvers, {
    eventKey: 'hall.cancelled',
    title: `Cancelled · ${where(b)}`,
    body: `${b.title} — cancelled by ${who}${b.cancelNote ? ` · ${b.cancelNote}` : ''}${pending ? ' · nothing to approve now' : ''}`,
    href: `/hall/approvals?open=${b.id}`,
    subject: `Cancelled: ${b.hall.name}, ${dayLabel(isoOf(b.date))}`,
    lines: [`${where(b)} — ${b.title} (booking ${b.code}) was cancelled by ${who}.`, ...(b.cancelNote ? [`Reason: ${b.cancelNote}`] : []), pending ? 'It no longer needs your approval.' : 'No need to keep it ready.'],
  });
}

// ───────────── Asks to move, and moves ─────────────

const who = (p: NoticeBooking['bookedBy']) => `${p.name}${p.department ? ` (${p.department.code})` : ''}`;

/** Someone needs the slots of a booking: its booker is asked to move it. */
export async function onAsked(ask: NoticeBooking, target: NoticeBooking, reason: string) {
  await tell(ask.collegeId, [target.bookedBy], {
    eventKey: 'hall.ask',
    title: `Can you move your booking? · ${where(target)}`,
    body: `${who(ask.bookedBy)} needs ${span(ask.startsAt, ask.endsAt)} — “${reason}”`,
    href: `/hall/bookings?open=${target.id}`,
    subject: `Can you move your booking? ${target.hall.name}, ${dayLabel(isoOf(target.date))}`,
    lines: [
      `${who(ask.bookedBy)} needs ${ask.hall.name} on ${dayLabel(isoOf(ask.date))}, ${span(ask.startsAt, ask.endsAt)} — the time of your booking ${target.code} (${target.title}).`,
      `Why: ${reason}`,
      'You can move your booking to another date or time, give it up, or say you can’t.',
    ],
  });
  await tell(ask.collegeId, [ask.bookedBy], {
    eventKey: 'hall.ask_sent',
    title: `Ask sent · ${where(ask)}`,
    body: `Waiting for ${who(target.bookedBy)} to answer · if they let it go, it’s yours straight away`,
    href: `/hall/bookings?open=${ask.id}`,
    subject: `Ask sent: ${ask.hall.name}, ${dayLabel(isoOf(ask.date))}`,
    lines: [`You asked ${who(target.bookedBy)} to move their booking ${target.code} (${target.title}).`, 'If they move it or give it up, the hall is yours straight away — you’ll be told either way.'],
  });
}

/** The slots an ask waited on are free: they're the asker's now — and the one who let them go gets a confirmation. */
export async function onAskSettled(ask: NoticeBooking, outcome: 'MOVED' | 'GAVE_UP' | 'FREED', byName: string, reply: string | null, giver: { person: Person; href: string } | null) {
  const what = outcome === 'MOVED' ? `${byName} moved theirs` : outcome === 'GAVE_UP' ? `${byName} gave theirs up` : 'The slots are free';
  await tell(ask.collegeId, [ask.bookedBy], {
    eventKey: 'hall.ask_reply',
    title: `${what} — it’s yours · ${where(ask)}`,
    body: reply ? `“${reply}” · booking ${ask.code}` : `${ask.title} · booking ${ask.code}`,
    href: `/hall/bookings?open=${ask.id}`,
    subject: `Booked: ${ask.hall.name}, ${dayLabel(isoOf(ask.date))}`,
    lines: [`${what}. ${where(ask)} is yours — booking ${ask.code}.`, ...(reply ? [`Their note: ${reply}`] : [])],
  });
  if (giver)
    await tell(ask.collegeId, [giver.person], {
      eventKey: 'hall.ask',
      title: outcome === 'MOVED' ? `Moved for ${ask.bookedBy.name} · ${where(ask)} is theirs` : `Given to ${ask.bookedBy.name} · ${where(ask)}`,
      body: `${ask.title} · booking ${ask.code} — ${ask.bookedBy.name} and the hall’s team are told`,
      href: giver.href,
      subject: outcome === 'MOVED' ? `Moved for ${ask.bookedBy.name}` : `Given to ${ask.bookedBy.name}: ${ask.hall.name}`,
      lines: [`${where(ask)} is now ${ask.bookedBy.name}’s (${ask.title}).`, outcome === 'MOVED' ? 'Your booking is at its new time.' : 'Your booking is cancelled.'],
    });
}

export async function onAskDeclined(ask: NoticeBooking, byName: string, note: string | null, decliner?: { person: Person; href: string }) {
  await tell(ask.collegeId, [ask.bookedBy], {
    eventKey: 'hall.ask_reply',
    title: `${byName} can’t move · ${where(ask)}`,
    body: note ? `“${note}”` : 'They need the hall as booked — try another time or hall',
    href: `/hall/bookings?open=${ask.id}`,
    subject: `Can’t move: ${ask.hall.name}, ${dayLabel(isoOf(ask.date))}`,
    lines: [`${byName} can’t move their booking, so ${where(ask)} stays theirs.`, ...(note ? [`Their note: ${note}`] : [])],
  });
  if (decliner)
    await tell(ask.collegeId, [decliner.person], {
      eventKey: 'hall.ask',
      title: `You kept your booking · ${ask.bookedBy.name} is told`,
      body: note ? `Your note: “${note}”` : `${ask.bookedBy.name} asked for ${where(ask)}`,
      href: decliner.href,
      subject: `You kept your booking: ${ask.hall.name}`,
      lines: [`You told ${ask.bookedBy.name} you can’t move your booking.`],
    });
}

export async function onAskWithdrawn(ask: NoticeBooking, target: NoticeBooking) {
  await tell(ask.collegeId, [target.bookedBy], {
    eventKey: 'hall.ask',
    title: `No longer needed · ${where(target)}`,
    body: `${ask.bookedBy.name} took back their ask — your booking stays as it is`,
    href: `/hall/bookings?open=${target.id}`,
    subject: `No longer needed: ${target.hall.name}`,
    lines: [`${ask.bookedBy.name} no longer needs ${target.hall.name} then — your booking ${target.code} stays as it is.`],
  });
}

/** Moved to another date / time — the hall's team gets the new time. */
export async function onMoved(b: NoticeBooking, fromLabel: string) {
  const v = await vocabOf(b.collegeId);
  if (b.status !== 'CONFIRMED') return;
  await tell(
    b.collegeId,
    teamOf(b).map((t) => t.user),
    {
      eventKey: 'hall.moved',
      title: `Moved · ${b.hall.name} · now ${dayLabel(isoOf(b.date))} · ${span(b.startsAt, b.endsAt)}`,
      body: `${b.title} — was ${fromLabel}`,
      href: '/hall/duties',
      subject: `Moved: ${b.hall.name}, now ${dayLabel(isoOf(b.date))}`,
      lines: [`${b.title} moved from ${fromLabel} to ${dayLabel(isoOf(b.date))}, ${span(b.startsAt, b.endsAt)}.`, ...facts(b, v)],
    },
  );
}

// ───────────── The scan: day-before reminders, expired requests ─────────────

export async function runScan() {
  const colleges = await prisma.hall.findMany({ distinct: ['collegeId'], select: { collegeId: true } });
  let reminded = 0;
  let expired = 0;
  for (const { collegeId } of colleges) {
    if (!(await enabledModules(collegeId)).includes('hall')) continue;
    const tz = await timezoneOf(collegeId);
    const now = localNow(tz);
    const settings = await settingsOf(collegeId);
    const v = await vocabOf(collegeId);

    // Requests nobody decided — and asks to move nobody answered — before they'd start: let the slots go.
    const stale = await prisma.hallBooking.findMany({
      where: { collegeId, status: { in: ['PENDING', 'ASKING'] }, OR: [{ date: { lt: new Date(`${now.date}T00:00:00Z`) } }, { date: new Date(`${now.date}T00:00:00Z`), startsAt: { lte: now.time } }] },
      include: NOTICE_INCLUDE,
    });
    for (const b of stale) {
      const ask = b.status === 'ASKING';
      await prisma.hallBooking.update({ where: { id: b.id }, data: { status: 'EXPIRED', ...(ask ? { askOutcome: 'EXPIRED' } : {}) } });
      await tell(collegeId, [b.bookedBy], {
        eventKey: ask ? 'hall.ask_reply' : 'hall.decided',
        title: `${ask ? 'Ask lapsed' : 'Request expired'} · ${where(b)}`,
        body: ask ? 'There was no reply before it would start' : 'It wasn’t decided before it would start',
        href: `/hall/bookings?open=${b.id}`,
        subject: `${ask ? 'Ask lapsed' : 'Request expired'}: ${b.hall.name}`,
        lines: [ask ? `Your ask for ${where(b)} had no reply before it would start, so it lapsed.` : `Your request for ${where(b)} wasn’t decided in time, so the slots were released.`],
      });
      expired++;
    }

    // An hour before the start: jobs not ready yet → the in-charge and those jobs' people (once per booking).
    const near = await prisma.hallBooking.findMany({
      where: { collegeId, status: 'CONFIRMED', date: new Date(`${now.date}T00:00:00Z`), startsAt: { gt: now.time, lte: addMinutes(now.time, 60) }, escalatedAt: null },
      include: { ...NOTICE_INCLUDE, duties: { select: { role: true, readyAt: true } } },
    });
    for (const b of near) {
      await prisma.hallBooking.update({ where: { id: b.id }, data: { escalatedAt: new Date() } });
      const jobs = jobsFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: isoOf(b.date) });
      const missing = jobs.filter((r) => !b.duties.some((d) => d.role === r && d.readyAt));
      if (!missing.length) continue;
      const people = expandTeam(b.hall.team)
        .filter((m) => m.role === 'INCHARGE' || missing.includes(m.role))
        .map((m) => m.user);
      await tell(collegeId, [...new Map(people.map((p) => [p.id, p])).values()], {
        eventKey: 'hall.not_ready',
        title: `Not ready yet · ${where(b)}`,
        body: `${missing.map((r) => v.thingLabel(r)).join(', ')} — ${b.title} starts at ${t12(b.startsAt)}`,
        href: '/hall/duties',
        subject: `Not ready yet: ${b.hall.name}, ${t12(b.startsAt)}`,
        lines: [`${b.title} in ${b.hall.name} starts at ${t12(b.startsAt)}.`, `Not marked ready yet: ${missing.map((r) => v.thingLabel(r)).join(', ')}.`],
      });
    }

    // The day before, from the reminder time: tomorrow's bookings — one notice per person.
    if (now.time < settings.reminderAt) continue;
    const tomorrow = addDays(now.date, 1);
    const due = await prisma.hallBooking.findMany({
      where: { collegeId, status: 'CONFIRMED', date: new Date(`${tomorrow}T00:00:00Z`), remindedAt: null },
      include: NOTICE_INCLUDE,
      orderBy: { startsAt: 'asc' },
    });
    if (!due.length) continue;
    const byPerson = new Map<string, { person: Person; items: Array<{ b: NoticeBooking; as: string; tasks: string[] }> }>();
    const add = (person: Person, b: NoticeBooking, as: string, tasks: string[] = []) => {
      if (!live(person)) return;
      const cur = byPerson.get(person.id) ?? { person, items: [] };
      if (!cur.items.some((i) => i.b.id === b.id)) cur.items.push({ b, as, tasks });
      byPerson.set(person.id, cur);
    };
    for (const b of due) {
      add(b.bookedBy, b, 'booker');
      for (const t of teamOf(b)) add(t.user, b, t.roles.map((r) => v.thingLabel(r)).join(', '), tasksOf(b, t.roles, v));
    }
    for (const { person, items } of byPerson.values()) {
      const one = items.length === 1 ? items[0]! : null;
      const mine = items.every((i) => i.as === 'booker');
      await tell(collegeId, [person], {
        eventKey: 'hall.reminder',
        title: one ? `Tomorrow · ${where(one.b)}` : `Tomorrow: ${items.length} hall bookings`,
        body: one
          ? one.tasks.length
            ? `Your task: ${one.tasks.join('; ')} — ready by ${t12(readyTime(one.b.startsAt))} · ${facts(one.b, v)[0]}`
            : facts(one.b, v).join(' · ')
          : items.map((i) => `${i.b.hall.name} ${span(i.b.startsAt, i.b.endsAt)} — ${i.tasks.length ? i.tasks.join('; ') : i.b.title}`).join(' · '),
        href: mine ? '/hall/bookings' : '/hall/duties',
        subject: one ? `Tomorrow: ${one.b.hall.name}, ${span(one.b.startsAt, one.b.endsAt)}` : `Tomorrow: ${items.length} hall bookings`,
        lines: items.map(
          (i) =>
            `${where(i.b)} — ${i.b.title} (${i.b.attendees} people)${i.b.needs.length ? ` · needs ${i.b.needs.map((n) => v.needLabel(n)).join(', ')}` : ''}${i.tasks.length ? ` · your task: ${i.tasks.join('; ')}, ready by ${t12(readyTime(i.b.startsAt))}` : ''}`,
        ),
      });
    }
    await prisma.hallBooking.updateMany({ where: { id: { in: due.map((b) => b.id) } }, data: { remindedAt: new Date() } });
    reminded += due.length;
  }
  if (reminded || expired) logger.info({ reminded, expired }, 'hall scan');
  return { reminded, expired };
}
