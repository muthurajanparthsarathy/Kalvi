/**
 * The tax invoice itself, as one printable A4 page (shown in the invoice window; Print / Save PDF prints exactly this).
 * Seller (Kalvi) and buyer (the college) as they were when it was issued; invoice number, dates, billing period, place
 * of supply and PO; the lines with SAC, quantity, rate and amount; subtotal, discount, taxable value, CGST + SGST or
 * IGST, the total and the total in words; how to pay; a PAID or VOID mark when it is.
 */
import type { InvoiceDetail } from '@/lib/platform';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
const row = (label: string, value: string) => (value ? `<tr><td class="k">${esc(label)}</td><td>${value}</td></tr>` : '');

export function invoiceHtml(inv: InvoiceDetail): string {
  const s = inv.seller;
  const b = inv.buyer;
  const half = inv.gstPct / 2;
  const tax = inv.igst
    ? `<tr><td>IGST @ ${inv.gstPct}%</td><td class="n">${money(inv.igst)}</td></tr>`
    : `<tr><td>CGST @ ${half}%</td><td class="n">${money(inv.cgst)}</td></tr><tr><td>SGST @ ${half}%</td><td class="n">${money(inv.sgst)}</td></tr>`;
  const bank = s.bank.name || s.bank.account ? `<p><b>Bank</b> ${esc(s.bank.name)}${s.bank.account ? ` · A/c ${esc(s.bank.account)}` : ''}${s.bank.ifsc ? ` · IFSC ${esc(s.bank.ifsc)}` : ''}</p>` : '';
  const stamp = inv.status === 'PAID' ? '<div class="stamp">PAID</div>' : inv.status === 'VOID' ? '<div class="stamp void">VOID</div>' : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)}</title><style>
