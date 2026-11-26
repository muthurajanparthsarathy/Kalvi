/**
 * Platform → Invoices: tax invoices to colleges, made from their subscriptions.
 *
 * Each subscription is billed by its cycle over its term, as `quote` prices it — annual (one invoice a year), semester
 * (two) or monthly (twelve, with the 5% monthly premium) — for its platform fee and the modules it pays for. A
 * subscription on trial starts billing when the trial ends (onboarding's "first invoice <date>"); a billing period that
 * ends inside the trial is free. A module added mid-term is billed once, on its own invoice, at the prorated price shown
 * when it was added (and left out of that term's period invoices). Nothing is billed twice (`key`).
 * Numbers run per financial year (April–March): KAL/2026-27/0001. Seller and buyer are copied onto each invoice, so an
 * issued invoice never changes; the seller is Kalvi's billing details (`billing()` — Invoices → Billing details, .env as
 * the fallback). GST is split CGST + SGST when the college is in the seller's state, IGST otherwise. Due a set number of
 * days after issue (Billing details, 30 by default).
 * Generated from the Invoices page, and every morning by the job in jobs/core.ts.
 */
import { Prisma, type BillingCycle, type PricingModel } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { audit, type AuditActor } from '../core/audit.js';
import { inr, lineAmount, MONTHLY_PREMIUM } from '../core/billing.js';
import { registry } from '../core/modules/registry.js';
// Business dates (IST) from the one shared helper: a stored date's day, today, months on.
import { addMonths, dateOf as day0, fromYmd, today as businessToday, ymd } from '../lib/businessDate.js';
import { errors } from '../lib/errors.js';
import { rollTerms } from './terms.js';

const DAY = 86_400_000;
const r = Math.round;
const fmtDay = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);

/**
 * Kalvi's billing details — the seller on every invoice, its number prefix, payment terms and SAC. Kept in the console
 * (Invoices → Billing details, table platform_settings, key "billing"); .env (KALVI_*) only fills what was never saved.
 */
export type Billing = {
  name: string;
  address: string;
  state: string;
  gstin: string;
  pan: string;
  email: string;
  bank: { name: string; account: string; ifsc: string };
  /** KAL → KAL/2026-27/0001 */
  prefix: string;
  /** Due this many days after issue. */
  paymentDays: number;
  /** 997331 — licensing services for the right to use computer software. */
  sac: string;
};
export type Seller = Omit<Billing, 'prefix' | 'paymentDays' | 'sac'>;
const BILLING_KEY = 'billing';

function billingFromEnv(): Billing {
  const e = process.env;
  return {
    name: e.KALVI_LEGAL_NAME || 'Kalvi',
    address: e.KALVI_ADDRESS || '',
    state: e.KALVI_STATE || '',
    gstin: e.KALVI_GSTIN || '',
    pan: e.KALVI_PAN || '',
    email: e.KALVI_BILLING_EMAIL || '',
    bank: { name: e.KALVI_BANK_NAME || '', account: e.KALVI_BANK_ACCOUNT || '', ifsc: e.KALVI_BANK_IFSC || '' },
    prefix: e.KALVI_INVOICE_PREFIX || 'KAL',
    paymentDays: Number(e.KALVI_PAYMENT_DAYS || 30),
    sac: e.KALVI_SAC || '997331',
  };
}

export async function billing(): Promise<Billing> {
  const env = billingFromEnv();
  const row = await prisma.platformSetting.findUnique({ where: { key: BILLING_KEY } });
  const saved = (row?.value ?? {}) as Partial<Billing>;
  return { ...env, ...saved, bank: { ...env.bank, ...(saved.bank ?? {}) } };
}
const sellerOf = (b: Billing): Seller => ({ name: b.name, address: b.address, state: b.state, gstin: b.gstin, pan: b.pan, email: b.email, bank: b.bank });
const missingOf = (b: Billing) => [!b.gstin && 'GSTIN', !b.address && 'address', !b.state && 'state'].filter((x): x is string => !!x);

/** The Billing details form: what's set now, and when and by whom it was last saved. */
export async function billingProfile() {
  const row = await prisma.platformSetting.findUnique({ where: { key: BILLING_KEY }, select: { updatedAt: true, updatedBy: true } });
  const b = await billing();
  return { ...b, missing: missingOf(b), updatedAt: row?.updatedAt.toISOString() ?? null, updatedBy: row?.updatedBy ?? null };
}

