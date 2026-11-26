/**
 * One drive: a hero in the company's colours that moves slower than the page as you scroll (a slim header fades in),
 * where you stand, the rounds as a timeline (✓ cleared, pulsing now, ✕ out — with date, time, venue or meeting
 * link), about the drive, who can apply, the JD — and, while the invitation is open, Accept / Decline at the bottom.
 * Accepting shows a short "You're in" card with a tick that draws itself.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedProps, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Float } from '@/components/art';
import { Monogram } from '@/components/drive';
import { Failed } from '@/components/screen';
import { Button, Card, Icon, Pill, Press, PulseDot, Skeleton, T, type IconName } from '@/components/ui';
import { api, ApiError, fileUrl } from '@/lib/api';
import { clockRange, day, when } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { DriveDetail, MyDrives, RoundState } from '@/lib/types';
import { EASE, fade, pop, rise } from '@/theme/motion';
import { C, companyColors, lift, R } from '@/theme/tokens';

const HERO = 300;

export default function DrivePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const inset = useSafeAreaInsets();
  const qc = useQueryClient();
  const { me } = useSession();
  const q = useQuery({ queryKey: ['drive', id], queryFn: () => api.get<DriveDetail>(`/placement/me/drives/${id}`), enabled: !!me });
  const list = useQuery({ queryKey: ['drives'], queryFn: () => api.get<MyDrives>('/placement/me/drives'), enabled: !!me });
  const mine = list.data?.invitations.find((x) => x.id === id);
  const [joined, setJoined] = useState(false);
  const closeJoined = useCallback(() => setJoined(false), []);
  const respond = useMutation({
    mutationFn: (response: 'ACCEPTED' | 'DECLINED') => api.post<DriveDetail>(`/placement/me/drives/${id}/respond`, { response }),
    onSuccess: (r, response) => {
      qc.setQueryData(['drive', id], r);
      void qc.invalidateQueries({ queryKey: ['drives'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (response === 'ACCEPTED') setJoined(true);
    },
    onError: (e: Error) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Couldn’t send your answer', e instanceof ApiError ? e.message : 'Try again in a moment.');
    },
  });

  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => y.set(e.contentOffset.y));
  const heroStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(y.get(), [-HERO, 0, HERO], [-HERO / 2, 0, HERO * 0.45]) }, { scale: interpolate(y.get(), [-HERO, 0], [1.6, 1], Extrapolation.CLAMP) }],
    opacity: interpolate(y.get(), [0, HERO * 0.8], [1, 0.25], Extrapolation.CLAMP),
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [HERO - 140, HERO - 70], [0, 1], Extrapolation.CLAMP) }));

  const d = q.data;
  const company = d?.drive.company ?? mine?.company ?? '';
  const [c1, c2] = companyColors(company || 'Kalvi');
  const state = (no: number): RoundState => mine?.rounds.find((r) => r.no === no)?.state ?? 'NONE';
  const ask = (response: 'ACCEPTED' | 'DECLINED') =>
    Alert.alert(
      response === 'ACCEPTED' ? `Accept the ${d?.drive.company} drive?` : `Decline the ${d?.drive.company} drive?`,
      response === 'ACCEPTED' ? 'The placement cell then approves you for its rounds. You can’t change this later.' : 'You won’t take part in this drive. You can’t change this later.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: response === 'ACCEPTED' ? 'Accept' : 'Decline', style: response === 'DECLINED' ? 'destructive' : 'default', onPress: () => respond.mutate(response) },
      ],
    );
  const openJd = async () => {
    try {
      const r = await api.get<{ url: string }>(`/placement/drives/${id}/jd`);
      await WebBrowser.openBrowserAsync(fileUrl(r.url));
    } catch (e) {
      Alert.alert('Couldn’t open the JD', e instanceof Error ? e.message : '');
    }
  };

  if (!me) return <Redirect href="/sign-in" />;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Hero */}
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: HERO + inset.top }, heroStyle]}>
        <LinearGradient colors={[c1, c2, '#17181B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, paddingTop: inset.top + 64, paddingHorizontal: 22 }}>
          <Float dy={10} duration={7000} style={{ position: 'absolute', right: -60, top: -30 }}>
            <View style={{ width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.08)' }} />
          </Float>
          <View style={{ position: 'absolute', left: -40, bottom: 20, width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(255,255,255,0.05)' }} />
          {(d || mine) && (
            <Animated.View entering={rise(0, 80, 16)} style={{ gap: 12 }}>
              <View style={{ padding: 3, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.25)', alignSelf: 'flex-start' }}>
                <Monogram name={d?.drive.company ?? mine!.company} size={60} />
              </View>
              <View style={{ gap: 2 }}>
                <T v="display" style={{ color: C.white }} numberOfLines={2}>{d?.drive.company ?? mine?.company}</T>
                <T v="body" style={{ color: 'rgba(255,255,255,0.82)' }} numberOfLines={2}>{(d?.drive.roles ?? mine?.roles ?? []).join(', ') || 'Campus drive'}</T>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {[
                  ['calendar-outline', d?.drive.duration ?? mine?.duration],
                  ['location-outline', d?.drive.location ?? mine?.location],
                  ['globe-outline', d?.drive.mode ?? mine?.mode],
                  ['briefcase-outline', d?.drive.type ?? mine?.type],
                ]
                  .filter(([, v]) => v)
                  .map(([icon, v]) => (
                    <View key={String(icon)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.15)' }}>
                      <Icon name={icon as IconName} size={13} color={C.white} />
                      <T v="label" style={{ color: C.white, fontSize: 12 }}>{v}</T>
                    </View>
                  ))}
              </View>
            </Animated.View>
          )}
        </LinearGradient>
      </Animated.View>

      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: HERO + inset.top - 26, paddingBottom: inset.bottom + (d?.canRespond ? 120 : 40) }}>
        <View style={{ minHeight: 600, backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 20, gap: 14 }}>
          {q.isError ? (
            <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
          ) : !d ? (
            <View style={{ gap: 12 }}><Skeleton h={80} r={18} /><Skeleton h={220} r={18} /><Skeleton h={120} r={18} /></View>
          ) : (
            <>
              {/* Where you stand */}
              <Animated.View entering={rise(0, 120)}>
                <Card style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <T v="heading">Where you stand</T>
                    {mine && <Pill tone={mine.stageTone} label={mine.stageLabel} />}
                  </View>
                  <T v="body">
                    {d.canRespond
                      ? 'You’re invited. Accept to take part — the placement cell then approves you for the rounds.'
                      : mine?.stage === 'FINAL_SELECTED'
                        ? 'You’re selected — congratulations! The placement cell will share your offer details.'
                        : mine?.stage === 'NOT_SELECTED'
                          ? 'This drive has ended for you — you weren’t selected this time. Your next drive is a fresh start.'
                          : d.me?.response === 'ACCEPTED'
                        ? d.me.staffStatus === 'APPROVED'
                          ? 'You’re approved to attend. Your rounds and their schedule are below.'
                          : d.me.staffStatus === 'REJECTED'
                            ? `The placement cell didn’t approve you for this drive.${d.me.staffReason ? ` ${d.me.staffReason}` : ''}`
                            : 'You accepted. The placement cell will approve you soon.'
                        : d.me?.response === 'DECLINED'
                          ? 'You declined this drive.'
                          : d.me
                            ? 'This invitation is closed.'
                            : 'You aren’t invited to this drive.'}
                  </T>
                  {d.me?.respondedAt && <T v="small">Answered {day(d.me.respondedAt)} · {d.me.responseLabel}</T>}
                </Card>
              </Animated.View>

              {/* Rounds */}
              {d.rounds.length > 0 && (
                <Animated.View entering={rise(1, 120)}>
                  <Card style={{ gap: 0 }}>
                    <T v="heading" style={{ marginBottom: 14 }}>Rounds</T>
                    {d.rounds.map((r, i) => {
                      const st = state(r.no);
                      const last = i === d.rounds.length - 1;
                      const s = r.schedule;
                      return (
                        <View key={r.no} style={{ flexDirection: 'row', gap: 14 }}>
                          <View style={{ alignItems: 'center' }}>
                            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: st === 'SELECTED' ? C.ok : st === 'NOT_SELECTED' ? C.danger : st === 'CURRENT' ? C.white : C.shell, borderWidth: st === 'CURRENT' ? 2 : 0, borderColor: C.accent }}>
                              {st === 'SELECTED' ? <Icon name="checkmark" size={16} color={C.white} /> : st === 'NOT_SELECTED' ? <Icon name="close" size={16} color={C.white} /> : st === 'CURRENT' ? <PulseDot size={9} /> : <T v="label" style={{ color: C.ink4 }}>{r.no}</T>}
                            </View>
                            {!last && <View style={{ width: 2, flex: 1, minHeight: 18, marginVertical: 4, borderRadius: 1, backgroundColor: st === 'SELECTED' ? C.ok : C.line }} />}
                          </View>
                          <View style={{ flex: 1, gap: 4, paddingBottom: last ? 0 : 18 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <T v="strong" style={{ flex: 1 }}>Round {r.no} · {r.name}</T>
                              {st === 'CURRENT' && <T v="label" style={{ color: C.accent }}>Now</T>}
                            </View>
                            {!!(r.description || r.duration) && <T v="small">{[r.description, r.duration].filter(Boolean).join(' · ')}</T>}
                            {s?.date ? (
                              <View style={{ marginTop: 6, padding: 12, borderRadius: R.md, backgroundColor: st === 'CURRENT' ? C.accentWash : C.subtle, borderWidth: 1, borderColor: st === 'CURRENT' ? '#C9E0D9' : C.line, gap: 6 }}>
                                <Row icon="calendar-outline" text={`${when(s.date)} · ${day(s.date)}${s.startTime ? `, ${clockRange(s.startTime, s.endTime)}` : ''}`} strong />
                                {!!s.mode && <Row icon="desktop-outline" text={s.mode} />}
                                {!!s.venue && <Row icon="location-outline" text={s.venue} />}
                                {!!s.link && (
                                  <Press haptic="select" onPress={() => void WebBrowser.openBrowserAsync(s.link)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <Icon name="videocam-outline" size={15} color={C.accent} />
                                    <T v="label" style={{ color: C.accent, flex: 1 }} numberOfLines={1}>Join the meeting</T>
                                    <Icon name="open-outline" size={14} color={C.accent} />
                                  </Press>
                                )}
                                {!!s.instructions && <T v="small" style={{ marginTop: 2 }}>{s.instructions}</T>}
                              </View>
                            ) : st === 'CURRENT' ? (
                              <T v="small" style={{ color: C.ink4 }}>Schedule coming soon — you’ll be notified.</T>
                            ) : null}
                          </View>
                        </View>
                      );
                    })}
                  </Card>
                </Animated.View>
              )}

              {/* About + eligibility */}
              {!!d.drive.about && (
                <Animated.View entering={rise(2, 120)}>
                  <Card style={{ gap: 8 }}>
                    <T v="heading">About</T>
                    <T v="body">{d.drive.about}</T>
                  </Card>
                </Animated.View>
              )}
              {!!d.drive.criteriaLines?.length && (
                <Animated.View entering={rise(3, 120)}>
                  <Card style={{ gap: 10 }}>
                    <T v="heading">Who can apply</T>
                    {d.drive.criteriaLines.map((line) => (
                      <View key={line} style={{ flexDirection: 'row', gap: 8 }}>
                        <Icon name="checkmark-circle" size={16} color={C.ok} />
                        <T v="body" style={{ flex: 1, fontSize: 13.5 }}>{line}</T>
                      </View>
                    ))}
                  </Card>
                </Animated.View>
              )}
              {d.drive.hasJd && <Button kind="soft" label="Open the job description" icon="document-text-outline" onPress={() => void openJd()} />}
            </>
          )}
        </View>
      </Animated.ScrollView>

      {/* Slim header once the hero has scrolled away */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, paddingTop: inset.top, height: inset.top + 56, backgroundColor: 'rgba(245,243,239,0.97)', borderBottomWidth: 1, borderBottomColor: C.line, alignItems: 'center', justifyContent: 'center' }, barStyle]}>
        <T v="strong" numberOfLines={1} style={{ paddingHorizontal: 70 }}>{d?.drive.company ?? ''}</T>
      </Animated.View>
      <Press onPress={() => (router.canGoBack() ? router.back() : router.replace('/drives'))} accessibilityLabel="Back" style={[{ position: 'absolute', left: 14, top: inset.top + 8, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }, lift(2)]}>
        <Icon name="chevron-back" size={22} color={C.ink} />
      </Press>

      {/* Answer the invitation */}
      {d?.canRespond && (
        <Animated.View entering={rise(0, 380, 30)} style={[{ position: 'absolute', left: 14, right: 14, bottom: inset.bottom + 12, flexDirection: 'row', gap: 10, padding: 10, borderRadius: 24, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }, lift(3)]}>
          <Button kind="danger" label="Decline" onPress={() => ask('DECLINED')} disabled={respond.isPending} style={{ flex: 1 }} />
          <Button label="Accept" icon="checkmark" onPress={() => ask('ACCEPTED')} loading={respond.isPending} style={{ flex: 1.4 }} />
        </Animated.View>
      )}
      {joined && <Joined company={company} onClose={closeJoined} />}
    </View>
  );
}

function Row({ icon, text, strong }: { icon: IconName; text: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Icon name={icon} size={15} color={strong ? C.accent : C.ink4} />
      <T v={strong ? 'strong' : 'small'} style={{ flex: 1, fontSize: strong ? 13.5 : 12.5, color: strong ? C.accentInk : C.ink2 }}>{text}</T>
    </View>
  );
}

/** The invitation is accepted: the page dims, a card settles in with a photo and a tick that draws itself. */
function Joined({ company, onClose }: { company: string; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const w = Math.min(width - 48, 360);
  const tick = useSharedValue(0);
  useEffect(() => {
    tick.set(withDelay(300, withTiming(1, { duration: 900, easing: EASE })));
    const t = setTimeout(onClose, 3600);
    return () => clearTimeout(t);
  }, [tick, onClose]);
  return (
    <Animated.View entering={fade(0, 300)} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(16,12,10,0.55)', alignItems: 'center', justifyContent: 'center' }]}>
      <Press onPress={onClose} haptic={false} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel="Close">
        <View />
      </Press>
      <Animated.View entering={pop(80)} style={[{ width: w, borderRadius: 28, backgroundColor: C.surface, overflow: 'hidden' }, lift(3)]}>
        <LinearGradient colors={['#E6F3EB', C.surface]} style={{ height: 120, alignItems: 'center', justifyContent: 'center' }}>
          <TickRing progress={tick} />
        </LinearGradient>
        <View style={{ padding: 20, paddingTop: 8, gap: 6 }}>
          <T v="title">You’re in</T>
          <T v="body">You accepted the {company} drive. The placement cell approves you next — you’ll get the round schedule here and in your inbox.</T>
          <Button label="Done" onPress={onClose} style={{ marginTop: 10 }} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/** A green ring that draws itself round, then the tick inside it. */
const ACircle = Animated.createAnimatedComponent(Circle);
const APath = Animated.createAnimatedComponent(Path);
function TickRing({ progress }: { progress: SharedValue<number> }) {
  const R0 = 30;
  const ring = 2 * Math.PI * R0;
  const TICK = 34;
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: ring * (1 - Math.min(1, progress.get() * 1.6)) }));
  const tickProps = useAnimatedProps(() => ({ strokeDashoffset: TICK * (1 - Math.max(0, (progress.get() - 0.45) / 0.55)) }));
  return (
    <Svg width={76} height={76} viewBox="0 0 76 76">
      <Circle cx={38} cy={38} r={R0} stroke="#CFE6D8" strokeWidth={5} fill={C.white} />
      <ACircle cx={38} cy={38} r={R0} stroke={C.ok} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${ring} ${ring}`} animatedProps={ringProps} rotation={-90} origin="38, 38" />
      <APath d="M26 39 L35 47 L51 30" stroke={C.ok} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${TICK} ${TICK}`} animatedProps={tickProps} />
    </Svg>
  );
}
