'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, ButtonLink, Dialog, Field, Input, Notice, Status, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { REASONS, STATUS_COLOR, type MyPlacement, type Reason } from '@/lib/placement';
import { ME_KEY, useMe } from '@/lib/session';

export const MY_PLACEMENT = ['placement', 'me'] as const;

export function useMyPlacement(enabled = true) {
  return useQuery({
    queryKey: MY_PLACEMENT,
    queryFn: () => api.get<MyPlacement>('/placement/me'),
    enabled,
    retry: false,
    // While a registration window is scheduled or open, re-check so Start / Edit appear (and go) on time.
    refetchInterval: (q) => {
      const s = q.state.data?.participation?.registrationWindow?.state;
      return s === 'SCHEDULED' || s === 'OPEN' ? 30_000 : false;
    },
  });
}

/** Change my preference (web portal source). */
export function usePreference() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (v: { to: 'INTERESTED' | 'NOT_INTERESTED'; reason?: Reason; note?: string }) => api.post<MyPlacement>('/placement/me/preference', { ...v, source: 'WEB_PORTAL' }),
    onSuccess: (d, v) => {
      qc.setQueryData(MY_PLACEMENT, d);
      void qc.invalidateQueries({ queryKey: ME_KEY });
      if (d.participation?.pendingRequest) toast({ message: 'The window has closed — your request went to the Placement Officer', tone: 'info' });
      else if (v.to === 'INTERESTED' && d.participation?.registrationWindow && !d.participation.registrationWindow.open) toast({ message: 'You’re in — the placement cell opens registration for a set date and time', tone: 'info' });
      else toast({ message: v.to === 'INTERESTED' ? 'You’re in — register next' : 'Noted — you’ll only see drives now.' });
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
}

/** Reason picker + confirm (bottom sheet on phones, dialog on desktop). */
export function NotWillingDialog({ open, onClose, closesAt }: { open: boolean; onClose: () => void; closesAt?: string }) {
  const pref = usePreference();
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Tell us why"
      description="Only the placement cell and your HOD see this."
      footer={
        <>
          <Button onClick={onClose}>Go back</Button>
          <Button
            variant="primary"
            disabled={!reason || (reason === 'OTHER' && note.trim().length < 3)}
            loading={pref.isPending}
            onClick={() => pref.mutate({ to: 'NOT_INTERESTED', reason: reason!, note: note.trim() || undefined }, { onSuccess: onClose })}
          >
            Confirm — not participating
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Reason" className="grid grid-cols-2 gap-1.5 max-[420px]:grid-cols-1">
        {REASONS.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={reason === k} onClick={() => setReason(k)} className={cx('min-h-9 rounded-8 border px-2.5 py-1.5 text-left text-13', reason === k ? 'border-ink bg-ink text-white' : 'border-control bg-white hover:border-check')}>
            {l}
          </button>
        ))}
      </div>
      <Textarea aria-label="Your reason" value={note} onChange={(e) => setNote(e.target.value)} placeholder={reason === 'OTHER' ? 'Tell us a little more (required)' : 'Add a note (optional)'} />
      <div className="rounded-10 bg-shell px-3 py-2.5 text-13 text-[#3B3E44]">You’ll only see placement drives — no registration or anything else in Placement. Courses, events and hostel stay the same.{closesAt ? ` You can change this until ${fmt.day(closesAt)}.` : ''}</div>
    </Dialog>
  );
}

const ASKED_KEY = 'kalvi.placement.asked';

/**
 * The placement popup after sign-in:
 *   Not decided → “Are you interested?” — Interested asks for an alternate email, then opens the registration;
 *   Not interested → a reason, then Placement shows drives only.
 *   Interested but no alternate email yet → asks for it again (requirements §2). Closing it asks again next sign-in.
 */
