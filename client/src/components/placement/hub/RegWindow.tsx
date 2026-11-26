'use client';

/** Registration window banner + completion meter (student registration page and My placement). */
import { useEffect, useState } from 'react';
import { Notice } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { completionColor, STEPS, type Completion, type RegWindow } from '@/lib/placementHub';
import { useMe } from '@/lib/session';

/** "2 days left" / "5 hours left" / "40 minutes left". */
export function timeLeft(until: string, now: string | Date) {
  const ms = new Date(until).getTime() - new Date(now).getTime();
  if (ms <= 0) return 'closing now';
  const h = ms / 3_600_000;
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${Math.floor(h)} hour${Math.floor(h) === 1 ? '' : 's'} left`;
  return `${Math.max(1, Math.round(ms / 60_000))} minutes left`;
}

/** Re-fetch right when the window opens or closes, so Start / Edit switch on and off on time (even in a background tab). */
export function useWindowFlip(w: Pick<RegWindow, 'opensAt' | 'closesAt'> | null | undefined, refetch: () => unknown) {
  const opens = w?.opensAt ?? null;
  const closes = w?.closesAt ?? null;
  useEffect(() => {
    const now = Date.now();
    const next = [opens, closes]
      .map((x) => (x ? new Date(x).getTime() : NaN))
      .filter((t) => t > now)
      .sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const id = setTimeout(() => void refetch(), Math.min(next - now + 1500, 2_000_000_000));
    return () => clearTimeout(id);
  }, [opens, closes, refetch]);
}

/** Open → when it closes; otherwise why the registration is read-only. */
export function RegWindowNotice({ window: w, reason, className }: { window: RegWindow; reason: string | null; className?: string }) {
  const { data: me } = useMe();
  if (w.state === 'OPEN' && w.closesAt) {
    return (
      <Notice tone="ok" className={className}>
        <b className="font-semibold">Registration is open until {fmt.dayTime(w.closesAt)}</b>
        {me ? ` · ${timeLeft(w.closesAt, me.now)}` : ''}. Fill in or update your details before then — after that it’s read-only.
      </Notice>
    );
  }
  return (
    <Notice tone={w.state === 'SCHEDULED' ? 'info' : 'warn'} className={className}>
      <b className="font-semibold">{w.state === 'SCHEDULED' ? 'Registration opens soon.' : 'Registration is closed for changes.'}</b> {reason}
    </Notice>
  );
}

/** "Registration 64% complete" with a bar and what's still missing. */
export function CompletionMeter({ c, className, compact }: { c: Completion; className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const missing = c.items.filter((x) => !x.done);
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <div className="flex items-center gap-3">
        <span className="text-13 font-medium">Registration {c.percent}% complete</span>
        <span className="num ml-auto text-12 text-ink-3">
          {c.done} of {c.total}
        </span>
        {!compact && missing.length > 0 && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 text-12 text-link hover:underline">
            {open ? 'Hide' : 'What’s missing'}
            <Icon name="chevDown" size={12} className={cx('transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>
      <span className="flex h-2 w-full overflow-hidden rounded-full bg-shell" role="progressbar" aria-valuenow={c.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Registration completion">
        <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${c.percent}%`, background: completionColor(c.percent) }} />
      </span>
      {open && missing.length > 0 && (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-10 bg-subtle px-3 py-2 text-12 text-ink-2 max-[600px]:grid-cols-1">
          {missing.map((x) => (
            <li key={x.label} className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden />
              {x.label}
              <span className="text-ink-4">· step {x.step} {STEPS[x.step - 1]?.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
