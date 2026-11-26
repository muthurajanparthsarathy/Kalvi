/**
 * Me: who you are (photo-style initials on your college colour, roll number, programme), your placement decision and
 * season, your registration (a completion ring, review status, documents), your academics and sign out. The server
 * address sits at the bottom, small, for when something won't connect.
 */
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Alert, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Float } from '@/components/art';
import { Failed, Screen } from '@/components/screen';
import { Button, Card, Icon, Pill, Press, Ring, SectionHead, Skeleton, T, type IconName } from '@/components/ui';
import { API_BASE, api } from '@/lib/api';
import { day } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { HallMe } from '@/lib/hall';
import type { Dashboard, Details, MyPlacement, Tone } from '@/lib/types';
import { rise } from '@/theme/motion';
import { C, F, lift, R } from '@/theme/tokens';

const decisionTone = (s?: string): Tone => (s === 'APPROVED' ? 'ok' : s === 'NOT_INTERESTED' ? 'neutral' : s === 'NOT_DECIDED' ? 'warn' : 'progress');

/** A row that opens My hall bookings — for anyone who may book halls. */
function MyBookingsLink() {
  const hall = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me'), staleTime: 5 * 60_000 });
  if (!hall.data?.book) return null;
  return (
    <Press onPress={() => router.push('/bookings')} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }, lift(1)]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.accentWash, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="business-outline" size={19} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <T v="strong">My hall bookings</T>
        <T v="small">Upcoming and past — cancel from here</T>
      </View>
      <Icon name="chevron-forward" size={18} color={C.ink4} />
    </Press>
  );
}