/** Save Kalvi's billing details. Invoices issued before keep the details they were issued with. */
export async function saveBillingProfile(input: Billing, actor: AuditActor) {
  const before = await billing();
  const value: Billing = {
    ...input,
    name: input.name.trim(),
    address: input.address.trim(),
    state: input.state.trim(),
    gstin: input.gstin.trim().toUpperCase(),
    pan: input.pan.trim().toUpperCase(),
    email: input.email.trim(),
    bank: { name: input.bank.name.trim(), account: input.bank.account.trim(), ifsc: input.bank.ifsc.trim().toUpperCase() },
    prefix: input.prefix.trim().toUpperCase(),
    sac: input.sac.trim(),
  };
  await prisma.platformSetting.upsert({ where: { key: BILLING_KEY }, create: { key: BILLING_KEY, value: value as unknown as Prisma.InputJsonValue, updatedBy: actor.actorName ?? null }, update: { value: value as unknown as Prisma.InputJsonValue, updatedBy: actor.actorName ?? null } });
  // Which fields changed — not their values (the log is read widely; bank details stay out of it).
  const changed = (Object.keys(value) as Array<keyof Billing>).filter((k) => JSON.stringify(value[k]) !== JSON.stringify(before[k]));
  await audit({ ...actor, collegeId: null }, { action: 'billing.updated', entityType: 'platform_setting', entityId: BILLING_KEY, summary: `updated Kalvi's billing details${changed.length ? ` (${changed.join(', ')})` : ''}`, after: { changed } });
  return billingProfile();
}

/** "2026-27" — the financial year (April to March) a date falls in. */
export const fyOf = (d: Date) => {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
};
const fyStart = (fy: string) => new Date(Date.UTC(Number(fy.slice(0, 4)), 3, 1));

const CYCLE: Record<BillingCycle, { months: number; word: string }> = {
  ANNUAL: { months: 12, word: 'annual' },
  SEMESTER: { months: 6, word: 'half-yearly' },
  MONTHLY: { months: 1, word: 'monthly' },
};
// The same words as the modules' own price labels (per student / per person / per resident / flat) everywhere.
const BASIS: Record<PricingModel, string> = { PER_STUDENT: 'per student', PER_PERSON: 'per person', PER_RESIDENT: 'per resident', FLAT: 'flat' };

type Line = { description: string; sac: string; quantity: number; rate: number; amount: number };
/** `po`: the PO of the term the period belongs to (a renewed term has its own). */
type Draft = { key: string; kind: 'PERIOD' | 'ADDON'; start: Date; end: Date; billOn: Date; po: string | null; lines: Line[]; subtotal: number; discount: number; taxable: number; gst?: number };
type SubForBilling = Prisma.SubscriptionGetPayload<{ include: { items: true; college: { select: { id: true; name: true; shortName: true; code: true; city: true; state: true } } } }>;

/**
 * The stored terms cut into billing periods by the cycle (a 24-month annual term has two): the current term, then the
 * renewed next term if there is one — each period knowing its term and that term's PO.
 */
function periodsOf(sub: SubForBilling) {
  const step = CYCLE[sub.billingCycle].months;
  const terms = [{ start: sub.startsOn, last: sub.renewsOn, po: sub.poNumber, next: false }];
  if (sub.nextStartsOn && sub.nextRenewsOn) terms.push({ start: sub.nextStartsOn, last: sub.nextRenewsOn, po: sub.nextPoNumber, next: true });
  const out: Array<{ start: Date; end: Date; po: string | null; next: boolean }> = [];
  for (const t of terms) {
    const last = day0(t.last);
    // `s < last`: a term saved as "24 Dec → 24 Dec" (renewal day = a year on) is one period, not a second one-day period.
    for (let s = day0(t.start); s < last; s = addMonths(s, step)) out.push({ start: s, end: new Date(Math.min(addMonths(s, step).getTime() - DAY, last.getTime())), po: t.po, next: t.next });
  }
  return out;
}

