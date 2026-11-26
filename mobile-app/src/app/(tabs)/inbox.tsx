/**
 * Inbox: the student's notifications, newest first, split Today / Earlier. Unread ones carry a dot and a tinted card;
 * tapping one marks it read and opens its drive. "Mark all read" clears the dots.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { InboxArt } from '@/components/art';
import { Empty, Failed, Screen, ScreenTitle } from '@/components/screen';
import { Icon, Press, Skeleton, T } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, todayIso } from '@/lib/format';
import type { Notification } from '@/lib/types';
import { EASE, rise } from '@/theme/motion';
import { C, lift, R } from '@/theme/tokens';

const iconOf = (n: Notification) => (/select|congrat|clear/i.test(n.title) ? 'trophy-outline' : /schedul|round/i.test(n.title) ? 'calendar-outline' : /invit|drive/i.test(n.title) ? 'briefcase-outline' : /registr|document|verif|confirm/i.test(n.title) ? 'document-text-outline' : 'notifications-outline');

export default function Inbox() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications', { take: 60 }) });
  const read = useMutation({
    mutationFn: (ids?: string[]) => api.post('/notifications/read', ids ? { ids } : {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const items = q.data?.items ?? [];
  const today = todayIso();
  const groups = [
    { label: 'Today', list: items.filter((n) => todayIso(new Date(n.createdAt)) === today) },
    { label: 'Earlier', list: items.filter((n) => todayIso(new Date(n.createdAt)) !== today) },
  ].filter((g) => g.list.length);
  const open = (n: Notification) => {
    if (!n.readAt) read.mutate([n.id]);
    const drive = n.href && /\/drives\/([^/?#]+)/.exec(n.href)?.[1];
    if (drive) router.push(`/drive/${drive}`);
  };

  return (
    <Screen onRefresh={() => q.refetch()}>
      <ScreenTitle
        title="Inbox"
        sub={q.data ? (q.data.unread ? `${q.data.unread} unread` : 'All read') : 'Loading…'}
        right={
          !!q.data?.unread && (
            <Press haptic="select" onPress={() => read.mutate(undefined)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }}>
              <Icon name="checkmark-done" size={16} color={C.accent} />
              <T v="label" style={{ color: C.accent }}>Mark all read</T>
            </Press>
          )
        }
      />
      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <View style={{ gap: 10 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={76} r={18} />)}</View>
      ) : !items.length ? (
        <Empty art={<InboxArt size={120} />} title="Nothing here yet" body="Invitations, round schedules and results land here the moment the placement cell sends them." />
      ) : (
        groups.map((g) => (
          <View key={g.label} style={{ gap: 10 }}>
            <T v="label" style={{ marginTop: 4 }}>{g.label}</T>
            {g.list.map((n, i) => (
              <Animated.View key={n.id} layout={LinearTransition.duration(320).easing(EASE)} entering={rise(i, 40)}>
                <Press onPress={() => open(n)} style={[{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: R.lg, backgroundColor: n.readAt ? C.surface : '#FFF8F2', borderWidth: 1, borderColor: n.readAt ? C.line : '#F2DCCB' }, lift(1)]}>
                  <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: n.readAt ? C.shell : C.placementSoft }}>
                    <Icon name={iconOf(n)} size={18} color={n.readAt ? C.ink3 : C.placementDeep} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <T v="strong" style={{ flex: 1, fontSize: 14 }} numberOfLines={2}>{n.title}</T>
                      {!n.readAt && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.placement }} />}
                    </View>
                    {!!n.body && <T v="small" numberOfLines={3}>{n.body}</T>}
                    <T v="small" style={{ fontSize: 11.5, color: C.ink4 }}>{ago(n.createdAt)}</T>
                  </View>
                </Press>
              </Animated.View>
            ))}
          </View>
        ))
      )}
    </Screen>
  );
}
