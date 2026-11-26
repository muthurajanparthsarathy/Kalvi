/**
 * Drive pieces: a company monogram on its own gradient, the round tracker (✓ cleared, pulsing "now", ✕ out) and the
 * drive card used on Home and Drives.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clockRange, when } from '@/lib/format';
import type { RoundState, StudentDrive } from '@/lib/types';
import { rise } from '@/theme/motion';
import { C, companyColors, F, lift, R } from '@/theme/tokens';
import { Icon, Pill, Press, PulseDot, T } from './ui';

export function Monogram({ name, size = 46 }: { name: string; size?: number }) {
  const [a, b] = companyColors(name);
  return (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size * 0.3, alignItems: 'center', justifyContent: 'center' }}>
      <T style={{ color: C.white, fontFamily: F.bold, fontSize: size * 0.42, lineHeight: size * 0.5 }}>{name.trim().charAt(0).toUpperCase()}</T>
    </LinearGradient>
  );
}

export function RoundTrack({ rounds, size = 22 }: { rounds: { no: number; state: RoundState }[]; size?: number }) {
  if (!rounds.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {rounds.map((r, i) => {
        const done = r.state === 'SELECTED';
        const out = r.state === 'NOT_SELECTED';
        const now = r.state === 'CURRENT';
        return (
          <View key={r.no} style={{ flexDirection: 'row', alignItems: 'center' }}>
            {i > 0 && <View style={{ width: 14, height: 2, borderRadius: 1, backgroundColor: done || now || out ? (out ? C.danger : C.ok) : C.card }} />}
            <View style={{ width: size, height: size, borderRadius: size, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? C.ok : out ? C.danger : now ? C.white : C.shell, borderWidth: now ? 2 : 0, borderColor: C.accent }}>
              {done ? <Icon name="checkmark" size={13} color={C.white} /> : out ? <Icon name="close" size={13} color={C.white} /> : now ? <PulseDot size={7} /> : <T v="label" style={{ fontSize: 10.5, color: C.ink4 }}>{r.no}</T>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function DriveCard({ d, index = 0 }: { d: StudentDrive; index?: number }) {
  const current = d.rounds.find((r) => r.state === 'CURRENT');
  const s = current?.schedule;
  return (
    <Animated.View entering={rise(index, 80)}>
      <Press onPress={() => router.push(`/drive/${d.id}`)} scaleTo={0.985} style={[{ backgroundColor: C.surface, borderRadius: R.lg, borderWidth: 1, borderColor: d.stage === 'RESPOND' ? '#F0D6C3' : C.line, padding: 14, gap: 12 }, lift(1)]}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Monogram name={d.company} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong" numberOfLines={1}>{d.company}</T>
            <T v="small" numberOfLines={1}>{d.roles.join(', ') || 'Campus drive'}</T>
          </View>
          <Icon name="chevron-forward" size={18} color={C.ink5} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Chip icon="calendar-outline" text={d.duration} />
          {d.location && <Chip icon="location-outline" text={d.location} />}
          {d.mode && <Chip icon="globe-outline" text={d.mode} />}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Pill tone={d.stageTone} label={d.stageLabel} style={{ flexShrink: 1 }} />
          <RoundTrack rounds={d.rounds} size={20} />
        </View>
        {s && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: R.sm, backgroundColor: C.accentWash }}>
            <Icon name="time-outline" size={16} color={C.accent} />
            <T v="label" style={{ color: C.accentInk, flex: 1 }} numberOfLines={1}>
              {current?.name} · {when(s.date)}{s.startTime ? `, ${clockRange(s.startTime, s.endTime)}` : ''}
            </T>
          </View>
        )}
        {d.stage === 'RESPOND' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: R.sm, backgroundColor: C.placementSoft }}>
            <Icon name="mail-unread-outline" size={16} color={C.placementDeep} />
            <T v="label" style={{ color: C.placementDeep, flex: 1 }}>You’re invited — tap to accept or decline</T>
          </View>
        )}
      </Press>
    </Animated.View>
  );
}

export function Chip({ icon, text }: { icon: Parameters<typeof Icon>[0]['name']; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: R.pill, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line, maxWidth: '100%' }}>
      <Icon name={icon} size={13} color={C.ink4} />
      <T v="label" style={{ fontSize: 12, color: C.ink2 }} numberOfLines={1}>{text}</T>
    </View>
  );
}
