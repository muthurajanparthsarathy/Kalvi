/**
 * Hall booking on the platform Overview (super admin) — across every college, or one college's Overview tab: halls in
 * use, confirmed bookings, requests in the last 30 days and the share of decided requests that were approved; booking
 * requests per day; the most booked halls; and per college its confirmed bookings.
 */
import { countByCollege, perDay } from '../../core/modules/insights.js';
import type { PlatformInsights, PlatformInsightsQuery } from '../../core/modules/types.js';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';

/** A hall's type in plain words (each college can rename these; the platform shows the standard names). */
const TYPE: Record<string, string> = { SEMINAR: 'Seminar hall', AUDITORIUM: 'Auditorium', LAB: 'Lab', CONFERENCE: 'Conference room', CLASSROOM: 'Classroom', OTHER: 'Hall' };

export async function hallInsights(q: PlatformInsightsQuery): Promise<PlatformInsights> {
  const since30 = clock.addDays(q.now, -30);
  const from = clock.addDays(q.now, -(q.days.length + 1));
  const scope = q.collegeId ? { collegeId: q.collegeId } : {};
  const [halls, byStatus, confirmedBy, recent, byHall] = await Promise.all([
    prisma.hall.findMany({ where: scope, select: { id: true, name: true, kind: true, collegeId: true, active: true } }),
    prisma.hallBooking.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
    prisma.hallBooking.groupBy({ by: ['collegeId'], where: { ...scope, status: 'CONFIRMED' }, _count: { _all: true } }),
    prisma.hallBooking.findMany({ where: { ...scope, createdAt: { gte: from } }, select: { createdAt: true } }),
    prisma.hallBooking.groupBy({ by: ['hallId'], where: { ...scope, status: 'CONFIRMED' }, _count: { _all: true } }),
  ]);
  const n = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const decided = n('CONFIRMED') + n('REJECTED');
  const hallOf = new Map(halls.map((h) => [h.id, h]));
  const top = byHall
    .flatMap((b) => {
      const h = hallOf.get(b.hallId);
      const type = TYPE[h?.kind ?? ''] ?? 'Hall';
      return h ? [{ id: h.id, name: h.name, sub: q.collegeId ? type : `${type} · ${q.collegeName(h.collegeId)}`, value: b._count._all, collegeId: h.collegeId, tag: h.kind }] : [];
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, 5);
  return {
    stats: [
      { label: 'Halls', value: halls.filter((h) => h.active).length },
      { label: 'Bookings', value: n('CONFIRMED') },
      { label: 'Requests · 30 days', value: recent.filter((r) => r.createdAt >= since30).length },
      { label: 'Approved', value: decided ? Math.round((n('CONFIRMED') / decided) * 100) : null, format: 'pct' },
    ],
    activity: { label: 'Booking requests', unit: ['request', 'requests'], points: perDay(q, recent.map((r) => r.createdAt)) },
    top: top.length ? { title: 'Most booked halls', kind: 'hall', unit: ['booking', 'bookings'], rows: top } : null,
    columns: [{ label: 'Bookings', values: countByCollege(confirmedBy) }],
  };
}
