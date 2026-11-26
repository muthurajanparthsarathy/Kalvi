/**
 * Illustrations, drawn in SVG in Kalvi's colours — no image files. Each scene is a few layers that drift on their own
 * (float, twinkle, grow), so the art feels alive without being busy:
 *   HeroArt — sign-in: a glowing sun, a laptop with a rising chart, a graduation cap and a briefcase.
 *   TrophyArt — placed: a cup with confetti.   RocketArt — drives on their way.   InboxArt — nothing new.
 *   CalendarArt — nothing scheduled.
 */
import { useEffect, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polyline, RadialGradient, Rect, Stop } from 'react-native-svg';
import { EASE, EASE_IN_OUT } from '@/theme/motion';
import { C } from '@/theme/tokens';
import { useSvgIds } from './ui';

/** Drifts up and down (and a touch sideways) forever. */
export function Float({ children, dy = 8, dx = 0, rotate = 0, duration = 4600, delay = 0, style }: { children: ReactNode; dy?: number; dx?: number; rotate?: number; duration?: number; delay?: number; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration, easing: EASE_IN_OUT }), -1, true)));
  }, [t, duration, delay]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: -dy * t.get() }, { translateX: dx * t.get() }, { rotate: `${rotate * t.get()}deg` }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Fades and grows in and out — a twinkle. */