/** The billing periods that are due by `today` — free trial periods left out, a period billed from the trial's end. */
function periodDrafts(sub: SubForBilling, today: Date, b: Billing): Draft[] {
  const trialEnd = sub.trialEndsOn ? day0(sub.trialEndsOn) : null;
  const cycle = CYCLE[sub.billingCycle];
  const factor = (cycle.months / 12) * (sub.billingCycle === 'MONTHLY' ? 1 + MONTHLY_PREMIUM : 1);
  const out: Draft[] = [];
  for (const p of periodsOf(sub)) {
    if (trialEnd && p.end < trialEnd) continue; // inside the free trial
    const billOn = trialEnd && trialEnd > p.start ? trialEnd : p.start;
    if (billOn > today) continue;
    // What it pays for then: modules on (a trial module once its trial is over), not those billed this term as a
    // mid-term add-on (in a renewed term they're ordinary lines again), and never a "coming soon" module.
    const items = sub.items.filter((i) => registry.released(i.moduleKey) && (i.status === 'ACTIVE' || (i.status === 'TRIAL' && !!i.trialEndsOn && day0(i.trialEndsOn) <= billOn)) && (i.proratedAmount == null || p.next) && (!i.enabledAt || day0(i.enabledAt) <= p.end));
    const lines: Line[] = [];
    if (sub.platformFee > 0) {
      const amount = r(sub.platformFee * factor);
      lines.push({ description: `Kalvi platform fee (${cycle.word})`, sac: b.sac, quantity: 1, rate: amount, amount });
    }
    for (const i of items) {
      const amount = r(lineAmount(i) * factor);
      const flat = i.pricingModel === 'FLAT';
      lines.push({
        description: `${registry.get(i.moduleKey)?.name ?? i.moduleKey} — ${BASIS[i.pricingModel]}, ${cycle.word}`,
        sac: b.sac,
        quantity: flat ? 1 : i.quantity,
        rate: flat ? amount : Math.round(i.unitPrice * factor * 100) / 100,
        amount,
      });
    }
    if (!lines.length) continue;
    const subtotal = lines.reduce((a, l) => a + l.amount, 0);
    const discount = r((subtotal * Number(sub.discountPct)) / 100);
    out.push({ key: `period:${sub.id}:${ymd(p.start)}`, kind: 'PERIOD', start: p.start, end: p.end, billOn, po: p.po, lines, subtotal, discount, taxable: subtotal - discount });
  }
  return out;
}

/** Modules added mid-term: once each, at the prorated price (GST included) shown when they were added. */
function addonDrafts(sub: SubForBilling, today: Date, b: Billing): Draft[] {
  const gstPct = Number(sub.gstPct);
  const out: Draft[] = [];
  for (const i of sub.items) {
    if (!i.proratedAmount || i.proratedAmount <= 0 || !i.enabledAt || (i.status !== 'ACTIVE' && i.status !== 'TRIAL') || !registry.released(i.moduleKey)) continue;
    const added = day0(i.enabledAt);
    if (added > today) continue;
    const start = new Date(Date.UTC(added.getUTCFullYear(), added.getUTCMonth() + 1, 1));
    const end = day0(sub.renewsOn);
    const months = Math.max(1, Math.min(12, (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth()) + 1));
    const taxable = r(i.proratedAmount / (1 + gstPct / 100));
    out.push({
      key: `addon:${i.id}:${ymd(sub.startsOn)}`,
      kind: 'ADDON',
      start,
      end,
      billOn: added,
      po: sub.poNumber,
      lines: [{ description: `${registry.get(i.moduleKey)?.name ?? i.moduleKey} — added mid-term, ${months} ${months === 1 ? 'month' : 'months'}`, sac: b.sac, quantity: 1, rate: taxable, amount: taxable }],
      subtotal: taxable,
      discount: 0,
      taxable,
      gst: i.proratedAmount - taxable,
    });
  }
  return out;
}

/** GST on the taxable value: CGST + SGST inside the seller's state, IGST across states (or when the seller's state isn't set). */
function taxes(taxable: number, gstPct: number, sellerState: string, buyerState: string | null, fixedGst?: number) {
  const gst = fixedGst ?? r((taxable * gstPct) / 100);
  const intra = !!sellerState && !!buyerState && sellerState.trim().toLowerCase() === buyerState.trim().toLowerCase();
  if (!intra) return { cgst: 0, sgst: 0, igst: gst, gst };
  const cgst = r(gst / 2);
  return { cgst, sgst: gst - cgst, igst: 0, gst };
}