export function PlacementInterestPopup() {
  const { data: me } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  // Any student with Placement access is asked — even if only some Placement actions were ticked for them.
  const eligible = !!me && me.user.kind === 'STUDENT' && (me.permissions.some((k) => k.startsWith('placement.')) || me.optedOut.includes('placement'));
  const q = useMyPlacement(eligible);
  const pref = usePreference();
  const [later, setLater] = useState(true);
  const [no, setNo] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    try {
      setLater(sessionStorage.getItem(ASKED_KEY) === '1');
    } catch {
      setLater(false);
    }
  }, []);
  const alt = useMutation({
    mutationFn: () => api.put('/placement/me/alternate-email', { email: email.trim() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: MY_PLACEMENT });
      void qc.invalidateQueries({ queryKey: ['placement', 'me', 'profile'] });
      // Registration opens only when the placement cell enables it — otherwise show My placement (with the dates).
      const w = qc.getQueryData<MyPlacement>(MY_PLACEMENT)?.participation?.registrationWindow;
      router.push(w && !w.open ? '/me/placement' : '/me/placement/register');
    },
    onError: (e: Error) => setError(e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message),
  });
  const d = q.data;
  const status = d?.participation?.status;
  const ask = status === 'NOT_DECIDED' && !!d?.season?.open;
  const needAlt = !!status && ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'].includes(status) && !d?.student.alternateEmail;
  // The registration page has its own alternate-email card — don't stack a popup on top of it. Nor on an LMS exercise's
  // page: it would land on top of a test being answered.
  if (!eligible || !d?.season || (!ask && !needAlt) || (!ask && pathname.startsWith('/me/placement/register')) || /^\/lms\/(courses|my)\/[^/]+\/activities\//.test(pathname)) return null;
  const dismiss = () => {
    try {
      sessionStorage.setItem(ASKED_KEY, '1');
    } catch {
      /* private mode — it just asks again on the next page load */
    }
    setLater(true);
  };
  if (no) return <NotWillingDialog open onClose={() => setNo(false)} closesAt={d.season.closesAt} />;
  if (needAlt) {
    const save = () => {
      const v = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return setError('Enter a valid email');
      if (v.toLowerCase() === d.student.email.toLowerCase()) return setError('Use an email different from your college email');
      setError(null);
      alt.mutate();
    };
    return (
      <Dialog
        open={!later}
        onClose={dismiss}
        title="One more thing — your alternate email"
        description="We’ll also send placement updates here. It must be different from your college email."
        footer={
          <>
            <Button onClick={dismiss}>Later</Button>
            <Button variant="primary" loading={alt.isPending} disabled={!email.trim()} onClick={save}>
              Save and continue
            </Button>
          </>
        }
      >
        <Field label="Alternate email" required error={error}>
          {(id, describedBy, invalid) => <Input id={id} aria-describedby={describedBy} invalid={invalid} type="email" inputMode="email" autoFocus value={email} placeholder="name@gmail.com" onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} className="h-10" />}
        </Field>
        <p className="text-125 text-ink-3">Next: your placement registration — four short steps, and you can save a draft any time.</p>
      </Dialog>
    );
  }
  return (
    <Dialog open={!later} onClose={dismiss} title={`Placement · season ${d.season.name}`} description={`Please answer by ${fmt.day(d.season.closesAt)}. Your choice only affects Placement.`}>
      <h3 className="text-[19px] font-semibold leading-[25px] tracking-[-.01em]">Are you interested in campus placements?</h3>
      <div className="flex flex-col gap-2 pb-2">
        <button type="button" disabled={pref.isPending} onClick={() => pref.mutate({ to: 'INTERESTED' }, { onSuccess: (r) => !r.student.alternateEmail || router.push(r.participation?.registrationWindow?.open === false ? '/me/placement' : '/me/placement/register') })} className="flex h-11 items-center justify-center rounded-10 border-[1.5px] border-ink bg-ink text-14 font-semibold text-white hover:opacity-90 disabled:opacity-40">
          Interested
        </button>
        <button type="button" disabled={pref.isPending} onClick={() => setNo(true)} className="flex h-11 items-center justify-center rounded-10 border-[1.5px] border-ink bg-white text-14 font-semibold hover:bg-ink hover:text-white disabled:opacity-40">
          Not interested
        </button>
      </div>
      <p className="text-125 text-ink-3">Interested: add an alternate email, then fill your placement registration. Not interested: you give a reason, and you’ll only see drives.</p>
    </Dialog>
  );
}

