/**
 * Approvals: hall requests waiting for you (or already decided). Each is a card — the hall, the event, who asked, when —
 * with Approve and Decline (a reason is needed to decline). For people who may approve hall bookings.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Empty, Failed, Screen, ScreenTitle } from '@/components/screen';
import { Sheet, TextField } from '@/components/form';
import { Button, Card, Icon, Pill, Press, Skeleton, T } from '@/components/ui';
import { api } from '@/lib/api';
import { clockRange } from '@/lib/format';
import { sessionName, type PendingBooking } from '@/lib/hall';
import { rise } from '@/theme/motion';
import { C, F, R } from '@/theme/tokens';

type View_ = 'waiting' | 'decided';

export default function Approvals() {
  const qc = useQueryClient();
  const [view, setView] = useState<View_>('waiting');
  const [declining, setDeclining] = useState<PendingBooking | null>(null);
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: ['hall', 'approvals', view], queryFn: () => api.get<{ items: PendingBooking[] }>('/hall/approvals', { view }), refetchInterval: 60_000 });
  const done = () => void qc.invalidateQueries({ queryKey: ['hall'] });
  const approve = useMutation({ mutationFn: (b: PendingBooking) => api.post(`/hall/bookings/${b.id}/decide`, { decision: 'APPROVE' }), onSuccess: done });
  const decline = useMutation({
    mutationFn: (b: PendingBooking) => api.post(`/hall/bookings/${b.id}/decide`, { decision: 'REJECT', note: note.trim() }),
    onSuccess: () => {
      setDeclining(null);
      setNote('');
      done();
    },
  });
  const items = q.data?.items ?? [];
  return (
    <Screen onRefresh={() => q.refetch()}>
      <ScreenTitle title="Approvals" sub={view === 'waiting' ? `${items.length} request${items.length === 1 ? '' : 's'} waiting for you` : 'Requests you decided'} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['waiting', 'decided'] as const).map((v) => (
          <Press key={v} haptic="select" onPress={() => setView(v)} style={{ height: 34, paddingHorizontal: 16, borderRadius: R.pill, justifyContent: 'center', backgroundColor: view === v ? C.ink : C.surface, borderWidth: 1, borderColor: view === v ? C.ink : C.line }}>
            <T v="strong" style={{ fontSize: 13, color: view === v ? C.white : C.ink2 }}>{v === 'waiting' ? 'Waiting' : 'Decided'}</T>
          </Press>
        ))}
      </View>

      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <View style={{ gap: 12 }}>{[0, 1].map((i) => <Skeleton key={i} h={170} r={20} />)}</View>
      ) : !items.length ? (
        <Empty art={<Icon name="checkmark-done-circle-outline" size={60} color={C.ink5} />} title={view === 'waiting' ? 'Nothing waiting' : 'Nothing decided yet'} body={view === 'waiting' ? 'New hall requests that need you will show here.' : 'Requests you approve or decline are kept here.'} />
      ) : (
        <View style={{ gap: 12 }}>
          {items.map((b, i) => {
            const mine = b.approval?.yourTurn ?? view === 'waiting';
            return (
              <Animated.View key={b.id} entering={rise(i, 60)}>
                <Card style={{ gap: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T v="heading" numberOfLines={2}>{b.title}</T>
                      <T v="small" numberOfLines={1}>{b.hall.name}{b.hall.building ? ` · ${b.hall.building}` : ''}</T>
                    </View>
                    <Pill tone={b.status === 'APPROVED' ? 'ok' : b.status === 'PENDING' ? 'warn' : 'danger'} label={b.status === 'PENDING' ? 'Waiting' : b.status === 'APPROVED' ? 'Approved' : 'Declined'} />
                  </View>
                  <View style={{ gap: 6 }}>
                    <Row icon="calendar-outline" text={`${b.dateLabel} · ${sessionName(b.startsAt, b.endsAt)} · ${clockRange(b.startsAt, b.endsAt)}`} />
                    <Row icon="person-outline" text={`${b.bookedBy.name}${b.bookedBy.department ? ` · ${b.bookedBy.department}` : ''}`} />
                    <Row icon="people-outline" text={`${b.attendees} people`} />
                    {!!b.purpose && <Row icon="document-text-outline" text={b.purpose} />}
                    {b.status !== 'PENDING' && b.decisionNote && <Row icon="chatbubble-outline" text={b.decisionNote} />}
                  </View>
                  {b.status === 'PENDING' && (
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Button kind="soft" label="Decline" onPress={() => setDeclining(b)} disabled={!mine} style={{ flex: 1, height: 46 }} />
                      <Button label="Approve" icon="checkmark" onPress={() => approve.mutate(b)} loading={approve.isPending && approve.variables?.id === b.id} disabled={!mine} style={{ flex: 1, height: 46, backgroundColor: C.accent }} />
                    </View>
                  )}
                  {b.status === 'PENDING' && !mine && <T v="small">Waiting for another approver’s turn.</T>}
                </Card>
              </Animated.View>
            );
          })}
        </View>
      )}
      {approve.isError && <T v="small" style={{ color: C.danger }}>{(approve.error as Error).message}</T>}

      <Sheet open={!!declining} onClose={() => setDeclining(null)} title="Decline this request">
        <View style={{ padding: 18, gap: 14 }}>
          <T v="body">Say why — {declining?.bookedBy.name} will see it.</T>
          <TextField label="Reason" required value={note} onChange={setNote} placeholder="e.g. The hall is needed for exams" multiline rows={3} maxLength={300} />
          {decline.isError && <T v="small" style={{ color: C.danger }}>{(decline.error as Error).message}</T>}
          <Button kind="danger" label="Decline request" loading={decline.isPending} disabled={note.trim().length < 3} onPress={() => declining && decline.mutate(declining)} />
        </View>
      </Sheet>
    </Screen>
  );
}

function Row({ icon, text }: { icon: Parameters<typeof Icon>[0]['name']; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      <Icon name={icon} size={15} color={C.ink4} />
      <T v="body" style={{ flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: F.regular }}>{text}</T>
    </View>
  );
}
