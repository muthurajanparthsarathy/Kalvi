/**
 * My hall bookings: Upcoming and Past, each as a card — the event, hall, day and session (FN / AN), its status, the
 * booking code and, while it's still ahead, Cancel. Opened from Me and from the Halls tab.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Empty, Failed, Screen, ScreenTitle } from '@/components/screen';
import { Card, Icon, Pill, Press, Skeleton, T } from '@/components/ui';
import { api } from '@/lib/api';
import { clockRange } from '@/lib/format';
import { sessionName, type MyBooking } from '@/lib/hall';
import type { Tone } from '@/lib/types';
import { rise } from '@/theme/motion';
import { C, R } from '@/theme/tokens';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  CONFIRMED: { label: 'Confirmed', tone: 'ok' },
  PENDING: { label: 'Waiting for approval', tone: 'warn' },
  REJECTED: { label: 'Declined', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  ASKING: { label: 'Asked to move', tone: 'progress' },
  DECLINED: { label: 'Declined', tone: 'danger' },
};

export default function MyBookings() {
  const qc = useQueryClient();
  const [view, setView] = useState<'upcoming' | 'past'>('upcoming');
  const q = useQuery({ queryKey: ['hall', 'mine', view], queryFn: () => api.get<{ items: MyBooking[] }>('/hall/bookings/mine', { view }) });
  const cancel = useMutation({
    mutationFn: (b: MyBooking) => api.post(`/hall/bookings/${b.id}/cancel`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['hall'] }),
    onError: (e: Error) => Alert.alert('Couldn’t cancel', e.message),
  });
  const ask = (b: MyBooking) =>
    Alert.alert('Cancel this booking?', `${b.title} · ${b.dateLabel}`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel booking', style: 'destructive', onPress: () => cancel.mutate(b) },
    ]);
  const items = q.data?.items ?? [];
  return (
    <Screen onRefresh={() => q.refetch()}>
      <Press haptic="select" onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} accessibilityLabel="Back" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', height: 34, paddingRight: 12, paddingLeft: 6 }}>
        <Icon name="chevron-back" size={18} color={C.ink2} />
        <T v="strong" style={{ fontSize: 14 }}>Back</T>
      </Press>
      <ScreenTitle title="My bookings" sub="Halls you booked" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['upcoming', 'past'] as const).map((v) => (
          <Press key={v} haptic="select" onPress={() => setView(v)} style={{ height: 34, paddingHorizontal: 16, borderRadius: R.pill, justifyContent: 'center', backgroundColor: view === v ? C.ink : C.surface, borderWidth: 1, borderColor: view === v ? C.ink : C.line }}>
            <T v="strong" style={{ fontSize: 13, color: view === v ? C.white : C.ink2 }}>{v === 'upcoming' ? 'Upcoming' : 'Past'}</T>
          </Press>
        ))}
      </View>
      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <View style={{ gap: 12 }}>{[0, 1].map((i) => <Skeleton key={i} h={130} r={20} />)}</View>
      ) : !items.length ? (
        <Empty art={<Icon name="calendar-outline" size={58} color={C.ink5} />} title={view === 'upcoming' ? 'No upcoming bookings' : 'No past bookings'} body={view === 'upcoming' ? 'Book a hall from the Halls tab and it will show here.' : 'Halls you booked earlier are kept here.'} />
      ) : (
        <View style={{ gap: 12 }}>
          {items.map((b, i) => {
            const s = STATUS[b.status] ?? { label: b.status, tone: 'neutral' as Tone };
            const open = !b.over && (b.status === 'CONFIRMED' || b.status === 'PENDING');
            return (
              <Animated.View key={b.id} entering={rise(i, 60)}>
                <Card style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T v="heading" numberOfLines={2}>{b.title}</T>
                      <T v="small" numberOfLines={1}>{b.hall.name}{b.hall.building ? ` · ${b.hall.building}` : ''}</T>
                    </View>
                    <Pill tone={s.tone} label={s.label} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Icon name="calendar-outline" size={15} color={C.ink4} />
                    <T v="body" style={{ fontSize: 13.5 }}>{b.dateLabel} · {sessionName(b.startsAt, b.endsAt)} · {clockRange(b.startsAt, b.endsAt)}</T>
                  </View>
                  {b.status === 'REJECTED' && !!b.decisionNote && <T v="small" style={{ color: C.danger }}>Reason: {b.decisionNote}</T>}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <T v="label">{b.code} · {b.attendees} people</T>
                    {open && (
                      <Press haptic="select" onPress={() => ask(b)} style={{ height: 32, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: C.dangerWash, justifyContent: 'center' }}>
                        <T v="strong" style={{ fontSize: 13, color: C.danger }}>Cancel</T>
                      </Press>
                    )}
                  </View>
                </Card>
              </Animated.View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
