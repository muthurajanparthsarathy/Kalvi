'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Avatar, Bar, Button, ButtonLink, CreatedStamp, Dialog, Drawer, ErrorState, Field, Input, ModuleGlyph, Notice, SkeletonLines, Status, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ME_KEY, useMe } from '@/lib/session';

type Step = { n: number; key: string; title: string; detail: string; done: boolean; progress?: number; href?: string; action?: string; blockedBy?: string };
type Setup = {
  college: { name: string; shortName: string; stage: string; accountOwner: string | null };
  steps: Step[];
  done: number;
  total: number;
  phases: Array<{ key: string; title: string; steps: number[] }>;
  people: { students: number; studentsLicensed: number; faculty: number; invitesPending: number };
  readiness: Array<{ key: string; name: string; color: string; icon: string; ok: number; total: number; checks: Array<{ label: string; ok: boolean; value: string; tone?: 'ok' | 'warn' | 'progress'; href?: string }> }>;
  lastImport: { id: string; fileName: string; summary: { added?: number; skipped?: number }; createdAt: string; status: string } | null;
  manager: { name: string; email: string } | null;
};

function SetupPage() {
  const q = useQuery({ queryKey: ['setup'], queryFn: () => api.get<Setup>('/setup') });
  const qc = useQueryClient();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const [coAdmin, setCoAdmin] = useState(false);
  const profileOpen = params.get('profile') === '1';
  const goLive = useMutation({
    mutationFn: () => api.post<Setup>('/setup/go-live'),
    onSuccess: () => {
      toast({ message: 'You’re live — everyone can now sign in and see Home' });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      void qc.invalidateQueries({ queryKey: ME_KEY });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  const d = q.data;
  const stepOf = (n: number) => d?.steps.find((s) => s.n === n);
  const current = d?.steps.find((s) => !s.done);
  const phaseState = (p: Setup['phases'][number]) => {
    const ss = p.steps.map(stepOf).filter(Boolean) as Step[];
    if (ss.every((s) => s.done)) return 'done';
    if (ss.some((s) => s.done || (s.progress ?? 0) > 0) || ss.some((s) => s.n === current?.n)) return 'in progress';
    return '';
  };

  return (
    <>
      <PageBar crumbs={['Setup']} actions={<Button onClick={() => setCoAdmin(true)}>Invite a co-admin</Button>} />
      <div className="flex w-full max-w-[1220px] flex-col gap-6 px-8 pb-12 pt-7 max-[900px]:px-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-22 font-semibold leading-7 tracking-[-.012em]">Set up {d?.college.shortName.split(' ')[0] ?? '…'}</h1>
          <p className="max-w-[700px] text-14 text-ink-3">
            Three phases from an empty workspace to {d?.readiness.some((r) => r.key === 'placement') ? 'Placement' : 'go-live'}.{' '}
            {d ? (d.done === d.total ? 'Everything is set — you’re live.' : `${d.done} of ${d.total} steps done. Next: ${current?.title}.`) : ''}
          </p>
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={10} />
        ) : (
          <>
            {/* Progress: steps done of all, then each phase with its own count — the phases' marks match the steps' below. */}
            <section className="flex flex-col gap-3.5 rounded-12 border border-card bg-white px-5 py-4 shadow-[0_1px_2px_rgba(23,24,27,.03)]" aria-label="Setup progress">
              <div className="flex items-baseline gap-3">
                <b className="text-14 font-semibold">Setup progress</b>
                <span className="num ml-auto text-13 text-ink-3">
                  <b className="font-semibold text-ink">{d.done}</b> of {d.total} steps · {Math.round((d.done / Math.max(1, d.total)) * 100)}%
                </span>
              </div>
              <Bar value={d.done / Math.max(1, d.total)} className="h-2" label={`${d.done} of ${d.total} steps done`} />
              <ol className="grid grid-cols-3 gap-4 max-[760px]:grid-cols-1">
                {d.phases.map((p, pi) => {
                  const ss = p.steps.map(stepOf).filter(Boolean) as Step[];
                  const state = phaseState(p);
                  return (
                    <li key={p.key} className="flex min-w-0 items-center gap-2.5">
                      <Check n={pi + 1} done={state === 'done'} cur={state === 'in progress'} />
                      <span className="min-w-0 truncate text-13 font-medium">{p.title}</span>
                      <span className="num shrink-0 text-12 text-ink-3">
                        {ss.filter((s) => s.done).length}/{ss.length}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] items-start gap-10 max-[1100px]:grid-cols-1">
              <div>
                {d.phases.map((p, pi) => (
                  <div key={p.key} className="grid grid-cols-[150px_1fr] gap-6 border-t border-line py-[22px] max-[900px]:grid-cols-1">
                    <div className="flex flex-col gap-0.5">
                      <span className="lbl">Phase {pi + 1}</span>
                      <b className="font-semibold">{p.title}</b>
                    </div>
                    <div>
                      {p.steps.map((n) => {
                        const s = stepOf(n)!;
                        if (s.key === 'people' && !s.done && current?.n === s.n) return <PeopleStep key={n} s={s} d={d} />;
                        return (
                          <div key={n} className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line-soft py-2.5 last:border-b-0">
                            <Check n={n} done={s.done} cur={current?.n === n} />
                            <div className="flex min-w-0 flex-col">
                              <b className="font-medium">{s.title}</b>
                              <span className="text-125 text-ink-3">{s.detail}</span>
                            </div>
                            {s.key === 'live' ? (
                              s.done ? (
                                <Status tone="ok">Live</Status>
                              ) : s.blockedBy ? (
                                // Go live waits for steps 1–7 (the server refuses it before then too).
                                <Button size="sm" disabled>
                                  {s.blockedBy}
                                </Button>
                              ) : (
                                <Button size="sm" variant={current?.n === n ? 'primary' : 'default'} loading={goLive.isPending} onClick={() => goLive.mutate()}>
                                  Go live
                                </Button>
                              )
                            ) : s.blockedBy && !s.done ? (
                              <Button size="sm" disabled>
                                {s.blockedBy}
                              </Button>
                            ) : s.href ? (
                              <ButtonLink size="sm" variant={s.done ? 'ghost' : 'default'} href={s.href}>
                                {s.done ? 'Review' : s.action ?? 'Start'}
                              </ButtonLink>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-7 pt-[22px]">
                <section className="flex flex-col gap-1.5" aria-labelledby="need-h">
                  <h2 id="need-h" className="h2">
                    What modules need from the core
                  </h2>
                  <p className="pb-1.5 text-125 text-ink-3">Modules read these records — nothing is entered twice.</p>
                  {d.readiness.length === 0 && <p className="text-13 text-ink-3">No modules enabled yet.</p>}
                  {d.readiness.map((m, i) => (
                    <div key={m.key} className="flex flex-col">
                      <div className={cx('flex items-center gap-2 py-1.5', i > 0 && 'pt-3.5')}>
                        <ModuleGlyph color={m.color} icon={m.icon} />
                        <b className="font-medium">{m.name}</b>
                        <span className="mono ml-auto text-ink-3">
                          {m.ok}/{m.total}
                        </span>
                      </div>
                      {m.checks.map((c) => (
                        <div key={c.label} className="grid grid-cols-[1fr_auto] items-center gap-2.5 border-b border-line-soft py-2 text-13 last:border-b-0">
                          <span>{c.label}</span>
                          {c.href && !c.ok ? (
                            <Link href={c.href} className="st" style={{ ['--c' as string]: '#B26B00' }}>
                              {c.value}
                            </Link>
                          ) : (
                            <Status tone={c.tone === 'progress' ? 'progress' : c.ok ? 'ok' : 'warn'}>{c.value}</Status>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
                {d.manager && (
                  <section className="flex flex-col gap-2.5 border-t border-line pt-[18px]">
                    <h2 className="h2">Onboarding help</h2>
                    <div className="flex items-center gap-2.5">
                      <Avatar initials={fmt.initials(d.manager.name)} />
                      <div className="flex flex-col leading-[1.3]">
                        <span className="font-medium">{d.manager.name}</span>
                        <span className="text-125 text-ink-3">Your onboarding manager</span>
                      </div>
                      <a className="ml-auto inline-flex h-7 items-center rounded-7 border border-control bg-white px-2.5 text-125 font-medium hover:bg-hover" href={`mailto:${d.manager.email}?subject=${encodeURIComponent(`${d.college.name} — 20 minute setup call`)}`}>
                        Book 20 min
                      </a>
                    </div>
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      <CoAdminDialog open={coAdmin} onClose={() => setCoAdmin(false)} />
      <ProfileDrawer open={profileOpen} onClose={() => router.replace('/setup')} />
    </>
  );
}

function Check({ n, done, cur }: { n: number; done: boolean; cur: boolean }) {
  // The background is set per state, not in the base classes: cx only joins them, and the stylesheet would let
  // bg-white beat bg-ink — a done step then showed a white circle with its white ✓ hidden.
  return (
    <span className={cx('flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] font-mono text-10', done ? 'border-ink bg-ink text-white' : cur ? 'border-accent bg-white text-accent shadow-[0_0_0_3px_#E8F1EE]' : 'border-control-hover bg-white text-ink-3')}>
      {done ? <Icon name="check" size={11} strokeWidth={2.6} /> : n}
    </span>
  );
}

function PeopleStep({ s, d }: { s: Step; d: Setup }) {
  const imp = d.lastImport;
  return (
    <div className="grid grid-cols-[22px_minmax(0,1fr)] items-start gap-3 py-4">
      <span className="mt-0.5">
        <Check n={s.n} done={false} cur />
      </span>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <b className="font-semibold">{s.title}</b>
          <span className="text-13 text-ink-3">{s.detail}</span>
        </div>
        <div className="grid grid-cols-3 rounded-10 border border-hairline max-[600px]:grid-cols-1">
          <Stat label="Students" value={fmt.int(d.people.students)} of={d.people.studentsLicensed ? `of ~${fmt.int(d.people.studentsLicensed)}` : undefined} />
          <Stat label="Faculty" value={fmt.int(d.people.faculty)} border />
          <Stat label="Invites pending" value={fmt.int(d.people.invitesPending)} border />
        </div>
        {imp && (
          <div className="flex items-center gap-2.5 text-125 text-ink-2">
            <Icon name="file" size={14} className="text-ink-3" />
            Last import · {imp.fileName} · {imp.summary.added ?? 0} added, {imp.summary.skipped ?? 0} skipped
            {(imp.summary.skipped ?? 0) > 0 && (
              <Link href={`/people?import=${imp.id}`} className="ml-auto text-accent">
                Fix {imp.summary.skipped}
              </Link>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <ButtonLink href="/people" variant="primary">
            Continue in People
          </ButtonLink>
          <ButtonLink href="/people?add=1">Add one person</ButtonLink>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, of, border }: { label: string; value: string; of?: string; border?: boolean }) {
  return (
    <div className={cx('flex flex-col gap-0.5 px-3.5 py-3', border && 'border-l border-hairline max-[600px]:border-l-0 max-[600px]:border-t')}>
      <span className="lbl">{label}</span>
      <span className="num text-18 font-medium">
        {value} {of && <span className="text-13 font-normal text-ink-3">{of}</span>}
      </span>
    </div>
  );
}

function CoAdminDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', email: '', title: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api.post('/setup/co-admin', v),
    onSuccess: () => {
      toast({ message: `Invite sent to ${v.email}` });
      setV({ name: '', email: '', title: '' });
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) setErr({ ...e.fieldErrors, ...(e.status === 409 ? { email: e.message } : {}) });
      else toast({ message: e.message, tone: 'error' });
    },
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Invite a co-admin"
      stamp={<CreatedStamp live />}
      description="Co-admins have full access, like you. Two admins means the college is never locked out."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={m.isPending} disabled={v.name.trim().length < 2 || !v.email.includes('@')} onClick={() => m.mutate()}>
            Send invite
          </Button>
        </>
      }
    >
      <Field label="Name" required error={err.name}>
        {(id) => <Input id={id} data-autofocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}
      </Field>
      <Field label="Email" required error={err.email}>
        {(id, dsc, inv) => <Input id={id} aria-describedby={dsc} invalid={inv} type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}
      </Field>
      <Field label="Title" optional>
        {(id) => <Input id={id} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Deputy Registrar" />}
      </Field>
    </Dialog>
  );
}

type Profile = { name: string; shortName: string; code: string; slug: string; type: string; affiliation: string | null; city: string | null; academicYear: string; emailDomain: string | null; brandColor: string; logoUrl: string | null };

function ProfileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/college/profile'), enabled: open });
  const [v, setV] = useState<Partial<Profile>>({});
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (q.data) setV(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.patch<Profile>('/college/profile', { name: v.name, shortName: v.shortName, affiliation: v.affiliation ?? '', city: v.city ?? '', academicYear: v.academicYear, emailDomain: v.emailDomain ?? '', brandColor: v.brandColor }),
    onSuccess: () => {
      toast({ message: 'College profile saved' });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      void qc.invalidateQueries({ queryKey: ME_KEY });
      onClose();
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
  const logo = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api.upload<Profile>('/college/logo', fd);
    },
    onSuccess: (p) => {
      qc.setQueryData(['profile'], p);
      toast({ message: 'Logo updated' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="College profile"
      subtitle={me?.college ? `${me.college.code} · ${me.college.slug}.kalvi.app` : undefined}
      width={560}
      stamp={me?.college ? <CreatedStamp entity={{ type: 'college', id: me.college.id }} /> : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            Save profile
          </Button>
        </>
      }
    >
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        {!q.data ? (
          <SkeletonLines rows={6} />
        ) : (
          <>
            <div className="flex items-center gap-3">
              {v.logoUrl ? <img src={v.logoUrl} alt="College logo" className="h-12 w-12 rounded-10 border border-card object-contain" /> : <span className="flex h-12 w-12 items-center justify-center rounded-10 text-13 font-semibold text-white" style={{ background: v.brandColor }}>{me?.college?.initials}</span>}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
              <Button size="sm" loading={logo.isPending} onClick={() => file.current?.click()}>
                Upload logo
              </Button>
              <span className="text-12 text-ink-3">Stored privately; shown through signed links.</span>
            </div>
            <Field label="College name" required>{(id) => <Input id={id} value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Short name" required>{(id) => <Input id={id} value={v.shortName ?? ''} onChange={(e) => setV({ ...v, shortName: e.target.value })} />}</Field>
              <Field label="Academic year" help="Like 2026–27">{(id) => <Input id={id} mono value={v.academicYear ?? ''} onChange={(e) => setV({ ...v, academicYear: e.target.value })} />}</Field>
              <Field label="Affiliation">{(id) => <Input id={id} value={v.affiliation ?? ''} onChange={(e) => setV({ ...v, affiliation: e.target.value })} placeholder="Anna University" />}</Field>
              <Field label="City">{(id) => <Input id={id} value={v.city ?? ''} onChange={(e) => setV({ ...v, city: e.target.value })} />}</Field>
              <Field label="Email domain" help="Students’ college addresses">{(id) => <Input id={id} value={v.emailDomain ?? ''} onChange={(e) => setV({ ...v, emailDomain: e.target.value })} />}</Field>
              <Field label="Brand colour">{(id) => <Input id={id} type="color" value={v.brandColor ?? '#1F3B6E'} onChange={(e) => setV({ ...v, brandColor: e.target.value })} className="h-9 p-1" />}</Field>
            </div>
            <Notice tone="info">Code ({q.data.code}) and workspace address are permanent.</Notice>
          </>
        )}
      </div>
    </Drawer>
  );
}

export default function Page() {
  return (
    <Suspense>
      <SetupPage />
    </Suspense>
  );
}
