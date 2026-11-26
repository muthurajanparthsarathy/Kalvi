'use client';

/**
 * Platform → Invoices: the tax invoices issued to colleges from their subscriptions (server: platform/invoices.ts —
 * billed by each subscription's cycle, trials free until they end, modules added mid-term billed once at their prorated
 * price, numbered per financial year). Generate issues every invoice that is due and not yet made (the server also does
 * it every morning). An invoice opens as the real document — Print / Save PDF, Record payment, Void. The numbers: what
 * was invoiced this financial year, what is outstanding, overdue, and paid. Report: the invoice register.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { printable, type PrintColumn } from '@/components/lms/printable';
import { Button, Dialog, ErrorState, Field, Input, Pager, SearchInput, Select, SkeletonLines, Status, Table, Textarea, useConfirm, useToast, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt, todayIso } from '@/lib/format';
import { PAYMENT_MODES, type BillingProfile, type InvoiceDetail, type InvoiceList, type InvoiceRow, type InvoiceStatus, type PaymentMode } from '@/lib/platform';
import { SingleSelect, type Opt } from '../colleges/CollegeFilters';
import { ListPage, ReportAction, filtersLine, useDebounced } from '../_components/ListPage';
import { invoiceHtml } from './invoiceDoc';

const STATUS: Record<InvoiceStatus, { label: string; color: string }> = {
  ISSUED: { label: 'Issued', color: '#1D5D52' },
  PARTIALLY_PAID: { label: 'Partially paid', color: '#B26B00' },
  OVERDUE: { label: 'Overdue', color: '#B42318' },
  PAID: { label: 'Paid', color: '#2F7A4D' },
  VOID: { label: 'Void', color: '#A3A6AC' },
};
const STATUSES: Opt[] = [['', 'Any status'], ['ISSUED', 'Issued'], ['PARTIALLY_PAID', 'Partially paid'], ['OVERDUE', 'Overdue'], ['PAID', 'Paid'], ['VOID', 'Void']];
const period = (r: InvoiceRow) => `${fmt.date(r.periodStart)} – ${fmt.date(r.periodEnd)}`;

const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'number', label: 'Invoice no.', w: 1.4 },
  { key: 'date', label: 'Date' },
  { key: 'college', label: 'College', w: 1.6 },
  { key: 'period', label: 'Period', w: 1.8 },
  { key: 'taxable', label: 'Taxable', num: true },
  { key: 'gst', label: 'GST', num: true },
  { key: 'total', label: 'Total', num: true, w: 1.1 },
  { key: 'balance', label: 'Balance', num: true },
  { key: 'status', label: 'Status' },
  { key: 'paid', label: 'Paid on' },
];

export default function InvoicesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [status, setStatus] = useState('');
  const [college, setCollege] = useState('');
  const [fy, setFy] = useState('');
  const [page, setPage] = useState(1);
  // ?open=<id> (from Ctrl+K) opens that invoice straight away.
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(() => params.get('open'));
  const [billingOpen, setBillingOpen] = useState(false);
  useEffect(() => setPage(1), [dq, status, college, fy]);
  const filters = { q: dq || undefined, status: status || undefined, collegeId: college || undefined, fy: fy || undefined };
  const query = { ...filters, page, pageSize: 50 };
  const list = useQuery({ queryKey: ['platform', 'invoices', query], queryFn: () => api.get<InvoiceList>('/platform/invoices', query), placeholderData: keepPreviousData });
  const d = list.data;
  const filtering = !!(dq || status || college || fy);
  const start = d ? (d.page - 1) * d.pageSize : 0;

  const generate = useMutation({
    mutationFn: () => api.post<{ created: number }>('/platform/invoices/generate', {}),
    onSuccess: (r) => {
      toast({ message: r.created ? `Issued ${r.created} ${r.created === 1 ? 'invoice' : 'invoices'}` : 'No invoices were due', tone: r.created ? 'success' : 'info' });
      void qc.invalidateQueries({ queryKey: ['platform', 'invoices'] });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  // Issuing takes nothing away, so a plain primary button — and the confirm says exactly what will be issued.
  const askGenerate = async () => {
    if (!d?.dueNow) return;
    const total = d.due.reduce((a, x) => a + x.total, 0);
    const ok = await confirm({
      title: `Issue ${d.dueNow} ${d.dueNow === 1 ? 'invoice' : 'invoices'}?`,
      body: (
        <span className="flex flex-col gap-3">
          <span className="flex max-h-[240px] flex-col overflow-y-auto rounded-8 border border-line text-13">
            {d.due.map((x, i) => (
              <span key={i} className="flex items-baseline gap-3 border-b border-line-soft px-3 py-2 last:border-b-0">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-ink">{x.college}</span>
                  <span className="num text-12 text-ink-3">
                    {x.kind === 'ADDON' ? 'Module added mid-term · ' : ''}
                    {fmt.date(x.periodStart)} – {fmt.date(x.periodEnd)}
                  </span>
                </span>
                <span className="num font-medium text-ink">{fmt.inr(x.total)}</span>
              </span>
            ))}
          </span>
          <span className="flex items-baseline justify-between text-14 font-semibold text-ink">
            <span>Total</span>
            <span className="num">{fmt.inr(total)}</span>
          </span>
          <span>Dated today and numbered in FY {d.summary.fy}. An issued invoice can be voided, but its number isn’t used again.</span>
        </span>
      ),
      action: 'Issue',
      tone: 'primary',
      icon: 'file',
    });
    if (ok) generate.mutate();
  };

  const columns: Column<InvoiceRow>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{start + (d?.items.indexOf(r) ?? 0) + 1}</span> },
    { key: 'number', header: 'Invoice no.', width: '150px', render: (r) => <span className="mono truncate text-125 font-medium">{r.number}</span> },
    {
      key: 'college',
      header: 'College',
      width: 'minmax(0,1.4fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.college}</span>
          {r.kind === 'ADDON' && <span className="truncate text-115 text-ink-3">Module added mid-term</span>}
        </span>
      ),
    },
    { key: 'period', header: 'Period', width: 'minmax(0,1.3fr)', hideOnMobile: true, render: (r) => <span className="num truncate text-125 text-ink-2">{period(r)}</span> },
    { key: 'issued', header: 'Issued', width: '100px', render: (r) => <span className="num text-125 text-ink-2">{fmt.date(r.issuedOn)}</span> },
    { key: 'due', header: 'Due', width: '100px', hideOnMobile: true, render: (r) => <span className="num text-125 text-ink-2">{fmt.date(r.dueOn)}</span> },
    { key: 'total', header: 'Amount', width: '120px', align: 'right', render: (r) => <span className="num font-medium">{fmt.inr(r.total)}</span> },
    { key: 'balance', header: 'Balance', width: '110px', align: 'right', hideOnMobile: true, render: (r) => <span className="num text-ink-2">{r.balance ? fmt.inr(r.balance) : '—'}</span> },
    { key: 'status', header: 'Status', width: '118px', render: (r) => <Status color={STATUS[r.status].color}>{STATUS[r.status].label}</Status> },
  ];

  const buildReport = async () => {
    const r = await api.get<{ items: InvoiceRow[] }>('/platform/invoices/report', filters);
    const sum = (k: 'taxable' | 'gst' | 'total') => r.items.filter((i) => i.status !== 'VOID').reduce((a, i) => a + i[k], 0);
    return printable({
      id: 'platform-invoices',
      title: 'Invoice register',
      columns: REPORT_COLUMNS,
      orientation: 'landscape',
      rows: r.items.map((i, k) => ({ sno: k + 1, number: i.number, date: fmt.date(i.issuedOn), college: i.college, period: period(i), taxable: fmt.inr(i.taxable), gst: fmt.inr(i.gst), total: fmt.inr(i.total), balance: i.balance ? fmt.inr(i.balance) : '—', status: STATUS[i.status].label, paid: i.paidOn ? fmt.date(i.paidOn) : '—' })),
      filters: filtersLine([fy && `FY ${fy}`, status && `Status: ${STATUS[status as InvoiceStatus]?.label}`, college && `College: ${d?.colleges.find((c) => c.id === college)?.name ?? 'one college'}`, dq && `Search "${dq}"`]),
      counts: `${fmt.int(r.items.length)} ${r.items.length === 1 ? 'invoice' : 'invoices'}`,
      summary: [['Taxable', fmt.inr(sum('taxable'))], ['GST', fmt.inr(sum('gst'))], ['Total', fmt.inr(sum('total'))]],
      filename: 'invoice-register',
      rowNoun: ['invoice', 'invoices'],
      empty: 'No invoices match these filters.',
      meta: 'Platform console',
      signatory: 'Authorised signatory',
    });
  };

  return (
    <ListPage
      title="Invoices"
      meta={d ? `${fmt.int(d.total)} ${d.total === 1 ? 'invoice' : 'invoices'}` : undefined}
      actions={
        <>
          <Button icon="edit" onClick={() => setBillingOpen(true)}>
            Billing details
          </Button>
          <Button variant="primary" icon="file" loading={generate.isPending} disabled={!d?.dueNow} onClick={() => void askGenerate()}>
            {d?.dueNow ? `Generate ${d.dueNow} due ${d.dueNow === 1 ? 'invoice' : 'invoices'}` : 'No invoices due'}
          </Button>
        </>
      }
      tiles={
        d
          ? [
              [`Invoiced · FY ${d.summary.fy}`, fmt.inr(d.summary.invoiced.amount)],
              ['Outstanding', fmt.inr(d.summary.outstanding.amount)],
              ['Overdue', fmt.inr(d.summary.overdue.amount)],
              [`Paid · FY ${d.summary.fy}`, fmt.inr(d.summary.paid.amount)],
            ]
          : undefined
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} label="Search invoices" placeholder="Search invoice no. or college" className="h-9! min-w-[200px] flex-[2] rounded-8! bg-white px-3!" />
        <SingleSelect label="Status" options={STATUSES} value={status} onChange={setStatus} fill matchField />
        <SingleSelect label="College" options={[['', 'Every college'], ...(d?.colleges ?? []).map((c) => [c.id, c.name] as const)]} value={college} onChange={setCollege} fill matchField />
        <SingleSelect label="Year" options={[['', 'Every year'], ...(d?.years ?? []).map((y) => [y, `FY ${y}`] as const)]} value={fy} onChange={setFy} fill matchField />
        <ReportAction build={buildReport} disabled={!d} />
        {filtering && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setStatus('');
              setCollege('');
              setFy('');
            }}
            className="h-9 shrink-0 rounded-7 px-2 text-13 font-medium text-ink-3 hover:bg-shell hover:text-ink"
          >
            Clear all
          </button>
        )}
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : (
        <div className="overflow-hidden rounded-12 border border-card bg-white">
          <Table
            label="Invoices"
            columns={columns}
            rows={d?.items ?? []}
            rowKey={(r) => r.id}
            loading={list.isLoading}
            rowHeight={52}
            onRowClick={(r) => setOpen(r.id)}
            empty={<p className="py-8 text-center text-13 text-ink-3">{filtering ? 'Nothing matches' : d?.dueNow ? 'No invoices yet — generate the ones that are due' : 'No invoices yet'}</p>}
          />
        </div>
      )}
      {d && d.total > d.pageSize && <Pager page={d.page} pageCount={d.pageCount} total={d.total} shown={d.items.length} onPage={setPage} />}
      {open && <InvoiceWindow id={open} onClose={() => setOpen(null)} />}
      {billingOpen && <BillingDetails onClose={() => setBillingOpen(false)} />}
    </ListPage>
  );
}

/** India's states and union territories — a college's state is matched against Kalvi's for CGST + SGST or IGST. */
const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