/**
 * The first invoice a subscription not yet made will get — onboarding shows it before "Create college". It runs the
 * same period, trial, rounding and GST rules as issuing does, so the preview and the real invoice agree to the rupee.
 */
export async function firstInvoicePreview(input: {
  startsOn: Date;
  renewsOn: Date;
  trialEndsOn: Date | null;
  cycle: BillingCycle;
  platformFee: number;
  discountPct: number;
  gstPct: number;
  buyerState: string | null;
  items: Array<{ moduleKey: string; pricingModel: PricingModel; unitPrice: number; quantity: number }>;
}) {
  const b = await billing();
  const status = input.trialEndsOn ? ('TRIAL' as const) : ('ACTIVE' as const);
  const sub = {
    id: 'preview',
    startsOn: input.startsOn,
    renewsOn: input.renewsOn,
    trialEndsOn: input.trialEndsOn,
    billingCycle: input.cycle,
    platformFee: input.platformFee,
    discountPct: input.discountPct,
    gstPct: input.gstPct,
    items: input.items.map((i) => ({ ...i, status, trialEndsOn: input.trialEndsOn, proratedAmount: null, enabledAt: input.startsOn })),
  } as unknown as SubForBilling;
  // Every period of the term, as if all were due; the first one billed is the first invoice.
  const first = periodDrafts(sub, day0(input.renewsOn), b).sort((x, y) => x.billOn.getTime() - y.billOn.getTime())[0];
  if (!first) return null;
  const t = taxes(first.taxable, input.gstPct, b.state, input.buyerState);
  return {
    on: first.billOn.toISOString(),
    periodStart: first.start.toISOString(),
    periodEnd: first.end.toISOString(),
    subtotal: first.subtotal,
    discount: first.discount,
    taxable: first.taxable,
    cgst: t.cgst,
    sgst: t.sgst,
    igst: t.igst,
    total: first.taxable + t.gst,
  };
}

const SUB_WHERE = (collegeId?: string): Prisma.SubscriptionWhereInput => ({ status: { in: ['ACTIVE', 'TRIAL'] }, college: { stage: { not: 'DRAFT' } }, ...(collegeId ? { collegeId } : {}) });
const SUB_INCLUDE = { items: true, college: { select: { id: true, name: true, shortName: true, code: true, city: true, state: true } } } satisfies Prisma.SubscriptionInclude;

/** Everything due by today that has no invoice yet, per subscription (no writes). */
async function dueDrafts(b: Billing, collegeId?: string) {
  const today = businessToday();
  const subs = await prisma.subscription.findMany({ where: SUB_WHERE(collegeId), include: SUB_INCLUDE });
  const made = new Set((await prisma.invoice.findMany({ where: { subscriptionId: { in: subs.map((s) => s.id) } }, select: { key: true } })).map((x) => x.key));
  return { today, due: subs.flatMap((sub) => [...periodDrafts(sub, today, b), ...addonDrafts(sub, today, b)].filter((d) => !made.has(d.key)).map((d) => ({ sub, d }))) };
}

/** The next number in the financial year of `on`: KAL/2026-27/0001. */
/**
 * The highest number ever used per series ("KAL/2026-27/" → 8), kept in platform settings: an invoice removed with a
 * test college leaves its number taken, so it is never issued again (numbers only go up).
 */
export const NUMBER_FLOOR_KEY = 'invoice_number_floor';

async function nextNumber(tx: Prisma.TransactionClient, on: Date, prefix: string) {
  const base = `${prefix}/${fyOf(on)}/`;
  const [last, floor] = await Promise.all([
    tx.invoice.findFirst({ where: { number: { startsWith: base } }, orderBy: { number: 'desc' }, select: { number: true } }),
    tx.platformSetting.findUnique({ where: { key: NUMBER_FLOOR_KEY } }),
  ]);
  const used = Math.max(last ? Number(last.number.slice(base.length)) || 0 : 0, Number((floor?.value as Record<string, number> | null)?.[base] ?? 0));
  return `${base}${String(used + 1).padStart(4, '0')}`;
}

