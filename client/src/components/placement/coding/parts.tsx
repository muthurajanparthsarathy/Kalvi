'use client';

/** Small pieces shared by the coding usernames fields and the coding cards. */
import { cx } from '@/lib/format';
import { CODING_META, type CodingPlatform } from '@/lib/coding';

export const MY_CODING_KEY = ['placement', 'me', 'coding'] as const;
export const studentCodingKey = (userId: string) => ['placement', 'registrations', 'coding', userId] as const;
export const HANDLE_RE = /^[A-Za-z0-9_.-]{1,40}$/;

/** The site's two-letter mark on its own colour (identity only — the name is always written next to it). */
export function PlatformMark({ platform, size = 28, muted, className }: { platform: CodingPlatform; size?: number; muted?: boolean; className?: string }) {
  const m = CODING_META[platform];
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 items-center justify-center font-bold', className)}
      style={{ width: size, height: size, borderRadius: Math.round(size / 4), background: muted ? '#E2E0DB' : m.bg, color: muted ? '#45484F' : m.fg, fontSize: size >= 28 ? 11 : 10 }}
    >
      {m.short}
    </span>
  );
}

export const REFRESH_ICON = 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7';
