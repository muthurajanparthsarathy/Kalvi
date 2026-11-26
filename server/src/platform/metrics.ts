import type { BillingCycle, Prisma, SubscriptionItemStatus } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { quote, type Quote } from '../core/billing.js';
import { registry } from '../core/modules/registry.js';
import { clock } from '../lib/clock.js';

const LIVE_ITEM: SubscriptionItemStatus[] = ['ACTIVE', 'TRIAL'];

export const SUB_INCLUDE = {
  items: true,
} satisfies Prisma.SubscriptionInclude;

type SubWithItems = Prisma.SubscriptionGetPayload<{ include: typeof SUB_INCLUDE }>;

/** Annual contract value of a subscription from its live items (a "coming soon" module is never counted). */
export function subQuote(sub: SubWithItems): Quote {
  return quote({
    platformFee: sub.platformFee,
    discountPct: Number(sub.discountPct),
    gstPct: Number(sub.gstPct),
    cycle: sub.billingCycle as BillingCycle,
    lines: sub.items
      .filter((i) => LIVE_ITEM.includes(i.status) && registry.released(i.moduleKey))
      .map((i) => ({ moduleKey: i.moduleKey, pricingModel: i.pricingModel, unitPrice: i.unitPrice, quantity: i.quantity })),
  });
}

export function liveModules(sub: SubWithItems | null | undefined): string[] {
  if (!sub) return [];
  return sub.items.filter((i) => LIVE_ITEM.includes(i.status)).map((i) => i.moduleKey);
}

/**
 * Four stages on screen: Draft (still with Kalvi) · Onboarding (activated, the college is setting up) · Live · Suspended.
 * The database keeps the finer stages (invited, invite expired, setting up, ready) — they drive setup and invites.
 */
const STAGE_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  INVITED: 'Onboarding',
  INVITE_EXPIRED: 'Onboarding',
  SETTING_UP: 'Onboarding',
  READY: 'Onboarding',
  LIVE: 'Live',
  SUSPENDED: 'Suspended',
};
const STAGE_COLOR: Record<string, string> = {
  DRAFT: '#A3A6AC',
  INVITED: '#1D5D52',
  INVITE_EXPIRED: '#1D5D52',
  SETTING_UP: '#1D5D52',
  READY: '#1D5D52',
  LIVE: '#2F7A4D',
  SUSPENDED: '#B42318',
};
export const stageLabel = (s: string) => STAGE_LABEL[s] ?? s;
export const stageColor = (s: string) => STAGE_COLOR[s] ?? '#A3A6AC';

/** Effective stage: an INVITED college whose admin invite lapsed reads "Invite expired". */
export async function effectiveStages(colleges: Array<{ id: string; stage: string }>): Promise<Map<string, string>> {
  const invited = colleges.filter((c) => c.stage === 'INVITED').map((c) => c.id);
  const out = new Map(colleges.map((c) => [c.id, c.stage]));
  if (!invited.length) return out;
  const live = await prisma.actionToken.findMany({
    where: { collegeId: { in: invited }, purpose: 'COLLEGE_ADMIN_INVITE', usedAt: null, revokedAt: null, expiresAt: { gt: clock.now() } },
    select: { collegeId: true },
  });
  const ok = new Set(live.map((t) => t.collegeId));
  for (const id of invited) if (!ok.has(id)) out.set(id, 'INVITE_EXPIRED');
  return out;
}

export function quarterStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1));
}

/** Human note under the setup bar. */
export function setupNote(c: { stage: string; setupDone: number; liveAt: Date | null; enrolledStudents: number; studentsLicensed: number }, mods: string[], adminActive: boolean | null) {
  if (c.stage === 'DRAFT') return 'Draft — pricing not approved';
  if (c.stage === 'INVITE_EXPIRED' || (c.stage === 'INVITED' && adminActive === false)) return 'Admin has not signed in';
  if (c.stage === 'LIVE') {
    if (mods.length === registry.modules().length) return 'All six modules live';
    return c.liveAt ? `Live since ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(c.liveAt)}` : 'Live';
  }
  if (c.stage === 'READY') return 'Every setup step done — ready to go live';
  if (c.enrolledStudents > 0) return `Importing people — ${c.enrolledStudents.toLocaleString('en-IN')} of ${c.studentsLicensed.toLocaleString('en-IN')} added`;
  if (c.setupDone >= 4) return 'Roles configured — no people yet';
  if (c.setupDone >= 2) return 'Structure in progress';
  return 'Admin signed in — setup not started';
}