/**
 * Issue every invoice that is due and not yet made — all colleges, or one. `actor` null = the morning job, which waits
 * until Kalvi's GSTIN, address and state are set (an issued invoice keeps the seller as it was); the button issues
 * whenever it is pressed.
 */
export async function generateDueInvoices(actor: AuditActor | null, collegeId?: string) {
  const b = await billing();
  if (!actor && missingOf(b).length) return { created: 0, invoices: [], skipped: 'billing details not set' as const };
  const from = sellerOf(b);
  const { today, due } = await dueDrafts(b, collegeId);
  const made: Array<{ id: string; number: string; college: string; total: number }> = [];
  for (const { sub, d } of due) {
    const t = taxes(d.taxable, Number(sub.gstPct), from.state, sub.college.state, d.gst);
    const data = {
      key: d.key,
      collegeId: sub.collegeId,
      subscriptionId: sub.id,
      kind: d.kind,
      issuedOn: today,
      dueOn: new Date(today.getTime() + b.paymentDays * DAY),
      periodStart: d.start,
      periodEnd: d.end,
      lines: d.lines as unknown as Prisma.InputJsonValue,
      subtotal: d.subtotal,
      discount: d.discount,
      taxable: d.taxable,
      gstPct: sub.gstPct,
      cgst: t.cgst,
      sgst: t.sgst,
      igst: t.igst,
      total: d.taxable + t.gst,
      seller: from as unknown as Prisma.InputJsonValue,
      buyer: { name: sub.college.name, code: sub.college.code, city: sub.college.city, state: sub.college.state, poNumber: d.po } as Prisma.InputJsonValue,
      createdById: actor?.actorId ?? null,
    };
    // Two runs at once can reach for the same number — try the next one; an invoice another run just made is skipped.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const inv = await prisma.$transaction(async (tx) => tx.invoice.create({ data: { ...data, number: await nextNumber(tx, today, b.prefix) } }));
        made.push({ id: inv.id, number: inv.number, college: sub.college.name, total: inv.total });
        await audit(
          { collegeId: sub.collegeId, actorId: actor?.actorId ?? null, actorName: actor?.actorName ?? 'Kalvi', source: actor ? 'platform' : 'system' },
          { action: 'invoice.issued', entityType: 'invoice', entityId: inv.id, summary: `issued invoice ${inv.number} — ₹${inv.total.toLocaleString('en-IN')}`, after: { number: inv.number, total: inv.total, period: `${ymd(d.start)} – ${ymd(d.end)}` } },
        );
        break;
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        if (String(e.meta?.target ?? '').includes('key')) break;
      }
    }
  }
  // Renewed terms that have begun become the current term — only now, once their old term's periods are issued.
  await rollTerms(collegeId ? { collegeId } : {});
  return { created: made.length, invoices: made };
}

// ───────────────────────────── reading them ─────────────────────────────

export type InvoiceStatusView = 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID' | 'OVERDUE';
export type InvoiceFilters = { q?: string; status?: InvoiceStatusView; collegeId?: string; fy?: string };

/**
 * What the list shows of an invoice. Overdue and Partially paid are worked out, not stored: an issued invoice past its
 * due date is Overdue (whatever was received), else Partially paid once something was received or deducted as TDS.
 */
function rowOf(i: Prisma.InvoiceGetPayload<{ include: { college: { select: { name: true; code: true } } } }>, today: Date) {
  const settled = i.amountPaid + i.tdsAmount;
  const status: InvoiceStatusView = i.status !== 'ISSUED' ? i.status : day0(i.dueOn) < today ? 'OVERDUE' : settled > 0 ? 'PARTIALLY_PAID' : 'ISSUED';
  return {
    id: i.id,
    number: i.number,
    collegeId: i.collegeId,
    college: i.college.name,
    code: i.college.code,
    kind: i.kind,
    status,
    issuedOn: i.issuedOn.toISOString(),
    dueOn: i.dueOn.toISOString(),
    periodStart: i.periodStart.toISOString(),
    periodEnd: i.periodEnd.toISOString(),
    taxable: i.taxable,
    gst: i.cgst + i.sgst + i.igst,
    total: i.total,
    /** Received so far, TDS deducted, and what is still due (0 once paid, and on a void invoice). */
    paid: i.amountPaid,
    tds: i.tdsAmount,
    balance: i.status === 'ISSUED' ? Math.max(0, i.total - settled) : 0,
    paidOn: i.paidOn?.toISOString() ?? null,
    paymentRef: i.paymentRef,
  };
}

