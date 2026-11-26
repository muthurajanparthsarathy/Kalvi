'use client';

/**
 * Platform → Plans & pricing: the plans sold to colleges. Each card shows what a college gets — its modules (and how many
 * of each one's features), the price per student a year, the platform fee, the free trial and the student limit — and
 * how many colleges are on it. New plan / Edit open the plan in a panel; a plan no college is on can be deleted, one in
 * use only switched off (it stays on those colleges). Onboarding Step 2 starts a new college from one of these.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Drawer, EmptyState, ErrorState, Field, Input, ModuleGlyph, Segmented, SkeletonLines, Textarea, Toggle, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ModuleRows, type ModuleRow } from '@/components/platform/ModuleRows';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { MODEL_UNIT, type Plan, type PlanCatalog } from '@/lib/platform';

type Editing = { plan: Plan | null };

export default function PlansPage() {
  const q = useQuery({ queryKey: ['platform', 'plans'], queryFn: () => api.get<PlanCatalog>('/platform/plans') });
  const [editing, setEditing] = useState<Editing | null>(null);
  const plans = q.data?.items ?? [];
  return (
    <>
      <PageBar
        platform
        crumbs={['Plans & pricing']}
        meta={q.data ? `${plans.filter((p) => p.active).length} active · ${plans.length} in all` : undefined}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing({ plan: null })} disabled={!q.data}>
            New plan
          </Button>
        }
      />
      <div className="w-full max-w-[1200px] px-8 py-7 max-[900px]:px-4">
        <div className="flex flex-col gap-1 pb-5">
          <h1 className="text-22 font-semibold leading-7 tracking-[-.012em]">Plans &amp; pricing</h1>
          <p className="text-14 text-ink-3">What you sell to colleges. A new college starts from a plan in onboarding — its modules, prices and features can still be changed for that college.</p>
        </div>
        {q.isLoading ? (
          <SkeletonLines rows={6} />
        ) : q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !plans.length ? (
          <EmptyState title="No plans yet" actions={<Button variant="primary" icon="plus" onClick={() => setEditing({ plan: null })}>New plan</Button>}>
            Add the plans you sell — modules, prices and features — then start colleges from them.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-4">
            {plans.map((p) => (
              <PlanCard key={p.id} p={p} onEdit={() => setEditing({ plan: p })} />
            ))}
          </ul>
        )}
      </div>
      {editing && q.data && <PlanEditor catalog={q.data} plan={editing.plan} onClose={() => setEditing(null)} />}
    </>
  );
}

function PlanCard({ p, onEdit }: { p: Plan; onEdit: () => void }) {
  // Only released modules have a price here; a "coming soon" one is listed below as not billed.
  const flat = p.modules.filter((m) => m.released && m.pricingModel !== 'PER_STUDENT');
  return (
    <li className={cx('relative flex flex-col gap-4 rounded-14 border bg-white p-5', p.featured ? 'border-ink shadow-[0_12px_30px_-22px_rgba(23,24,27,.6)]' : 'border-hairline', !p.active && 'opacity-60')}>
      {p.featured && <span className="absolute -top-2.5 left-5 rounded-full bg-ink px-2.5 py-0.5 text-11 font-semibold text-white">Most chosen</span>}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-2">
            <b className="text-17 font-semibold">{p.name}</b>
            {!p.active && <span className="rounded-full bg-shell px-2 text-11 font-medium text-ink-3">Off</span>}
          </span>
          <span className="text-13 text-ink-3">{p.description || 'No description'}</span>
        </div>
        <Button size="sm" icon="edit" onClick={onEdit}>
          Edit
        </Button>
      </div>
      <div className="flex items-baseline gap-1.5">
        <b className="num text-[26px] font-semibold leading-none">{fmt.inr(p.perStudent)}</b>
        <span className="text-13 text-ink-3">per student / year</span>
      </div>
      <span className="text-12 text-ink-3">
        + {fmt.inr(p.platformFee)} platform fee
        {flat.map((m) => ` · ${m.name} ${fmt.inr(m.unitPrice)}${m.pricingModel === 'FLAT' ? ' flat' : ` / ${MODEL_UNIT[m.pricingModel]}`}`).join('')} · GST extra
      </span>
      <ul className="flex flex-col gap-2 border-t border-line-soft pt-3">
        {p.modules.map((m) => (
          <li key={m.key} className="flex items-center gap-2.5 text-13">
            <ModuleGlyph color={m.color} icon={m.icon} size={18} />
            <span className={cx('font-medium', !m.released && 'text-ink-3')}>{m.name}</span>
            {m.released ? (
              <span className={cx('ml-auto text-12', m.featuresOn < m.features ? 'text-warn-ink' : 'text-ink-4')}>{m.features ? (m.featuresOn === m.features ? 'All features' : `${m.featuresOn} of ${m.features} features`) : ''}</span>
            ) : (
              <span className="ml-auto text-12 text-ink-4">Coming soon — not billed</span>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 border-t border-line-soft pt-3 text-12 text-ink-3">
        <span className="inline-flex items-center gap-1">
          <Icon name="clock" size={12} />
          {p.trialDays ? `${p.trialDays}-day trial` : 'No trial'}
        </span>
        <span className="inline-flex items-center gap-1">
          <Icon name="person" size={12} />
          {p.maxStudents ? `Up to ${fmt.int(p.maxStudents)} students` : 'No student limit'}
        </span>
        <span className="inline-flex items-center gap-1">
          <Icon name="building" size={12} />
          {p.colleges ? `${p.colleges} college${p.colleges === 1 ? '' : 's'}` : 'No colleges yet'}
        </span>
      </div>
    </li>
  );
}

/** New plan / edit one: name, what it costs, its trial and limit, and its modules with their features. */
function PlanEditor({ catalog, plan, onClose }: { catalog: PlanCatalog; plan: Plan | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(plan?.name ?? '');
  const [key, setKey] = useState(plan?.key ?? '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [platformFee, setPlatformFee] = useState(plan?.platformFee ?? catalog.platformFee);
  const [trialDays, setTrialDays] = useState<0 | 14 | 30>(plan?.trialDays ?? 30);
  const [maxStudents, setMaxStudents] = useState(plan?.maxStudents ? String(plan.maxStudents) : '');
  const [featured, setFeatured] = useState(plan?.featured ?? false);
  const [active, setActive] = useState(plan?.active ?? true);
  const [mods, setMods] = useState<ModuleRow[]>(() =>
    catalog.catalog.map((c) => {
      const m = plan?.modules.find((x) => x.key === c.key);
      return m ? { key: c.key, on: true, pricingModel: m.pricingModel, unitPrice: m.unitPrice, disabled: m.disabled } : { key: c.key, on: false, pricingModel: c.pricing.model, unitPrice: c.pricing.unitPrice, disabled: [] };
    }),
  );
  const [err, setErr] = useState('');
  const keyOf = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const body = {
    name: name.trim(),
    description: description.trim(),
    platformFee,
    trialDays,
    maxStudents: maxStudents ? Number(maxStudents) : null,
    featured,
    active,
    modules: mods.filter((m) => m.on).map(({ key: k, pricingModel, unitPrice, disabled }) => ({ key: k, pricingModel, unitPrice, disabled })),
  };
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['platform', 'plans'] });
    toast({ message: msg });
    onClose();
  };
  const fail = (e: Error) => setErr(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message);
  const save = useMutation({
    mutationFn: () => (plan ? api.patch<Plan>(`/platform/plans/${plan.id}`, body) : api.post<Plan>('/platform/plans', { ...body, key: key || keyOf(name) })),
    onSuccess: (p) => done(plan ? `${p.name} saved` : `${p.name} added`),
    onError: fail,
  });
  const del = useMutation({ mutationFn: () => api.del(`/platform/plans/${plan!.id}`), onSuccess: () => done(`${plan!.name} deleted`), onError: fail });
  // What the plan charges per student — released modules only ("coming soon" ones are never billed).
  const released = new Set(catalog.catalog.filter((c) => c.built).map((c) => c.key));
  const perStudent = mods.filter((m) => m.on && released.has(m.key) && m.pricingModel === 'PER_STUDENT').reduce((n, m) => n + m.unitPrice, 0);
  const ready = name.trim().length >= 2 && mods.some((m) => m.on);
  return (
    <Drawer
      open
      onClose={onClose}
      width={860}
      title={plan ? `Edit ${plan.name}` : 'New plan'}
      subtitle={<span className="num">{fmt.inr(perStudent)} per student / year · {mods.filter((m) => m.on).length} module{mods.filter((m) => m.on).length === 1 ? '' : 's'}</span>}
      footer={
        <>
          {plan && (
            <Button
              variant="ghost"
              icon="trash"
              className="mr-auto text-danger!"
              loading={del.isPending}
              onClick={async () => (await confirm({ title: `Delete ${plan.name}?`, body: plan.colleges ? `${plan.colleges} college${plan.colleges === 1 ? ' is' : 's are'} on it — switch it off instead.` : 'No college is on it. It’s removed from the plans list.', action: 'Delete' })) && del.mutate()}
            >
              Delete plan
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" loading={save.isPending} disabled={!ready} onClick={() => (setErr(''), save.mutate())}>
            {plan ? 'Save plan' : 'Add plan'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 p-5">
        {err && <p className="rounded-8 bg-danger-wash px-3 py-2 text-13 text-danger">{err}</p>}
        <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
          <Field label="Plan name" required>
            {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Standard" maxLength={60} />}
          </Field>
          <Field label="Key" help={plan ? 'Fixed once a plan is added' : 'Lowercase, used on the college’s subscription'}>
            {(id) => <Input id={id} mono value={plan ? plan.key : key || keyOf(name)} disabled={!!plan} onChange={(e) => setKey(keyOf(e.target.value))} />}
          </Field>
        </div>
        <Field label="Description" optional>
          {(id) => <Textarea id={id} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who it’s for, in a line" maxLength={240} />}
        </Field>
        <div className="grid grid-cols-3 gap-4 max-[700px]:grid-cols-1">
          <Field label="Platform fee / year">
            {(id) => <Input id={id} mono inputMode="numeric" value={`₹${platformFee.toLocaleString('en-IN')}`} onChange={(e) => setPlatformFee(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} />}
          </Field>
          <Field label="User limit" optional help="Blank = no limit">
            {(id) => <Input id={id} mono inputMode="numeric" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value.replace(/[^0-9]/g, ''))} placeholder="No limit" />}
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-125 font-medium text-ink-2">Free trial</span>
            <Segmented
              size="sm"
              label="Free trial"
              value={String(trialDays) as '0' | '14' | '30'}
              onChange={(v) => setTrialDays(Number(v) as 0 | 14 | 30)}
              options={[
                { value: '0', label: 'None' },
                { value: '14', label: '14 days' },
                { value: '30', label: '30 days' },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2.5 text-13">
            <Toggle checked={featured} onChange={setFeatured} label="Show as most chosen" />
            Show as <b className="font-medium">Most chosen</b>
          </label>
          <label className="flex items-center gap-2.5 text-13">
            <Toggle checked={active} onChange={setActive} label="Plan on" />
            On — new colleges can start from it
          </label>
        </div>
        <section className="flex flex-col gap-2">
          <h3 className="text-14 font-semibold">Modules &amp; features</h3>
          <p className="text-12 text-ink-3">Switch on the modules in the plan, price each, and open “features” to switch any off.</p>
          <ModuleRows catalog={catalog.catalog} value={mods} onChange={setMods} />
        </section>
      </div>
    </Drawer>
  );
}
