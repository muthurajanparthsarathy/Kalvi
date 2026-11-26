import type { BillingCycle, PricingModel } from '@prisma/client';

/** All amounts in whole rupees. */
export type QuoteLine = { moduleKey: string; pricingModel: PricingModel; unitPrice: number; quantity: number };

export type Quote = {
  lines: Array<QuoteLine & { amount: number }>;
  platformFee: number;
  subtotal: number;
  discount: number;
  taxable: number;
  gst: number;
  total: number; // annual contract value incl. GST
  invoices: number;
  perInvoice: number;
  cycle: BillingCycle;
};

/** Monthly billing carries a 5% convenience premium (prototype rule). */
export const MONTHLY_PREMIUM = 0.05;

export function lineAmount(l: Pick<QuoteLine, 'pricingModel' | 'unitPrice' | 'quantity'>): number {
  return l.pricingModel === 'FLAT' ? l.unitPrice : l.unitPrice * l.quantity;
}

export function quote(input: { platformFee: number; lines: QuoteLine[]; discountPct: number; gstPct: number; cycle: BillingCycle }): Quote {
  const lines = input.lines.map((l) => ({ ...l, quantity: l.pricingModel === 'FLAT' ? 1 : l.quantity, amount: lineAmount(l) }));
  const subtotal = input.platformFee + lines.reduce((a, l) => a + l.amount, 0);
  // Rounded step by step the way an invoice rounds them (platform/invoices.ts), so an annual quote and the annual
  // invoice it turns into agree to the rupee.
  const discount = Math.round(subtotal * (input.discountPct / 100));
  const taxable = subtotal - discount;
  const gst = Math.round(taxable * (input.gstPct / 100));
  const total = taxable + gst;
  const invoices = input.cycle === 'ANNUAL' ? 1 : input.cycle === 'SEMESTER' ? 2 : 12;
  const perInvoice = input.cycle === 'MONTHLY' ? (total * (1 + MONTHLY_PREMIUM)) / 12 : total / invoices;
  const r = Math.round;
  return { lines, platformFee: input.platformFee, subtotal: r(subtotal), discount: r(discount), taxable: r(taxable), gst: r(gst), total: r(total), invoices, perInvoice: r(perInvoice), cycle: input.cycle };
}

/**
 * Prorated charge for adding a module mid-term: whole months from the first
 * day of next month until renewal, at the list amount, plus GST
 * (e.g. Leave ₹30 × 4,414 from 1 Nov to 30 Sep = 11 months → ₹1,43,234).
 */
export function prorate(input: { annualAmount: number; gstPct: number; from: Date; renewsOn: Date }): { amount: number; months: number; startsOn: Date } {
  const f = input.from;
  const startsOn = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 1));
  const r = input.renewsOn;
  const months = Math.max(0, (r.getUTCFullYear() - startsOn.getUTCFullYear()) * 12 + (r.getUTCMonth() - startsOn.getUTCMonth()) + 1);
  const amount = Math.round(input.annualAmount * Math.min(12, months) / 12 * (1 + input.gstPct / 100));
  return { amount, months: Math.min(12, months), startsOn };
}

/** Estimated quantities for non-student pricing models. */
export function estimateQuantity(model: 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT', students: number): number {
  if (model === 'FLAT') return 1;
  if (model === 'PER_PERSON') return Math.round(students * 1.0693); // students + staff (Meridian: 4,128 → 4,414)
  if (model === 'PER_RESIDENT') return Math.round(students * 0.218); // hostel residents
  return students;
}

/** ₹8,42,208 / ₹8.42 L / ₹2.24 Cr */
export function inr(n: number): string {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}
export function inrShort(n: number): string {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(n >= 1e6 ? 1 : 2)} L`;
  return inr(n);
}
