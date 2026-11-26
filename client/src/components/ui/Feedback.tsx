'use client';

import type { CSSProperties, ReactNode } from 'react';
import { cx } from '@/lib/format';

/** Shimmer placeholder. */
export function Skeleton({ w = '100%', h = 10, round, className, style }: { w?: number | string; h?: number; round?: boolean; className?: string; style?: CSSProperties }) {
  return <span aria-hidden="true" className={cx('skel block', round && 'rounded-full!', className)} style={{ width: w, height: h, ...style }} />;
}

/** Several skeleton lines (page/section loading). */
export function SkeletonLines({ rows = 4, className }: { rows?: number; className?: string }) {
  const widths = ['62%', '48%', '56%', '40%', '52%', '45%'];
  return (
    <div className={cx('flex flex-col gap-3', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} w={widths[i % widths.length]} h={12} />
      ))}
    </div>
  );
}

/** Empty states say what's missing, why it matters, and the one next step. */
export function EmptyState({ title, children, actions, className, compact }: { title: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string; compact?: boolean }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-3 text-center', compact ? 'py-8' : 'py-14', className)}>
      <div className="mb-1 flex gap-1" aria-hidden="true">
        <span className="h-2.5 w-[34px] rounded-[3px] bg-card" />
        <span className="h-2.5 w-[52px] rounded-[3px] bg-card" />
        <span className="h-2.5 w-[34px] rounded-[3px] bg-accent" />
      </div>
      <h3 className="text-15 font-semibold">{title}</h3>
      {children && <p className="max-w-[340px] text-13 text-ink-3">{children}</p>}
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

/** Error panel used by error boundaries and failed queries. */
export function ErrorState({ title = 'Couldn’t load this', message, onRetry }: { title?: string; message?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center" role="alert">
      <h3 className="text-15 font-semibold">{title}</h3>
      {message && <p className="max-w-[360px] text-13 text-ink-3">{message}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-1 h-8 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
          Try again
        </button>
      )}
    </div>
  );
}
