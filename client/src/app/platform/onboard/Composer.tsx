'use client';

/**
 * New college — a full-screen, three-step wizard:
 *   1. College details — who the college is (autonomous / affiliated / university and its university).
 *   2. Modules         — what the college gets; plan, prices and billing tucked in "Plan & pricing".
 *   3. Admin login     — the College Admin's email and password. "Create college" activates it, and the admin
 *                        signs in with that email and password straight away.
 * Step 1 creates the draft; Step 2 autosaves; a draft can be left and continued from Colleges / Onboarding.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { z } from 'zod';
import { Button, ButtonLink, Dialog, Field, Input, ModuleGlyph, Segmented, Select, SkeletonLines, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { estimateQuantity, gstSplit, INSTITUTION_LABEL, liveQuote, MODEL_LABEL, MODEL_UNIT, planEstimate, quantityHow, type Draft, type Plan, type PricingModel } from '@/lib/platform';
import { CollegeFields, collegeSchema, Section, useCollegeForm, type CollegeFormValues } from '../_components/CollegeForm';

const adminSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the administrator’s name').max(80),
    title: z.string().trim().max(80),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    /** Blank = keep the one set before. */
    password: z.union([z.literal(''), z.string().min(8, 'At least 8 characters').max(72)]),
    confirm: z.string(),
  })
  .refine((v) => !v.password || v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });
type AdminForm = z.infer<typeof adminSchema>;

type Step = 1 | 2 | 3;
const STEPS: Array<{ n: Step; title: string }> = [
  { n: 1, title: 'College details' },
  { n: 2, title: 'Modules' },
  { n: 3, title: 'Admin login' },
];

