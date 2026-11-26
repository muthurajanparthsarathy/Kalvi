'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, ErrorState, SkeletonLines, Status, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { useMe } from '@/lib/session';
import { useState } from 'react';
import { BookingDetail } from '@/components/hall/BookingDetail';
import type { Booking } from '@/lib/hall';

type Notification = { id: string; moduleKey: string; eventKey: string; title: string; body: string | null; href: string | null; readAt: string | null; createdAt: string };
type MyDrives = { canRespond: boolean; invitations: Array<{ id: string; status: string; response: 'PENDING' | 'ACCEPTED' | 'DECLINED'; staffStatus: string; flagged: boolean }> };

/** Drive invitations in the inbox carry Accept / Decline right on the message. */
const driveIdOf = (n: Notification) => (n.eventKey === 'placement.drive_invitation' ? /\/me\/placement\/drives\/([^/?#]+)/.exec(n.href ?? '')?.[1] ?? null : null);

function DriveActions({ driveId, mine }: { driveId: string; mine: MyDrives | undefined }) {
  const qc = useQueryClient();
  const toast = useToast();
  const inv = mine?.invitations.find((x) => x.id === driveId);
  const m = useMutation({
    mutationFn: (response: 'ACCEPTED' | 'DECLINED') => api.post(`/placement/me/drives/${driveId}/respond`, { response }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['placement', 'me', 'drives'] });
      toast({ message: v === 'ACCEPTED' ? 'Accepted — the placement cell approves participants next' : 'Declined' });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  if (!mine || !inv) return null;
  const open = mine.canRespond && !inv.flagged && inv.staffStatus === 'PENDING' && inv.status !== 'COMPLETED';
  return (
    <div className="flex flex-wrap items-center gap-2 pb-3 pl-[18px]">
      {inv.response !== 'PENDING' && <Status tone={inv.response === 'ACCEPTED' ? 'ok' : 'danger'}>{inv.response === 'ACCEPTED' ? 'You accepted' : 'You declined'}</Status>}
      {inv.staffStatus !== 'PENDING' && <Status tone={inv.staffStatus === 'APPROVED' ? 'ok' : 'danger'}>{inv.staffStatus === 'APPROVED' ? 'Approved by the cell' : 'Not approved'}</Status>}
      {open && inv.response !== 'ACCEPTED' && (
        <Button size="sm" variant="primary" icon="check" loading={m.isPending && m.variables === 'ACCEPTED'} onClick={() => m.mutate('ACCEPTED')}>
          Accept
        </Button>
      )}
      {open && inv.response !== 'DECLINED' && (
        <Button size="sm" variant="danger" icon="x" loading={m.isPending && m.variables === 'DECLINED'} onClick={() => m.mutate('DECLINED')}>
          Decline
        </Button>
      )}
      {!open && inv.response === 'PENDING' && !mine.canRespond && <span className="text-12 text-ink-3">Accepting drives isn’t enabled for your account — ask the placement cell.</span>}
    </div>
  );
}

/** Asks to move a hall booking carry the three answers right on the message (while it can still be answered). */
const askBookingOf = (n: Notification) => (n.eventKey === 'hall.ask' ? /\/hall\/bookings\?open=([^&#]+)/.exec(n.href ?? '')?.[1] ?? null : null);

function AskActions({ bookingId, onAnswer }: { bookingId: string; onAnswer: (intent: 'move' | 'giveup' | 'decline') => void }) {
  const q = useQuery({ queryKey: ['hall', 'booking', bookingId], queryFn: () => api.get<Booking>(`/hall/bookings/${bookingId}`), retry: false });
  const b = q.data;
  if (!b) return null;
  if (!b.can.reply)
    return (
      <div className="pb-3 pl-[18px]">
        <Status tone="neutral">{b.askedBy ? 'Waiting for the approver' : 'Answered'}</Status>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2 pb-3 pl-[18px]">
      <Button size="sm" variant="primary" icon="calendar" onClick={() => onAnswer('move')}>
        Move to another time
      </Button>
      <Button size="sm" onClick={() => onAnswer('giveup')}>
        Agree to give it up
      </Button>
      <Button size="sm" variant="ghost" onClick={() => onAnswer('decline')}>
        Can’t move
      </Button>
    </div>
  );
}

export default function InboxPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications', { take: 100 }) });
  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read', {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const colorOf = (k: string) => me?.modules.find((m) => m.key === k)?.color ?? '#17181B';
  const [answering, setAnswering] = useState<{ id: string; intent: 'move' | 'giveup' | 'decline' } | null>(null);
  const hasDriveInvites = !!q.data?.items.some((n) => driveIdOf(n));
  const myDrives = useQuery({ queryKey: ['placement', 'me', 'drives'], queryFn: () => api.get<MyDrives>('/placement/me/drives'), enabled: hasDriveInvites && me?.user.kind === 'STUDENT' });
  return (
    <>
      <PageBar
        crumbs={['Inbox']}
        meta={q.data ? `${q.data.unread} unread` : undefined}
        actions={
          <Button size="sm" disabled={!q.data?.unread} loading={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        }
      />
      <div className="w-full max-w-[880px] px-8 py-7 max-[900px]:px-4">
        {q.isLoading ? (
          <SkeletonLines rows={6} />
        ) : q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data?.items.length ? (
          <EmptyState title="You’re all caught up">Module events that need you — verifications, requests, reminders — land here and on Home.</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {q.data.items.map((n) => {
              const body = (
                <div className="flex gap-3 py-3">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: n.readAt ? 'transparent' : colorOf(n.moduleKey) }} aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className={cx(!n.readAt && 'font-medium')}>{n.title}</span>
                    {n.body && <span className="whitespace-pre-line text-125 text-ink-3">{n.body}</span>}
                  </div>
                  <span className="mono shrink-0 text-115 text-ink-4">{me ? fmt.ago(n.createdAt, me.now) : ''}</span>
                </div>
              );
              const driveId = driveIdOf(n);
              return (
                <li key={n.id} className="border-b border-line-soft last:border-b-0">
                  {n.href ? (
                    <Link href={n.href} className="block rounded-6 hover:bg-subtle">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                  {driveId && <DriveActions driveId={driveId} mine={myDrives.data} />}
                  {askBookingOf(n) && <AskActions bookingId={askBookingOf(n)!} onAnswer={(intent) => setAnswering({ id: askBookingOf(n)!, intent })} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {answering && <BookingDetail id={answering.id} intent={answering.intent} onClose={() => setAnswering(null)} />}
    </>
  );
}