function Glyph({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center justify-center rounded-6 bg-m-placement text-white" style={{ width: size, height: size }}>
      <Icon name="bag" size={12} strokeWidth={2} />
    </span>
  );
}

/** The participation card on the student's home. */
export function ParticipationCard({ d }: { d: MyPlacement }) {
  const pref = usePreference();
  const [no, setNo] = useState(false);
  const p = d.participation;
  if (!p || !d.season) return null;
  const due = fmt.day(d.season.closesAt);

  if (p.status === 'NOT_INTERESTED') {
    return (
      <section className="flex animate-fade items-center gap-3 rounded-[16px] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(23,24,27,.04)]">
        <span className="flex flex-grow flex-col gap-0.5">
          <Status tone="neutral">Not taking part in placements</Status>
          <span className="text-125 text-ink-3">{p.reason} · Only drives are shown</span>
        </span>
        <ButtonLink href="/me/profile" size="sm">
          Change
        </ButtonLink>
      </section>
    );
  }
  return (
    <section className="flex animate-fade flex-col gap-3.5 rounded-[16px] bg-white p-[18px] shadow-[0_1px_2px_rgba(23,24,27,.04)]">
      <div className="flex items-center gap-2">
        <Glyph />
        <span className="text-13 font-medium">Placement · season {d.season.name}</span>
        <span className="ml-auto text-12 text-ink-3">{p.status === 'NOT_DECIDED' ? `Due ${due}` : p.label}</span>
      </div>
      {p.status === 'NOT_DECIDED' ? (
        d.season.open ? (
          <>
            <h2 className="text-[19px] font-semibold leading-[25px] tracking-[-.01em]">Will you take part in campus placements?</h2>
            <p className="text-14 text-ink-3">Your choice only affects Placement. Courses, events and hostel stay exactly the same.</p>
            <div className="flex flex-col gap-2">
              <button type="button" disabled={pref.isPending} onClick={() => pref.mutate({ to: 'INTERESTED' })} className="flex h-11 items-center justify-center rounded-10 border-[1.5px] border-ink bg-white text-14 font-semibold hover:bg-ink hover:text-white disabled:opacity-40">
                Willing to participate
              </button>
              <button type="button" onClick={() => setNo(true)} className="flex h-11 items-center justify-center rounded-10 border-[1.5px] border-ink bg-white text-14 font-semibold hover:bg-ink hover:text-white">
                Not willing to participate
              </button>
            </div>
          </>
        ) : (
          <p className="text-14 text-ink-3">Responses closed on {due}. Ask the placement cell if you’d like to take part.</p>
        )
      ) : p.status === 'INTERESTED' ? (
        <>
          <h2 className="text-[19px] font-semibold leading-[25px] tracking-[-.01em]">{p.registration ? 'Finish your placement registration' : 'You’re in. Now register.'}</h2>
          <div>
            <Step done label="Interested" meta={p.respondedAt ? `${fmt.day(p.respondedAt)} · ${p.source?.toLowerCase()}` : undefined} />
            <Step n={2} label="Alternate email" done={!!d.student.alternateEmail} />
            <Step n={3} label="Registration — 4 steps" meta={p.registration ? 'Draft saved' : 'Basic · Education · Professional · Certifications'} />
          </div>
          {p.registrationAccess && !p.registrationAccess.edit ? (
            <p className="text-14 text-ink-3">Registration isn’t open for your account — ask the placement cell.</p>
          ) : p.registrationWindow && !p.registrationWindow.open ? (
            <p className="rounded-10 bg-shell px-3 py-2.5 text-13 text-ink-2">{p.registrationWindow.reason}</p>
          ) : (
            <ButtonLink href="/me/placement/register" variant="primary" size="lg">
              {p.registration ? 'Continue registration' : 'Start registration'}
            </ButtonLink>
          )}
        </>
      ) : (
        <>
          <h2 className="text-[19px] font-semibold leading-[25px] tracking-[-.01em]">
            {p.registration?.reviewStatus === 'CHANGES_REQUIRED' ? 'Changes required on your registration' : p.status === 'REGISTERED' ? 'Registered — your department is checking your documents' : p.status === 'VERIFIED' ? 'Verified — the Placement Officer approves next' : 'Approved for drives'}
          </h2>
          <p className="text-14 text-ink-3">
            {p.registration?.reviewStatus === 'CHANGES_REQUIRED' ? (p.registration.reviewNote ?? 'A document was rejected — replace it and resubmit.') : p.status === 'APPROVED' ? 'Drive invitations arrive in your inbox — accept the ones you want to attend.' : 'Verification usually takes 2–3 working days.'}
          </p>
          <ButtonLink href={p.registration?.reviewStatus === 'CHANGES_REQUIRED' ? '/me/placement/register' : p.status === 'APPROVED' ? '/placement/drives' : '/me/placement'} variant={p.registration?.reviewStatus === 'CHANGES_REQUIRED' || p.status === 'APPROVED' ? 'primary' : 'default'} size="lg">
            {p.registration?.reviewStatus === 'CHANGES_REQUIRED' ? 'Fix and resubmit' : p.status === 'APPROVED' ? 'See drive invitations' : 'Open Placement'}
          </ButtonLink>
        </>
      )}
      <NotWillingDialog open={no} onClose={() => setNo(false)} closesAt={d.season.closesAt} />
    </section>
  );
}

