import type { ReactNode } from 'react';
import { cx } from '@/lib/format';

/** Public pages (sign-in, invites, email-link flows): shell background, header mark, centered card. */
export function PublicFrame({ mark, title, subtitle, right, children, width = 440 }: { mark?: { initials: string; color: string }; title: string; subtitle?: string; right?: ReactNode; children: ReactNode; width?: number }) {
  return (
    <div className="flex min-h-[var(--app-h)] flex-col bg-shell">
      <header className="flex h-16 items-center gap-3 px-8 max-[600px]:px-4">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-8 text-115 font-semibold text-white" style={{ background: mark?.color ?? '#17181B' }}>
          {mark?.initials ?? 'K'}
        </span>
        <span className="flex flex-col leading-tight">
          <b className="font-semibold">{title}</b>
          {subtitle && <span className="text-12 text-ink-3">{subtitle}</span>}
        </span>
        {right && <span className="ml-auto">{right}</span>}
      </header>
      <main className="flex flex-1 justify-center px-4 pb-16 pt-6">
        <div className="flex w-full flex-col gap-[18px]" style={{ maxWidth: width }}>
          {children}
        </div>
      </main>
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('flex animate-fade flex-col gap-5 rounded-14 border border-card bg-white p-8 max-[600px]:p-5', className)}>{children}</section>;
}
