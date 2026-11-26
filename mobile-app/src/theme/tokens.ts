/**
 * Kalvi's look on the phone — the web app's palette and Instrument Sans: warm paper background, ink text, Placement
 * orange as the module's colour, teal for progress and selection, green for "selected".
 */
import type { Tone } from '@/lib/types';

export const C = {
  bg: '#F5F3EF',
  surface: '#FFFFFF',
  subtle: '#FAF9F7',
  shell: '#EFEDE8',
  line: '#ECEAE5',
  card: '#E4E2DD',
  ink: '#17181B',
  ink2: '#45484F',
  ink3: '#6B6F76',
  ink4: '#8A8E95',
  ink5: '#B5B3AE',
  placement: '#B5602A',
  placementDeep: '#7E3E14',
  placementSoft: '#F6E7DB',
  accent: '#1D5D52',
  accentInk: '#154A41',
  accentWash: '#E5F0EC',
  ok: '#2F7A4D',
  okWash: '#E6F3EB',
  warn: '#B26B00',
  warnWash: '#FBF0DE',
  danger: '#B42318',
  dangerWash: '#FCECE9',
  night: '#1A1512',
  white: '#FFFFFF',
} as const;

export const F = {
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
} as const;

export const R = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

/** A soft lift, the same on both platforms. */
export const lift = (level: 1 | 2 | 3 = 1) => ({
  shadowColor: '#2A1D12',
  shadowOpacity: [0.05, 0.08, 0.14][level - 1],
  shadowRadius: [6, 14, 26][level - 1],
  shadowOffset: { width: 0, height: [2, 6, 12][level - 1]! },
  elevation: [1, 3, 8][level - 1],
});

export const TONE: Record<Tone, { fg: string; bg: string; dot: string }> = {
  ok: { fg: C.ok, bg: C.okWash, dot: C.ok },
  warn: { fg: '#8A5200', bg: C.warnWash, dot: C.warn },
  danger: { fg: C.danger, bg: C.dangerWash, dot: C.danger },
  progress: { fg: C.accentInk, bg: C.accentWash, dot: C.accent },
  neutral: { fg: C.ink3, bg: C.shell, dot: C.ink5 },
};

/** A company's monogram colours, picked from its name so each company keeps its own. */
const PAIRS: [string, string][] = [
  ['#B5602A', '#7E3E14'],
  ['#1D5D52', '#0F3A33'],
  ['#4A58B8', '#2E3A86'],
  ['#2C7A8A', '#174F5B'],
  ['#A0436F', '#6E2649'],
  ['#7A5BB0', '#4E3780'],
  ['#5D7A2E', '#3B5118'],
];
export const companyColors = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PAIRS[h % PAIRS.length]!;
};