function Step({ n, label, meta, done }: { n?: number; label: string; meta?: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 border-b border-shell py-2.5 text-14 last:border-b-0">
      <i className={cx('inline-flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] font-mono text-10 not-italic', done ? 'border-m-placement bg-m-placement text-white' : 'border-control-hover text-ink-3')}>{done ? <Icon name="check" size={11} strokeWidth={3} /> : n}</i>
      <span>{label}</span>
      {meta && <span className="ml-auto text-125 text-ink-3">{meta}</span>}
    </div>
  );
}

/** Bottom tab bar for students on phones. Placement tab disappears when they opt out. */
export function StudentTabBar() {
  const { data: me } = useMe();
  const pathname = usePathname();
  if (!me || me.user.kind !== 'STUDENT') return null;
  const placement = me.modules.find((m) => m.key === 'placement');
  const lms = me.modules.find((m) => m.key === 'lms');
  const tabs: Array<{ href: string; label: string; icon: ReactNode }> = [
    { href: '/me', label: 'Home', icon: <Icon name="home" size={18} /> },
    ...(lms ? [{ href: lms.href, label: 'Learn', icon: <Icon d={lms.icon} size={18} /> }] : []),
    ...(placement ? [{ href: placement.href, label: 'Placement', icon: <Icon name="bag" size={18} /> }] : []),
    { href: '/me/profile', label: 'Profile', icon: <Icon name="person" size={18} /> },
  ];
  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 hidden border-t border-card bg-white pb-[env(safe-area-inset-bottom)] max-[900px]:flex">
      {tabs.map((t) => {
        const on = t.href === '/me' ? pathname === '/me' : pathname.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined} className={cx('flex h-14 flex-1 flex-col items-center justify-center gap-[3px] text-11', on ? 'font-semibold text-ink' : 'text-ink-3')}>
            {t.icon}
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function StatusPill({ status, label }: { status: keyof typeof STATUS_COLOR; label: string }) {
  return <Status color={STATUS_COLOR[status]}>{label}</Status>;
}

export function WindowNotice({ d }: { d: MyPlacement }) {
  if (!d.season || d.season.open) return null;
  return <Notice tone="info">The response window closed on {fmt.day(d.season.closesAt)}. Changes now go to the Placement Officer as a request.</Notice>;
}
