'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, Drawer, ErrorState, Field, Input, SkeletonLines, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt, todayIso } from '@/lib/format';
import type { CollegeDetail } from '@/lib/platform';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CollegeFields, collegeSchema, useCollegeForm, type CollegeFormValues } from '../_components/CollegeForm';
import { PasswordPair } from '../onboard/Composer';

/** Dialogs and helpers shared by the Colleges list and a college's Manage page. */

export const MODS = [
  { key: 'placement', name: 'Placement', color: '#B5602A' },
  { key: 'lms', name: 'LMS', color: '#4A58B8' },
  { key: 'leave', name: 'Leave Management', color: '#2C7A8A' },
  { key: 'events', name: 'Events', color: '#A0436F' },
  { key: 'hall', name: 'Hall Booking', color: '#7A5BB0' },
  { key: 'hostel', name: 'Hostel', color: '#5D7A2E' },
];

/** Same rule as the server: the next term starts the day after the current renewal (or today, if that has passed). */
/** The term a renewal would make — as the server makes it: the day after the current term ends, or today (IST) if that's passed. */
export function renewalTerm(currentIso: string, months: number) {
  const cur = new Date(currentIso);
  const today = new Date(`${todayIso()}T00:00:00Z`);
  const next = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate() + 1));
  const startsOn = next < today ? today : next;
  const renewsOn = new Date(Date.UTC(startsOn.getUTCFullYear(), startsOn.getUTCMonth() + months, startsOn.getUTCDate() - 1));
  return { startsOn: startsOn.toISOString(), renewsOn: renewsOn.toISOString() };
}

export type Pricing = NonNullable<CollegeDetail['pricing']>;