type Progress = { status: 'NONE' | 'RUNNING' | 'DONE' | 'FAILED'; step: number; error?: string | null };
type Created = { email: string; password: string; name: string; slug: string; id: string };

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function Composer({ id }: { id?: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const draftQ = useQuery({ queryKey: ['platform', 'draft', id], queryFn: () => api.get<Draft>(`/platform/drafts/${id}`), enabled: !!id });
  const draft = draftQ.data;
  const [step, setStepState] = useState<Step>(1);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const main = useRef<HTMLDivElement>(null);

  const setStep = (s: Step) => {
    setStepState(s);
    if (id) window.history.replaceState(null, '', `/platform/onboard/${id}?step=${s}`);
    main.current?.scrollTo({ top: 0 });
  };

  useEffect(() => {
    if (draft && draft.stage !== 'DRAFT' && !creating && !created) router.replace(`/platform/colleges/${draft.id}`);
  }, [draft, router, creating, created]);
  // Resuming a draft: the step in the address, else the first one still to do.
  useEffect(() => {
    if (!draft) return;
    const asked = Number(new URLSearchParams(window.location.search).get('step'));
    if (asked === 1 || asked === 2 || asked === 3) setStepState(asked);
    else setStepState(!draft.draft.modules.some((m) => m.on) ? 2 : 3);
    setSavedAt(draft.draft.savedAt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id]);
  // The page behind doesn't scroll while the wizard is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<Draft>(`/platform/drafts/${id}`, body),
    onSuccess: (d) => {
      qc.setQueryData(['platform', 'draft', id], d);
      setSavedAt(d.draft.savedAt);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const discardM = useMutation({
    mutationFn: () => api.del(`/platform/drafts/${id}`),
    onSuccess: () => {
      toast({ message: 'Draft discarded' });
      void qc.invalidateQueries({ queryKey: ['platform'] });
      router.replace('/platform/colleges');
    },
  });

  // Step 2: local state, autosaved.
  const [mods, setMods] = useState<Draft['draft']['modules'] | null>(null);
  const [com, setCom] = useState<Draft['draft']['commercials'] | null>(null);
  const [planKey, setPlanKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (draft && !mods) setMods(draft.draft.modules);
    if (draft && planKey === undefined) setPlanKey(draft.draft.planKey);
    if (draft && !com) setCom(draft.draft.commercials);
  }, [draft, mods, com, planKey]);
  const dMods = useDebounced(mods, 700);
  const dCom = useDebounced(com, 700);
  const dPlan = useDebounced(planKey, 700);
  const firstSave = useRef(true);
  const unsaved = () => !!draft && !!mods && !!com && (JSON.stringify(mods) !== JSON.stringify(draft.draft.modules) || JSON.stringify(com) !== JSON.stringify(draft.draft.commercials) || (planKey ?? null) !== draft.draft.planKey);
  useEffect(() => {
    if (!id || !dMods || !dCom || !draft || created || creating) return;
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    const same = JSON.stringify(dMods) === JSON.stringify(draft.draft.modules) && JSON.stringify(dCom) === JSON.stringify(draft.draft.commercials) && (dPlan ?? null) === draft.draft.planKey;
    if (!same) patch.mutate({ modules: dMods, commercials: dCom, planKey: dPlan ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dMods, dCom, dPlan]);

  // A plan picked: its released modules, prices and features (the others off), its platform fee and its free trial.
  // Modules picked that the plan doesn't have are only dropped once that's confirmed.
  const confirm = useConfirm();
  const choosePlan = async (p: Plan) => {
    if (!draft || !mods || !com) return;
    const inPlan = new Set(p.modules.filter((m) => m.released).map((m) => m.key));
    const lose = draft.catalog.filter((c) => mods.find((m) => m.key === c.key)?.on && !inPlan.has(c.key)).map((c) => c.name);
    if (lose.length && !(await confirm({ title: `${p.name} doesn’t include ${lose.join(', ')} — remove ${lose.length === 1 ? 'it' : 'them'}?`, body: `Cancel keeps the modules you picked, priced one by one (Custom).`, action: lose.length === 1 ? 'Remove it' : 'Remove them' })))
      return;
    setPlanKey(p.key);
    setMods(
      draft.catalog.map((c) => {
        const m = p.modules.find((x) => x.key === c.key && x.released);
        const cur = mods.find((x) => x.key === c.key)!;
        return m ? { key: c.key, on: true, pricingModel: m.pricingModel, unitPrice: m.unitPrice, disabled: m.disabled } : { ...cur, on: false, disabled: [] };
      }),
    );
    setCom({ ...com, trialDays: p.trialDays, platformFee: p.platformFee });
  };

  const users = draft?.college.students ?? 0;
  // What is sold: modules on and released — a "coming soon" module is never priced.
  const released = useMemo(() => new Set(draft?.catalog.filter((c) => c.built).map((c) => c.key) ?? []), [draft]);
  const q = useMemo(() => (draft && mods && com ? liveQuote(com.platformFee ?? draft.platformFee, users, mods.filter((m) => m.on && released.has(m.key)), com) : null), [draft, mods, com, users, released]);
  const done: Record<Step, boolean> = {
    1: !!draft,
    2: !!mods?.some((m) => m.on) && !!com && com.discountPct <= (draft?.discountLimit ?? 15),
    3: !!draft?.draft.admin.email && !!draft?.draft.admin.hasPassword,
  };
  const reachable = (s: Step) => s === 1 || (s === 2 && !!draft) || (s === 3 && !!draft && done[2]);

  const toAdmin = async () => {
    if (!done[2]) return toast({ message: mods?.some((m) => m.on) ? `Discount is above ${draft?.discountLimit ?? 15}%` : 'Pick at least one module', tone: 'error' });
    if (unsaved()) await patch.mutateAsync({ modules: mods, commercials: com, planKey: planKey ?? null });
    setStep(3);
  };

  /** Step 3 → save the login, activate, and wait for the college to be ready. */
  const create = async (v: AdminForm) => {
    if (!draft || !id) return;
    setCreating(true);
    try {
      if (unsaved()) await api.patch<Draft>(`/platform/drafts/${id}`, { modules: mods, commercials: com, planKey: planKey ?? null });
      await api.patch<Draft>(`/platform/drafts/${id}`, { admin: { name: v.name, title: v.title, email: v.email, ...(v.password ? { password: v.password } : {}), backup: draft.draft.admin.backup } });
      await api.post(`/platform/drafts/${id}/activate`, { confirm: draft.college.code });
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const p = await api.get<Progress>(`/platform/drafts/${id}/provisioning`);
        if (p.status === 'FAILED') throw new Error(p.error || 'Could not create the college');
        if (p.status === 'DONE') break;
      }
      setCreated({ email: v.email, password: v.password, name: draft.college.name, slug: draft.college.slug, id });
      void qc.invalidateQueries({ queryKey: ['platform', 'colleges'] });
      void qc.invalidateQueries({ queryKey: ['platform', 'overview'] });
      void qc.invalidateQueries({ queryKey: ['platform', 'nav'] });
    } finally {
      setCreating(false);
    }
  };

  if (created) return <CreatedScreen c={created} />;

  const status = !id ? 'Not saved yet' : patch.isPending ? 'Saving…' : savedAt ? `Draft saved ${fmt.time(savedAt)}` : 'Draft';

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#f6f6f4]" role="dialog" aria-modal="true" aria-label="New college">
      {/* ── Top bar: close, title, steps, discard ── */}
      <header className="flex h-[64px] shrink-0 items-center gap-4 border-b border-hairline bg-white px-6 max-[700px]:px-3">
        <Link href="/platform/colleges" className="flex h-9 w-9 items-center justify-center rounded-full bg-danger-wash text-danger transition-colors hover:bg-danger hover:text-white" aria-label="Close and go back to colleges">
          <Icon name="x" size={18} />
        </Link>
        <div className="flex min-w-0 flex-col leading-tight max-[1000px]:hidden">
          <b className="truncate text-15 font-semibold">{draft?.college.name ?? 'New college'}</b>
          <span className="text-12 text-ink-3">{status}</span>
        </div>
        <ol className="mx-auto flex items-center gap-1" aria-label="Steps">
          {STEPS.map((s, i) => {
            const on = s.n === step;
            const ok = done[s.n] && s.n < step;
            const can = reachable(s.n) && !creating;
            return (
              <li key={s.n} className="flex items-center gap-1">
                {i > 0 && <span className={cx('h-[2px] w-12 rounded-full max-[700px]:w-5', step > STEPS[i - 1]!.n ? 'bg-accent' : 'bg-hairline')} aria-hidden="true" />}
                <button type="button" disabled={!can} onClick={() => can && setStep(s.n)} aria-current={on ? 'step' : undefined} className={cx('flex items-center gap-2 rounded-full px-2 py-1.5 transition-colors', can && !on && 'hover:bg-shell')}>
                  <span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-12 font-semibold transition-colors', on ? 'bg-accent text-white' : ok ? 'bg-accent-wash text-accent' : 'border-[1.5px] border-control-hover text-ink-4')}>{ok ? <Icon name="check" size={13} strokeWidth={3} /> : s.n}</span>
                  <span className={cx('text-13 max-[700px]:hidden', on ? 'font-semibold text-ink' : ok ? 'font-medium text-ink-2' : 'text-ink-4')}>{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex w-[160px] justify-end max-[1000px]:w-auto">
          {id && (
            <Button variant="ghost" onClick={() => setDiscard(true)} className="max-[700px]:hidden" disabled={creating}>
              Discard draft
            </Button>
          )}
        </div>
      </header>

      {/* ── The step ── */}
      <div ref={main} className="min-h-0 flex-1 overflow-y-auto">
        {id && draftQ.isLoading ? (
          <div className="mx-auto max-w-[900px] p-10">
            <SkeletonLines rows={10} />
          </div>
        ) : step === 1 ? (
          <StepCollege
            draft={draft}
            onSaved={(d) => {
              if (!id) {
                router.replace(`/platform/onboard/${d.id}?step=2`);
                return;
              }
              qc.setQueryData(['platform', 'draft', id], d);
              setSavedAt(d.draft.savedAt);
              setStep(2);
            }}
          />
        ) : step === 2 && draft && mods && com && q ? (
          <StepModules draft={draft} mods={mods} setMods={setMods} com={com} setCom={setCom} planKey={planKey ?? null} setPlanKey={setPlanKey} choosePlan={(p) => void choosePlan(p)} users={users} q={q} pending={unsaved() || patch.isPending} />
        ) : step === 3 && draft && mods && com && q ? (
          <StepAdmin draft={draft} mods={mods} com={com} planKey={planKey ?? null} q={q} onCreate={create} goTo={setStep} />
        ) : null}
      </div>

      {/* ── Bottom bar: back and next ── */}
      <footer className="flex h-[68px] shrink-0 items-center gap-3 border-t border-hairline bg-white px-6 max-[700px]:px-3">
        <span className="text-13 text-ink-3 max-[700px]:hidden">Step {step} of 3</span>
        <div className="ml-auto flex items-center gap-2">
          {step > 1 && (
            <Button size="lg" icon="chevLeft" disabled={creating} onClick={() => setStep((step - 1) as Step)}>
              Back
            </Button>
          )}
          {step === 1 && (
            <Button size="lg" variant="primary" type="submit" form="college-form" iconRight="chevRight">
              Continue
            </Button>
          )}
          {step === 2 && (
            <Button size="lg" variant="primary" onClick={() => void toAdmin()} loading={patch.isPending} disabled={!mods?.some((m) => m.on)} iconRight="chevRight">
              Continue
            </Button>
          )}
          {step === 3 && (
            <Button size="lg" variant="primary" type="submit" form="admin-form" loading={creating} icon="check">
              Create college
            </Button>
          )}
        </div>
      </footer>

      <Dialog
        open={discard}
        onClose={() => setDiscard(false)}
        title="Discard this draft?"
        description="The code and workspace address are released."
        footer={
          <>
            <Button onClick={() => setDiscard(false)}>Keep draft</Button>
            <Button variant="danger" loading={discardM.isPending} onClick={() => discardM.mutate()}>
              Discard draft
            </Button>
          </>
        }
      />
    </div>
  );
}

function StepHead({ title }: { title: string }) {
  return <h1 className="pb-6 text-24 font-semibold tracking-[-.02em]">{title}</h1>;
}

/* ═══════════════════════════════ Step 1 · College details ═══════════════════════════════ */

function StepCollege({ draft, onSaved }: { draft?: Draft; onSaved: (d: Draft) => void }) {
  const toast = useToast();
  const form = useCollegeForm(draft ? ({ ...draft.college, type: draft.college.type as CollegeFormValues['type'] } as CollegeFormValues) : null);

  const submit = form.handleSubmit(async (v) => {
    try {
      const body = collegeSchema.parse(v);
      const d = draft ? await api.patch<Draft>(`/platform/drafts/${draft.id}`, { college: body }) : await api.post<Draft>('/platform/drafts', body);
      onSaved(d);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const field = (e.details as { field?: 'code' | 'slug' } | null)?.field;
        if (field) form.setError(field, { message: e.message });
        else toast({ message: e.message, tone: 'error' });
      } else toast({ message: e instanceof Error ? e.message : 'Could not save', tone: 'error' });
    }
  });

  return (
    <div className="mx-auto w-full max-w-[900px] px-8 py-9 max-[900px]:px-4 max-[900px]:py-6">
      <StepHead title="College details" />
      <form id="college-form" onSubmit={submit} noValidate>
        <CollegeFields form={form} autoFill={!draft} excludeId={draft?.id} autoFocus={!draft} />
      </form>
    </div>
  );
}

/* ═══════════════════════════════ Step 2 · Modules ═══════════════════════════════ */

type Mods = Draft['draft']['modules'];
type Com = Draft['draft']['commercials'];
type Quote = ReturnType<typeof liveQuote>;

function StepModules({ draft, mods, setMods, com, setCom, planKey, setPlanKey, choosePlan, users, q, pending }: { draft: Draft; mods: Mods; setMods: (m: Mods) => void; com: Com; setCom: (c: Com) => void; planKey: string | null; setPlanKey: (k: string | null) => void; choosePlan: (p: Plan) => void; users: number; q: Quote; pending: boolean }) {
  // Changing which modules are on, or their prices, leaves the plan behind: the label becomes Custom.
  const set = (key: string, p: Partial<Mods[number]>) => {
    setMods(mods.map((x) => (x.key === key ? { ...x, ...p } : x)));
    if ('on' in p || 'pricingModel' in p || 'unitPrice' in p) setPlanKey(null);
  };
  const onCount = mods.filter((m) => m.on).length;
  const [pricing, setPricing] = useState(false);
  // A picked module shows its features; its header folds them away.
  const [folded, setFolded] = useState<string[]>([]);
  const sellable = draft.catalog.filter((c) => c.built);
  const allOn = sellable.every((c) => mods.find((m) => m.key === c.key)?.on);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-8 py-9 max-[900px]:px-4 max-[900px]:py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-6">
        <h1 className="text-24 font-semibold tracking-[-.02em]">Modules</h1>
        <span className="flex items-center gap-3 text-13 text-ink-3">
          <span>
            <b className="font-semibold text-ink">{onCount}</b> of {sellable.length} selected
          </span>
          <button
            type="button"
            className="font-medium text-accent hover:underline"
            onClick={() => {
              setMods(mods.map((m) => ({ ...m, on: !allOn && sellable.some((c) => c.key === m.key) })));
              setPlanKey(null);
            }}
          >
            {allOn ? 'Clear all' : 'Select all'}
          </button>
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-6 max-[1100px]:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-3">
            {draft.catalog.map((cm) => {
              const m = mods.find((x) => x.key === cm.key);
              if (!m) return null;
              const featuresOn = cm.features.length - m.disabled.length;
              const expanded = m.on && !folded.includes(cm.key);
              // "Coming soon": shown, never sold — it can't be ticked.
              const soon = !cm.built;
              return (
                <article key={cm.key} className={cx('flex flex-col rounded-14 border-[1.5px] transition-colors', m.on ? 'border-accent bg-white' : soon ? 'border-hairline bg-subtle' : 'border-hairline bg-white')}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={m.on}
                    aria-disabled={soon || undefined}
                    disabled={soon}
                    onClick={() => {
                      set(cm.key, { on: !m.on });
                      setFolded((f) => f.filter((k) => k !== cm.key));
                    }}
                    className={cx('flex items-center gap-3.5 p-4 text-left', soon && 'cursor-not-allowed opacity-70')}
                  >
                    <ModuleGlyph color={cm.color} icon={cm.icon} size={36} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <b className="text-15 font-semibold">{cm.name}</b>
                        {soon && <span className="rounded-full bg-shell px-2 py-0.5 text-11 font-medium text-ink-3">Coming soon</span>}
                      </span>
                      <span className="line-clamp-1 text-12 text-ink-3">{cm.description}</span>
                    </span>
                    {!soon && <span className={cx('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-6 border-[1.5px] transition-colors', m.on ? 'border-accent bg-accent text-white' : 'border-check bg-white')}>{m.on && <Icon name="check" size={13} strokeWidth={3} />}</span>}
                  </button>
                  {m.on && cm.features.length > 0 && (
                    <div className="border-t border-line-soft px-4 py-2.5">
                      <button type="button" onClick={() => setFolded((f) => (expanded ? [...f, cm.key] : f.filter((k) => k !== cm.key)))} aria-expanded={expanded} className="flex w-full items-center gap-2 text-12 text-ink-3 hover:text-ink">
                        <span>
                          Features <b className="font-semibold text-ink-2">{featuresOn}/{cm.features.length}</b>
                        </span>
                        <Icon name="chevDown" size={13} className={cx('ml-auto transition-transform', expanded && 'rotate-180')} />
                      </button>
                      {expanded && (
                        <div className="flex flex-col gap-2 pb-1.5 pt-3">
                          <button type="button" className="self-end text-12 font-medium text-accent hover:underline" onClick={() => set(cm.key, { disabled: m.disabled.length ? [] : cm.features.map((f) => f.key) })}>
                            {m.disabled.length ? 'Switch all on' : 'Switch all off'}
                          </button>
                          <ul className="grid grid-cols-3 gap-2 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1">
                            {cm.features.map((f) => {
                              const on = !m.disabled.includes(f.key);
                              return (
                                <li key={f.key}>
                                  <label className={cx('flex h-full cursor-pointer items-center gap-2.5 rounded-9 border px-3 py-2 text-13 transition-colors', on ? 'border-accent-soft bg-accent-sel' : 'border-hairline bg-white text-ink-4')}>
                                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" checked={on} onChange={() => set(cm.key, { disabled: on ? [...m.disabled, f.key] : m.disabled.filter((x) => x !== f.key) })} />
                                    <span className={cx('font-medium', !on && 'line-through')} title={f.hint || undefined}>
                                      {f.label}
                                    </span>
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Plan, prices and billing — sensible defaults, open only if needed */}
          <div className="rounded-14 border border-hairline bg-white">
            <button type="button" onClick={() => setPricing((v) => !v)} aria-expanded={pricing} className="flex w-full items-center gap-3 px-5 py-4 text-left">
              <Icon name="edit" size={15} className="text-ink-3" />
              <b className="text-14 font-semibold">Plan &amp; pricing</b>
              <span className="text-12 text-ink-3 max-[600px]:hidden">
                {draft.plans.find((p) => p.key === planKey)?.name ?? 'Custom'} · {CYCLE_LABEL[com.cycle]} · {com.trialDays ? `${com.trialDays}-day trial` : 'No trial'} · {com.discountPct ? `${com.discountPct}% off` : 'No discount'}
              </span>
              <span className="num ml-auto text-13 font-semibold">{fmt.inr(q.total)} / year</span>
              <Icon name="chevDown" size={15} className={cx('text-ink-3 transition-transform', pricing && 'rotate-180')} />
            </button>
            {pricing && <Pricing draft={draft} mods={mods} set={set} com={com} setCom={setCom} planKey={planKey} setPlanKey={setPlanKey} choosePlan={choosePlan} users={users} q={q} pending={pending} />}
          </div>
        </div>

        {/* Summary */}
        <aside className="sticky top-6 flex flex-col rounded-14 border border-hairline bg-white p-5 max-[1100px]:static" aria-label="Summary">
          <span className="flex items-baseline justify-between pb-3">
            <span className="text-14 font-semibold">Selected modules</span>
            <span className="num text-13 text-ink-3">{onCount}</span>
          </span>
          {draft.catalog
            .filter((cm) => mods.find((m) => m.key === cm.key)?.on)
            .map((cm) => {
              const m = mods.find((x) => x.key === cm.key)!;
              return (
                <div key={cm.key} className="flex items-center gap-2.5 border-t border-line-soft py-2.5 text-13">
                  <ModuleGlyph color={cm.color} icon={cm.icon} size={18} />
                  <span className="flex-1 font-medium">{cm.name}</span>
                  {cm.features.length > 0 && (
                    <span className="num text-12 text-ink-3">
                      {cm.features.length - m.disabled.length}/{cm.features.length}
                    </span>
                  )}
                </div>
              );
            })}
          {onCount === 0 && <p className="py-2 text-13 text-warn-ink">Pick at least one module.</p>}
        </aside>
      </div>
    </div>
  );
}

const CYCLE_LABEL: Record<Com['cycle'], string> = { ANNUAL: 'Annual', SEMESTER: 'Per semester', MONTHLY: 'Monthly' };

function Pricing({ draft, mods, set, com, setCom, planKey, setPlanKey, choosePlan, users, q, pending }: { draft: Draft; mods: Mods; set: (key: string, p: Partial<Mods[number]>) => void; com: Com; setCom: (c: Com) => void; planKey: string | null; setPlanKey: (k: string | null) => void; choosePlan: (p: Plan) => void; users: number; q: Quote; pending: boolean }) {
  const [discountText, setDiscountText] = useState(`${com.discountPct}%`);
  const fee = com.platformFee ?? draft.platformFee;
  const tax = gstSplit(q.gst, draft.sellerState, draft.college.state || null);
  const first = draft.firstInvoice;
  return (
    <div className="flex flex-col gap-6 border-t border-hairline p-5">
      {/* Plans: what each one is made of, and about what it comes to a year for this college */}
      <div className="flex flex-col gap-2">
        <span className="text-125 font-medium text-ink-2">Plan</span>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2">
          {draft.plans.map((p) => {
            const per = p.modules.filter((m) => m.released && m.pricingModel !== 'FLAT');
            const flat = p.modules.filter((m) => m.released && m.pricingModel === 'FLAT');
            const soon = p.modules.filter((m) => !m.released);
            return (
              <button key={p.key} type="button" onClick={() => choosePlan(p)} aria-pressed={p.key === planKey} className={cx('flex flex-col gap-1 rounded-10 border px-3 py-2.5 text-left text-12 transition-colors', p.key === planKey ? 'border-accent bg-accent-wash' : 'border-control hover:border-control-hover')}>
                <span className="flex items-baseline justify-between gap-2">
                  <b className={cx('text-13 font-semibold', p.key === planKey && 'text-accent-ink')}>{p.name}</b>
                  <span className="num text-12 font-semibold">≈ {fmt.inr(planEstimate(p, users, com.discountPct))}/yr</span>
                </span>
                <span className="num text-ink-3">
                  {per.length ? `${fmt.inr(p.perStudent)}/student` : null}
                  {per.some((m) => m.pricingModel !== 'PER_STUDENT') ? ` + ${per.filter((m) => m.pricingModel !== 'PER_STUDENT').map((m) => `${m.name} ${fmt.inr(m.unitPrice)}/${MODEL_UNIT[m.pricingModel]}`).join(' + ')}` : ''}
                  {per.length ? ' + ' : ''}
                  {fmt.inr(p.platformFee)} platform fee
                </span>
                {flat.length > 0 && <span className="num text-ink-3">+ {flat.map((m) => `${m.name} ${fmt.inr(m.unitPrice)} flat`).join(' + ')}</span>}
                {soon.length > 0 && <span className="text-ink-4">{soon.map((m) => m.name).join(', ')}: coming soon — not billed</span>}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setPlanKey(null);
              // Custom starts without a trial; one can still be chosen below.
              if (planKey) setCom({ ...com, trialDays: 0, platformFee: draft.platformFee });
            }}
            aria-pressed={!planKey}
            className={cx('flex flex-col justify-center gap-1 rounded-10 border px-3 py-2.5 text-left text-12 transition-colors', !planKey ? 'border-accent bg-accent-wash' : 'border-control hover:border-control-hover')}
          >
            <b className={cx('text-13 font-semibold', !planKey && 'text-accent-ink')}>Custom</b>
            <span className="text-ink-3">Modules priced one by one</span>
          </button>
        </div>
      </div>

      {/* Prices: the platform fee and each module that is sold */}
      <div className="flex flex-col gap-2">
        <span className="text-125 font-medium text-ink-2">Prices</span>
        <div className="flex flex-col divide-y divide-line-soft rounded-10 border border-hairline">
          <div className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] bg-ink text-white">
              <Icon name="building" size={11} />
            </span>
            <span className="w-[110px] text-13 font-medium">Platform fee</span>
            <span className="w-[170px] text-13 text-ink-3">Flat / year</span>
            <Input
              aria-label="Platform fee"
              mono
              inputMode="numeric"
              value={`₹${fee.toLocaleString('en-IN')}`}
              onChange={(e) => {
                setCom({ ...com, platformFee: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 });
                setPlanKey(null);
              }}
              className="h-[32px] w-[110px] text-right"
            />
            <span className="num ml-auto text-13">{fmt.inr(fee)}</span>
          </div>
          {draft.catalog
            .filter((cm) => cm.built && mods.find((m) => m.key === cm.key)?.on)
            .map((cm) => {
              const m = mods.find((x) => x.key === cm.key)!;
              const qty = estimateQuantity(m.pricingModel, users);
              const how = quantityHow(m.pricingModel, users);
              return (
                <div key={cm.key} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <ModuleGlyph color={cm.color} icon={cm.icon} size={18} />
                  <span className="w-[110px] text-13 font-medium">{cm.name}</span>
                  <Select aria-label={`${cm.name} pricing model`} value={m.pricingModel} onChange={(e) => set(cm.key, { pricingModel: e.target.value as PricingModel })} className="w-[170px] [&_select]:h-[32px]">
                    {(Object.keys(MODEL_LABEL) as PricingModel[]).map((k) => (
                      <option key={k} value={k}>
                        {MODEL_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                  <Input aria-label={`${cm.name} price`} mono inputMode="numeric" value={`₹${m.unitPrice.toLocaleString('en-IN')}`} onChange={(e) => set(cm.key, { unitPrice: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 })} className="h-[32px] w-[110px] text-right" />
                  <span className="flex flex-col items-end text-right text-12 text-ink-3 max-[600px]:items-start">
                    <span>{m.pricingModel === 'FLAT' ? 'flat' : `× ${fmt.int(qty)} ${MODEL_UNIT[m.pricingModel]}s`}</span>
                    {how && <span className="text-11 text-ink-4">{how}</span>}
                  </span>
                  <span className="num ml-auto text-13">{fmt.inr(m.pricingModel === 'FLAT' ? m.unitPrice : m.unitPrice * qty)}</span>
                </div>
              );
            })}
        </div>

        {/* What it comes to — the same rounding as the Pricing tab and the invoice */}
        <dl className="flex flex-col gap-1.5 rounded-10 bg-subtle px-4 py-3 text-13">
          <SumRow k="Subtotal" v={fmt.inr(q.subtotal)} />
          <SumRow k={`Discount${com.discountPct ? ` ${com.discountPct}%` : ''}`} v={q.discount ? `− ${fmt.inr(q.discount)}` : fmt.inr(0)} />
          <SumRow k="Taxable value" v={fmt.inr(q.taxable)} />
          {tax.intra ? (
            <>
              <SumRow k="CGST 9%" v={fmt.inr(tax.cgst)} muted />
              <SumRow k="SGST 9%" v={fmt.inr(tax.sgst)} muted />
            </>
          ) : (
            <SumRow k="IGST 18%" v={fmt.inr(tax.igst)} muted />
          )}
          <div className="mt-1 flex items-baseline justify-between border-t border-hairline pt-2 text-14 font-semibold">
            <dt>Annual value</dt>
            <dd className="num">{fmt.inr(q.total)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-13">
            <dt className="text-ink-3">First invoice</dt>
            <dd className="num text-right">
              {pending ? (
                <span className="text-ink-4">Updating…</span>
              ) : first ? (
                <>
                  {fmt.day(first.on)} · <b className="font-semibold">{fmt.inr(first.total)}</b>
                  <span className="block text-12 text-ink-3">
                    {fmt.day(first.periodStart)} – {fmt.day(first.periodEnd)}
                  </span>
                </>
              ) : (
                '—'
              )}
            </dd>
          </div>
        </dl>
      </div>

      {/* Billing */}
      <div className="flex flex-wrap gap-6">
        <div className="flex flex-col gap-1.5">
          <span className="text-125 font-medium text-ink-2">Billing cycle</span>
          <Segmented
            size="sm"
            label="Billing cycle"
            value={com.cycle}
            onChange={(cycle) => setCom({ ...com, cycle })}
            options={[
              { value: 'ANNUAL', label: 'Annual' },
              { value: 'SEMESTER', label: 'Per semester' },
              { value: 'MONTHLY', label: 'Monthly +5%' },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-125 font-medium text-ink-2">Free trial</span>
          <Segmented
            size="sm"
            label="Free trial"
            value={String(com.trialDays) as '0' | '14' | '30'}
            onChange={(v) => setCom({ ...com, trialDays: Number(v) as 0 | 14 | 30 })}
            options={[
              { value: '0', label: 'None' },
              { value: '14', label: '14 days' },
              { value: '30', label: '30 days' },
            ]}
          />
        </div>
      </div>
      <div className="grid grid-cols-4 gap-4 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1">
        <Field label="Contract start">{(fid) => <Input id={fid} type="date" value={com.startsOn} onChange={(e) => e.target.value && setCom({ ...com, startsOn: e.target.value })} />}</Field>
        <Field label="Term">
          {(fid) => (
            <Select id={fid} value={String(com.termMonths)} onChange={(e) => setCom({ ...com, termMonths: Number(e.target.value) as 12 | 24 | 36 })}>
              <option value="12">12 months</option>
              <option value="24">24 months</option>
              <option value="36">36 months</option>
            </Select>
          )}
        </Field>
        <Field label="Discount" error={com.discountPct > draft.discountLimit ? `Max ${draft.discountLimit}%` : null}>
          {(fid, dsc, inv) => (
            <Input
              id={fid}
              aria-describedby={dsc}
              invalid={inv}
              mono
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
              onBlur={() => {
                const n = Math.max(0, Math.min(50, Number(discountText.replace(/[^0-9.]/g, '')) || 0));
                setDiscountText(`${n}%`);
                setCom({ ...com, discountPct: n });
              }}
            />
          )}
        </Field>
        <Field label="PO reference" optional>
          {(fid) => <Input id={fid} value={com.poNumber} onChange={(e) => setCom({ ...com, poNumber: e.target.value })} />}
        </Field>
      </div>
    </div>
  );
}

function SumRow({ k, v, muted }: { k: string; v: ReactNode; muted?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-3', muted && 'text-ink-3')}>
      <dt>{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}

/* ═══════════════════════════════ Step 3 · Admin login ═══════════════════════════════ */

export function strongPassword() {
  const pool = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const rnd = (n: number) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => pool[x % pool.length]).join('');
  return `${rnd(4)}-${rnd(4)}-${rnd(2)}${'@#$%'[crypto.getRandomValues(new Uint32Array(1))[0]! % 4]}`;
}

/** Password + confirm, with show and generate. Used here and in "Admin login" on the Colleges page. */
export function PasswordPair({ password, confirm, setBoth, errors, placeholder, required }: { password: UseFormRegisterReturn; confirm: UseFormRegisterReturn; setBoth: (p: string) => void; errors: { password?: string; confirm?: string }; placeholder?: string; required?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <Field label="Password" required={required} error={errors.password}>
        {(fid, d, inv) => (
          <span className="relative block">
            <Input id={fid} aria-describedby={d} invalid={inv} mono type={show ? 'text' : 'password'} autoComplete="new-password" placeholder={placeholder ?? 'At least 8 characters'} {...password} className="pr-16" />
            <span className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
              <button type="button" onClick={() => setShow((x) => !x)} aria-label={show ? 'Hide the password' : 'Show the password'} title={show ? 'Hide' : 'Show'} className="flex h-6 w-6 items-center justify-center rounded-6 text-ink-4 hover:bg-shell hover:text-ink">
                <Icon name="eye" size={15} />
              </button>
              <button
                type="button"
                aria-label="Generate a strong password"
                title="Generate"
                onClick={() => {
                  setBoth(strongPassword());
                  setShow(true);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-6 text-accent hover:bg-accent-wash"
              >
                <Icon name="sparkle" size={15} />
              </button>
            </span>
          </span>
        )}
      </Field>
      <Field label="Confirm password" required={required} error={errors.confirm}>
        {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} mono type={show ? 'text' : 'password'} autoComplete="new-password" {...confirm} />}
      </Field>
    </>
  );
}

function StepAdmin({ draft, mods, com, planKey, q, onCreate, goTo }: { draft: Draft; mods: Mods; com: Com; planKey: string | null; q: Quote; onCreate: (v: AdminForm) => Promise<void>; goTo: (s: Step) => void }) {
  const a = draft.draft.admin;
  const form = useForm<AdminForm>({ resolver: zodResolver(adminSchema), defaultValues: { name: a.name, title: a.title, email: a.email, password: '', confirm: '' } });
  const toast = useToast();
  const email = form.watch('email');
  const domain = draft.college.emailDomain;
  const offDomain = !!domain && email.includes('@') && !email.endsWith(`@${domain}`);
  const err = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    if (!v.password && !a.hasPassword) return form.setError('password', { message: 'Set a password for the admin' });
    try {
      await onCreate(v);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) form.setError('email', { message: e.message });
      else toast({ message: e instanceof ApiError && e.fieldErrors ? (Object.values(e.fieldErrors)[0] ?? e.message) : e instanceof Error ? e.message : 'Could not create the college', tone: 'error' });
    }
  });
  const c = draft.college;
  const on = draft.catalog.filter((m) => mods.find((x) => x.key === m.key)?.on);
  return (
    <div className="mx-auto w-full max-w-[1100px] px-8 py-9 max-[900px]:px-4 max-[900px]:py-6">
      <StepHead title="Admin login" />
      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-6 max-[1000px]:grid-cols-1">
        <form id="admin-form" onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Section n={1} title="College Admin">
            <Field label="Full name" required error={err.name?.message}>
              {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} autoFocus {...form.register('name')} placeholder="Priya Raman" />}
            </Field>
            <Field label="Designation" optional>
              {(fid) => <Input id={fid} {...form.register('title')} placeholder="Principal" />}
            </Field>
          </Section>
          <Section n={2} title="Login">
            <Field label="Login email" required error={err.email?.message} help={offDomain ? `Not on @${domain}` : undefined} className="col-span-2 max-[700px]:col-span-1">
              {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} type="email" autoComplete="off" {...form.register('email')} placeholder={domain ? `admin@${domain}` : 'admin@college.edu.in'} />}
            </Field>
            <PasswordPair
              required={!a.hasPassword}
              placeholder={a.hasPassword ? '•••••••• (set)' : undefined}
              password={form.register('password')}
              confirm={form.register('confirm')}
              setBoth={(p) => {
                form.setValue('password', p, { shouldValidate: form.formState.isSubmitted });
                form.setValue('confirm', p, { shouldValidate: form.formState.isSubmitted });
              }}
              errors={{ password: err.password?.message, confirm: err.confirm?.message }}
            />
          </Section>
        </form>

        {/* Everything at a glance, each part editable */}
        <aside className="sticky top-6 flex flex-col overflow-hidden rounded-16 border border-hairline bg-white max-[1000px]:static">
          <div className="flex items-center gap-3 bg-gradient-to-br from-[#1d5d52] to-[#2f8f7a] p-5 text-white">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-12 bg-white text-16 font-bold text-[#1d5d52]">{c.code.slice(0, 2)}</span>
            <span className="flex min-w-0 flex-col">
              <b className="truncate text-15 font-semibold">{c.name}</b>
              <span className="mono truncate text-12 text-white/75">{c.slug}.kalvi.app</span>
            </span>
          </div>
          <Glance title="College" onEdit={() => goTo(1)}>
            <Row k="Code" v={<span className="mono">{c.code}</span>} />
            <Row k="Status" v={c.institution ? INSTITUTION_LABEL[c.institution] : '—'} />
            {c.institution !== 'UNIVERSITY' && <Row k="University" v={c.affiliation || '—'} />}
            <Row k="Type" v={c.type} />
            <Row k="Location" v={[c.city, c.state].filter(Boolean).join(', ') || '—'} />
            <Row k="Users" v={fmt.int(c.students)} />
          </Glance>
          <Glance title={`Modules · ${on.length}`} onEdit={() => goTo(2)}>
            <div className="flex flex-wrap gap-1.5">
              {on.map((m) => (
                <span key={m.key} className="flex items-center gap-1.5 rounded-full border border-hairline px-2 py-1 text-12">
                  <ModuleGlyph color={m.color} icon={m.icon} size={14} />
                  {m.name}
                </span>
              ))}
            </div>
          </Glance>
          {/* What will be invoiced — the same figures as Step 2's Plan & pricing */}
          <Glance title="Commercials" onEdit={() => goTo(2)} last>
            <Row k="Plan" v={draft.plans.find((p) => p.key === planKey)?.name ?? 'Custom'} />
            <Row k="Billing cycle" v={CYCLE_LABEL[com.cycle]} />
            <Row k="Free trial" v={com.trialDays ? `${com.trialDays} days` : 'None'} />
            <Row k="Contract start" v={fmt.day(com.startsOn)} />
            <Row k="Term" v={`${com.termMonths} months`} />
            <Row k="Discount" v={com.discountPct ? `${com.discountPct}%` : 'None'} />
            <Row k="PO reference" v={com.poNumber || '—'} />
            <Row k="Annual value" v={<b className="num font-semibold">{fmt.inr(q.total)}</b>} />
            <Row k="First invoice" v={draft.firstInvoice ? <span className="num">{fmt.day(draft.firstInvoice.on)} · {fmt.inr(draft.firstInvoice.total)}</span> : '—'} />
          </Glance>
        </aside>
      </div>
    </div>
  );
}

function Glance({ title, onEdit, children, last }: { title: string; onEdit: () => void; children: ReactNode; last?: boolean }) {
  return (
    <div className={cx('flex flex-col gap-2 px-5 py-4', !last && 'border-b border-line-soft')}>
      <div className="flex items-center justify-between">
        <span className="lbl">{title}</span>
        <button type="button" onClick={onEdit} className="text-12 font-medium text-accent hover:underline">
          Edit
        </button>
      </div>
      {children}
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-13">
      <span className="text-ink-3">{k}</span>
      <span className="truncate text-right">{v}</span>
    </div>
  );
}

/* ═══════════════════════════════ Created ═══════════════════════════════ */

function CreatedScreen({ c }: { c: Created }) {
  const toast = useToast();
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const signIn = `${origin}/sign-in`;
  const copy = () => void navigator.clipboard.writeText(`${c.name}\nSign in: ${signIn}\nEmail: ${c.email}${c.password ? `\nPassword: ${c.password}` : ''}`).then(() => toast({ message: 'Login details copied' }));
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-[#f6f6f4] p-6" role="dialog" aria-modal="true" aria-label="College created">
      <div className="flex w-full max-w-[520px] flex-col items-center gap-6 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-white shadow-[0_14px_30px_-12px_rgba(29,93,82,.6)]">
          <Icon name="check" size={30} strokeWidth={2.6} />
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="text-24 font-semibold tracking-[-.02em]">College created</h1>
          <span className="text-15 text-ink-3">{c.name}</span>
        </div>
        <div className="flex w-full flex-col gap-3 rounded-16 border border-hairline bg-white p-5 text-left">
          <div className="flex items-center justify-between">
            <span className="lbl">Admin login</span>
            <Button size="sm" icon="copy" onClick={copy}>
              Copy
            </Button>
          </div>
          <Row k="Sign-in page" v={<span className="mono">{signIn}</span>} />
          <Row k="Email" v={<span className="mono">{c.email}</span>} />
          {c.password && <Row k="Password" v={<span className="mono">{c.password}</span>} />}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink href="/platform/onboard/new" size="lg">
            Create another
          </ButtonLink>
          <ButtonLink href={`/platform/colleges/${c.id}`} variant="primary" size="lg">
            Open college
          </ButtonLink>
        </div>
        <Link href="/platform/colleges" className="text-13 font-medium text-accent hover:underline">
          All colleges
        </Link>
      </div>
    </div>
  );
}
