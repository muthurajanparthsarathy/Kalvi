/** Visual themes — the LMS's own restrained palette (ink, teal accent), plus a few classroom-friendly variants. */
import type { ThemeId } from './types.js';

export type Theme = {
  id: ThemeId;
  name: string;
  background: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentWash: string;
  warm: string;
  warmWash: string;
  codeBg: string;
  codeInk: string;
  series: string[];
};

export const THEMES: Record<ThemeId, Theme> = {
  paper: {
    id: 'paper',
    name: 'Paper',
    background: '#F7F6F3',
    surface: '#FFFFFF',
    ink: '#17181B',
    muted: '#6B6F76',
    line: '#D3D1CB',
    accent: '#1D5D52',
    accentWash: '#E8F1EE',
    warm: '#B4610F',
    warmWash: '#FFF1E2',
    codeBg: '#1B1C20',
    codeInk: '#E9EAEC',
    series: ['#1D5D52', '#2563EB', '#B4610F', '#7A4CC2', '#B3362B', '#2F7A4D'],
  },
  slate: {
    id: 'slate',
    name: 'Slate',
    background: '#16181D',
    surface: '#22252C',
    ink: '#F1F2F4',
    muted: '#A9ADB6',
    line: '#3A3D45',
    accent: '#8FD3BE',
    accentWash: '#1F3A34',
    warm: '#F2B26B',
    warmWash: '#3A2C1D',
    codeBg: '#0E0F12',
    codeInk: '#E9EAEC',
    series: ['#8FD3BE', '#7DB3FF', '#F2B26B', '#C8A6FF', '#FF9D92', '#9BD39A'],
  },
  chalk: {
    id: 'chalk',
    name: 'Chalkboard',
    background: '#1F3B33',
    surface: '#28493F',
    ink: '#F3F1E7',
    muted: '#BFC9C2',
    line: '#4E6E64',
    accent: '#F5D76E',
    accentWash: '#3A4A2E',
    warm: '#F49C7A',
    warmWash: '#4A3A30',
    codeBg: '#152A24',
    codeInk: '#F3F1E7',
    series: ['#F5D76E', '#9FD8F5', '#F49C7A', '#C9E59A', '#E2B6F2', '#FFFFFF'],
  },
  ocean: {
    id: 'ocean',
    name: 'Ocean',
    background: '#EEF4FA',
    surface: '#FFFFFF',
    ink: '#0F2236',
    muted: '#56677A',
    line: '#C6D3E1',
    accent: '#1F6CB0',
    accentWash: '#E1EEFA',
    warm: '#C2410C',
    warmWash: '#FDEBDD',
    codeBg: '#0F2236',
    codeInk: '#E1EEFA',
    series: ['#1F6CB0', '#0E9384', '#C2410C', '#6D3FD1', '#B3362B', '#2F7A4D'],
  },
  contrast: {
    id: 'contrast',
    name: 'High contrast',
    background: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#000000',
    muted: '#333333',
    line: '#000000',
    accent: '#0047AB',
    accentWash: '#DDE8FA',
    warm: '#A63A00',
    warmWash: '#FBE4D6',
    codeBg: '#000000',
    codeInk: '#FFFFFF',
    series: ['#0047AB', '#A63A00', '#006B3C', '#6A0DAD', '#B00020', '#000000'],
  },
};

export const themeOf = (id: string | undefined): Theme => THEMES[(id as ThemeId) in THEMES ? (id as ThemeId) : 'paper'];

/** Font families the renderer asks for. Both sides load the same files under these names (fonts.ts / client FontFace). */
export const FONT = { sans: 'Motion Sans', mono: 'Motion Mono' } as const;
/** Font files, by family and weight — @fontsource packages (OFL-1.1). */
export const FONT_FILES: Array<{ family: string; weight: number; file: string }> = [
  { family: FONT.sans, weight: 400, file: 'instrument-sans-latin-400-normal.woff2' },
  { family: FONT.sans, weight: 500, file: 'instrument-sans-latin-500-normal.woff2' },
  { family: FONT.sans, weight: 600, file: 'instrument-sans-latin-600-normal.woff2' },
  { family: FONT.sans, weight: 700, file: 'instrument-sans-latin-700-normal.woff2' },
  { family: FONT.mono, weight: 400, file: 'jetbrains-mono-latin-400-normal.woff2' },
  { family: FONT.mono, weight: 500, file: 'jetbrains-mono-latin-500-normal.woff2' },
];
