/**
 * Home: a warm hero — greeting, season, and where you are on the journey (Interested → Registered → DPC verified →
 * PC confirmed → Placed) as a filling ring and a bar that fills step by step — then your drive numbers counting up,
 * what needs you now, what's coming up, your drives and your registration. Each block rises into place a beat after
 * the one above; pull down to refresh.
 */
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { CalendarArt, Float, Spark, TrophyArt } from '@/components/art';
import { DriveCard } from '@/components/drive';
import { Failed, Screen } from '@/components/screen';
import { Card, CountUp, Icon, Pill, Press, Ring, SectionHead, Skeleton, T, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { clockRange, dayNum, firstName, greeting, month, when } from '@/lib/format';
import type { HallMe } from '@/lib/hall';
import { useSession } from '@/lib/session';
import type { Dashboard, Tone } from '@/lib/types';
import { EASE, rise, slideIn } from '@/theme/motion';
import { C, F, lift, R, TONE } from '@/theme/tokens';

const JOURNEY = ['Interested', 'Registered', 'DPC verified', 'PC confirmed', 'Placed'];
const STEP: Record<string, number> = { INTERESTED: 0, REGISTERED: 1, VERIFIED: 2, APPROVED: 3 };
const NEXT = ['Fill in and submit your registration', 'Your department checks your documents', 'The placement cell confirms you', 'Clear every round of a drive', 'You’re placed — congratulations!'];

function StudentHome() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/placement/me/dashboard') });
  const d = q.data;
  const placed = (d?.stats.selected ?? 0) > 0;
  const reached = placed ? 4 : d?.participation ? (STEP[d.participation.status] ?? -1) : -1;
  const percent = Math.round(((reached + 1) / JOURNEY.length) * 100);

  return (
    <Screen onRefresh={() => q.refetch()}>
      {/* ── Hero ── */}
      <Animated.View entering={rise(0, 0, 12)}>
        <LinearGradient colors={['#2A1C14', '#7E3E14', '#C26A30']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 28, padding: 20, overflow: 'hidden' }, lift(3)]}>
          <Float dy={10} duration={7000} style={{ position: 'absolute', right: -40, top: -50 }}>
            <View style={{ width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,211,168,0.16)' }} />
          </Float>
          <Float dy={8} dx={6} duration={6200} delay={500} style={{ position: 'absolute', left: -30, bottom: -60 }}>
            <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.07)' }} />
          </Float>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}>
              <T v="strong" style={{ color: C.white }}>{me?.user.initials ?? '·'}</T>
            </View>
            <View style={{ flex: 1 }}>
              <T v="small" style={{ color: 'rgba(255,255,255,0.75)' }}>{greeting()},</T>
              <T v="title" style={{ color: C.white }} numberOfLines={1}>{firstName(me?.user.name ?? '')}</T>
            </View>
            {d?.season && (
              <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' }}>
                <T v="label" style={{ color: C.white, fontSize: 11.5 }}>Season {d.season.name}</T>
              </View>
            )}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 20 }}>
            <Ring percent={d ? percent : 0} size={92} stroke={9} gradient={['#FFE2A8', '#F2A36B']}>
              <T style={{ color: C.white, fontFamily: F.bold, fontSize: 22 }}>{d ? `${percent}%` : '—'}</T>
            </Ring>
            <View style={{ flex: 1, gap: 4 }}>
              {d ? (
                <Animated.View entering={rise(0, 200, 8)} style={{ gap: 4 }}>
                  <T v="small" style={{ color: 'rgba(255,255,255,0.7)' }}>{d.participation?.status === 'NOT_INTERESTED' ? 'You opted out this season' : 'You’re at'}</T>
                  <T v="title" style={{ color: C.white, fontSize: 20 }}>{placed ? `Placed · ${d.selected[0]?.company ?? ''}` : reached >= 0 ? JOURNEY[reached] : 'Not started'}</T>
                  <T v="small" style={{ color: 'rgba(255,255,255,0.8)' }}>{reached < 4 ? `Next: ${NEXT[reached + 1] ?? NEXT[0]}` : NEXT[4]}</T>
                </Animated.View>
              ) : (
                <T v="small" style={{ color: 'rgba(255,255,255,0.7)' }}>Finding where you are…</T>
              )}
            </View>
          </View>
          {/* Journey: five segments that fill one after another. */}
          <View style={{ flexDirection: 'row', gap: 5, marginTop: 18 }}>
            {JOURNEY.map((label, i) => (
              <View key={label} style={{ flex: 1, gap: 6 }}>
                <Segment on={i <= reached} delay={450 + i * 140} />
                <T style={{ color: i <= reached ? C.white : 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.medium }} numberOfLines={1}>{label}</T>
              </View>
            ))}
          </View>
        </LinearGradient>
      </Animated.View>

      {q.isError ? (
        <Failed message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !d ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>{[0, 1, 2].map((i) => <Skeleton key={i} h={86} r={18} style={{ flex: 1 }} />)}</View>
          <Skeleton h={70} r={18} />
          <Skeleton h={140} r={18} />
        </View>
      ) : (
        <>
          {/* ── Numbers ── */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 4 }} style={{ marginHorizontal: -2 }}>
            {(
              [
                ['Invited', d.stats.invited, 'mail-open-outline', C.placement, d.stats.awaiting ? `${d.stats.awaiting} to answer` : 'all answered'],
                ['Accepted', d.stats.accepted, 'checkmark-done-outline', '#4A58B8', `${d.stats.approved} approved`],
                ['In rounds', d.stats.inProgress, 'pulse-outline', C.accent, d.upcoming[0] ? `next ${when(d.upcoming[0].date).toLowerCase()}` : 'nothing scheduled'],
                ['Selected', d.stats.selected, 'trophy-outline', C.ok, d.selected[0]?.company ?? 'not yet'],
              ] as [string, number, IconName, string, string][]
            ).map(([label, n, icon, color, note], i) => (
              <Animated.View key={label} entering={slideIn(i, 120)}>
                <Press onPress={() => router.push('/drives')} style={[{ width: 132, padding: 14, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, gap: 8 }, lift(1)]}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: `${color}1A`, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={icon} size={17} color={color} />
                  </View>
                  <View>
                    <CountUp value={n} />
                    <T v="label">{label}</T>
                  </View>
                  <T v="small" numberOfLines={1} style={{ fontSize: 11.5, color: C.ink4 }}>{note}</T>
                </Press>
              </Animated.View>
            ))}
          </ScrollView>

          {/* ── What needs you ── */}
          <View>
            <SectionHead title="What needs you" count={d.actions.length} />
            {d.actions.length ? (
              <View style={{ gap: 10 }}>
                {d.actions.map((a, i) => <ActionCard key={a.key} a={a} index={i} />)}
              </View>
            ) : (
              <Animated.View entering={rise(0, 150)}>
                <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.okWash, borderColor: '#CFE6D8' }}>
                  <Icon name="checkmark-circle" size={22} color={C.ok} />
                  <T v="strong" style={{ color: '#23633D', flex: 1 }}>You’re all caught up — nothing needs you right now.</T>
                </Card>
              </Animated.View>
            )}
          </View>

          {/* ── Placed ── */}
          {placed && (
            <Animated.View entering={rise(0, 200)}>
              <LinearGradient colors={['#E9F6EE', '#FFFFFF']} style={{ borderRadius: R.lg, borderWidth: 1, borderColor: '#CFE6D8', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <TrophyArt size={84} />
                <View style={{ flex: 1, gap: 4 }}>
                  <T v="heading" style={{ color: '#23633D' }}>You’re selected!</T>
                  <T v="body">{d.selected.map((x) => x.company).join(', ')} — congratulations. Keep an eye on your inbox for the offer.</T>
                </View>
              </LinearGradient>
            </Animated.View>
          )}

          {/* ── Coming up ── */}
          <View>
            <SectionHead title="Coming up" />
            {d.upcoming.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 4 }}>
                {d.upcoming.map((u, i) => {
                  const today = when(u.date) === 'Today';
                  return (
                    <Animated.View key={`${u.driveId}-${u.title}`} entering={slideIn(i, 100)}>
                      <Press onPress={() => router.push(`/drive/${u.driveId}`)} style={[{ width: 230, padding: 14, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: today ? '#BFDCD4' : C.line, flexDirection: 'row', gap: 12 }, lift(1)]}>
                        <LinearGradient colors={today ? [C.accent, '#0F3A33'] : [C.shell, C.shell]} style={{ width: 46, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                          <T style={{ fontFamily: F.bold, fontSize: 19, lineHeight: 22, color: today ? C.white : C.ink }}>{dayNum(u.date)}</T>
                          <T style={{ fontFamily: F.medium, fontSize: 11, color: today ? 'rgba(255,255,255,0.8)' : C.ink4 }}>{month(u.date)}</T>
                        </LinearGradient>
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="strong" numberOfLines={1}>{u.company}</T>
                          <T v="small" numberOfLines={1}>{u.title}</T>
                          <T v="label" numberOfLines={1} style={{ color: today ? C.accent : C.ink3, marginTop: 2 }}>{when(u.date)}{u.startTime ? ` · ${clockRange(u.startTime, u.endTime)}` : ''}</T>
                          {!!(u.venue || u.mode) && <T v="small" numberOfLines={1} style={{ fontSize: 11.5 }}>{u.venue || u.mode}</T>}
                        </View>
                      </Press>
                    </Animated.View>
                  );
                })}
              </ScrollView>
            ) : (
              <Animated.View entering={rise(0, 120)}>
                <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <CalendarArt size={64} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="strong">Nothing scheduled yet</T>
                    <T v="small">Round dates show here as soon as the placement cell schedules them.</T>
                  </View>
                </Card>
              </Animated.View>
            )}
          </View>

          {/* ── Your drives ── */}
          {d.drives.length > 0 && (
            <View>
              <SectionHead title="Your drives" action="See all" onAction={() => router.push('/drives')} />
              <View style={{ gap: 10 }}>
                {d.drives.slice(0, 3).map((x, i) => <DriveCard key={x.id} d={x} index={i} />)}
              </View>
            </View>
          )}

          {/* ── Registration ── */}
          {d.registration && (
            <View>
              <SectionHead title="Your registration" action="Open" onAction={() => router.push('/register')} />
              <Animated.View entering={rise(0, 150)}>
                <Press onPress={() => router.push('/register')} scaleTo={0.985} style={[{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }, lift(1)]}>
                  <Ring percent={d.registration.completion?.percent ?? 0} size={70} stroke={7} color={C.accent} track={C.shell}>
                    <T v="strong">{d.registration.completion?.percent ?? 0}%</T>
                  </Ring>
                  <View style={{ flex: 1, gap: 6 }}>
                    <Pill tone={reviewTone(d.registration.reviewStatus)} label={d.registration.reviewLabel} />
                    <T v="small">
                      {d.registration.documents.total ? `${d.registration.documents.approved} of ${d.registration.documents.total} documents approved` : 'No documents uploaded yet'}
                      {d.registration.documents.rejected ? ` · ${d.registration.documents.rejected} to replace` : ''}
                    </T>
                  </View>
                  <Icon name="chevron-forward" size={18} color={C.ink5} />
                </Press>
              </Animated.View>
            </View>
          )}
          <View style={{ alignItems: 'center', paddingTop: 6 }}>
            <Spark size={14} color={C.card} />
          </View>
        </>
      )}
    </Screen>
  );
}

