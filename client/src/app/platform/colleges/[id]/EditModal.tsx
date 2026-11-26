'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Dialog, Field, Input, ModuleGlyph, Notice, Toggle, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import type { CollegeDetail, Feature } from '@/lib/platform';
import { FeatureChecklist, FeaturesToggle } from '@/components/platform/ModuleRows';
import { CollegeFields, collegeSchema, useCollegeForm, type CollegeFormValues } from '../../_components/CollegeForm';
import { PasswordPair } from '../../onboard/Composer';
import { loginSchema, type LoginForm } from '../shared';

type Section = 'college' | 'modules' | 'pricing' | 'admin';
type Model = 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT';
type Mod = { key: string; name: string; color: string; icon: string; built: boolean; model: Model; listPrice: number; quantity: number; unitLabel: string; price: string; prorated: number | null; trial: string | null; features: Feature[] };

const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? NaN : Number(v));
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
const sameList = (a: string[] = [], b: string[] = []) => sameSet(new Set(a), new Set(b));

/**
 * One place to edit a college: details, modules (on/off), pricing and the College Admin's login.
 * Nothing is saved until "Save changes", which saves every changed section in turn.
 */
export function EditCollegeModal({ c, onClose, start = 'college', focusModule }: { c: CollegeDetail; onClose: () => void; start?: Section; focusModule?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [section, setSection] = useState<Section>(start);
  const [saving, setSaving] = useState(false);
  const draft = c.stage === 'DRAFT';
  const hasSub = !!c.pricing && c.canAddModules;

  // ① College details
  const college = useCollegeForm({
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

  // ② Modules — every module, on or off, and the features of each one that's on (as when it was added).
  const priced = new Map((c.pricing?.lines ?? []).map((l) => [l.key, l]));
  const mods: Mod[] = useMemo(
    () => [
      ...c.moduleItems.map((m) => {
        const l = priced.get(m.key);
        return { key: m.key, name: m.name, color: m.color, icon: m.icon, built: m.built, model: (l?.model ?? 'FLAT') as Model, listPrice: l?.unitPrice ?? 0, quantity: l?.quantity ?? 1, unitLabel: l?.unitLabel ?? 'unit', price: m.price, prorated: null, trial: m.trial, features: m.features };
      }),
      ...c.addable.map((m) => ({ key: m.key, name: m.name, color: m.color, icon: m.icon, built: m.built, model: m.model, listPrice: m.unitPrice, quantity: m.quantity, unitLabel: m.unitLabel, price: m.price, prorated: m.prorated, trial: null, features: m.features ?? [] })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c],
  );
  const startOn = useMemo(() => new Set(c.moduleItems.map((m) => m.key)), [c]);
  const [on, setOn] = useState<Set<string>>(startOn);
  // Switched-off features per module; a module being added starts with all of its features on.
  const startOff = useMemo(() => Object.fromEntries(c.moduleItems.map((m) => [m.key, m.features.filter((f) => !f.on).map((f) => f.key)])) as Record<string, string[]>, [c]);
  const [off, setOff] = useState<Record<string, string[]>>(startOff);
  // Opened from a module's "Edit features": its feature checklist starts open.
  const [openFeatures, setOpenFeatures] = useState<string | null>(focusModule ?? null);
  const featuresChanged = mods.filter((m) => on.has(m.key) && !sameList(off[m.key], startOff[m.key]));
  const modsChanged = !sameSet(on, startOn);

  // ③ Pricing
  const p = c.pricing;
  const [fee, setFee] = useState(String(p?.platformFee ?? 0));
  const [discount, setDiscount] = useState(String(p?.discountPct ?? 0));
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(mods.map((m) => [m.key, String(m.listPrice)])));
  const lines = mods.filter((m) => on.has(m.key)).map((m) => ({ ...m, unit: num(prices[m.key] ?? '') }));
  const feeN = num(fee);
  const discN = num(discount);
  const priceBad = !(feeN >= 0) || !(discN >= 0) || lines.some((l) => !(l.unit >= 0));
  const overLimit = !!p && discN > p.discountLimit;
  // Rounded step by step like the server's quote and an invoice; a "coming soon" module is never billed.
  const subtotal = (feeN || 0) + lines.filter((l) => l.built).reduce((a, l) => a + (l.unit || 0) * l.quantity, 0);
  const discAmt = Math.round(subtotal * ((discN || 0) / 100));
  const gst = Math.round((subtotal - discAmt) * ((p?.gstPct ?? 18) / 100));
  const newTotal = subtotal - discAmt + gst;

  // ④ Admin login
  const admin = useForm<LoginForm>({ resolver: zodResolver(loginSchema), defaultValues: { name: c.admin?.name ?? '', email: c.admin?.email ?? '', password: '', confirm: '' } });

  const dirty: Record<Section, boolean> = {
    college: college.formState.isDirty,
    modules: modsChanged || featuresChanged.length > 0,
    pricing: !!p && (feeN !== p.platformFee || discN !== p.discountPct || lines.some((l) => l.unit !== l.listPrice)),
    admin: admin.formState.isDirty,
  };
  const anyDirty = Object.values(dirty).some(Boolean);

  const sections: Array<{ key: Section; label: string; show: boolean }> = [
    { key: 'college', label: 'College details', show: true },
    { key: 'modules', label: 'Modules', show: hasSub },
    { key: 'pricing', label: 'Pricing', show: hasSub },
    { key: 'admin', label: 'Admin login', show: !draft && !!c.admin },
  ];

  const close = async () => {
    if (anyDirty && !(await confirm({ title: 'Discard your changes?', body: 'Nothing you changed here has been saved.', action: 'Discard changes' }))) return;
    onClose();
  };

  const save = async () => {
    // Check every changed section first, and open the first one with a problem.
    if (dirty.college && !(await college.trigger())) return setSection('college');
    if (dirty.admin && !(await admin.trigger())) return setSection('admin');
    if ((dirty.pricing || modsChanged) && (priceBad || overLimit)) return setSection('pricing');
    const turnOff = mods.filter((m) => startOn.has(m.key) && !on.has(m.key));
    const turnOn = mods.filter((m) => !startOn.has(m.key) && on.has(m.key));
    // Features newly switched off on modules the college already has — gone for everyone there on save.
    const featOff = featuresChanged
      .filter((m) => startOn.has(m.key))
      .map((m) => ({ m, labels: (off[m.key] ?? []).filter((k) => !(startOff[m.key] ?? []).includes(k)).map((k) => m.features.find((f) => f.key === k)?.label ?? k) }))
      .filter((x) => x.labels.length);
    const featCount = featOff.reduce((a, x) => a + x.labels.length, 0);
    if (turnOff.length || featCount) {
      const names = turnOff.map((m) => m.name).join(', ');
      const where = c.shortName || c.name;
      const title = turnOff.length ? `Turn off ${names}?` : featCount === 1 ? `Switch off ${featOff[0]?.labels[0] ?? 'this feature'}?` : `Switch off ${featCount} features?`;
      const body = [
        turnOff.length ? `${names} turns off for everyone at ${where} right away.` : '',
        featCount ? `${featOff.map((x) => `${x.m.name}: ${x.labels.join(', ')}`).join(' · ')} — switched off for everyone at ${where}, College Admin too.` : '',
        `The data is kept and comes back if it's turned on again.${turnOff.length ? ' No refund is calculated.' : ''}`,
      ]
        .filter(Boolean)
        .join(' ');
      if (!(await confirm({ title, body, action: 'Save changes' }))) return;
    }
    setSaving(true);
    // One request: the server saves every changed section in one transaction — all of it, or none of it.
    const v = admin.getValues();
    const adminBody = dirty.admin && c.admin ? { ...(v.name !== c.admin.name ? { name: v.name } : {}), ...(v.email !== c.admin.email ? { email: v.email } : {}), ...(v.password ? { password: v.password } : {}) } : null;
    const body = {
      ...(dirty.college ? { college: collegeSchema.parse(college.getValues()) } : {}),
      ...(dirty.modules ? { modules: { on: turnOn.map((m) => m.key), off: turnOff.map((m) => m.key), features: Object.fromEntries(featuresChanged.filter((m) => on.has(m.key)).map((m) => [m.key, off[m.key] ?? []])) } } : {}),
      ...(dirty.pricing && p ? { pricing: { platformFee: Math.round(feeN), discountPct: discN, lines: lines.map((l) => ({ moduleKey: l.key, unitPrice: Math.round(l.unit) })) } } : {}),
      ...(adminBody && Object.keys(adminBody).length ? { admin: adminBody } : {}),
    };
    try {
      const r = await api.post<{ saved: string[] }>(`/platform/colleges/${c.id}/edits`, body);
      toast({ message: r.saved.length ? `Saved ${r.saved.join(', ')}` : 'Nothing to save' });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      onClose();
    } catch (e) {
      // Nothing was saved; open the section the problem is in.
      const field = e instanceof ApiError ? (e.details as { field?: 'code' | 'slug' | 'email' } | null)?.field : undefined;
      if (field === 'code' || field === 'slug') {
        setSection('college');
        college.setError(field, { message: (e as Error).message });
      } else if (field === 'email') {
        setSection('admin');
        admin.setError('email', { message: (e as Error).message });
      }
      toast({ message: `Nothing saved · ${(e as Error).message}`, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const err = admin.formState.errors;
  const box = 'h-9 w-[120px] rounded-7 border border-control bg-white px-2.5 text-right text-13 num outline-none focus:border-ink';

  return (
    <Dialog
      open
      onClose={() => void close()}
      confirmDiscard={false}
      title={`Edit ${c.name}`}
      width={960}
      footer={
        <>
          {hasSub && (
            <span className="mr-auto flex items-baseline gap-2 text-13">
              <span className="text-ink-3">Annual value</span>
              <span className="num text-ink-3">{c.acvFull ? fmt.inr(c.acvFull) : '—'}</span>
              {(modsChanged || dirty.pricing) && !priceBad && (
                <>
                  <span className="text-ink-4">→</span>
                  <b className="num font-semibold">{fmt.inr(newTotal)}</b>
                </>
              )}
            </span>
          )}
          <Button onClick={() => void close()}>Cancel</Button>
          <Button variant="primary" disabled={!anyDirty} loading={saving} onClick={() => void save()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="grid min-h-[460px] grid-cols-[200px_minmax(0,1fr)] gap-5 max-[760px]:grid-cols-1">
        <nav aria-label="Sections" className="sticky top-0 flex flex-col gap-0.5 self-start max-[760px]:static max-[760px]:flex-row max-[760px]:overflow-x-auto">
          {sections
            .filter((s) => s.show)
            .map((s, i) => (
              <button
                key={s.key}
                type="button"
                aria-current={section === s.key ? 'step' : undefined}
                onClick={() => setSection(s.key)}
                className={cx('flex h-10 shrink-0 items-center gap-2.5 rounded-8 px-2.5 text-left text-13 transition-colors', section === s.key ? 'bg-shell font-medium text-ink' : 'text-ink-2 hover:bg-subtle hover:text-ink')}
              >
                <span className={cx('inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-11 font-semibold', section === s.key ? 'bg-ink text-white' : 'bg-shell text-ink-3')}>{i + 1}</span>
                <span className="flex-1">{s.label}</span>
                {dirty[s.key] && <span className="h-1.5 w-1.5 rounded-full bg-ink" aria-label="Changed" />}
              </button>
            ))}
        </nav>

        <div className="min-w-0">
          <div hidden={section !== 'college'} className="rounded-12 bg-[#f6f6f4] p-4 max-[700px]:p-2">
            <CollegeFields form={college} locked={!draft} excludeId={c.id} />
          </div>

          {section === 'modules' && (
            <div className="flex flex-col">
              {mods.map((m) => {
                const isOn = on.has(m.key);
                const was = startOn.has(m.key);
                const disabled = off[m.key] ?? [];
                const expanded = isOn && openFeatures === m.key;
                return (
                  <div key={m.key} className="border-b border-line-soft last:border-b-0">
                    <div className="flex min-h-14 items-center gap-3 py-2">
                      <ModuleGlyph color={m.color} icon={m.icon} size={22} />
                      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
                        <span className="flex items-center gap-2 text-13 font-medium">
                          {m.name}
                          {!m.built && <span className="rounded-full bg-shell px-1.5 text-11 font-normal text-ink-3">Coming soon</span>}
                        </span>
                        <span className="text-125 text-ink-3">
                          {m.price}
                          {m.trial ? ` · trial to ${fmt.day(m.trial)}` : ''}
                          {!was && isOn && m.prorated != null ? ` · ${fmt.inr(m.prorated)} this term` : ''}
                          {was && !isOn ? ' · turns off for everyone' : ''}
                        </span>
                        {isOn && m.features.length > 0 && (
                          <FeaturesToggle total={m.features.length} on={m.features.filter((f) => !disabled.includes(f.key)).length} open={expanded} onClick={() => setOpenFeatures(expanded ? null : m.key)} />
                        )}
                      </span>
                      <Toggle
                        label={`${m.name} ${isOn ? 'on' : 'off'}`}
                        checked={isOn}
                        // A "coming soon" module can't be switched on (one already on can still be turned off).
                        disabled={!m.built && !isOn}
                        onChange={(v) =>
                          setOn((s) => {
                            const n = new Set(s);
                            if (v) n.add(m.key);
                            else n.delete(m.key);
                            return n;
                          })
                        }
                      />
                    </div>
                    {expanded && <FeatureChecklist features={m.features} disabled={disabled} onChange={(d) => setOff((s) => ({ ...s, [m.key]: d }))} className="ml-[34px]" />}
                  </div>
                );
              })}
            </div>
          )}

          {section === 'pricing' && p && (
            <div className="flex flex-col text-13">
              {/* Issued invoices never change: a new price is billed from the next invoice (or the renewal). */}
              {(dirty.pricing || modsChanged) && c.currentInvoice && (
                <Notice tone="info" className="mb-2">
                  Applies from the next invoice or renewal; issued invoice {c.currentInvoice} is unchanged.
                </Notice>
              )}
              <div className="flex h-12 items-center gap-3 border-b border-line-soft">
                <span className="flex-1 font-medium">Platform fee</span>
                <span className="text-ink-3">flat / year</span>
                <input aria-label="Platform fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} className={box} />
                <span className="num w-[110px] text-right">{fmt.inr(feeN || 0)}</span>
              </div>
              {lines.map((l) => (
                <div key={l.key} className="flex h-12 items-center gap-3 border-b border-line-soft">
                  <span className="flex-1 font-medium">
                    {l.name}
                    {!startOn.has(l.key) && <span className="ml-2 text-12 font-normal text-ink-3">new</span>}
                  </span>
                  <span className="num text-ink-3">{l.model === 'FLAT' ? 'flat / year' : `× ${fmt.int(l.quantity)} ${l.unitLabel}s`}</span>
                  <input aria-label={`${l.name} price`} inputMode="numeric" value={prices[l.key]} onChange={(e) => setPrices((s) => ({ ...s, [l.key]: e.target.value }))} className={box} />
                  <span className="num w-[110px] text-right">{fmt.inr((l.unit || 0) * l.quantity)}</span>
                </div>
              ))}
              <div className="flex h-12 items-center gap-3 border-b border-line-soft">
                <span className="flex-1 font-medium">Discount</span>
                <span className="text-ink-3">up to {p.discountLimit}%</span>
                <span className="relative">
                  <input aria-label="Discount percent" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className={cx(box, 'pr-6', overLimit && 'border-danger')} />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3">%</span>
                </span>
                <span className="num w-[110px] text-right">− {fmt.inr(discAmt)}</span>
              </div>
              {overLimit && <span className="pt-1.5 text-12 text-danger">Above {p.discountLimit}% needs Finance approval</span>}
              <div className="flex h-10 items-center justify-between text-ink-3">
                <span>GST {p.gstPct}%</span>
                <span className="num">{fmt.inr(gst)}</span>
              </div>
              <div className="flex h-10 items-center justify-between text-14 font-semibold">
                <span>Annual value</span>
                <span className="num">{priceBad ? '—' : fmt.inr(newTotal)}</span>
              </div>
            </div>
          )}

          <div hidden={section !== 'admin'} className="flex max-w-[520px] flex-col gap-4">
            <Field label="Full name" required error={err.name?.message}>
              {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} {...admin.register('name')} />}
            </Field>
            <Field label="Login email" required error={err.email?.message}>
              {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} type="email" autoComplete="off" {...admin.register('email')} />}
            </Field>
            <PasswordPair
              placeholder="Leave blank to keep the current one"
              password={admin.register('password')}
              confirm={admin.register('confirm')}
              setBoth={(pw) => {
                admin.setValue('password', pw, { shouldDirty: true });
                admin.setValue('confirm', pw, { shouldDirty: true });
              }}
              errors={{ password: err.password?.message, confirm: err.confirm?.message }}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
