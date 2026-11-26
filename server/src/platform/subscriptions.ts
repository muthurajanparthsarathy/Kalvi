/**
 * Platform → Subscriptions: every activated college's subscription — its status, plan, modules (trial ones marked),
 * billing cycle, term and renewal, annual value and what each invoice comes to — with the totals over what the filters
 * show. Drafts aren't subscriptions yet (they're on the Colleges list). Server: GET /platform/subscriptions(/report).
 */
import { prisma } from '../db/prisma.js';
import { registry } from '../core/modules/registry.js';
import { clock } from '../lib/clock.js';
import { loadColleges } from './service.js';

const DAY = 86_400_000;
export type SubscriptionFilters = { q?: string; status?: 'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'CANCELLED'; cycle?: 'ANNUAL' | 'SEMESTER' | 'MONTHLY'; renewal?: '30' | '60' | '90' | 'overdue' };

export async function listSubscriptions(q: SubscriptionFilters) {
  const now = clock.now();
  const [all, plans] = await Promise.all([loadColleges(), prisma.plan.findMany({ select: { key: true, name: true } })]);
  const planName = new Map(plans.map((p) => [p.key, p.name]));
  const rows = all
    .filter((c) => c.sub && c.stage !== 'DRAFT' && c.sub.status !== 'DRAFT')
    .map((c) => {
      const sub = c.sub!;
      const live = sub.items.filter((i) => i.status === 'ACTIVE' || i.status === 'TRIAL');
      // The term containing today, a renewed next term, and the renewal (latest term's end) in IST calendar days.
      const t = c.terms!;
      const renewsIn = c.renewIn ?? 0;
      return {
        collegeId: c.id,
        college: c.name,
        code: c.code,
        city: c.city,
        stage: c.stage,
        status: sub.status,
        plan: sub.planKey ? (planName.get(sub.planKey) ?? sub.planKey) : 'Custom',
        cycle: sub.billingCycle,
        startsOn: t.current.startsOn.toISOString(),
        termEndsOn: t.current.renewsOn.toISOString(),
        next: t.next ? { startsOn: t.next.startsOn.toISOString(), renewsOn: t.next.renewsOn.toISOString(), poNumber: t.next.poNumber } : null,
        renewsOn: t.renewal.toISOString(),
        renewsIn,
        trialEndsOn: sub.status === 'TRIAL' && sub.trialEndsOn ? sub.trialEndsOn.toISOString() : null,
        /** A free trial whose end date has passed but hasn't been made Active yet. */
        trialEnded: sub.status === 'TRIAL' && !!sub.trialEndsOn && sub.trialEndsOn < now,
        modules: live.map((i) => ({ key: i.moduleKey, name: registry.get(i.moduleKey)?.name ?? i.moduleKey, trial: i.status === 'TRIAL' })),
        acv: c.quote?.total ?? 0,
        perInvoice: c.quote?.perInvoice ?? 0,
        invoicesPerYear: c.quote?.invoices ?? 1,
        discountPct: Number(sub.discountPct),
        students: c.studentsLicensed,
        poNumber: t.current.poNumber,
      };
    });
  const text = q.q?.trim().toLowerCase();
  const items = rows
    .filter((r) => !text || `${r.college} ${r.code} ${r.city ?? ''} ${r.poNumber ?? ''}`.toLowerCase().includes(text))
    .filter((r) => !q.status || r.status === q.status)
    .filter((r) => !q.cycle || r.cycle === q.cycle)
    .filter((r) => !q.renewal || (q.renewal === 'overdue' ? r.renewsIn < 0 : r.renewsIn >= 0 && r.renewsIn <= Number(q.renewal)))
    .sort((a, b) => a.renewsIn - b.renewsIn || a.college.localeCompare(b.college));
  return {
    items,
    summary: {
      acv: items.filter((r) => r.status === 'ACTIVE' || r.status === 'TRIAL').reduce((a, r) => a + r.acv, 0),
      active: items.filter((r) => r.status === 'ACTIVE').length,
      trial: items.filter((r) => r.status === 'TRIAL').length,
      renewing: items.filter((r) => r.renewsIn >= 0 && r.renewsIn <= 60).length,
    },
  };
}