function whereOf(q: InvoiceFilters, today: Date): Prisma.InvoiceWhereInput {
  const received: Prisma.InvoiceWhereInput = { OR: [{ amountPaid: { gt: 0 } }, { tdsAmount: { gt: 0 } }] };
  const byStatus: Record<InvoiceStatusView, Prisma.InvoiceWhereInput> = {
    OVERDUE: { status: 'ISSUED', dueOn: { lt: today } },
    PARTIALLY_PAID: { status: 'ISSUED', dueOn: { gte: today }, ...received },
    ISSUED: { status: 'ISSUED', dueOn: { gte: today }, amountPaid: 0, tdsAmount: 0 },
    PAID: { status: 'PAID' },
    VOID: { status: 'VOID' },
  };
  return {
    AND: [
      q.collegeId ? { collegeId: q.collegeId } : {},
      q.fy ? { issuedOn: { gte: fyStart(q.fy), lt: fyStart(`${Number(q.fy.slice(0, 4)) + 1}`) } } : {},
      q.status ? byStatus[q.status] : {},
      q.q ? { OR: [{ number: { contains: q.q, mode: 'insensitive' } }, { college: { name: { contains: q.q, mode: 'insensitive' } } }] } : {},
    ],
  };
}

/** Still to be received on issued invoices: their totals less what was received and deducted as TDS. */
const owed = (s: { _sum: { total: number | null; amountPaid: number | null; tdsAmount: number | null } }) => (s._sum.total ?? 0) - (s._sum.amountPaid ?? 0) - (s._sum.tdsAmount ?? 0);

