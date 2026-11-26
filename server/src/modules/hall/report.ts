/**
 * Hall booking → Reports and Dashboard: every booking of a period (or of all time) with what the reports need — the
 * hall, who booked it (their degree and department), how it was confirmed (approval steps, who decided),
 * cancellations, and each job's task to get the hall ready (who was told, on time or not) — plus the halls (who added
 * them and when, their in-charge and team), the day's slots and closed days, so occupancy can be worked out (open
 * slots vs booked). The pages build every report and chart from this one list.
 */
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import type { tenant } from '../../middleware/guards.js';
import { planOf } from './approval.js';
import { atLocal, contactsOf, contactsText, isoDay, isoOf, jobsFor, localNow, readyTime, slotsOf, teamFor, timezoneOf, toDate, vocabOf } from './common.js';

type Ctx = ReturnType<typeof tenant>;
export const reportInput = z.object({ from: isoDay.optional(), to: isoDay.optional() });

const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

export async function report(ctx: Ctx, q: z.infer<typeof reportInput>) {
  if (!ctx.access.perms.has('hall.reports.view')) throw errors.forbidden('Reports need Hall booking → Reports → View');
  if (q.from && q.to && q.from > q.to) throw errors.validation('The period ends before it starts', [{ path: 'to', message: 'After the start' }]);
  const collegeId = ctx.collegeId;
  const [tz, slots, vocab] = await Promise.all([timezoneOf(collegeId), slotsOf(collegeId), vocabOf(collegeId)]);
  const now = localNow(tz);
  const date = q.from || q.to ? { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } : undefined;
  const [halls, rows, closures] = await Promise.all([
    prisma.hall.findMany({
      where: { collegeId },
      select: {
        id: true,
        name: true,
        kind: true,
        capacity: true,
        building: true,
        floor: true,
        active: true,
        pauseNote: true,
        approval: true,
        createdAt: true,
        createdById: true,
        department: { select: { code: true, name: true } },
        team: { select: { role: true, user: { select: { id: true, name: true, designation: true, department: { select: { code: true } } } } }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.hallBooking.findMany({
      where: { collegeId, ...(date ? { date } : {}) },
      include: {
        hall: { select: { team: { select: { role: true, user: { select: { id: true, name: true } } } } } },
        bookedBy: {
          select: {
            id: true,
            name: true,
            designation: true,
            degree: { select: { shortName: true, name: true } },
            department: { select: { code: true, name: true, degree: { select: { shortName: true, name: true } } } },
          },
        },
        decidedBy: { select: { name: true } },
        duties: { select: { role: true, readyAt: true, doneAt: true, readyBy: { select: { name: true } } } },
      },
      orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
      take: 20_000,
    }),
    prisma.hallClosure.findMany({
      where: { collegeId, ...(q.to ? { fromDate: { lte: toDate(q.to) } } : {}), ...(q.from ? { toDate: { gte: toDate(q.from) } } : {}) },
      select: { hallId: true, fromDate: true, toDate: true, reason: true },
    }),
  ]);
  // Who cancelled bookings, and who added the halls.
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set([...rows.map((b) => b.cancelledById), ...halls.map((h) => h.createdById)].filter((x): x is string => !!x))] } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  const needGroup = new Map<string, 'ready' | 'equipment'>([...vocab.ready.map((x) => [x.code, 'ready'] as const), ...vocab.equipment.map((x) => [x.code, 'equipment'] as const)]);

  return {
    from: q.from ?? null,
    to: q.to ?? null,
    today: now.date,
    now: now.time,
    slots: slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, minutes: minutesOf(s.endsAt) - minutesOf(s.startsAt) })),
    halls: halls.map((h) => ({
      id: h.id,
      name: h.name,
      kind: h.kind,
      kindLabel: vocab.types.find((t) => t.code === h.kind)?.label ?? h.kind,
      capacity: h.capacity,
      building: h.building,
      floor: h.floor,
      department: h.department?.code ?? null,
      departmentName: h.department?.name ?? null,
      active: h.active,
      pauseNote: h.pauseNote,
      approval: h.approval,
      createdAt: h.createdAt.toISOString(),
      createdBy: h.createdById ? (names.get(h.createdById) ?? null) : null,
      // The in-charge first, then the rest of the team, each with their job.
      team: [...h.team]
        .sort((a, b) => Number(b.role === 'INCHARGE') - Number(a.role === 'INCHARGE'))
        .map((m) => ({ id: m.user.id, name: m.user.name, designation: m.user.designation, department: m.user.department?.code ?? null, role: m.role, job: vocab.thingLabel(m.role) })),
    })),
    closures: closures.map((c) => ({ hallId: c.hallId, from: isoOf(c.fromDate), to: isoOf(c.toDate), reason: c.reason })),
    needs: [...vocab.ready, ...vocab.equipment].map((x) => ({ code: x.code, label: x.label, group: needGroup.get(x.code)! })).concat([{ code: 'cleaning', label: 'Cleaning after', group: 'ready' }]),
    rows: rows.map((b) => {
      const d = isoOf(b.date);
      const over = d < now.date || (d === now.date && b.endsAt <= now.time);
      const started = d < now.date || (d === now.date && b.startsAt <= now.time);
      const plan = planOf(b.approvalPlan);
      const due = atLocal(d, readyTime(b.startsAt), tz);
      const told = teamFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: d });
      return {
        id: b.id,
        code: b.code,
        hallId: b.hallId,
        date: d,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        slotCount: b.slotCount,
        minutes: slots.filter((s) => s.startsAt >= b.startsAt && s.endsAt <= b.endsAt).reduce((n, s) => n + minutesOf(s.endsAt) - minutesOf(s.startsAt), 0),
        title: b.title,
        purpose: b.purpose,
        contact: contactsText(contactsOf(b)) || null,
        attendees: b.attendees,
        needs: b.needs,
        status: b.status,
        over,
        started,
        instant: b.instant,
        createdAt: b.createdAt.toISOString(),
        decidedAt: b.decidedAt?.toISOString() ?? null,
        decidedBy: b.decidedBy?.name ?? null,
        decisionNote: b.decisionNote,
        cancelledAt: b.cancelledAt?.toISOString() ?? null,
        cancelledBy: b.cancelledById ? (names.get(b.cancelledById) ?? null) : null,
        cancelNote: b.cancelNote,
        askOutcome: b.askOutcome,
        ask: !!b.askedBookingId || !!b.askReason,
        bookedBy: {
          id: b.bookedBy.id,
          name: b.bookedBy.name,
          designation: b.bookedBy.designation,
          department: b.bookedBy.department?.code ?? null,
          departmentName: b.bookedBy.department?.name ?? null,
          // Their degree: their own, else their department's.
          degree: (b.bookedBy.degree ?? b.bookedBy.department?.degree)?.shortName ?? null,
          degreeName: (b.bookedBy.degree ?? b.bookedBy.department?.degree)?.name ?? null,
        },
        steps: plan ? plan.map((s) => ({ label: s.label, state: s.state, by: s.by ?? null })) : null,
        // Getting it ready: each job's task, its people, and whether it was marked ready in time.
        duties:
          b.status === 'CONFIRMED'
            ? jobsFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: d }).map((role) => {
                const row = b.duties.find((x) => x.role === role);
                return {
                  role,
                  label: vocab.thingLabel(role),
                  people: told.filter((m) => m.role === role).map((m) => m.user.name),
                  who: told.filter((m) => m.role === role).map((m) => ({ id: m.user.id, name: m.user.name })),
                  readyAt: row?.readyAt?.toISOString() ?? null,
                  readyBy: row?.readyBy?.name ?? null,
                  onTime: row?.readyAt ? row.readyAt <= due : null,
                  done: !!row?.doneAt,
                };
              })
            : [],
      };
    }),
  };
}
