/** A tab's scrolling page (pull to refresh, room for the floating tab bar), a screen title and an empty state. */
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fade, rise } from '@/theme/motion';
import { C } from '@/theme/tokens';
import { Button, T } from './ui';

export function Screen({ children, onRefresh, top = true }: { children: ReactNode; onRefresh?: () => Promise<unknown>; top?: boolean }) {
  const inset = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ paddingTop: top ? inset.top + 10 : 0, paddingBottom: inset.bottom + 116, paddingHorizontal: 18, gap: 14 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            tintColor={C.placement}
            colors={[C.placement]}
            onRefresh={async () => {
              setRefreshing(true);
              await onRefresh().catch(() => undefined);
              setRefreshing(false);
            }}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function ScreenTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 2 }}>
      <Animated.View entering={rise(0, 0, 10)} style={{ flex: 1, gap: 2 }}>
        <T v="display" style={{ fontSize: 30 }}>{title}</T>
        {sub && <T v="small">{sub}</T>}
      </Animated.View>
      {right && <Animated.View entering={fade(150)}>{right}</Animated.View>}
    </View>
  );
}

/** Nothing to show: an illustration, a line of what this place is for, maybe one action. */
export function Empty({ art, title, body, action }: { art: ReactNode; title: string; body: string; action?: { label: string; onPress: () => void } }) {
  return (
    <Animated.View entering={rise(0, 60)} style={{ alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 20 }}>
      {art}
      <T v="heading" style={{ textAlign: 'center', marginTop: 4 }}>{title}</T>
      <T v="body" style={{ textAlign: 'center', color: C.ink3 }}>{body}</T>
      {action && <Button kind="soft" label={action.label} onPress={action.onPress} style={{ marginTop: 8, height: 44 }} />}
    </Animated.View>
  );
}

export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 40 }}>
      <T v="heading">Couldn’t load this</T>
      <T v="body" style={{ textAlign: 'center' }}>{message}</T>
      <Button kind="soft" label="Try again" icon="refresh" onPress={onRetry} style={{ height: 44 }} />
    </View>
  );
}
