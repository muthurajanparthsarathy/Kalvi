'use client';

/**
 * A person's profile photo; without one (or if it fails to load) a vector bust on a soft tone picked from their name,
 * so every row still has a face-shaped mark. The tones match the company avatars.
 */
import { useState } from 'react';
import { cx } from '@/lib/format';

const TONES = [
  { bg: '#efece6', fg: '#a39885' }, // stone
  { bg: '#e8efea', fg: '#86a592' }, // sage
  { bg: '#e8edf2', fg: '#8aa0b3' }, // slate
  { bg: '#f3e9e2', fg: '#c09a80' }, // clay
] as const;

export function PersonPhoto({ name, src, size = 30, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size };
  if (src && !broken)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} className={cx('shrink-0 rounded-full bg-shell object-cover shadow-[0_0_0_1px_rgb(23_24_27/.08)]', className)} style={box} />
    );
  const tone = TONES[Array.from(name).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TONES.length]!;
  return (
    <span aria-hidden="true" className={cx('inline-flex shrink-0 overflow-hidden rounded-full shadow-[inset_0_0_0_1px_rgb(23_24_27/.05)]', className)} style={{ ...box, background: tone.bg }}>
      <svg viewBox="0 0 40 40" width={size} height={size} fill={tone.fg}>
        <circle cx="20" cy="15.5" r="7" />
        <path d="M5.5 41c.6-8.6 6.8-14.2 14.5-14.2S33.9 32.4 34.5 41z" opacity=".85" />
      </svg>
    </span>
  );
}