export async function listInvoices(q: InvoiceFilters & { page: number; pageSize: number }) {
  const today = businessToday();
  const where = whereOf(q, today);
  const fy = fyOf(today);
  const thisFy: Prisma.InvoiceWhereInput = { issuedOn: { gte: fyStart(fy) }, status: { not: 'VOID' } };
  const sum = { total: true, amountPaid: true, tdsAmount: true } as const;
  const [rows, total, sums, outstanding, overdue, paid, colleges, years, due] = await Promise.all([
    prisma.invoice.findMany({ where, orderBy: [{ issuedOn: 'desc' }, { number: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { college: { select: { name: true, code: true } } } }),
    prisma.invoice.count({ where }),
    prisma.invoice.aggregate({ where: thisFy, _sum: { total: true }, _count: true }),
    prisma.invoice.aggregate({ where: { status: 'ISSUED' }, _sum: sum, _count: true }),
    prisma.invoice.aggregate({ where: { status: 'ISSUED', dueOn: { lt: today } }, _sum: sum, _count: true }),
    // Paid this year: what was received and deducted as TDS on this year's invoices, part payments included.
    prisma.invoice.aggregate({ where: { ...thisFy, OR: [{ amountPaid: { gt: 0 } }, { tdsAmount: { gt: 0 } }] }, _sum: { amountPaid: true, tdsAmount: true }, _count: true }),
    prisma.invoice.groupBy({ by: ['collegeId'], _count: { _all: true } }),
    prisma.invoice.findMany({ select: { issuedOn: true }, distinct: ['issuedOn'] }),
    dueList(),
  ]);
  const names = colleges.length ? await prisma.college.findMany({ where: { id: { in: colleges.map((c) => c.collegeId) } }, select: { id: true, name: true } }) : [];
  return {
    items: rows.map((i) => rowOf(i, today)),
    total,
    page: q.page,
    pageSize: q.pageSize,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
    summary: {
      fy,
      invoiced: { amount: sums._sum.total ?? 0, count: sums._count },
      outstanding: { amount: owed(outstanding), count: outstanding._count },
      overdue: { amount: owed(overdue), count: overdue._count },
      paid: { amount: (paid._sum.amountPaid ?? 0) + (paid._sum.tdsAmount ?? 0), count: paid._count },
    },
    /** How many invoices Generate would issue now — and which: college, period and amount (its confirm lists them). */
    dueNow: due.length,
    due,
    colleges: names.sort((a, b) => a.name.localeCompare(b.name)),
    years: [...new Set([fy, ...years.map((y) => fyOf(y.issuedOn))])].sort().reverse(),
  };
}

/** The invoices Generate would issue now: college, period and amount with GST — as they would be issued. */
async function dueList() {
  const b = await billing();
  const { due } = await dueDrafts(b);
  return due.map(({ sub, d }) => ({ college: sub.college.name, kind: d.kind, periodStart: d.start.toISOString(), periodEnd: d.end.toISOString(), total: d.taxable + taxes(d.taxable, Number(sub.gstPct), b.state, sub.college.state, d.gst).gst }));
}

/** Every invoice the filters match — for the register report. */
export async function invoicesReport(q: InvoiceFilters) {
  const today = businessToday();
  const rows = await prisma.invoice.findMany({ where: whereOf(q, today), orderBy: [{ issuedOn: 'desc' }, { number: 'desc' }], take: 5000, include: { college: { select: { name: true, code: true } } } });
  return { items: rows.map((i) => rowOf(i, today)) };
}

/** One invoice in full, for the invoice document. */
export async function invoiceDetail(id: string) {
  const today = businessToday();
  const i = await prisma.invoice.findUnique({ where: { id }, include: { college: { select: { name: true, code: true } }, payments: { orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }] } } });
  if (!i) throw errors.notFound('Invoice');
  return {
    ...rowOf(i, today),
    payments: i.payments.map((p) => ({ id: p.id, amount: p.amount, tds: p.tds, mode: p.mode, reference: p.reference, paidOn: p.paidOn.toISOString(), at: p.createdAt.toISOString() })),
    lines: i.lines as unknown as Line[],
    subtotal: i.subtotal,
    discount: i.discount,
    gstPct: Number(i.gstPct),
    cgst: i.cgst,
    sgst: i.sgst,
    igst: i.igst,
    seller: i.seller as unknown as Seller,
    buyer: i.buyer as unknown as { name: string; code: string; city: string | null; state: string | null; poNumber: string | null },
    voidReason: i.voidReason,
    inWords: inWords(i.total),
    period: `${fmtDay(i.periodStart)} – ${fmtDay(i.periodEnd)}`,
  };
}

// ───────────────────────────── payments ─────────────────────────────

export const PAYMENT_MODES = ['NEFT', 'RTGS', 'UPI', 'CHEQUE', 'CASH', 'OTHER'] as const;
export type PaymentInput = { paidOn: string; amount?: number; tds: number; mode: (typeof PAYMENT_MODES)[number]; reference?: string };

/**
 * Record a payment against an issued invoice: part or all of what is still due, plus any TDS the college deducted.
 * Received + TDS reaching the total settles it (PAID, on the date of this payment). Checked here, not only in the
 * form: never dated after today (IST), never more than the balance. `amount` left out = the whole balance less TDS.
 */
