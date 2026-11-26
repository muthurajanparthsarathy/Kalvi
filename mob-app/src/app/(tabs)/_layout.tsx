/**
 * The tabs — students: Home, Drives; anyone who may: Halls (book), Approvals (hall requests); then Inbox, Me — in a light floating bar. One soft Placement-orange pill glides to the
 * chosen tab and its label fades in beside the icon. Drives carries the number of invitations waiting, Inbox the unread count.
 * Signed out → sign-in.
 */
import { useQuery } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { createContext, use, useEffect, useState, type Ref } from 'react';
import { Pressable, View, type LayoutChangeEvent, type ViewProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Icon, T, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { HallMe } from '@/lib/hall';
import type { MyDrives, Notification } from '@/lib/types';
import { EASE } from '@/theme/motion';
import { C, F, lift } from '@/theme/tokens';

const PILL_INSET = 5;
const BAR = C.white;
const PILL = '#F4DCC8';
type Indicator = { x: SharedValue<number>; w: SharedValue<number>; ready: SharedValue<number> };
const IndicatorContext = createContext<Indicator | null>(null);

type TabButtonProps = TabTriggerSlotProps & { icon: IconName; iconOn: IconName; label: string; badge?: number; ref?: Ref<View> };

function TabButton({ icon, iconOn, label, badge, isFocused, ref, ...props }: TabButtonProps) {
  const ind = use(IndicatorContext)!;
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  const on = useSharedValue(isFocused ? 1 : 0);
  // The focused tab moves the shared pill to itself (the first time without a glide).
  useEffect(() => {
    on.set(withTiming(isFocused ? 1 : 0, { duration: 320, easing: EASE }));
    if (!isFocused || !box) return;
    const x = box.x + PILL_INSET;
    const w = box.w - PILL_INSET * 2;
    if (ind.ready.get()) {
      ind.x.set(withTiming(x, { duration: 420, easing: EASE }));
      ind.w.set(withTiming(w, { duration: 420, easing: EASE }));
    } else {
      ind.x.set(x);
      ind.w.set(w);
      ind.ready.set(withTiming(1, { duration: 200 }));
    }
  }, [isFocused, box, ind, on]);
  const onLayout = (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setBox((b) => (b?.x === x && b.w === width ? b : { x, w: width }));
  };
  const text = useAnimatedStyle(() => ({ opacity: on.get(), maxWidth: 4 + on.get() * 72, transform: [{ translateX: (1 - on.get()) * -6 }] }));
  return (
    <Pressable ref={ref} {...props} onLayout={onLayout} onPressIn={() => void Haptics.selectionAsync()} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 58 }} accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        <View>
          <Icon name={isFocused ? iconOn : icon} size={20} color={isFocused ? C.placementDeep : C.ink3} />
          {!!badge && (
            <View style={{ position: 'absolute', top: -6, right: -10, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, backgroundColor: C.placement, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: isFocused ? PILL : BAR }}>
              <T style={{ color: C.white, fontSize: 9.5, lineHeight: 12, fontFamily: F.bold }}>{badge > 9 ? '9+' : badge}</T>
            </View>
          )}
        </View>
        <Animated.View style={[{ overflow: 'hidden' }, text]}>
          <T numberOfLines={1} style={{ color: C.placementDeep, marginLeft: 8, fontSize: 13, fontFamily: F.semibold }}>{label}</T>
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** The floating bar with the gliding pill; TabList hands it the routes as children. */
function Bar({ children, ...props }: ViewProps) {
  const inset = useSafeAreaInsets();
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  const ready = useSharedValue(0);
  const pill = useAnimatedStyle(() => ({ opacity: ready.get(), width: w.get(), transform: [{ translateX: x.get() }] }));
  return (
    <IndicatorContext value={{ x, w, ready }}>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: Math.max(inset.bottom, 12), paddingHorizontal: 18 }}>
        <View {...props} style={[{ flexDirection: 'row', backgroundColor: BAR, borderRadius: 30, paddingHorizontal: 4, borderWidth: 1, borderColor: '#E2DED6' }, lift(3)]}>
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: PILL_INSET, bottom: PILL_INSET, borderRadius: 25, backgroundColor: PILL, borderWidth: 1, borderColor: '#E8C3A5' }, pill]} />
          {children}
        </View>
      </View>
    </IndicatorContext>
  );
}

export default function TabsLayout() {
  const { me } = useSession();
  const student = me?.user.kind === 'STUDENT';
  const drives = useQuery({ queryKey: ['drives'], queryFn: () => api.get<MyDrives>('/placement/me/drives'), enabled: !!me && student });
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications', { unread: true, take: 1 }), enabled: !!me, refetchInterval: 60_000 });
  // Halls shows only for people who may book halls.
  const hall = useQuery({ queryKey: ['hall', 'me'], queryFn: () => api.get<HallMe>('/hall/me'), enabled: !!me, staleTime: 5 * 60_000 });
  const waitingApprovals = useQuery({ queryKey: ['hall', 'approvals', 'waiting'], queryFn: () => api.get<{ items: unknown[] }>('/hall/approvals', { view: 'waiting' }), enabled: !!hall.data?.approve, refetchInterval: 60_000 });
  if (!me) return <Redirect href="/sign-in" />;
  const waiting = drives.data?.invitations.filter((d) => d.stage === 'RESPOND').length ?? 0;
  return (
    <Tabs>
      {/* The slot's default style lets it grow to its content (flexShrink 0), which would stop the screens scrolling. */}
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <Bar>
          {student && (
            <TabTrigger name="index" href="/" asChild>
              <TabButton icon="home-outline" iconOn="home" label="Home" />
            </TabTrigger>
          )}
          {student && (
            <TabTrigger name="drives" href="/drives" asChild>
              <TabButton icon="briefcase-outline" iconOn="briefcase" label="Drives" badge={waiting} />
            </TabTrigger>
          )}
          {hall.data?.book && (
            <TabTrigger name="halls" href="/halls" asChild>
              <TabButton icon="business-outline" iconOn="business" label="Halls" />
            </TabTrigger>
          )}
          {hall.data?.approve && (
            <TabTrigger name="approvals" href="/approvals" asChild>
              <TabButton icon="checkmark-done-outline" iconOn="checkmark-done" label="Approvals" badge={waitingApprovals.data?.items.length ?? 0} />
            </TabTrigger>
          )}
          <TabTrigger name="inbox" href="/inbox" asChild>
            <TabButton icon="notifications-outline" iconOn="notifications" label="Inbox" badge={unread.data?.unread ?? 0} />
          </TabTrigger>
          <TabTrigger name="profile" href="/profile" asChild>
            <TabButton icon="person-circle-outline" iconOn="person-circle" label="Me" />
          </TabTrigger>
        </Bar>
      </TabList>
    </Tabs>
  );
}
