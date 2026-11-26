/**
 * Drives: To answer (invitations waiting for you) · Ongoing · Closed · Others, switched with a sliding pill; each drive is
 * a card with its round tracker. Others lists the drives the student wasn't invited to.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { RocketArt, TrophyArt } from '@/components/art';
import { Chip, DriveCard, Monogram } from '@/components/drive';
import { Empty, Failed, Screen, ScreenTitle } from '@/components/screen';
import { Card, Press, Skeleton, T } from '@/components/ui';
import { api } from '@/lib/api';
import type { MyDrives, Stage } from '@/lib/types';
import { EASE, rise } from '@/theme/motion';
import { C, R } from '@/theme/tokens';

type Seg = 'invites' | 'active' | 'closed' | 'other';
const SEG_OF: Record<Stage, Seg> = { RESPOND: 'invites', AWAITING_APPROVAL: 'active', APPROVED: 'active', IN_PROGRESS: 'active', ON_HOLD: 'active', FINAL_SELECTED: 'closed', NOT_SELECTED: 'closed', DECLINED: 'closed', MISSED: 'closed', NOT_APPROVED: 'closed' };
const SEGS: { key: Seg; label: string }[] = [
  { key: 'invites', label: 'To answer' },
  { key: 'active', label: 'Ongoing' },
  { key: 'closed', label: 'Closed' },
  { key: 'other', label: 'Others' },
];

export default function Drives() {
  const q = useQuery({ queryKey: ['drives'], queryFn: () => api.get<MyDrives>('/placement/me/drives') });
  const d = q.data;
  const counts: Record<Seg, number> = { invites: 0, active: 0, closed: 0, other: d?.others.length ?? 0 };
  for (const x of d?.invitations ?? []) counts[SEG_OF[x.stage]]++;
  const [seg, setSeg] = useState<Seg | null>(null);
  const current: Seg = seg ?? (counts.invites ? 'invites' : counts.active ? 'active' : 'closed');
  const list = (d?.invitations ?? []).filter((x) => SEG_OF[x.stage] === current);

  return (
    <Screen onRefresh={() => q.refetch()}>
      <ScreenTitle title="Drives" sub={d ? `${d.invitations.length} invitation${d.invitations.length === 1 ? '' : 's'} · ${counts.invites} waiting for you` : 'Loading your drives…'} />
      <Segmented value={current} onChange={setSeg} counts={counts} />
      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !d ? (
        <View style={{ gap: 12 }}>{[0, 1, 2].map((i) => <Skeleton key={i} h={150} r={20} />)}</View>
      ) : current === 'other' ? (
        d.others.length ? (
          <View style={{ gap: 10 }}>
            {d.others.map((x, i) => (
              <Animated.View key={x.id} entering={rise(i, 60)}>
                <Card style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Monogram name={x.company} size={40} />
                    <View style={{ flex: 1 }}>
                      <T v="strong" numberOfLines={1}>{x.company}</T>
                      <T v="small" numberOfLines={1}>{x.roles.join(', ') || 'Campus drive'}</T>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <Chip icon="calendar-outline" text={x.duration} />
                    {x.location && <Chip icon="location-outline" text={x.location} />}
                  </View>
                  <T v="small">You weren’t invited to this drive — its criteria didn’t match your registration.</T>
                </Card>
              </Animated.View>
            ))}
          </View>
        ) : (
          <Empty art={<RocketArt size={110} />} title="No other drives" body="Drives you aren’t invited to will show here." />
        )
      ) : list.length ? (
        <View style={{ gap: 12 }}>{list.map((x, i) => <DriveCard key={x.id} d={x} index={i} />)}</View>
      ) : current === 'invites' ? (
        <Empty art={<RocketArt size={120} />} title="No invitations right now" body="When a company’s drive matches your registration, the invitation lands here — and in your inbox." />
      ) : current === 'active' ? (
        <Empty art={<RocketArt size={120} />} title="Nothing in progress" body="Accept an invitation and, once the placement cell approves you, the drive shows here with its rounds." />
      ) : (
        <Empty art={<TrophyArt size={110} />} title="No closed drives yet" body="Finished drives — selected or not — are kept here." />
      )}
    </Screen>
  );
}

/** A segmented switch whose dark pill slides to the chosen segment. */
function Segmented({ value, onChange, counts }: { value: Seg; onChange: (s: Seg) => void; counts: Record<Seg, number> }) {
  // Each segment reports where it sits in the switch; the pill springs to the chosen one.
  const [layouts, setLayouts] = useState<Partial<Record<Seg, { x: number; w: number }>>>({});
  const at = layouts[value];
  const pill = useAnimatedStyle(() => (at ? { opacity: 1, width: withTiming(at.w, { duration: 380, easing: EASE }), transform: [{ translateX: withTiming(at.x, { duration: 380, easing: EASE }) }] } : { opacity: 0 }));
  const measure = (key: Seg) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setLayouts((cur) => (cur[key]?.x === x && cur[key]?.w === width ? cur : { ...cur, [key]: { x, w: width } }));
  };
  return (
    <View style={{ flexDirection: 'row', padding: 4, borderRadius: R.md + 2, backgroundColor: C.shell }}>
      <Animated.View style={[{ position: 'absolute', top: 4, bottom: 4, left: 0, borderRadius: R.md - 2, backgroundColor: C.ink }, pill]} />
      {SEGS.map((s) => {
        const on = s.key === value;
        return (
          // Each segment takes its own width plus an equal share of what's left, so long labels never get squeezed.
          <View key={s.key} onLayout={measure(s.key)} style={{ flexGrow: 1 }}>
            <Press haptic="select" scaleTo={0.94} onPress={() => onChange(s.key)} style={{ height: 38, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5 }} accessibilityLabel={`${s.label}, ${counts[s.key]}`}>
              <T v="label" style={{ color: on ? C.white : C.ink2, fontSize: 12.5 }} numberOfLines={1}>{s.label}</T>
              {counts[s.key] > 0 && (
                <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? 'rgba(255,255,255,0.2)' : s.key === 'invites' ? C.placement : C.card }}>
                  <T style={{ fontSize: 10.5, lineHeight: 13, fontFamily: 'InstrumentSans_600SemiBold', color: on || s.key === 'invites' ? C.white : C.ink2 }}>{counts[s.key]}</T>
                </View>
              )}
            </Press>
          </View>
        );
      })}
    </View>
  );
}
