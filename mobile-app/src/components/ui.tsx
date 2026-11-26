/**
 * The app's building blocks: text in the type scale, a pressable that gives a little (a quick squeeze + haptic),
 * status pills, cards, buttons, an animated progress ring, a counting number, shimmering skeletons and a section
 * heading. Motion follows theme/motion — one calm ease-out curve, no springs.
 */
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, interpolate, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import type { Tone } from '@/lib/types';
import { EASE } from '@/theme/motion';
import { C, F, lift, R, TONE } from '@/theme/tokens';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = ({ name, size = 18, color = C.ink2 }: { name: IconName; size?: number; color?: string }) => <Ionicons name={name} size={size} color={color} />;

// ── Text ──
const VARIANTS = {
  display: { fontFamily: F.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: C.ink },
  title: { fontFamily: F.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: C.ink },
  heading: { fontFamily: F.semibold, fontSize: 16.5, lineHeight: 22, letterSpacing: -0.15, color: C.ink },
  body: { fontFamily: F.regular, fontSize: 14.5, lineHeight: 21, color: C.ink2 },
  strong: { fontFamily: F.semibold, fontSize: 14.5, lineHeight: 20, color: C.ink },
  label: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: C.ink3 },
  small: { fontFamily: F.regular, fontSize: 12.5, lineHeight: 17, color: C.ink3 },
  number: { fontFamily: F.semibold, fontSize: 24, lineHeight: 28, letterSpacing: -0.4, color: C.ink },
} satisfies Record<string, TextStyle>;
export type Variant = keyof typeof VARIANTS;
export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  return <Text {...rest} style={[VARIANTS[v], style]} />;
}

// ── Pressable that gives a little ──
const APress = Animated.createAnimatedComponent(Pressable);
export function Press({ onPress, children, style, haptic = 'light', disabled, scaleTo = 0.97, accessibilityLabel }: { onPress?: () => void; children: ReactNode; style?: StyleProp<ViewStyle>; haptic?: 'light' | 'select' | false; disabled?: boolean; scaleTo?: number; accessibilityLabel?: string }) {
  const s = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({ opacity: 1 - s.get() * 0.12, transform: [{ scale: 1 - (1 - scaleTo) * s.get() }] }));
  return (
    <APress
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPressIn={() => s.set(withTiming(1, { duration: 110, easing: EASE }))}
      onPressOut={() => s.set(withTiming(0, { duration: 320, easing: EASE }))}
      onPress={() => {
        if (haptic === 'light') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        if (haptic === 'select') void Haptics.selectionAsync();
        onPress?.();
      }}
      style={[style, anim]}
    >
      {children}
    </APress>
  );
}

// ── Buttons ──
export function Button({ label, onPress, icon, kind = 'primary', loading, disabled, style }: { label: string; onPress: () => void; icon?: IconName; kind?: 'primary' | 'soft' | 'danger' | 'ghost'; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const k = {
    primary: { bg: C.ink, fg: C.white },
    soft: { bg: C.shell, fg: C.ink },
    danger: { bg: C.dangerWash, fg: C.danger },
    ghost: { bg: 'transparent', fg: C.ink2 },
  }[kind];
  return (
    <Press onPress={onPress} disabled={disabled || loading} style={[{ height: 50, borderRadius: R.md, backgroundColor: k.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, opacity: disabled ? 0.45 : 1 }, kind === 'primary' ? lift(2) : null, style]}>
      {loading ? <ActivityIndicator color={k.fg} /> : icon && <Icon name={icon} size={18} color={k.fg} />}
      <T v="strong" style={{ color: k.fg, fontSize: 15 }}>{label}</T>
    </Press>
  );
}

// ── Pills, cards ──
export function Pill({ tone = 'neutral', label, style }: { tone?: Tone; label: string; style?: StyleProp<ViewStyle> }) {
  const t = TONE[tone];
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, height: 24, borderRadius: R.pill, backgroundColor: t.bg }, style]}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.dot }} />
      <T v="label" style={{ color: t.fg, fontSize: 12 }} numberOfLines={1}>{label}</T>
    </View>
  );
}
export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[{ backgroundColor: C.surface, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: padded ? 16 : 0 }, lift(1), style]}>{children}</View>;
}
export function SectionHead({ title, action, onAction, count }: { title: string; action?: string; onAction?: () => void; count?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="heading">{title}</T>
        {!!count && (
          <View style={{ paddingHorizontal: 7, height: 20, borderRadius: 6, backgroundColor: C.placementSoft, justifyContent: 'center' }}>
            <T v="label" style={{ color: C.placementDeep, fontSize: 11.5 }}>{count}</T>
          </View>
        )}
      </View>
      {action && (
        <Press onPress={onAction} haptic="select" style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 }}>
          <T v="label" style={{ color: C.accent }}>{action}</T>
          <Icon name="chevron-forward" size={14} color={C.accent} />
        </Press>
      )}
    </View>
  );
}

/** Per-instance SVG ids. On web every gradient id is global to the page, so two instances (or one on a hidden tab)
 *  would point at each other's gradients and paint nothing. */
export function useSvgIds() {
  const base = useId().replace(/[^\w-]/g, '');
  return (name: string) => `${name}${base}`;
}

// ── Animated progress ring ──
const ACircle = Animated.createAnimatedComponent(Circle);
export function Ring({ percent, size = 76, stroke = 8, color = C.accent, track = 'rgba(255,255,255,0.18)', children, gradient }: { percent: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode; gradient?: [string, string] }) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const id = useSvgIds();
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withDelay(300, withTiming(Math.max(0, Math.min(100, percent)) / 100, { duration: 1400, easing: EASE })));
  }, [percent, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - p.get()) }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        {gradient && (
          <Defs>
            <SvgGradient id={id('ring')} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={gradient[0]} />
              <Stop offset="1" stopColor={gradient[1]} />
            </SvgGradient>
          </Defs>
        )}
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <ACircle cx={size / 2} cy={size / 2} r={r} stroke={gradient ? `url(#${id('ring')})` : color} strokeWidth={stroke} strokeLinecap="round" fill="none" strokeDasharray={`${len} ${len}`} animatedProps={props} />
      </Svg>
      {children}
    </View>
  );
}

// ── A number that counts up ──
export function CountUp({ value, style, duration = 900 }: { value: number; style?: StyleProp<TextStyle>; duration?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <T v="number" style={style}>{shown}</T>;
}

// ── Skeleton ──
export function Skeleton({ h = 14, w = '100%', r = 8, style }: { h?: number; w?: number | `${number}%`; r?: number; style?: StyleProp<ViewStyle> }) {
  const x = useSharedValue(0);
  useEffect(() => {
    x.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1, false));
  }, [x]);
  const shine = useAnimatedStyle(() => ({ transform: [{ translateX: interpolate(x.get(), [0, 1], [-220, 320]) }] }));
  return (
    <View style={[{ height: h, width: w, borderRadius: r, backgroundColor: C.shell, overflow: 'hidden' }, style]}>
      <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, width: 160 }, shine]}>
        <LinearGradient colors={['transparent', 'rgba(255,255,255,0.65)', 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
      </Animated.View>
    </View>
  );
}

/** A gentle breathing dot for "now" states. */
export function PulseDot({ color = C.accent, size = 8 }: { color?: string; size?: number }) {
  const s = useSharedValue(0);
  useEffect(() => {
    s.set(withRepeat(withSequence(withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 0 })), -1, false));
  }, [s]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.55 * (1 - s.get()), transform: [{ scale: 1 + s.get() * 1.6 }] }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: color }, ring]} />
      <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />
    </View>
  );
}
