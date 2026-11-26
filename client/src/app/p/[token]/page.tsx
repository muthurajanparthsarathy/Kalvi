'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Button, ButtonLink, Dialog, Notice, SkeletonLines, Status, Textarea } from '@/components/ui';
import { Card, PublicFrame } from '@/components/shell/PublicFrame';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { REASONS, STATUS_COLOR, type PStatus, type Reason, type TokenInfo } from '@/lib/placement';
import { Tracker } from '@/components/placement/Tracker';

const MODULE_GLYPHS = [
  { name: 'LMS', color: '#4A58B8', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z' },
  { name: 'Events', color: '#A0436F', icon: 'M4 22V4h13l-2 4 2 4H4' },
  { name: 'Hall booking', color: '#7A5BB0', icon: 'M5 21V3h14v18M2 21h20' },
  { name: 'Hostel', color: '#5D7A2E', icon: 'M2 20V8M2 14h20v6M22 20v-6a3 3 0 0 0-3-3H10v3' },
];

function EmailLink() {
  const { token } = useParams<{ token: string }>();
  const params = useSearchParams();
  const choice = params.get('choice') === 'not' ? 'not' : 'willing';
  const info = useQuery({ queryKey: ['p', token], queryFn: () => api.get<TokenInfo>(`/p/${token}`), retry: false, refetchOnWindowFocus: false });
  const [result, setResult] = useState<TokenInfo | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentWilling = useRef(false);

  // "Willing" is recorded by a client-side POST (email scanners only prefetch with GET).
  const willing = useMutation({
    mutationFn: () => api.post<TokenInfo>(`/p/${token}/willing`),
    onSuccess: setResult,
    onError: (e: Error) => setError(e.message),
  });
  const notWilling = useMutation({
    mutationFn: () => api.post<TokenInfo>(`/p/${token}/not-willing`, { reason, note: note.trim() || undefined }),
    onSuccess: (r) => {
      setConfirm(false);
      setResult(r);
    },
    onError: (e: Error) => {
      setConfirm(false);
      setError(e instanceof ApiError && e.status === 410 ? null : e.message);
      void info.refetch();
    },
  });
  const account = useMutation({ mutationFn: () => api.post<{ status: 'active' | 'invited'; email?: string }>(`/p/${token}/account`) });

  useEffect(() => {
    if (choice === 'willing' && info.data?.state === 'valid' && !sentWilling.current) {
      sentWilling.current = true;
      willing.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.data?.state, choice]);

  const d = result ?? info.data;
  const first = d?.student?.name.split(' ')[0] ?? '';
  const by = d?.season ? fmt.day(d.season.closesAt).replace(/^0/, '') : '';
  const mark = d?.college ? { initials: fmt.initials(d.college.name), color: d.college.brandColor } : undefined;
  const reasonLabel = reason ? (reason === 'OTHER' && note.trim() ? `Other — ${note.trim()}` : REASONS.find((r) => r[0] === reason)?.[1]) : '—';

  let body: React.ReactNode;
  if (info.isLoading || (choice === 'willing' && willing.isPending && !result)) {
    body = (
      <Card>
        <SkeletonLines rows={4} />
      </Card>
    );
  } else if (info.isError || d?.state === 'invalid') {
    body = (
      <Card>
        <h1 className="text-22 font-semibold">This link isn’t valid</h1>
        <p className="text-15 text-ink-3">It may be from an older email. Open the latest invitation, or sign in and update your preference from your profile.</p>
        <ButtonLink href="/sign-in" variant="primary" size="lg" className="self-start">
          Sign in
        </ButtonLink>
      </Card>
    );
  } else if (result && result.status === 'INTERESTED') {
    body = (
      <>
        <Tracker status="INTERESTED" />
        <Card>
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-12 bg-[#F3E4D8] text-m-placement">
            <Icon name="check" size={24} strokeWidth={2.2} />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.015em]">You’re in, {first}</h1>
            <p className="text-15 text-ink-3">
              We’ve recorded you as <b className="font-semibold text-ink">Interested</b> in campus placements.
            </p>
          </div>
          <Recorded at={result.respondedAt} source={result.source} batch={result.student?.batch} />
          <div className="flex flex-col gap-1.5">
            <b className="font-semibold">Next: register — about 5 minutes</b>
            <p className="text-14 text-ink-3">Your academic details are already filled in from college records. You’ll add a resume and confirm.</p>
          </div>
          {account.data?.status === 'invited' ? (
            <Notice tone="ok">We sent an account invite to {account.data.email}. Set your password from that email, then continue registration.</Notice>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {result.student?.hasAccount || account.data?.status === 'active' ? (
                <ButtonLink href="/sign-in?next=/me/placement/register" variant="primary" size="lg">
                  Continue registration
                </ButtonLink>
              ) : (
                <Button variant="primary" size="lg" loading={account.isPending} onClick={() => account.mutate()}>
                  Continue registration
                </Button>
              )}
            </div>
          )}
          <p className="text-13 text-ink-3">
            Changed your mind? You can change your preference from your profile until {by}.
          </p>
        </Card>
      </>
    );
  } else if (result && result.status === 'NOT_INTERESTED') {
    body = (
      <Card>
        <div className="flex flex-col gap-2">
          <h1 className="text-24 font-semibold leading-[30px] tracking-[-.015em]">Noted, {first}. Drives are view-only for you.</h1>
          <p className="text-15 text-ink-3">You won’t get drive alerts. Nothing else in {d?.college?.shortName.split(' ')[0]} changes.</p>
        </div>
        <div className="flex flex-wrap items-center gap-[18px] rounded-10 bg-hover px-4 py-3.5 text-13 text-ink-2">
          <Status tone="neutral">Not interested</Status>
          <span>
            Reason <b className="font-medium text-ink">{result.reason}</b>
          </span>
          <span>
            Recorded <b className="font-medium text-ink">{fmt.dayTime(result.respondedAt)}</b>
          </span>
          <span>
            Source <b className="font-medium text-ink">{result.source}</b>
          </span>
        </div>
        <div className="flex flex-col gap-2.5">
          <b className="font-semibold">Still active for you</b>
          <div className="grid grid-cols-2 gap-2.5 max-[500px]:grid-cols-1">
            {MODULE_GLYPHS.map((m) => (
              <span key={m.name} className="flex items-center gap-2.5">
                <span className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-5 text-white" style={{ background: m.color }}>
                  <Icon d={m.icon} size={11} strokeWidth={2} />
                </span>
                {m.name}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 border-t border-shell pt-4">
          <span className="flex-grow text-135 text-ink-3">You can change this until {by}.</span>
          <ButtonLink href="/sign-in?next=/me/profile">Change preference</ButtonLink>
        </div>
      </Card>
    );
  } else if (d?.state === 'expired') {
    body = (
      <Card>
        <h1 className="text-22 font-semibold tracking-[-.012em]">This link has expired</h1>
        <p className="text-15 text-ink-3">Responses closed on {by}. You can still ask the placement cell to change your preference — they’ll update it for you.</p>
        <div className="flex gap-2.5">
          <ButtonLink href="/sign-in?next=/me/profile" variant="primary" size="lg">
            Open {d.college?.shortName.split(' ')[0]} on Kalvi
          </ButtonLink>
        </div>
      </Card>
    );
  } else if (d?.state === 'answered') {
    body = (
      <Card>
        <h1 className="text-22 font-semibold tracking-[-.012em]">You’ve already answered</h1>
        <div className="flex flex-wrap gap-[18px] rounded-10 bg-hover px-4 py-3.5 text-13 text-ink-2">
          <Status color={STATUS_COLOR[(d.status ?? 'NOT_DECIDED') as PStatus]}>{d.statusLabel}</Status>
          <span>
            Recorded <b className="font-medium text-ink">{fmt.dayTime(d.respondedAt)}</b>
          </span>
          {d.source && (
            <span>
              Source <b className="font-medium text-ink">{d.source}</b>
            </span>
          )}
        </div>
        <p className="text-15 text-ink-3">To change your answer, use Change preference in your profile. Your earlier answer stays in your history.</p>
        <ButtonLink href="/sign-in?next=/me/profile" variant="primary" size="lg" className="self-start">
          Open my profile
        </ButtonLink>
      </Card>
    );
  } else {
    // Not willing → reason form
    body = (
      <Card>
        <div className="flex flex-col gap-2">
          <span className="lbl">
            {d?.student?.name} · {d?.student?.roll} · batch {d?.student?.batch}
          </span>
          <h1 className="text-24 font-semibold leading-[30px] tracking-[-.015em]">Not taking part this year? Tell us why.</h1>
          <p className="text-15 text-ink-3">It helps the placement cell plan. Only the Placement Officer, Principal and your HOD can see your reason.</p>
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <div role="radiogroup" aria-label="Reason" className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-2">
          {REASONS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={reason === k}
              onClick={() => setReason(k)}
              className={cx('flex min-h-12 w-full items-center gap-3 rounded-10 border bg-white px-3.5 py-2.5 text-left transition-colors', reason === k ? 'border-ink shadow-[inset_0_0_0_1px_#17181B]' : 'border-control hover:border-check')}
            >
              <span className={cx('inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px]', reason === k ? 'border-ink' : 'border-check')}>{reason === k && <span className="h-2 w-2 rounded-full bg-ink" />}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
        {reason === 'OTHER' && (
          <label className="flex flex-col gap-1.5">
            <span className="text-13 font-medium">
              Tell us a little more <span className="text-danger">*</span>
            </span>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="A few words is enough" className="text-14" />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button variant="primary" size="lg" disabled={!reason || (reason === 'OTHER' && note.trim().length < 3)} onClick={() => setConfirm(true)}>
            Continue
          </Button>
          <Link href={`/p/${token}?choice=willing`} className="inline-flex h-10 items-center rounded-9 px-4 text-14 font-medium hover:bg-[#ECEBE8]">
            Actually, I’m willing
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <PublicFrame title={d?.college?.name ?? 'Kalvi'} subtitle={d?.season ? `Placement · season ${d.season.name}` : 'Placement'} mark={mark} width={640}>
      {body}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Confirm you won’t take part in placements"
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Go back</Button>
            <Button variant="primary" loading={notWilling.isPending} onClick={() => notWilling.mutate()}>
              Confirm — not participating
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2.5 text-14">
          <span className="flex items-start gap-2.5">
            <Icon d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22" size={15} className="mt-[3px] text-ink-3" />
            You’ll still see drives, but can’t register or apply.
          </span>
          <span className="flex items-start gap-2.5">
            <Icon name="check" size={15} strokeWidth={2.2} className="mt-[3px] text-ok" />
            Your courses, events, hostel and everything else stay the same.
          </span>
          <span className="flex items-start gap-2.5">
            <Icon name="history" size={15} className="mt-[3px] text-accent" />
            You can change this until {by}.
          </span>
        </div>
        <div className="rounded-9 bg-hover px-3 py-2.5 text-13 text-ink-2">
          Reason: <b className="font-medium text-ink">{reasonLabel}</b>
        </div>
      </Dialog>
    </PublicFrame>
  );
}

function Recorded({ at, source, batch }: { at?: string | null; source?: string | null; batch?: string }) {
  return (
    <div className="flex flex-wrap gap-4 rounded-10 bg-hover px-3.5 py-3 text-13 text-ink-2">
      <span>
        Recorded <b className="font-medium text-ink">{fmt.dayTime(at)}</b>
      </span>
      {source && (
        <span>
          Source <b className="font-medium text-ink">{source}</b>
        </span>
      )}
      {batch && (
        <span>
          Batch <b className="mono font-medium text-ink">{batch}</b>
        </span>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <EmailLink />
    </Suspense>
  );
}
