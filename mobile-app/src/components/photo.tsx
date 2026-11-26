/**
 * Photos for the sign-in screen. Free Unsplash pictures (Unsplash License — free to use, no attribution required),
 * loaded from Unsplash's image CDN at the size the screen needs, cached on the phone, with each photo's blurhash shown
 * while it loads so nothing pops in from blank. KenBurns drifts a photo slowly; Slideshow cross-fades a few of them.
 */
import { Image, type ImageStyle } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import { PixelRatio, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { EASE_IN_OUT } from '@/theme/motion';

type PhotoInfo = { id: string; blurhash: string; by: string };

/** The sign-in slideshow: placement-ready, an interview, an offer, together on campus. */
export const PHOTOS = {
  blazers: { id: 'photo-1737825101103-c35677e6bd45', blurhash: 'LeLXGG-poyof?wf+ayj?_4V[Rkf8', by: 'Muhammad Shakir' },
  interview: { id: 'photo-1573497620053-ea5300f94f21', blurhash: 'LSGb#M-U%M0K%gxuxun+M{S6j[%1', by: 'Christina @ wocintechchat.com' },
  certificate: { id: 'photo-1756885375450-65094876d21f', blurhash: 'LVG]Ev-V9txu?^v~R*WBf*ozjZNb', by: 'Skytech Aviation' },
  bench: { id: 'photo-1517486808906-6ca8b3f04846', blurhash: 'LzNTtLngV?jE~qjXa_WBM|ofbIoz', by: 'Naassom Azevedo' },
} satisfies Record<string, PhotoInfo>;
export type PhotoName = keyof typeof PHOTOS;

/** The CDN link for a photo at the size it's shown (×2–3 for sharp screens, capped). */
export function photoUri(name: PhotoName, width: number, height?: number) {
  const dpr = Math.min(PixelRatio.get(), 2.5);
  const w = Math.min(1600, Math.round((width * dpr) / 50) * 50);
  const h = height ? Math.round((w * height) / width) : undefined;
  return `https://images.unsplash.com/${PHOTOS[name].id}?w=${w}${h ? `&h=${h}` : ''}&fit=crop&crop=faces,center&auto=format&q=72`;
}

export function Photo({ name, width, height, style, radius = 0, priority = 'normal' }: { name: PhotoName; width: number; height: number; style?: StyleProp<ImageStyle>; radius?: number; priority?: 'low' | 'normal' | 'high' }) {
  return (
    <Image
      source={{ uri: photoUri(name, width, height) }}
      placeholder={{ blurhash: PHOTOS[name].blurhash }}
      placeholderContentFit="cover"
      contentFit="cover"
      transition={{ duration: 700, effect: 'cross-dissolve' }}
      cachePolicy="memory-disk"
      priority={priority}
      style={[{ width, height, borderRadius: radius }, style]}
      accessibilityIgnoresInvertColors
    />
  );
}

/** A photo that drifts and zooms slowly forever (the Ken Burns effect). */
export function KenBurns({ name, width, height, duration = 14000, from = 1.04, to = 1.16, drift = 14, priority }: { name: PhotoName; width: number; height: number; duration?: number; from?: number; to?: number; drift?: number; priority?: 'low' | 'normal' | 'high' }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration, easing: EASE_IN_OUT }), -1, true));
  }, [t, duration]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: from + (to - from) * t.get() }, { translateX: -drift * t.get() }, { translateY: (-drift / 2) * t.get() }] }));
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Animated.View style={[StyleSheet.absoluteFill, a]}>
        <Photo name={name} width={width} height={height} priority={priority} />
      </Animated.View>
    </View>
  );
}

/** Steps through 0…n-1 every `every` ms (slideshows and their captions share it). */
export function useCycle(n: number, every: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((k) => (k + 1) % n), every);
    return () => clearInterval(id);
  }, [n, every]);
  return i;
}

/** Several photos, each drifting, cross-fading to `index`. */
export function Slideshow({ names, index, width, height, every = 5200 }: { names: PhotoName[]; index: number; width: number; height: number; every?: number }) {
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: '#1A1512' }}>
      {names.map((n, k) => (
        <Layer key={n} on={k === index}>
          <KenBurns name={n} width={width} height={height} duration={every * 2.2} priority={k === 0 ? 'high' : 'normal'} />
        </Layer>
      ))}
    </View>
  );
}
function Layer({ on, children }: { on: boolean; children: ReactNode }) {
  const o = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    o.set(withTiming(on ? 1 : 0, { duration: 1400, easing: EASE_IN_OUT }));
  }, [on, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[StyleSheet.absoluteFill, a]}>{children}</Animated.View>;
}

/** Darkens a photo towards one edge so white text reads on it. */
export function Scrim({ from = 'rgba(16,12,10,0)', to = 'rgba(16,12,10,0.86)', style, start = 0.25 }: { from?: string; to?: string; style?: StyleProp<ViewStyle>; start?: number }) {
  return <LinearGradient pointerEvents="none" colors={[from, to]} locations={[start, 1]} style={[StyleSheet.absoluteFill, style]} />;
}
