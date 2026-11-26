'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, ButtonLink, Dialog, ErrorState, Field, Input, SkeletonLines, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { MODEL_UNIT, type Draft } from '@/lib/platform';

type Progress = { status: 'NONE' | 'RUNNING' | 'DONE' | 'FAILED'; step: number; error?: string | null; inviteUrl?: string | null; inviteExpiresAt?: string | null };

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const d = useQuery({ queryKey: ['platform', 'draft', id], queryFn: () => api.get<Draft>(`/platform/drafts/${id}`) });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [polling, setPolling] = useState(false);
  const prog = useQuery({
    queryKey: ['platform', 'provisioning', id],
    queryFn: () => api.get<Progress>(`/platform/drafts/${id}/provisioning`),
    refetchInterval: polling ? 400 : false,
  });
  useEffect(() => {
    if (prog.data?.status === 'RUNNING') setPolling(true);
    if (prog.data && prog.data.status !== 'RUNNING' && polling) {
      setPolling(false);
      void qc.invalidateQueries({ queryKey: ['platform'] });
    }
  }, [prog.data, polling, qc]);

  const activate = useMutation({
    mutationFn: () => api.post<{ runId: string }>(`/platform/drafts/${id}/activate`, { confirm: typed }),
    onSuccess: () => {
      setConfirmOpen(false);
      setPolling(true);
      void prog.refetch();
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError && e.fieldErrors ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });

  if (d.isError) return <ErrorState message={(d.error as Error).message} onRetry={() => d.refetch()} />;
  const draft = d.data;
  const c = draft?.college;
  const status = prog.data?.status ?? 'NONE';
  const provisioning = status === 'RUNNING' || polling;
  const doneAll = status === 'DONE';
  const step = prog.data?.step ?? 0;
  const enabled = draft?.catalog.filter((m) => draft.draft.modules.find((x) => x.key === m.key)?.on) ?? [];
  const trial = draft?.draft.commercials.trialDays ?? 0;
  const firstInvoice = draft?.firstInvoice ? fmt.day(draft.firstInvoice.on) : '—';
  const recs = draft?.checks.filter((x) => !x.ok && !x.blocking) ?? [];
  const blocking = draft?.checks.filter((x) => !x.ok && x.blocking) ?? [];

  const steps = draft
    ? [
        ['Create the tenant', `Isolated tenant · college_id scoped · ${c!.code}`],
        ['Seed the common core', `System roles · ${c!.type.toLowerCase()} terminology · empty structure`],
        [`Register ${enabled.map((m) => m.name).join(' and ') || 'modules'}`, 'Permissions join the roles matrix; Home sections registered'],
        ['Start the subscription', trial ? `${trial}-day trial · first invoice ${firstInvoice}` : `Active from ${fmt.day(draft.draft.commercials.startsOn)}`],
        ['Create the admin’s login', `${draft.draft.admin.email || 'admin'} · temporary password, changed at first sign-in`],
      ]
    : [];

  return (
    <>
      <PageBar
        platform
        crumbs={[{ label: 'Colleges', href: '/platform/colleges?view=onboarding' }, { label: c?.name ?? '…', href: `/platform/onboard/${id}` }, 'Review']}
        actions={
          <>
            {!doneAll && (
              <ButtonLink href={`/platform/onboard/${id}`} variant="ghost">
                Back to edit
              </ButtonLink>
            )}
            <Button variant="primary" disabled={!draft || provisioning || doneAll || draft.stage !== 'DRAFT' || blocking.length > 0} onClick={() => setConfirmOpen(true)}>
              {doneAll ? 'Activated' : provisioning ? 'Activating…' : 'Activate college'}
            </Button>
          </>
        }
      />
      {!draft ? (
        <div className="p-8">
          <SkeletonLines rows={10} />
        </div>
      ) : (
        <div className="flex w-full max-w-[1240px] flex-wrap items-start gap-10 px-8 pb-12 pt-7 max-[900px]:px-4">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-col gap-1.5 pb-[22px]">
              <span className="lbl">Review &amp; activate</span>
              <h1 className="text-22 font-semibold leading-7 tracking-[-.012em]">Review {c!.shortName.split(' ')[0]} before it goes live</h1>
              <p className="max-w-[620px] text-14 text-ink-3">Everything below stays editable after activation, except the college code and workspace address.</p>
            </div>
            <DSec title="College" edit={`/platform/onboard/${id}#s-college`} hideEdit={doneAll}>
              <DL items={[['Name', c!.name], ['Code · type', <><span className="mono">{c!.code}</span> · {c!.type}</>], ['Workspace', <span className="mono font-normal">{c!.slug}.kalvi.app</span>], ['Location · size', `${c!.city} · ~${fmt.int(c!.students)} users`]]} />
            </DSec>
            <DSec title="Admin login" edit={`/platform/onboard/${id}#s-admin`} hideEdit={doneAll}>
              <DL
                items={[
                  ['College Admin', draft.draft.admin.name || '—'],
                  ['Login email', draft.draft.admin.email || '—'],
                  ['Password', draft.draft.admin.hasPassword ? 'Temporary password set — they choose their own at first sign-in' : <span className="text-danger">Not set — add it in Step 3</span>],
                  ['Backup', draft.draft.admin.backup ? `${draft.draft.admin.backup.name} · ${draft.draft.admin.backup.email}` : <span className="text-warn-ink">None — recommended</span>],
                ]}
              />
            </DSec>
            <DSec title={`Subscription${draft.draft.planKey ? ` · ${draft.plans.find((p) => p.key === draft.draft.planKey)?.name ?? draft.draft.planKey} plan` : ''}`} edit={`/platform/onboard/${id}#s-modules`} hideEdit={doneAll}>
              <div className="flex flex-col">
                <SubRow name="Common core" calc="Flat" amount={fmt.inr(draft.platformFee)} />
                {draft.quote.lines.map((l) => {
                  const cm = draft.catalog.find((m) => m.key === l.moduleKey);
                  const off = draft.draft.modules.find((m) => m.key === l.moduleKey)?.disabled ?? [];
                  const name = `${cm?.name ?? l.moduleKey}${cm?.features.length ? (off.length ? ` · ${cm.features.length - off.length} of ${cm.features.length} features` : ' · all features') : ''}`;
                  return <SubRow key={l.moduleKey} name={name} calc={l.pricingModel === 'FLAT' ? 'Flat' : `${fmt.inr(l.unitPrice)} × ${fmt.int(l.quantity)} ${MODEL_UNIT[l.pricingModel]}s`} amount={fmt.inr(l.amount)} />;
                })}
                <SubRow muted name={`Discount ${draft.draft.commercials.discountPct}% · GST 18%`} calc="" amount={`${draft.quote.gst - draft.quote.discount >= 0 ? '+' : '−'}${fmt.inr(Math.abs(draft.quote.gst - draft.quote.discount))}`} />
                <div className="grid grid-cols-[1fr_160px_110px] gap-3 py-2.5 text-14">
                  <b className="font-semibold">Annual contract</b>
                  <span className="text-125 text-ink-3">
                    {draft.draft.commercials.cycle === 'ANNUAL' ? 'Annual' : draft.draft.commercials.cycle === 'SEMESTER' ? 'Per semester' : 'Monthly'} · {trial ? `${trial}-day trial` : 'no trial'}
                  </span>
                  <b className="num text-right font-semibold">{fmt.inr(draft.quote.total)}</b>
                </div>
              </div>
            </DSec>
            <DSec title="Checks" sub={recs.length ? `${recs.length} recommendation${recs.length > 1 ? 's' : ''}` : undefined}>
              <div className="flex flex-col gap-2.5 text-13">
                {draft.checks.filter((x) => x.ok).length > 0 && (
                  <span className="flex items-center gap-2">
                    <Icon name="check" size={14} strokeWidth={2.4} className="text-ok" />
                    {draft.checks
                      .filter((x) => x.ok)
                      .map((x) => x.label)
                      .join(' · ')}
                  </span>
                )}
                {[...blocking, ...recs].map((x) => (
                  <span key={x.key} className="flex items-center gap-2">
                    <Icon name={x.blocking ? 'x' : 'warn'} size={14} className={x.blocking ? 'text-danger' : 'text-warn'} />
                    {x.label}
                  </span>
                ))}
              </div>
            </DSec>
          </div>

          <aside aria-live="polite" className="sticky top-6 flex w-[380px] shrink-0 flex-col overflow-hidden rounded-12 border border-hairline max-[1100px]:static max-[1100px]:w-full">
            {doneAll && (
              <div className="flex animate-fade flex-col gap-2.5 border-b border-accent-soft bg-accent-row p-5">
                <b className="text-15 font-semibold">{c!.shortName.split(' ')[0]} is live</b>
                <span className="text-13 text-[#3F4A47]">
                  {draft.draft.admin.name} can sign in now at <span className="mono">/sign-in</span> with <b className="font-medium">{draft.draft.admin.email}</b> and the temporary password you set — they’ll be asked to choose their own first. Setup progress appears on the college page.
                </span>
                <div className="flex gap-2">
                  <ButtonLink size="sm" variant="primary" href={`/platform/colleges/${id}`}>
                    Open college
                  </ButtonLink>
                  {prog.data?.inviteUrl && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(prog.data!.inviteUrl!);
                        toast({ message: 'Invite link copied — it works once' });
                      }}
                    >
                      Copy invite link
                    </Button>
                  )}
                </div>
              </div>
            )}
            {status === 'FAILED' && (
              <div className="flex flex-col gap-1.5 border-b border-danger/20 bg-danger-wash p-5 text-13 text-danger" role="alert">
                <b className="font-semibold">Activation failed — nothing was half-created</b>
                <span>{prog.data?.error}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between px-5 pb-2 pt-[18px]">
              <span className="lbl">{doneAll ? 'Provisioned' : provisioning ? 'Provisioning…' : 'What activation does'}</span>
              <span className="mono text-ink-3">{provisioning || doneAll ? `${doneAll ? 5 : step}/5` : ''}</span>
            </div>
            <ol className="px-5 pb-2.5">
              {steps.map(([title, detail], i) => {
                const n = i + 1;
                const done = doneAll || (provisioning && n <= step);
                const run = provisioning && !doneAll && n === step + 1;
                return (
                  <li key={title} className="flex items-start gap-3 border-t border-shell py-3">
                    <span
                      className={cx(
                        'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] bg-white',
                        done ? 'border-ink bg-ink text-white' : run ? 'animate-spin border-card border-t-accent' : 'border-control-hover',
                      )}
                    >
                      {done && <Icon name="check" size={11} strokeWidth={2.6} />}
                    </span>
                    <div className="flex flex-col gap-px">
                      <span className={cx('font-medium', provisioning && !done && !run ? 'text-ink-4' : 'text-ink')}>{title}</span>
                      <span className="text-125 text-ink-3">{detail}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </aside>
        </div>
      )}
      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Activate ${c?.name ?? ''}?`}
        description={
          <>
            {draft?.draft.admin.name}’s login is created — they sign in with the temporary password{trial ? ` and the ${trial}-day trial starts today` : ''}. The code <span className="mono">{c?.code}</span> and <span className="mono">{c?.slug}.kalvi.app</span> become permanent.
          </>
        }
        footer={
          <>
            <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={typed.trim().toUpperCase() !== c?.code} loading={activate.isPending} onClick={() => activate.mutate()}>
              Activate college
            </Button>
          </>
        }
      >
        <Field
          label={
            <>
              Type <span className="mono">{c?.code}</span> to confirm
            </>
          }
        >
          {(fid) => (
            <Input
              id={fid}
              data-autofocus
              mono
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && typed.trim().toUpperCase() === c?.code) activate.mutate();
              }}
              autoComplete="off"
            />
          )}
        </Field>
      </Dialog>
    </>
  );
}

function DSec({ title, edit, sub, children, hideEdit }: { title: string; edit?: string; sub?: string; children: React.ReactNode; hideEdit?: boolean }) {
  return (
    <div className="grid grid-cols-[180px_1fr] gap-6 border-t border-line py-[22px] max-[900px]:grid-cols-1">
      <div className="flex flex-col gap-1">
        <b className="font-semibold">{title}</b>
        {edit && !hideEdit && (
          <Link href={edit} className="lbl text-accent!">
            Edit
          </Link>
        )}
        {sub && <span className="lbl">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function DL({ items }: { items: Array<[string, React.ReactNode]> }) {
  return (
    <div className="grid grid-cols-2 gap-x-7 gap-y-3.5 max-[900px]:grid-cols-1">
      {items.map(([k, v]) => (
        <div key={k} className="flex flex-col gap-0.5">
          <span className="text-12 text-ink-3">{k}</span>
          <b className="font-medium">{v}</b>
        </div>
      ))}
    </div>
  );
}

function SubRow({ name, calc, amount, muted }: { name: string; calc: string; amount: string; muted?: boolean }) {
  return (
    <div className="grid grid-cols-[1fr_160px_110px] gap-3 border-b border-shell py-2 text-13">
      <span className={muted ? 'text-ink-3' : undefined}>{name}</span>
      <span className="num text-ink-3">{calc}</span>
      <span className={cx('num text-right', muted && 'text-ink-3')}>{amount}</span>
    </div>
  );
}