/**
 * Kalvi's billing details — the seller on every invoice: legal name, address, state (decides CGST + SGST or IGST),
 * GSTIN, PAN, billing email, bank, the number prefix, payment terms and SAC. New invoices use them; issued ones keep
 * what they were issued with (void and generate again to re-issue one).
 */
function BillingDetails({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['platform', 'billing-profile'], queryFn: () => api.get<BillingProfile>('/platform/billing-profile') });
  const [v, setV] = useState<BillingProfile | null>(null);
  useEffect(() => {
    if (q.data && !v) setV(q.data);
  }, [q.data, v]);
  const set = <K extends keyof BillingProfile>(k: K, value: BillingProfile[K]) => setV((x) => (x ? { ...x, [k]: value } : x));
  const setBank = (k: keyof BillingProfile['bank'], value: string) => setV((x) => (x ? { ...x, bank: { ...x.bank, [k]: value } } : x));
  const save = useMutation({
    mutationFn: () => {
      const { missing: _m, updatedAt: _u, updatedBy: _b, ...body } = v!;
      return api.put<BillingProfile>('/platform/billing-profile', body);
    },
    onSuccess: (data) => {
      qc.setQueryData(['platform', 'billing-profile'], data);
      void qc.invalidateQueries({ queryKey: ['platform', 'invoices'] });
      toast({ message: 'Billing details saved', tone: 'success' });
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const ok = !!v && v.name.trim().length >= 2 && v.address.trim().length >= 5 && !!v.state && /^[A-Za-z0-9-]{1,10}$/.test(v.prefix.trim()) && /^\d{6}$/.test(v.sac.trim());
  return (
    <Dialog
      open
      onClose={onClose}
      title="Billing details"
      width={680}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!ok} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !v ? (
        <SkeletonLines rows={8} />
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[640px]:grid-cols-1">
          <Field label="Legal name" className="col-span-2 max-[640px]:col-span-1">
            {(id) => <Input id={id} value={v.name} onChange={(e) => set('name', e.target.value)} data-autofocus />}
          </Field>
          <Field label="Address" className="col-span-2 max-[640px]:col-span-1">
            {(id) => <Textarea id={id} rows={3} value={v.address} onChange={(e) => set('address', e.target.value)} />}
          </Field>
          <Field label="State">
            {(id) => (
              <Select id={id} value={v.state} onChange={(e) => set('state', e.target.value)}>
                <option value="">Choose a state</option>
                {STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="GSTIN">{(id) => <Input id={id} value={v.gstin} maxLength={15} className="uppercase" onChange={(e) => set('gstin', e.target.value.toUpperCase())} />}</Field>
          <Field label="PAN" optional>
            {(id) => <Input id={id} value={v.pan} maxLength={10} className="uppercase" onChange={(e) => set('pan', e.target.value.toUpperCase())} />}
          </Field>
          <Field label="Billing email" optional>
            {(id) => <Input id={id} type="email" value={v.email} onChange={(e) => set('email', e.target.value)} />}
          </Field>
          <Field label="Bank" optional>
            {(id) => <Input id={id} value={v.bank.name} onChange={(e) => setBank('name', e.target.value)} />}
          </Field>
          <Field label="Account number" optional>
            {(id) => <Input id={id} value={v.bank.account} inputMode="numeric" onChange={(e) => setBank('account', e.target.value)} />}
          </Field>
          <Field label="IFSC" optional>
            {(id) => <Input id={id} value={v.bank.ifsc} maxLength={11} className="uppercase" onChange={(e) => setBank('ifsc', e.target.value.toUpperCase())} />}
          </Field>
          <Field label="Invoice prefix">{(id) => <Input id={id} value={v.prefix} maxLength={10} className="uppercase" onChange={(e) => set('prefix', e.target.value.toUpperCase())} />}</Field>
          <Field label="Payment terms (days)">
            {(id) => <Input id={id} type="number" min={0} max={120} value={String(v.paymentDays)} onChange={(e) => set('paymentDays', Number(e.target.value) || 0)} />}
          </Field>
          <Field label="SAC">{(id) => <Input id={id} value={v.sac} maxLength={6} inputMode="numeric" onChange={(e) => set('sac', e.target.value)} />}</Field>
        </div>
      )}
    </Dialog>
  );
}

/** One invoice as the real document, with Print / Save PDF, and (while unpaid) Record payment and Void. */
function InvoiceWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const frame = useRef<HTMLIFrameElement>(null);
  const q = useQuery({ queryKey: ['platform', 'invoice', id], queryFn: () => api.get<InvoiceDetail>(`/platform/invoices/${id}`) });
  const inv = q.data;
  const confirm = useConfirm();
  const [mode, setMode] = useState<'view' | 'pay' | 'void'>('view');
  // The payment: today (IST) and the whole balance to start with — the usual case — every part changeable.
  const today = todayIso();
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState('');
  const [tds, setTds] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('NEFT');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const unpaid = !!inv && (inv.status === 'ISSUED' || inv.status === 'OVERDUE' || inv.status === 'PARTIALLY_PAID');
  const startPay = () => {
    setPaidOn(today);
    setAmount(inv ? String(inv.balance) : '');
    setTds('');
    setReference('');
    setMode('pay');
  };
  const amountN = amount.trim() === '' ? NaN : Number(amount.replace(/[^0-9]/g, ''));
  const tdsN = tds.trim() === '' ? 0 : Number(tds.replace(/[^0-9]/g, ''));
  const payError = !inv
    ? null
    : !paidOn
      ? 'Pick the date it came in'
      : paidOn > today
        ? 'A payment can’t be dated after today'
        : !Number.isFinite(amountN)
          ? 'Enter the amount received'
          : amountN + tdsN <= 0
            ? 'Enter the amount received'
            : amountN + tdsN > inv.balance
              ? `That’s more than the ${fmt.inr(inv.balance)} still due`
              : null;
  const beforeInvoice = !!inv && !!paidOn && paidOn < inv.issuedOn.slice(0, 10);
  const after = (message: string) => (data: InvoiceDetail) => {
    qc.setQueryData(['platform', 'invoice', id], data);
    void qc.invalidateQueries({ queryKey: ['platform', 'invoices'] });
    setMode('view');
    toast({ message, tone: 'success' });
  };
  const failed = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const pay = useMutation({ mutationFn: () => api.post<InvoiceDetail>(`/platform/invoices/${id}/pay`, { paidOn, amount: amountN, tds: tdsN, mode: payMode, reference: reference.trim() || undefined }), onSuccess: after('Payment recorded'), onError: failed });
  const undo = useMutation({ mutationFn: () => api.post<InvoiceDetail>(`/platform/invoices/${id}/undo-payment`), onSuccess: after('Payment undone'), onError: failed });
  const voidIt = useMutation({ mutationFn: () => api.post<InvoiceDetail>(`/platform/invoices/${id}/void`, { reason }), onSuccess: after('Invoice voided'), onError: failed });
  const last = inv?.payments[inv.payments.length - 1];
  const askUndo = async () => {
    if (!last || !inv) return;
    const ok = await confirm({
      title: `Undo the payment of ${fmt.inr(last.amount)}${last.tds ? ` + ${fmt.inr(last.tds)} TDS` : ''}?`,
      body: `Recorded for ${fmt.date(last.paidOn)}${last.reference ? ` (Ref. ${last.reference})` : ''}. ${inv.number} owes it again${inv.status === 'PAID' ? ' and is no longer paid' : ''}; the audit log keeps the entry.`,
      action: 'Undo payment',
    });
    if (ok) undo.mutate();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={inv ? `Invoice ${inv.number}` : 'Invoice'}
      width={920}
      footer={
        mode === 'pay' ? (
          <>
            <Button onClick={() => setMode('view')}>Back</Button>
            <Button variant="primary" loading={pay.isPending} disabled={!!payError} onClick={() => pay.mutate()}>
              Record payment
            </Button>
          </>
        ) : mode === 'void' ? (
          <>
            <Button onClick={() => setMode('view')}>Back</Button>
            <Button variant="primary" loading={voidIt.isPending} disabled={reason.trim().length < 3} onClick={() => voidIt.mutate()}>
              Void invoice
            </Button>
          </>
        ) : (
          <>
            {/* An invoice with payments on it can't be voided until they are undone. */}
            {unpaid && inv && inv.paid + inv.tds === 0 && <Button onClick={() => setMode('void')}>Void</Button>}
            {unpaid && <Button onClick={startPay}>Record payment</Button>}
            <Button variant="primary" icon="download" disabled={!inv} onClick={() => frame.current?.contentWindow?.print()}>
              Print / Save PDF
            </Button>
          </>
        )
      }
    >
      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !inv ? (
        <SkeletonLines rows={10} />
      ) : (
        <div className="flex flex-col gap-3">
          {mode === 'pay' && (
            <div className="flex flex-col gap-3 rounded-10 border border-line p-3">
              <div className="flex items-baseline justify-between text-13">
                <span className="text-ink-3">Balance due</span>
                <b className="num font-semibold">{fmt.inr(inv.balance)}</b>
              </div>
              <div className="grid grid-cols-3 gap-3 max-[700px]:grid-cols-1">
                <Field label="Paid on" required error={paidOn > today ? 'Not after today' : null} help={beforeInvoice && paidOn <= today ? `Before the invoice date (${fmt.date(inv.issuedOn)})` : undefined}>
                  {(fid, d, invd) => <Input id={fid} aria-describedby={d} invalid={invd} type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />}
                </Field>
                <Field label="Amount received" required>
                  {(fid) => <Input id={fid} mono inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className="text-right" />}
                </Field>
                <Field label="TDS deducted" optional>
                  {(fid) => <Input id={fid} mono inputMode="numeric" value={tds} placeholder="0" onChange={(e) => setTds(e.target.value)} className="text-right" />}
                </Field>
                <Field label="Mode" required>
                  {(fid) => (
                    <Select id={fid} value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentMode)}>
                      {PAYMENT_MODES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Reference" optional className="col-span-2 max-[700px]:col-span-1">
                  {(fid) => <Input id={fid} value={reference} placeholder="UTR, cheque no. …" onChange={(e) => setReference(e.target.value)} />}
                </Field>
              </div>
              {payError && paidOn <= today && <span className="text-12 text-danger">{payError}</span>}
            </div>
          )}
          {inv.payments.length > 0 && mode === 'view' && (
            <div className="flex flex-col rounded-10 border border-line text-13">
              <div className="flex items-center justify-between gap-3 border-b border-line-soft px-3 py-2">
                <b className="font-semibold">Payments</b>
                <span className="num text-ink-3">
                  {fmt.inr(inv.paid)} received{inv.tds ? ` + ${fmt.inr(inv.tds)} TDS` : ''}
                  {inv.balance ? ` · ${fmt.inr(inv.balance)} due` : ''}
                </span>
              </div>
              {inv.payments.map((p) => (
                <div key={p.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line-soft px-3 py-2 last:border-b-0">
                  <span className="num w-[90px] text-ink-2">{fmt.date(p.paidOn)}</span>
                  <span className="w-[64px] text-ink-3">{PAYMENT_MODES.find(([v]) => v === p.mode)?.[1] ?? p.mode}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-3">{p.reference ?? ''}</span>
                  <span className="num font-medium">{fmt.inr(p.amount)}</span>
                  {p.tds > 0 && <span className="num text-12 text-ink-3">+ {fmt.inr(p.tds)} TDS</span>}
                  {p.id === last?.id && inv.status !== 'VOID' && (
                    <Button size="sm" variant="ghost" loading={undo.isPending} onClick={() => void askUndo()}>
                      Undo payment
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          {mode === 'void' && (
            <div className="rounded-10 border border-line p-3">
              <Field label="Why is it void?" help="The invoice stays in the register, marked void; its number isn’t used again.">
                {(fid) => <Input id={fid} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}
              </Field>
            </div>
          )}
          <iframe ref={frame} title={`Invoice ${inv.number}`} srcDoc={invoiceHtml(inv)} className="h-[68vh] w-full rounded-8 border border-line bg-white" />
        </div>
      )}
    </Dialog>
  );
}