function StudentProfile() {
  const { me, signOut } = useSession();
  const details = useQuery({ queryKey: ['details'], queryFn: () => api.get<Details>('/me/details') });
  const mine = useQuery({ queryKey: ['placement-me'], queryFn: () => api.get<MyPlacement>('/placement/me') });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/placement/me/dashboard') });
  const p = mine.data?.participation;
  const s = mine.data?.student;
  const reg = dash.data?.registration;
  const ac = dash.data?.academics;
  const brand = me?.college?.brandColor ?? C.placement;
  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You’ll need your email and password to sign in again.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut().then(() => router.replace('/sign-in')) },
    ]);

  return (
    <Screen onRefresh={() => Promise.all([details.refetch(), mine.refetch(), dash.refetch()])}>
      {/* ── Identity ── */}
      <Animated.View entering={rise(0, 0, 12)}>
        <LinearGradient colors={[brand, '#17181B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 28, padding: 20, overflow: 'hidden', gap: 14 }, lift(3)]}>
          <Float dy={8} duration={7000} style={{ position: 'absolute', right: -50, top: -40 }}>
            <View style={{ width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(255,255,255,0.08)' }} />
          </Float>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.15)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ color: C.white, fontFamily: F.bold, fontSize: 24 }}>{me?.user.initials}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title" style={{ color: C.white }} numberOfLines={1}>{me?.user.name}</T>
              <T v="small" style={{ color: 'rgba(255,255,255,0.78)' }} numberOfLines={1}>{[details.data?.registerNo ?? s?.roll, s?.programme].filter(Boolean).join(' · ')}</T>
              <T v="small" style={{ color: 'rgba(255,255,255,0.6)' }} numberOfLines={1}>{me?.college?.name}</T>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {[s?.batch && `Batch ${s.batch}`, details.data?.section && `Section ${details.data.section}`, details.data?.departmentCode].filter(Boolean).map((x) => (
              <View key={String(x)} style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' }}>
                <T v="label" style={{ color: C.white, fontSize: 12 }}>{x}</T>
              </View>
            ))}
          </View>
        </LinearGradient>
      </Animated.View>

      {mine.isError ? (
        <Failed message={(mine.error as Error).message} onRetry={() => mine.refetch()} />
      ) : !mine.data ? (
        <View style={{ gap: 12 }}><Skeleton h={90} r={18} /><Skeleton h={120} r={18} /></View>
      ) : (
        <>
          {/* ── Placement decision ── */}
          <View>
            <SectionHead title="Placement" />
            <Animated.View entering={rise(0, 80)}>
              <Card style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="label">Your decision</T>
                    <T v="strong">{p?.label ?? 'Not in this season'}</T>
                  </View>
                  {p && <Pill tone={decisionTone(p.status)} label={p.status === 'APPROVED' ? 'Ready for drives' : p.label} />}
                </View>
                {mine.data.season && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Icon name="calendar-outline" size={16} color={C.ink4} />
                    <T v="small" style={{ flex: 1 }}>Season {mine.data.season.name} · opt-in {day(mine.data.season.opensAt)} → {day(mine.data.season.closesAt)}</T>
                    <T v="label" style={{ color: mine.data.season.open ? C.ok : C.ink4 }}>{mine.data.season.open ? 'Open' : 'Closed'}</T>
                  </View>
                )}
                {p?.reason && <T v="small">Reason: {p.reason}</T>}
              </Card>
            </Animated.View>
          </View>

          {/* ── Registration ── */}
          {reg && (
            <View>
              <SectionHead title="Registration" />
              <Animated.View entering={rise(1, 80)}>
                <Card style={{ gap: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                    <Ring percent={reg.completion?.percent ?? 0} size={78} stroke={8} gradient={['#2A8F7E', C.accent]} track={C.shell}>
                      <T v="strong" style={{ fontSize: 16 }}>{reg.completion?.percent ?? 0}%</T>
                    </Ring>
                    <View style={{ flex: 1, gap: 6 }}>
                      <Pill tone={reg.reviewStatus === 'APPROVED' ? 'ok' : reg.reviewStatus === 'CHANGES_REQUIRED' ? 'danger' : reg.reviewStatus === 'DRAFT' ? 'neutral' : 'progress'} label={reg.reviewLabel} />
                      <T v="small">{reg.completion ? `${reg.completion.done} of ${reg.completion.total} items filled in` : 'Not started'}{reg.submittedAt ? ` · submitted ${day(reg.submittedAt)}` : ''}</T>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Stat label="Approved" value={reg.documents.approved} color={C.ok} />
                    <Stat label="In review" value={reg.documents.pending} color={C.warn} />
                    <Stat label="To replace" value={reg.documents.rejected} color={C.danger} />
                  </View>
                  {reg.reviewNote && (
                    <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderRadius: R.md, backgroundColor: C.warnWash }}>
                      <Icon name="chatbubble-ellipses-outline" size={16} color={C.warn} />
                      <T v="small" style={{ flex: 1, color: '#6E4100' }}>{reg.reviewNote}</T>
                    </View>
                  )}
                  <Button kind="soft" label="View and edit registration" icon="create-outline" onPress={() => router.push('/register')} style={{ height: 46 }} />
                </Card>
              </Animated.View>
            </View>
          )}

          {/* ── Academics ── */}
          {ac && (
            <View>
              <SectionHead title="Academics" />
              <Animated.View entering={rise(2, 80)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <Figure icon="school-outline" label="CGPA" value={ac.overallCgpa?.toFixed(2)} unit={`/ ${ac.gpaScale}`} />
                <Figure icon="ribbon-outline" label="10th / SSLC" value={ac.sslcPct?.toFixed(1)} unit="%" />
                <Figure icon="medal-outline" label="12th / HSSLC" value={ac.hslcPct?.toFixed(1)} unit="%" />
                <Figure icon="alert-circle-outline" label="Arrears" value={ac.arrears.known ? String(ac.arrears.current) : undefined} unit="now" warn={ac.arrears.current > 0} />
              </Animated.View>
            </View>
          )}
        </>
      )}

      <MyBookingsLink />
      <Button kind="danger" label="Sign out" icon="log-out-outline" onPress={confirmSignOut} style={{ marginTop: 6 }} />
      <T v="small" style={{ textAlign: 'center', fontSize: 11, color: C.ink5 }}>Connected to {API_BASE.replace(/^https?:\/\//, '')}</T>
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={{ flex: 1, padding: 10, borderRadius: R.md, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line, gap: 2 }}>
      <T style={{ fontFamily: 'InstrumentSans_700Bold', fontSize: 18, color: value ? color : C.ink5 }}>{value}</T>
      <T v="small" style={{ fontSize: 11.5 }}>{label}</T>
    </View>
  );
}

function Figure({ icon, label, value, unit, warn }: { icon: IconName; label: string; value?: string; unit?: string; warn?: boolean }) {
  return (
    <View style={[{ flexBasis: '47%', flexGrow: 1, padding: 14, borderRadius: R.lg, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, gap: 8 }, lift(1)]}>
      <Icon name={icon} size={18} color={warn ? C.danger : C.placement} />
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <T v="number" style={{ color: warn ? C.danger : C.ink }}>{value ?? '—'}</T>
        {value && unit && <T v="small">{unit}</T>}
      </View>
      <T v="label">{label}</T>
    </View>
  );
}

/** Staff: who you are, what you can do in the app, and sign out — nothing about placements. */
function StaffProfile() {
  const { me, signOut } = useSession();
  const hall = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me'), staleTime: 5 * 60_000 });
  const brand = me?.college?.brandColor ?? C.placement;
  const can = [hall.data?.book && 'Book halls', hall.data?.approve && 'Approve hall requests'].filter((x): x is string => !!x);
  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You’ll need your email and password to sign in again.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut().then(() => router.replace('/sign-in')) },
    ]);
  return (
    <Screen onRefresh={() => hall.refetch()}>
      <Animated.View entering={rise(0, 0, 12)}>
        <LinearGradient colors={[brand, '#17181B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 28, padding: 20, gap: 14 }, lift(3)]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.15)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ color: C.white, fontFamily: F.bold, fontSize: 24 }}>{me?.user.initials}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title" style={{ color: C.white }} numberOfLines={1}>{me?.user.name}</T>
              <T v="small" style={{ color: 'rgba(255,255,255,0.78)' }} numberOfLines={1}>{[me?.user.title, me?.user.department?.code].filter(Boolean).join(' · ') || 'Staff'}</T>
              <T v="small" style={{ color: 'rgba(255,255,255,0.6)' }} numberOfLines={1}>{me?.college?.name}</T>
            </View>
          </View>
        </LinearGradient>
      </Animated.View>
      <Animated.View entering={rise(1, 60)}>
        <Card style={{ gap: 10 }}>
          <T v="heading">What you can do here</T>
          {hall.isPending ? (
            <Skeleton h={24} />
          ) : can.length ? (
            can.map((x) => (
              <View key={x} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="checkmark-circle" size={18} color={C.accent} />
                <T v="body">{x}</T>
              </View>
            ))
          ) : (
            <T v="small">Notifications only — ask the admin for hall access if you need it.</T>
          )}
          <T v="small">More options are on Kalvi on the web.</T>
        </Card>
      </Animated.View>
      <MyBookingsLink />
      <Button kind="danger" label="Sign out" icon="log-out-outline" onPress={confirmSignOut} />
    </Screen>
  );
}

export default function Profile() {
  const { me } = useSession();
  return me && me.user.kind !== 'STUDENT' ? <StaffProfile /> : <StudentProfile />;
}