export async function recordPayment(id: string, input: PaymentInput, actor: AuditActor) {
  const paidOn = fromYmd(input.paidOn);
  if (paidOn > businessToday()) throw errors.validation('A payment can’t be dated after today', [{ path: 'paidOn', message: 'Not after today' }]);
  const reference = input.reference?.trim() || null;
  await prisma.$transaction(async (tx) => {
    const i = await tx.invoice.findUnique({ where: { id } });
    if (!i) throw errors.notFound('Invoice');
    if (i.status !== 'ISSUED') throw errors.conflict(i.status === 'PAID' ? 'This invoice is already paid' : 'A void invoice can’t be paid');
    const balance = i.total - i.amountPaid - i.tdsAmount;
    const tds = input.tds;
    const amount = input.amount ?? Math.max(0, balance - tds);
    if (amount + tds <= 0) throw errors.validation('Enter the amount received', [{ path: 'amount', message: 'Enter the amount' }]);
    if (amount + tds > balance) throw errors.validation(`That’s more than the ${inr(balance)} still due`, [{ path: 'amount', message: `At most ${inr(balance)} with TDS` }]);
    const settled = amount + tds === balance;
    // Only if nothing was recorded meanwhile (two people paying at once): the sums are compared as well as the status.
    const done = await tx.invoice.updateMany({
      where: { id, status: 'ISSUED', amountPaid: i.amountPaid, tdsAmount: i.tdsAmount },
      data: { amountPaid: i.amountPaid + amount, tdsAmount: i.tdsAmount + tds, ...(settled ? { status: 'PAID', paidOn, paymentRef: reference } : {}) },
    });
    if (!done.count) throw errors.conflict('This invoice changed just now — open it again');
    await tx.invoicePayment.create({ data: { collegeId: i.collegeId, invoiceId: id, amount, tds, mode: input.mode, reference, paidOn, createdById: actor.actorId ?? null } });
    await audit(
      { ...actor, collegeId: i.collegeId },
      {
        action: 'invoice.payment',
        entityType: 'invoice',
        entityId: id,
        summary: `recorded ${inr(amount)}${tds ? ` + ${inr(tds)} TDS` : ''} for invoice ${i.number}${settled ? ' — paid in full' : ''}`,
        after: { amount, tds, mode: input.mode, reference, paidOn: ymd(paidOn), balance: balance - amount - tds },
      },
      tx,
    );
  });
  return invoiceDetail(id);
}

/** Undo the last payment recorded (a wrong entry): the invoice owes it again, and is no longer paid if it was. */
export async function undoLastPayment(id: string, actor: AuditActor) {
  await prisma.$transaction(async (tx) => {
    const i = await tx.invoice.findUnique({ where: { id } });
    if (!i) throw errors.notFound('Invoice');
    if (i.status === 'VOID') throw errors.conflict('This invoice is void');
    const last = await tx.invoicePayment.findFirst({ where: { invoiceId: id }, orderBy: { createdAt: 'desc' } });
    if (!last) throw errors.conflict('No payment to undo');
    await tx.invoicePayment.delete({ where: { id: last.id } });
    await tx.invoice.update({ where: { id }, data: { amountPaid: Math.max(0, i.amountPaid - last.amount), tdsAmount: Math.max(0, i.tdsAmount - last.tds), status: 'ISSUED', paidOn: null, paymentRef: null } });
    await audit(
      { ...actor, collegeId: i.collegeId },
      {
        action: 'invoice.payment_undone',
        entityType: 'invoice',
        entityId: id,
        summary: `undid the payment of ${inr(last.amount)}${last.tds ? ` + ${inr(last.tds)} TDS` : ''} on invoice ${i.number}`,
        before: { amount: last.amount, tds: last.tds, mode: last.mode, reference: last.reference, paidOn: ymd(last.paidOn) },
      },
      tx,
    );
  });
  return invoiceDetail(id);
}

export async function voidInvoice(id: string, input: { reason: string }, actor: AuditActor) {
  const i = await prisma.invoice.findUnique({ where: { id } });
  if (!i) throw errors.notFound('Invoice');
  if (i.status !== 'ISSUED') throw errors.conflict(i.status === 'PAID' ? 'A paid invoice can’t be voided' : 'This invoice is already void');
  if (i.amountPaid + i.tdsAmount > 0) throw errors.conflict('Payments are recorded on this invoice — undo them before voiding it');
  // A void invoice frees what it billed, so the period can be issued again (a new number; this one isn't reused).
  await prisma.invoice.update({ where: { id }, data: { status: 'VOID', voidReason: input.reason.trim(), key: `${i.key}#void:${i.id}` } });
  await audit({ ...actor, collegeId: i.collegeId }, { action: 'invoice.voided', entityType: 'invoice', entityId: id, summary: `voided invoice ${i.number}`, after: { reason: input.reason } });
  return invoiceDetail(id);
}

// ───────────────────────────── amount in words ─────────────────────────────

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`);
const three = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? two(n % 100) : ''].filter(Boolean).join(' ');

/** Indian numbering: "Rupees Two Lakh Twenty-Two Thousand Eight Hundred Thirty-Six only". */
export function inWords(amount: number) {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return 'Rupees Zero only';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  n %= 1e5;
  const thousand = Math.floor(n / 1e3);
  n %= 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (n) parts.push(three(n));
  return `Rupees ${parts.join(' ')} only`;
}