@page { size: A4 portrait; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; padding: 22px; font: 11.5px/1.45 'Segoe UI', system-ui, -apple-system, sans-serif; color: #17181b; background: #fff; }
.head { display: flex; justify-content: space-between; gap: 24px; padding-bottom: 12px; border-bottom: 2px solid #17181b; }
.head h1 { margin: 0 0 4px; font-size: 20px; letter-spacing: -.01em; }
.muted { color: #6b6f76; }
.head .addr { white-space: pre-line; }
.title { text-align: right; }
.title h2 { margin: 0 0 4px; font-size: 17px; letter-spacing: .12em; }
.title .no { font-size: 13px; font-weight: 700; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 14px 0; }
.box { border: 1px solid #e2e0db; border-radius: 6px; padding: 10px 12px; }
.box h3 { margin: 0 0 6px; font-size: 9.5px; letter-spacing: .08em; text-transform: uppercase; color: #6b6f76; }
.box b.name { font-size: 13px; }
.kv { width: 100%; border-collapse: collapse; }
.kv td { padding: 2px 0; border: 0; vertical-align: top; }
.kv td.k { width: 42%; color: #6b6f76; }
table.lines { width: 100%; border-collapse: collapse; }
.lines th, .lines td { padding: 7px 8px; border: 1px solid #e2e0db; vertical-align: top; }
.lines th { background: #f2f1ee; text-align: left; font-size: 10.5px; }
.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.totals { width: 48%; margin: 10px 0 0 auto; border-collapse: collapse; }
.totals td { padding: 4px 8px; }
.totals tr.grand td { padding-top: 7px; border-top: 2px solid #17181b; font-size: 13.5px; font-weight: 700; }
.words { margin-top: 10px; padding: 8px 12px; border-radius: 6px; background: #f7f6f3; }
.foot { display: flex; justify-content: space-between; gap: 24px; margin-top: 22px; }
.foot p { margin: 0 0 4px; }
.sign { min-width: 200px; text-align: right; }
.sign .line { margin-top: 44px; padding-top: 4px; border-top: 1px solid #c8c6c0; }
.note { margin-top: 22px; font-size: 10px; text-align: center; color: #6b6f76; }
.stamp { position: fixed; top: 40%; left: 50%; transform: translate(-50%, -50%) rotate(-18deg); font-size: 92px; font-weight: 800; letter-spacing: .12em; color: #2f7a4d; opacity: .09; pointer-events: none; }
.stamp.void { color: #b42318; }
.voided { margin-top: 10px; padding: 8px 12px; border: 1px solid #f3c7c1; border-radius: 6px; background: #fdf0ee; color: #8f1d12; }
@media print { body { padding: 0; } }
</style></head><body>${stamp}
<div class="head">
  <div>
    <h1>${esc(s.name)}</h1>
    ${s.address ? `<div class="addr muted">${esc(s.address)}</div>` : ''}
    <div class="muted">${[s.state && `State: ${esc(s.state)}`, `GSTIN: ${s.gstin ? esc(s.gstin) : '—'}`, s.pan && `PAN: ${esc(s.pan)}`].filter(Boolean).join(' · ')}</div>
    ${s.email ? `<div class="muted">${esc(s.email)}</div>` : ''}
  </div>
  <div class="title">
    <h2>TAX INVOICE</h2>
    <div class="no">${esc(inv.number)}</div>
    <div class="muted">${inv.kind === 'ADDON' ? 'Module added mid-term' : 'Subscription'}</div>
  </div>
</div>
<div class="grid">
  <div class="box">
    <h3>Bill to</h3>
    <b class="name">${esc(b.name)}</b>
    <div class="muted">${[b.code, b.city, b.state].filter(Boolean).map(esc).join(' · ')}</div>
  </div>
  <div class="box">
    <h3>Invoice</h3>
    <table class="kv">
      ${row('Invoice no.', esc(inv.number))}
      ${row('Invoice date', day(inv.issuedOn))}
      ${row('Due date', day(inv.dueOn))}
      ${row('Billing period', esc(inv.period))}
      ${row('Place of supply', esc(b.state ?? ''))}
      ${row('PO number', esc(b.poNumber ?? ''))}
    </table>
  </div>
</div>
<table class="lines">
  <thead><tr><th style="width:44px">S.No</th><th>Description</th><th style="width:70px">SAC</th><th class="n" style="width:70px">Qty</th><th class="n" style="width:100px">Rate</th><th class="n" style="width:120px">Amount</th></tr></thead>
  <tbody>${inv.lines
    .map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td>${esc(l.sac)}</td><td class="n">${l.quantity.toLocaleString('en-IN')}</td><td class="n">${money(l.rate)}</td><td class="n">${money(l.amount)}</td></tr>`)
    .join('')}</tbody>
</table>
<table class="totals">
  <tr><td>Subtotal</td><td class="n">${money(inv.subtotal)}</td></tr>
  ${inv.discount ? `<tr><td>Discount</td><td class="n">− ${money(inv.discount)}</td></tr>` : ''}
  <tr><td>Taxable value</td><td class="n">${money(inv.taxable)}</td></tr>
  ${tax}
  <tr class="grand"><td>Total</td><td class="n">${money(inv.total)}</td></tr>
</table>
<div class="words"><b>Amount in words:</b> ${esc(inv.inWords)}</div>
${inv.status === 'VOID' ? `<div class="voided"><b>Void.</b> ${esc(inv.voidReason ?? '')}</div>` : ''}
${inv.status === 'PAID' && inv.paidOn ? `<div class="words"><b>Paid</b> on ${day(inv.paidOn)}${inv.paymentRef ? ` · Ref. ${esc(inv.paymentRef)}` : ''}${inv.tds ? ` · TDS ${money(inv.tds)}` : ''}</div>` : ''}
${inv.status !== 'PAID' && inv.status !== 'VOID' && inv.paid + inv.tds > 0 ? `<div class="words"><b>Received</b> ${money(inv.paid)}${inv.tds ? ` + TDS ${money(inv.tds)}` : ''} · <b>Balance due</b> ${money(inv.balance)}</div>` : ''}
<div class="foot">
  <div>
    ${inv.status === 'PAID' || inv.status === 'VOID' ? '' : `<p><b>Payment</b> due by ${day(inv.dueOn)}. Please quote ${esc(inv.number)} with your payment.</p>`}
    ${bank}
  </div>
  <div class="sign">For ${esc(s.name)}<div class="line">Authorised signatory</div></div>
</div>
<div class="note">This is a computer-generated invoice.</div>
</body></html>`;
}
