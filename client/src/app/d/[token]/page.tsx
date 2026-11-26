'use client';

/**
 * Drive invitation email link — Accept / Decline without signing in (the signed link is the credential).
 * Accept is recorded by a client-side POST when the page opens (email scanners only fetch with GET);
 * Decline asks for one confirming click.
 */
import { useParams, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Button, ButtonLink, Notice, SkeletonLines, Status } from '@/components/ui';
import { Card, PublicFrame } from '@/components/shell/PublicFrame';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE, type DriveRow } from '@/lib/placementDrives';

type Info =
  | { state: 'invalid' }
  | {
      state: 'valid' | 'expired';
      college: { name: string; shortName: string; brandColor: string };
      student: { name: string; hasAccount: boolean };
      drive: DriveRow & { about: string; criteriaLines: string[] };
      response: 'PENDING' | 'ACCEPTED' | 'DECLINED';
      staffStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
      respondedAt: string | null;
      canRespond: boolean;
      blocked: string | null;
    };

const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter((w) => w && !/^(of|and|the|&)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

function DriveLink() {
  const { token } = useParams<{ token: string }>();
  const params = useSearchParams();
  const choice = params.get('choice') === 'decline' ? 'decline' : 'accept';
  const q = useQuery({ queryKey: ['d', token], queryFn: () => api.get<Info>(`/p/drive/${token}`), retry: false, refetchOnWindowFocus: false });
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);
  const respond = useMutation({
    mutationFn: (response: 'ACCEPTED' | 'DECLINED') => api.post<Info>(`/p/drive/${token}/respond`, { response }),
    onSuccess: (r) => (setInfo(r), setError(null)),
    onError: (e: Error) => setError(e.message),
  });
  const d = info ?? q.data;

  // “Accept” from the email is recorded as soon as the student's browser opens the page.
  useEffect(() => {
    const x = q.data;
    if (choice !== 'accept' || sent.current || !x || x.state !== 'valid' || !x.canRespond || x.response === 'ACCEPTED') return;
    sent.current = true;
    respond.mutate('ACCEPTED');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, choice]);

  if (q.isLoading || !d) {
    return (
      <PublicFrame title="Kalvi">
        <Card>
          <SkeletonLines rows={5} />
        </Card>
      </PublicFrame>
    );
  }
  if (d.state === 'invalid') {
    return (
      <PublicFrame title="Kalvi">
        <Card>
          <h1 className="text-20 font-semibold">This link isn’t valid</h1>
          <p className="text-14 text-ink-3">Open the drive from your Kalvi inbox to accept or decline.</p>
          <ButtonLink href="/sign-in" variant="primary" size="lg" className="self-start">
            Sign in to Kalvi
          </ButtonLink>
        </Card>
      </PublicFrame>
    );
  }

  const dr = d.drive;
  const first = d.student.name.split(' ')[0];
  const accepted = d.response === 'ACCEPTED';
  const declined = d.response === 'DECLINED';
  return (
    <PublicFrame title={d.college.shortName || d.college.name} subtitle="Training & Placement Cell" mark={{ initials: initials(d.college.name), color: d.college.brandColor }} width={520}>
      <Card>
        <div className="flex items-start gap-3">
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-12 bg-m-placement text-18 font-semibold text-white">{dr.company.slice(0, 1)}</span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h1 className="text-20 font-semibold">{dr.company}</h1>
            <span className="text-13 text-ink-3">{[dr.role, dr.type, dr.mode].filter(Boolean).join(' · ')}</span>
          </div>
          <Status tone={DRIVE_STATUS_TONE[dr.status]}>{DRIVE_STATUS_LABEL[dr.status]}</Status>
        </div>
        <div className="grid grid-cols-2 gap-2 text-13 max-[480px]:grid-cols-1">
          <span className="flex items-center gap-2">
            <Icon name="calendar" size={14} className="text-ink-4" />
            {dr.duration}
          </span>
          <span className="flex items-center gap-2">
            <Icon name="building" size={14} className="text-ink-4" />
            {dr.location ?? '—'}
          </span>
        </div>
        {dr.about && <p className="whitespace-pre-line text-14 text-ink-2">{dr.about}</p>}
      </Card>

      <Card>
        {respond.isPending ? (
          <SkeletonLines rows={2} />
        ) : accepted ? (
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ok text-white">
              <Icon name="check" size={18} strokeWidth={2.5} />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-18 font-semibold">You accepted, {first}.</h2>
              <p className="text-14 text-ink-3">
                {d.staffStatus === 'APPROVED' ? 'The placement cell approved your participation — round schedules are in Kalvi.' : 'The placement cell approves participants next. You’ll get the round schedule in your inbox.'}
              </p>
            </div>
          </div>
        ) : declined && choice === 'decline' && info ? (
          <div className="flex flex-col gap-1">
            <h2 className="text-18 font-semibold">Declined — thanks for letting us know.</h2>
            <p className="text-14 text-ink-3">You won’t take part in the {dr.company} drive.</p>
          </div>
        ) : declined ? (
          <div className="flex flex-col gap-1">
            <h2 className="text-18 font-semibold">You declined this drive.</h2>
            <p className="text-14 text-ink-3">{d.respondedAt ? `On ${fmt.day(d.respondedAt)}.` : ''}</p>
          </div>
        ) : choice === 'decline' && d.canRespond ? (
          <div className="flex flex-col gap-3">
            <h2 className="text-18 font-semibold">Decline the {dr.company} drive?</h2>
            <p className="text-14 text-ink-3">You won’t take part in this drive. You can still change your answer until the placement cell decides.</p>
            <div className="flex gap-2">
              <Button variant="danger" size="lg" onClick={() => respond.mutate('DECLINED')}>
                Yes, decline
              </Button>
              <Button size="lg" onClick={() => respond.mutate('ACCEPTED')}>
                Accept instead
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <h2 className="text-18 font-semibold">Your response</h2>
            <p className="text-14 text-ink-3">Not answered yet.</p>
          </div>
        )}
        {(d.blocked || error) && !respond.isPending && <Notice tone={d.state === 'expired' ? 'info' : 'warn'}>{error ?? d.blocked}</Notice>}
        {d.canRespond && (accepted || declined) && (
          <button type="button" className="self-start text-13 text-link hover:underline" onClick={() => respond.mutate(accepted ? 'DECLINED' : 'ACCEPTED')}>
            Changed your mind? {accepted ? 'Decline instead' : 'Accept instead'}
          </button>
        )}
      </Card>

      {dr.criteriaLines.length > 0 && (
        <Card>
          <span className="lbl">Eligibility</span>
          <ul className="flex flex-col gap-1 text-13">
            {dr.criteriaLines.map((l) => (
              <li key={l}>• {l}</li>
            ))}
          </ul>
        </Card>
      )}
      <ButtonLink href={d.student.hasAccount ? `/me/placement/drives/${dr.id}` : '/sign-in'} size="lg" className="self-center">
        Open the drive in Kalvi
      </ButtonLink>
    </PublicFrame>
  );
}

export default function Page() {
  return (
    <Suspense>
      <DriveLink />
    </Suspense>
  );
}
