/**
 * Platform → Ctrl+K: the subscriptions and invoices the palette lists beside the colleges searchColleges finds
 * (GET /platform/search). A subscription is found by its college's name or code and opens on that college's
 * Subscription tab; an invoice by its number or its college's name, and opens on the Invoices page.
 */
import { prisma } from '../db/prisma.js';
import { inr } from '../core/billing.js';
import { dateOf, today } from '../lib/businessDate.js';
import { termsOf } from './terms.js';

/** The sidebar's own icons for the two pages (client lib/icons: calendar, file). */
const CALENDAR_ICON = 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18';
const FILE_ICON = 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6';

const SUB_STATUS: Record<string, string> = { ACTIVE: 'Active', TRIAL: 'Trial', EXPIRED: 'Expired', CANCELLED: 'Cancelled' };
const CYCLE: Record<string, string> = { ANNUAL: 'Annual', SEMESTER: 'Semester', MONTHLY: 'Monthly' };

/** "12 Dec 2026" — a business date, read as the IST day it falls on. */
const day = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(dateOf(d));

export async function searchSubscriptions(q: string) {
  const colleges = await prisma.college.findMany({
    where: { stage: { not: 'DRAFT' }, OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }], subscriptions: { some: { status: { not: 'DRAFT' } } } },
    orderBy: { name: 'asc' },
    take: 5,
    select: { id: true, name: true, subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, billingCycle: true, startsOn: true, renewsOn: true, poNumber: true, nextStartsOn: true, nextRenewsOn: true, nextPoNumber: true } } },
  });
  return colleges.flatMap((c) => {
    // As on the Subscriptions page: a college's subscription is its latest one, and a draft isn't one yet.
    const s = c.subscriptions[0];
    if (!s || s.status === 'DRAFT') return [];
    const live = s.status === 'ACTIVE' || s.status === 'TRIAL';
    return [
      {
        id: `subscription-${c.id}`,
        group: 'Subscriptions',
        label: c.name,
        // The renewal: the latest term's last day (a renewed next term counts), as every page shows it.
        sub: [SUB_STATUS[s.status] ?? s.status, CYCLE[s.billingCycle] ?? s.billingCycle, live ? `renews ${day(termsOf(s).renewal)}` : null].filter(Boolean).join(' · '),
        icon: CALENDAR_ICON,
        href: `/platform/colleges/${c.id}?tab=subscription`,
      },
    ];
  });
}

export async function searchInvoices(q: string) {
  const rows = await prisma.invoice.findMany({
    where: { OR: [{ number: { contains: q, mode: 'insensitive' } }, { college: { name: { contains: q, mode: 'insensitive' } } }] },
    orderBy: { issuedOn: 'desc' },
    take: 6,
    select: { id: true, number: true, status: true, dueOn: true, total: true, college: { select: { name: true } } },
  });
  const now = today();
  return rows.map((i) => ({
    id: `invoice-${i.id}`,
    group: 'Invoices',
    label: i.number,
    // An issued invoice past its due date is overdue, whatever was received — as the Invoices page counts it.
    sub: `${i.college.name} · ${inr(i.total)} · ${i.status === 'PAID' ? 'Paid' : i.status === 'VOID' ? 'Void' : dateOf(i.dueOn) < now ? 'Overdue' : `Due ${day(i.dueOn)}`}`,
    icon: FILE_ICON,
    // ?open= names the item a page should open, the app's way of linking to one (Hall's lists read it too).
    href: `/platform/invoices?open=${encodeURIComponent(i.id)}`,
  }));
}
