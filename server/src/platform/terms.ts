/**
 * A subscription's terms. The current term is kept in startsOn / renewsOn / poNumber; a renewal agreed before it ends
 * is kept apart as the next term (nextStartsOn / nextRenewsOn / nextPoNumber) instead of overwriting it. On the next
 * term's first day it becomes the current one: `rollTerms` stores that (after the morning's invoices), and `termsOf`
 * reads it that way in the meantime — so every page shows the term that contains today, the next term if renewed,
 * and the renewal date (the last day of the latest term), counted in IST calendar days (lib/businessDate.ts).
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { dateOf, daysUntil, monthsBetween, today } from '../lib/businessDate.js';

type TermFields = { startsOn: Date; renewsOn: Date; poNumber: string | null; nextStartsOn: Date | null; nextRenewsOn: Date | null; nextPoNumber: string | null };
export type Term = { startsOn: Date; renewsOn: Date; poNumber: string | null; months: number };

const term = (startsOn: Date, renewsOn: Date, poNumber: string | null): Term => ({ startsOn: dateOf(startsOn), renewsOn: dateOf(renewsOn), poNumber, months: monthsBetween(startsOn, renewsOn) });

/** The term containing `on` (today), the renewed term after it if there is one, and the renewal — the latest term's last day. */
export function termsOf(sub: TermFields, on: Date = today()) {
  const current = term(sub.startsOn, sub.renewsOn, sub.poNumber);
  const next = sub.nextStartsOn && sub.nextRenewsOn ? term(sub.nextStartsOn, sub.nextRenewsOn, sub.nextPoNumber) : null;
  if (next && next.startsOn <= dateOf(on)) return { current: next, next: null as Term | null, renewal: next.renewsOn };
  return { current, next, renewal: (next ?? current).renewsOn };
}

/** Days from today to the renewal (the latest term's last day): 0 on the day, negative once it has passed. */
export function daysToRenewal(sub: TermFields): number {
  return daysUntil(termsOf(sub).renewal);
}

/**
 * Store what `termsOf` already shows: subscriptions whose next term has begun make it their current term. A module
 * added mid-term was billed for that term only, so its proration ends with it.
 */
export async function rollTerms(where: Prisma.SubscriptionWhereInput = {}) {
  const due = await prisma.subscription.findMany({ where: { ...where, nextStartsOn: { lte: today() } }, select: { id: true, nextStartsOn: true, nextRenewsOn: true, nextPoNumber: true } });
  for (const s of due) {
    await prisma.$transaction(async (tx) => {
      await tx.subscription.update({ where: { id: s.id }, data: { status: 'ACTIVE', startsOn: s.nextStartsOn!, renewsOn: s.nextRenewsOn!, poNumber: s.nextPoNumber, nextStartsOn: null, nextRenewsOn: null, nextPoNumber: null } });
      await tx.subscriptionItem.updateMany({ where: { subscriptionId: s.id, status: 'ACTIVE' }, data: { proratedAmount: null } });
    });
  }
  return due.length;
}