export function Twinkle({ children, delay = 0, duration = 2600, style }: { children: ReactNode; delay?: number; duration?: number; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: duration / 2, easing: EASE_IN_OUT }), withTiming(0.3, { duration: duration / 2, easing: EASE_IN_OUT })), -1, false)));
  }, [t, delay, duration]);
  const a = useAnimatedStyle(() => ({ opacity: 0.25 + t.get() * 0.75, transform: [{ scale: 0.7 + t.get() * 0.3 }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Grows from its base once (chart bars). */
function Grow({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withTiming(1, { duration: 900, easing: EASE })));
  }, [t, delay]);
  const a = useAnimatedStyle(() => ({ transform: [{ scaleY: t.get() }], opacity: t.get() > 0.02 ? 1 : 0 }));
  return <Animated.View style={[style, { transformOrigin: 'bottom' }, a]}>{children}</Animated.View>;
}

const SPARK = 'M12 0C13 7 17 11 24 12C17 13 13 17 12 24C11 17 7 13 0 12C7 11 11 7 12 0Z';
export const Spark = ({ size = 18, color = '#F2B544' }: { size?: number; color?: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={SPARK} fill={color} /></Svg>
);

// ───────────────────────────── Sign-in hero ─────────────────────────────

export function HeroArt({ width = 320 }: { width?: number }) {
  const id = useSvgIds();
  const k = width / 320;
  const at = (x: number, y: number): ViewStyle => ({ position: 'absolute', left: x * k, top: y * k });
  return (
    <View style={{ width, height: 250 * k }}>
      {/* Glowing sun */}
      <Float dy={4} duration={5200} style={at(60, 4)}>
        <Svg width={200 * k} height={200 * k} viewBox="0 0 200 200">
          <Defs>
            <RadialGradient id={id('sun')} cx="50%" cy="45%" r="55%">
              <Stop offset="0" stopColor="#FFD3A8" />
              <Stop offset="0.55" stopColor="#F2A36B" stopOpacity="0.85" />
              <Stop offset="1" stopColor="#F2A36B" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx="100" cy="100" r="100" fill={`url(#${id('sun')})`} />
        </Svg>
      </Float>
      {/* Laptop with a rising chart */}
      <Float dy={5} duration={4200} delay={300} style={at(70, 92)}>
        <Svg width={180 * k} height={130 * k} viewBox="0 0 180 130">
          <Defs>
            <LinearGradient id={id('scr')} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#2B2C33" />
              <Stop offset="1" stopColor="#17181B" />
            </LinearGradient>
            <LinearGradient id={id('base')} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#E6E1D9" />
              <Stop offset="1" stopColor="#C9C2B7" />
            </LinearGradient>
          </Defs>
          <Rect x="22" y="4" width="136" height="92" rx="10" fill={`url(#${id('scr')})`} />
          <Rect x="30" y="12" width="120" height="76" rx="5" fill="#23252B" />
          <Path d="M8 100 H172 L160 118 Q158 122 152 122 H28 Q22 122 20 118 Z" fill={`url(#${id('base')})`} />
          <Rect x="74" y="100" width="32" height="5" rx="2.5" fill="#B9B1A5" />
        </Svg>
      </Float>
      {/* Chart bars on the screen, growing */}
      <View style={[at(108, 128), { flexDirection: 'row', alignItems: 'flex-end', gap: 7 * k, height: 44 * k }]}>
        {[18, 30, 24, 40].map((h, i) => (
          <Grow key={i} delay={500 + i * 140}>
            <View style={{ width: 14 * k, height: h * k, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: i === 3 ? '#F2A36B' : i % 2 ? '#3E8C7D' : '#2A6E62' }} />
          </Grow>
        ))}
      </View>
      <Float dy={5} duration={4200} delay={300} style={at(100, 112)}>
        <Svg width={110 * k} height={40 * k} viewBox="0 0 110 40">
          <Polyline points="4,34 30,22 52,27 80,10 104,6" fill="none" stroke="#FFD3A8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx="104" cy="6" r="4" fill="#FFD3A8" />
        </Svg>
      </Float>
      {/* Graduation cap */}
      <Float dy={10} rotate={-4} duration={3400} style={at(6, 60)}>
        <Svg width={96 * k} height={78 * k} viewBox="0 0 120 96">
          <Path d="M30 44 V66 Q60 84 90 66 V44 L60 58 Z" fill="#2A2B30" />
          <Path d="M8 34 L60 12 L112 34 L60 56 Z" fill={C.ink} />
          <Path d="M60 34 L96 46 V70" stroke="#F2A36B" strokeWidth="3" fill="none" strokeLinecap="round" />
          <Circle cx="96" cy="74" r="6" fill="#F2A36B" />
        </Svg>
      </Float>
      {/* Briefcase */}
      <Float dy={9} rotate={5} duration={3800} delay={600} style={at(236, 54)}>
        <Svg width={74 * k} height={66 * k} viewBox="0 0 90 80">
          <Defs>
            <LinearGradient id={id('case')} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#C8743A" />
              <Stop offset="1" stopColor="#8E4519" />
            </LinearGradient>
          </Defs>
          <Path d="M32 18 V12 Q32 6 38 6 H52 Q58 6 58 12 V18" stroke="#6B3410" strokeWidth="5" fill="none" />
          <Rect x="4" y="18" width="82" height="56" rx="12" fill={`url(#${id('case')})`} />
          <Rect x="4" y="38" width="82" height="5" fill="#7E3E14" opacity="0.6" />
          <Rect x="38" y="33" width="14" height="14" rx="3" fill="#FFD3A8" />
        </Svg>
      </Float>
      {/* Sparkles */}
      <Twinkle delay={0} style={at(40, 26)}><Spark size={18 * k} /></Twinkle>
      <Twinkle delay={700} style={at(268, 22)}><Spark size={14 * k} color="#FFD3A8" /></Twinkle>
      <Twinkle delay={1300} style={at(286, 150)}><Spark size={20 * k} color="#3E8C7D" /></Twinkle>
      <Twinkle delay={400} style={at(20, 168)}><Spark size={12 * k} color="#F2A36B" /></Twinkle>
    </View>
  );
}

// ───────────────────────────── Small scenes ─────────────────────────────

export function TrophyArt({ size = 120 }: { size?: number }) {
  const id = useSvgIds();
  const k = size / 120;
  return (
    <View style={{ width: size, height: size }}>
      <Float dy={6} duration={3000} style={{ position: 'absolute', left: 20 * k, top: 14 * k }}>
        <Svg width={80 * k} height={96 * k} viewBox="0 0 80 96">
          <Defs>
            <LinearGradient id={id('gold')} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFD983" />
              <Stop offset="1" stopColor="#D48B1E" />
            </LinearGradient>
          </Defs>
          <Path d="M14 12 H4 Q4 34 22 38 M66 12 H76 Q76 34 58 38" stroke="#D48B1E" strokeWidth="5" fill="none" strokeLinecap="round" />
          <Path d="M14 6 H66 V30 Q66 56 40 58 Q14 56 14 30 Z" fill={`url(#${id('gold')})`} />
          <Rect x="34" y="58" width="12" height="16" fill="#D48B1E" />
          <Rect x="20" y="74" width="40" height="12" rx="4" fill={C.ink} />
          <Path d="M28 16 Q30 34 40 40" stroke="#FFF2CC" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.7" />
        </Svg>
      </Float>
      <Twinkle style={{ position: 'absolute', left: 4 * k, top: 6 * k }}><Spark size={16 * k} /></Twinkle>
      <Twinkle delay={600} style={{ position: 'absolute', right: 4 * k, top: 20 * k }}><Spark size={12 * k} color={C.accent} /></Twinkle>
      <Twinkle delay={1100} style={{ position: 'absolute', right: 14 * k, bottom: 10 * k }}><Spark size={14 * k} color={C.placement} /></Twinkle>
    </View>
  );
}

export function RocketArt({ size = 120 }: { size?: number }) {
  const k = size / 120;
  return (
    <View style={{ width: size, height: size }}>
      <Float dy={10} dx={4} duration={2600} style={{ position: 'absolute', left: 26 * k, top: 6 * k }}>
        <Svg width={70 * k} height={104 * k} viewBox="0 0 70 104">
          <Path d="M35 2 Q58 22 54 64 H16 Q12 22 35 2 Z" fill="#F7F4EF" stroke={C.card} strokeWidth="2" />
          <Circle cx="35" cy="34" r="9" fill={C.accent} />
          <Circle cx="35" cy="34" r="4.5" fill="#BFE3DA" />
          <Path d="M16 50 L4 70 L18 66 Z M54 50 L66 70 L52 66 Z" fill={C.placement} />
          <Path d="M24 64 H46 L42 74 H28 Z" fill="#C9C2B7" />
          <Path d="M28 76 Q35 100 42 76 Z" fill="#F2A36B" />
          <Path d="M31 76 Q35 90 39 76 Z" fill="#FFD983" />
        </Svg>
      </Float>
      <Twinkle style={{ position: 'absolute', left: 6 * k, top: 18 * k }}><Spark size={12 * k} /></Twinkle>
      <Twinkle delay={800} style={{ position: 'absolute', right: 8 * k, top: 40 * k }}><Spark size={14 * k} color={C.accent} /></Twinkle>
    </View>
  );
}

export function InboxArt({ size = 120 }: { size?: number }) {
  const k = size / 120;
  return (
    <View style={{ width: size, height: size }}>
      <Float dy={6} duration={3200} style={{ position: 'absolute', left: 14 * k, top: 30 * k }}>
        <Svg width={92 * k} height={70 * k} viewBox="0 0 92 70">
          <Rect x="2" y="6" width="88" height="62" rx="10" fill="#FFFFFF" stroke={C.card} strokeWidth="2" />
          <Path d="M4 12 L46 42 L88 12" stroke={C.placement} strokeWidth="3" fill="none" strokeLinejoin="round" />
        </Svg>
      </Float>
      <Float dy={12} dx={8} rotate={8} duration={2400} delay={300} style={{ position: 'absolute', right: 6 * k, top: 4 * k }}>
        <Svg width={40 * k} height={34 * k} viewBox="0 0 40 34">
          <Path d="M2 16 L38 2 L28 32 L18 20 Z" fill={C.accent} />
          <Path d="M18 20 L38 2" stroke="#BFE3DA" strokeWidth="2" />
        </Svg>
      </Float>
    </View>
  );
}

export function CalendarArt({ size = 110 }: { size?: number }) {
  const k = size / 110;
  return (
    <View style={{ width: size, height: size }}>
      <Float dy={6} duration={3400} style={{ position: 'absolute', left: 14 * k, top: 14 * k }}>
        <Svg width={82 * k} height={82 * k} viewBox="0 0 82 82">
          <Rect x="2" y="8" width="78" height="72" rx="12" fill="#FFFFFF" stroke={C.card} strokeWidth="2" />
          <Rect x="2" y="8" width="78" height="20" rx="10" fill={C.placement} />
          <Rect x="2" y="20" width="78" height="8" fill={C.placement} />
          <Rect x="20" y="2" width="6" height="14" rx="3" fill={C.ink} />
          <Rect x="56" y="2" width="6" height="14" rx="3" fill={C.ink} />
          <G fill={C.shell}>
            {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <Rect key={`${r}${c}`} x={12 + c * 16} y={36 + r * 13} width="10" height="8" rx="2" />))}
          </G>
          <Rect x="44" y="49" width="10" height="8" rx="2" fill={C.accent} />
        </Svg>
      </Float>
      <Twinkle style={{ position: 'absolute', right: 2 * k, top: 4 * k }}><Spark size={14 * k} /></Twinkle>
    </View>
  );
}