const reviewTone = (s: string): Tone => (s === 'APPROVED' ? 'ok' : s === 'VERIFIED' ? 'progress' : s === 'CHANGES_REQUIRED' ? 'danger' : s === 'PENDING_VERIFICATION' ? 'warn' : 'neutral');

/** One thing that needs the student: urgency on the left edge, a dark button on the right. */
function ActionCard({ a, index }: { a: Dashboard['actions'][number]; index: number }) {
  const t = TONE[a.tone] ?? TONE.neutral;
  const drive = /\/drives\/([^/?#]+)/.exec(a.href)?.[1];
  const open = () => (drive ? router.push(`/drive/${drive}`) : router.push(/register|profile/.test(a.href) ? '/register' : '/drives'));
  return (
    <Animated.View entering={rise(index, 140)}>
      <Press onPress={open} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, paddingLeft: 16, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }, lift(1)]}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: t.dot }} />
        <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={a.tone === 'danger' ? 'alert-circle-outline' : drive ? 'briefcase-outline' : 'document-text-outline'} size={18} color={t.fg} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong" numberOfLines={1}>{a.title}</T>
          <T v="small" numberOfLines={2}>{a.detail}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 11, height: 32, borderRadius: 10, backgroundColor: C.ink }}>
          <T v="label" style={{ color: C.white }}>{a.cta}</T>
          <Icon name="chevron-forward" size={13} color={C.white} />
        </View>
      </Press>
    </Animated.View>
  );
}

/** One step of the journey bar — fills from the left when reached. */
function Segment({ on, delay }: { on: boolean; delay: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withDelay(delay, withTiming(on ? 1 : 0, { duration: 700, easing: EASE })));
  }, [on, delay, p]);
  const fill = useAnimatedStyle(() => ({ width: `${p.get() * 100}%` }));
  return (
    <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
      <Animated.View style={[{ height: 5, borderRadius: 3, backgroundColor: '#FFD3A8' }, fill]} />
    </View>
  );
}

/** Students see their placement home; staff land on the first thing they can do here (halls, approvals, inbox). */
export default function Home() {
  const { me } = useSession();
  const staff = !!me && me.user.kind !== 'STUDENT';
  const hall = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me'), enabled: staff, staleTime: 5 * 60_000 });
  if (!staff) return <StudentHome />;
  if (hall.isPending) return <Screen><Skeleton h={120} r={24} /></Screen>;
  return <Redirect href={hall.data?.book ? '/halls' : hall.data?.approve ? '/approvals' : '/inbox'} />;
}
