'use client';

/** Student — one drive: details, Accept / Decline, then (once approved) round schedules and published results. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Button, Dialog, ErrorState, Notice, SkeletonLines, Status, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StudentTabBar } from '@/components/placement/student';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CELL_LABEL, CELL_TONE, DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE, ELIG_LABEL, type DriveRow, type Reason, type Schedule } from '@/lib/placementDrives';

type MyDrive = {
  drive: DriveRow & { about: string; criteriaLines: string[] };
  rounds: Array<{ no: number; name: string; description: string; duration: string; schedule: Schedule | null; result: string | null }>;
  me: null | { eligibility: keyof typeof ELIG_LABEL; response: 'PENDING' | 'ACCEPTED' | 'DECLINED'; responseLabel: string; respondedAt: string | null; staffStatus: 'PENDING' | 'APPROVED' | 'REJECTED'; staffReason: string | null; flagged: boolean; reasons: Reason[] };
  canRespond: boolean;
};

export default function MyDrivePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['placement', 'me', 'drives', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<MyDrive>(`/placement/me/drives/${id}`) });
  const [decline, setDecline] = useState(false);
  const respond = useMutation({
    mutationFn: (response: 'ACCEPTED' | 'DECLINED') => api.post<MyDrive>(`/placement/me/drives/${id}/respond`, { response }),
    onSuccess: (r, v) => {
      qc.setQueryData(key, r);
      void qc.invalidateQueries({ queryKey: ['placement', 'me', 'drives'], exact: true });
      setDecline(false);
      toast({ message: v === 'ACCEPTED' ? 'Accepted — the placement cell approves participants next' : 'Declined — thanks for letting us know' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const openJd = async () => {
    const w = window.open('about:blank', '_blank');
    try {
      const r = await api.get<{ url: string }>(`/placement/drives/${id}/jd`);
      if (w) w.location.href = r.url;
    } catch (e) {
      w?.close();
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };

  const d = q.data;
  return (
    <div className="flex min-h-full flex-col bg-shell">
      <PageBar crumbs={[{ label: 'Placement', href: '/placement/drives' }, { label: 'Drives', href: '/placement/drives' }, d?.drive.company ?? 'Drive']} />
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-4 px-4 pb-16 pt-6">
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={8} />
        ) : (
          <>
            <section className="flex flex-col gap-3 rounded-14 border border-card bg-white p-5">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-12 bg-m-placement text-18 font-semibold text-white">{d.drive.company.slice(0, 1)}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <h1 className="text-20 font-semibold">{d.drive.company}</h1>
                  <span className="text-13 text-ink-3">{[d.drive.role, d.drive.type, d.drive.mode].filter(Boolean).join(' · ')}</span>
                </div>
                <Status tone={DRIVE_STATUS_TONE[d.drive.status]}>{DRIVE_STATUS_LABEL[d.drive.status]}</Status>
              </div>
              <div className="grid grid-cols-2 gap-2 text-13 max-[500px]:grid-cols-1">
                <span className="flex items-center gap-2">
                  <Icon name="calendar" size={14} className="text-ink-4" />
                  {d.drive.duration}
                </span>
                <span className="flex items-center gap-2">
                  <Icon name="building" size={14} className="text-ink-4" />
                  {d.drive.location ?? '—'}
                </span>
                <span className="flex items-center gap-2" title="Package">
                  <Icon name="tag" size={14} className="text-ink-4" />
                  {d.drive.package ?? 'Package not disclosed'}
                </span>
              </div>
              {d.drive.about && <p className="whitespace-pre-line text-14 text-ink-2">{d.drive.about}</p>}
              {d.drive.hasJd && (
                <button type="button" onClick={() => void openJd()} className="inline-flex items-center gap-2 self-start rounded-8 border border-control px-3 py-1.5 text-13 hover:bg-shell">
                  <Icon name="file" size={14} /> Job description
                </button>
              )}
            </section>

            {d.me ? (
              <section className="flex flex-col gap-3 rounded-14 border border-card bg-white p-5">
                <div className="flex items-center gap-2">
                  <h2 className="text-15 font-semibold">Your invitation</h2>
                  <span className="flex-1" />
                  <Status tone={d.me.response === 'ACCEPTED' ? 'ok' : d.me.response === 'DECLINED' ? 'danger' : 'warn'}>{d.me.responseLabel}</Status>
                </div>
                {d.me.flagged && <Notice tone="warn">Your registration is being reviewed again. You can respond once it’s approved.</Notice>}
                {d.me.staffStatus === 'APPROVED' && <Notice tone="ok">The placement cell approved your participation. Round schedules appear below.</Notice>}
                {d.me.staffStatus === 'REJECTED' && <Notice tone="danger">Not approved for this drive{d.me.staffReason ? `: ${d.me.staffReason}` : '.'}</Notice>}
                {d.me.response === 'ACCEPTED' && d.me.staffStatus === 'PENDING' && <p className="text-13 text-ink-3">You accepted{d.me.respondedAt ? ` on ${fmt.day(d.me.respondedAt)}` : ''}. The placement cell approves participants next.</p>}
                {d.canRespond ? (
                  <div className="flex gap-2">
                    <Button variant="primary" size="lg" icon="check" disabled={d.me.response === 'ACCEPTED'} loading={respond.isPending && respond.variables === 'ACCEPTED'} onClick={() => respond.mutate('ACCEPTED')}>
                      {d.me.response === 'ACCEPTED' ? 'Accepted' : 'Accept'}
                    </Button>
                    <Button size="lg" disabled={d.me.response === 'DECLINED'} onClick={() => setDecline(true)}>
                      {d.me.response === 'DECLINED' ? 'Declined' : 'Decline'}
                    </Button>
                  </div>
                ) : (
                  d.me.response === 'PENDING' && !d.me.flagged && d.drive.status !== 'COMPLETED' && <p className="text-13 text-ink-3">Accepting drives isn’t enabled for your account (Applications → Create). Ask the placement cell.</p>
                )}
                <details className="text-13">
                  <summary className="cursor-pointer text-ink-3">Why you’re eligible</summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    {d.me.reasons.map((r) => (
                      <li key={r.criterion} className="flex items-start gap-2">
                        <Icon name={r.status === 'pass' ? 'check' : 'info'} size={13} className={cx('mt-0.5 shrink-0', r.status === 'pass' ? 'text-ok' : 'text-warn')} />
                        {r.criterion}: {r.text}
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            ) : (
              <Notice tone="info">You weren’t invited to this drive — it’s view-only for you.</Notice>
            )}

            <section className="flex flex-col gap-2 rounded-14 border border-card bg-white p-5">
              <h2 className="text-15 font-semibold">Eligibility</h2>
              <ul className="flex flex-col gap-1 text-13">
                {d.drive.criteriaLines.map((l) => (
                  <li key={l}>• {l}</li>
                ))}
              </ul>
            </section>

            <section className="flex flex-col gap-3 rounded-14 border border-card bg-white p-5">
              <h2 className="text-15 font-semibold">Rounds</h2>
              {d.rounds.map((r) => (
                <div key={r.no} className="flex items-start gap-3 border-b border-line-soft pb-3 last:border-b-0 last:pb-0">
                  <b className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-shell font-mono text-12">{r.no}</b>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="font-semibold">{r.name}</b>
                    <span className="text-13 text-ink-3">
                      {r.description} · {r.duration}
                    </span>
                    {r.schedule && (
                      <span className="mt-1 flex flex-col rounded-8 bg-subtle px-2.5 py-1.5 text-13">
                        <span>
                          {fmt.date(r.schedule.date)}, {fmt.clockRange(r.schedule.startTime, r.schedule.endTime)} · {r.schedule.mode}
                        </span>
                        {r.schedule.link ? (
                          <a href={r.schedule.link} target="_blank" rel="noreferrer" className="truncate text-link hover:underline">
                            {r.schedule.link}
                          </a>
                        ) : (
                          <span>{r.schedule.venue}</span>
                        )}
                        {r.schedule.instructions && <span className="text-12 text-ink-3">{r.schedule.instructions}</span>}
                      </span>
                    )}
                  </span>
                  {r.result && <Status tone={CELL_TONE[r.result]}>{CELL_LABEL[r.result]}</Status>}
                </div>
              ))}
            </section>
          </>
        )}
      </div>
      <Dialog
        open={decline}
        onClose={() => setDecline(false)}
        title="Decline this drive?"
        description="You won’t take part in this drive. You can still accept until the placement cell decides."
        footer={
          <>
            <Button onClick={() => setDecline(false)}>Keep it</Button>
            <Button variant="danger" loading={respond.isPending} onClick={() => respond.mutate('DECLINED')}>
              Decline
            </Button>
          </>
        }
      />
      <StudentTabBar />
    </div>
  );
}