/** Platform fee, discount and each module's unit price for the current term — the total updates as you type. */
export function PricingDialog({ id, name, p, onClose }: { id: string; name: string; p: Pricing; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [fee, setFee] = useState(String(p.platformFee));
  const [discount, setDiscount] = useState(String(p.discountPct));
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(p.lines.map((l) => [l.key, String(l.unitPrice)])));
  const n = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? NaN : Number(v));
  const feeN = n(fee);
  const discN = n(discount);
  const lines = p.lines.map((l) => ({ ...l, price: n(prices[l.key] ?? '') }));
  const bad = !(feeN >= 0) || !(discN >= 0) || lines.some((l) => !(l.price >= 0));
  const overLimit = discN > p.discountLimit;
  const subtotal = (feeN || 0) + lines.reduce((a, l) => a + (l.price || 0) * l.quantity, 0);
  const discAmt = subtotal * ((discN || 0) / 100);
  const gst = (subtotal - discAmt) * (p.gstPct / 100);
  const total = Math.round(subtotal - discAmt + gst);
  const save = useMutation({
    mutationFn: () => api.patch(`/platform/colleges/${id}/pricing`, { platformFee: Math.round(feeN), discountPct: discN, lines: lines.map((l) => ({ moduleKey: l.key, unitPrice: Math.round(l.price) })) }),
    onSuccess: () => {
      toast({ message: `Pricing saved · ${fmt.inr(total)} a year` });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      onClose();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const box = 'h-8 w-[110px] rounded-7 border border-control bg-white px-2 text-right text-13 num outline-none focus:border-ink';
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Pricing · ${name}`}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={bad || overLimit} loading={save.isPending} onClick={() => save.mutate()}>
            Save pricing
          </Button>
        </>
      }
    >
      <div className="flex flex-col text-13">
        <div className="flex h-11 items-center gap-3 border-b border-line-soft">
          <span className="flex-1 font-medium">Platform fee</span>
          <span className="text-ink-3">flat / year</span>
          <input aria-label="Platform fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} className={box} />
          <span className="num w-[96px] text-right">{fmt.inr(feeN || 0)}</span>
        </div>
        {lines.map((l) => (
          <div key={l.key} className="flex h-11 items-center gap-3 border-b border-line-soft">
            <span className="flex-1 font-medium">{l.name}</span>
            <span className="num text-ink-3">{l.model === 'FLAT' ? 'flat / year' : `× ${fmt.int(l.quantity)} ${l.unitLabel}s`}</span>
            <input aria-label={`${l.name} price`} inputMode="numeric" value={prices[l.key]} onChange={(e) => setPrices((s) => ({ ...s, [l.key]: e.target.value }))} className={box} />
            <span className="num w-[96px] text-right">{fmt.inr((l.price || 0) * l.quantity)}</span>
          </div>
        ))}
        <div className="flex h-11 items-center gap-3 border-b border-line-soft">
          <span className="flex-1 font-medium">Discount</span>
          <span className="text-ink-3">up to {p.discountLimit}%</span>
          <span className="relative">
            <input aria-label="Discount percent" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className={cx(box, 'pr-6', overLimit && 'border-danger')} />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-3">%</span>
          </span>
          <span className="num w-[96px] text-right">− {fmt.inr(discAmt)}</span>
        </div>
        {overLimit && <span className="pt-1.5 text-12 text-danger">Above {p.discountLimit}% needs Finance approval</span>}
        <div className="flex flex-col gap-1 pt-3">
          <div className="flex justify-between text-ink-3">
            <span>GST {p.gstPct}%</span>
            <span className="num">{fmt.inr(gst)}</span>
          </div>
          <div className="flex justify-between text-14 font-semibold">
            <span>Annual value</span>
            <span className="num">{bad ? '—' : fmt.inr(total)}</span>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** Edit details — the same fields as Step 1; code and address are fixed once the college is activated. */
export function EditCollege({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['platform', 'college', id], queryFn: () => api.get<CollegeDetail>(`/platform/colleges/${id}`) });
  const c = q.data;
  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit details"
      subtitle={c?.name}
      width={760}
      footer={
        c ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" type="submit" form="edit-college-form">
              Save changes
            </Button>
          </>
        ) : undefined
      }
    >
      {!c ? <div className="flex-1 p-6">{q.isError ? <ErrorState message={(q.error as Error).message} /> : <SkeletonLines rows={10} />}</div> : <EditBody c={c} onClose={onClose} />}
    </Drawer>
  );
}

function EditBody({ c, onClose }: { c: CollegeDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const locked = c.stage !== 'DRAFT';
  const form = useCollegeForm({
    name: c.name,
    shortName: c.shortName,
    code: c.code,
    slug: c.slug,
    institution: c.institution,
    affiliation: c.affiliation ?? '',
    type: c.type as CollegeFormValues['type'],
    city: c.city ?? '',
    state: c.state ?? '',
    students: c.students,
    emailDomain: c.emailDomain ?? '',
  });
  const submit = form.handleSubmit(async (v) => {
    try {
      const body = collegeSchema.parse(v);
      await api.patch(`/platform/colleges/${c.id}`, body);
      toast({ message: 'College details saved' });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      onClose();
    } catch (e) {
      const field = e instanceof ApiError ? (e.details as { field?: 'code' | 'slug' } | null)?.field : undefined;
      if (field) form.setError(field, { message: (e as Error).message });
      else toast({ message: (e as Error).message, tone: 'error' });
    }
  });
  return (
    <form id="edit-college-form" onSubmit={submit} noValidate className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#f6f6f4] p-5 max-[700px]:p-3">
      <CollegeFields form={form} locked={locked} excludeId={c.id} />
    </form>
  );
}

export const loginSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the name').max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    password: z.union([z.literal(''), z.string().min(8, 'At least 8 characters').max(72)]),
    confirm: z.string(),
  })
  .refine((v) => !v.password || v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });
export type LoginForm = z.infer<typeof loginSchema>;

/** The College Admin's login: name, email, and a new password. */
export function AdminLogin({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['platform', 'college', id], queryFn: () => api.get<CollegeDetail>(`/platform/colleges/${id}`) });
  const c = q.data;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Admin login"
      description={c?.name}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="admin-login-form" disabled={!c?.admin}>
            Save
          </Button>
        </>
      }
    >
      {!c ? <SkeletonLines rows={4} /> : !c.admin ? <span className="text-13 text-ink-3">No College Admin yet.</span> : <AdminLoginBody c={c} admin={c.admin} onClose={onClose} />}
    </Dialog>
  );
}

function AdminLoginBody({ c, admin, onClose }: { c: CollegeDetail; admin: NonNullable<CollegeDetail['admin']>; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const form = useForm<LoginForm>({ resolver: zodResolver(loginSchema), defaultValues: { name: admin.name, email: admin.email, password: '', confirm: '' } });
  const err = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    const body = { ...(v.name !== admin.name ? { name: v.name } : {}), ...(v.email !== admin.email ? { email: v.email } : {}), ...(v.password ? { password: v.password } : {}) };
    if (!Object.keys(body).length) return onClose();
    try {
      await api.post(`/platform/colleges/${c.id}/admin`, body);
      const copied = v.password ? await navigator.clipboard?.writeText(`${v.email}\n${v.password}`).then(() => true, () => false) : false;
      toast({ message: copied ? 'Admin login saved · email and password copied' : 'Admin login saved' });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) form.setError('email', { message: e.message });
      else toast({ message: (e as Error).message, tone: 'error' });
    }
  });
  return (
    <form id="admin-login-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Full name" required error={err.name?.message}>
        {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} {...form.register('name')} />}
      </Field>
      <Field label="Login email" required error={err.email?.message}>
        {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} type="email" autoComplete="off" {...form.register('email')} />}
      </Field>
      <PasswordPair
        placeholder="Leave blank to keep the current one"
        password={form.register('password')}
        confirm={form.register('confirm')}
        setBoth={(p) => {
          form.setValue('password', p, { shouldValidate: form.formState.isSubmitted });
          form.setValue('confirm', p, { shouldValidate: form.formState.isSubmitted });
        }}
        errors={{ password: err.password?.message, confirm: err.confirm?.message }}
      />
    </form>
  );
}

