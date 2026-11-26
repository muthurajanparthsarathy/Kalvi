import type { ReactNode } from 'react';
import { cx } from '@/lib/format';

/** Right-side inspector panel (360px) — edit in place, keep context. */
export function Inspector({ label, children, className, width = 360 }: { label: string; children: ReactNode; className?: string; width?: number }) {
  return (
    <aside aria-label={label} className={cx('flex shrink-0 flex-col overflow-y-auto border-l border-line bg-white max-[1100px]:hidden', className)} style={{ width }}>
      {children}
    </aside>
  );
}

export function InspectorSection({ children, className, last }: { children: ReactNode; className?: string; last?: boolean }) {
  return <div className={cx('flex flex-col gap-2 px-5 py-4', !last && 'border-b border-line-soft', className)}>{children}</div>;
}

export function KV({ k, children, kw = 110 }: { k: ReactNode; children: ReactNode; kw?: number }) {
  return (
    <div className="grid gap-1.5 text-13" style={{ gridTemplateColumns: `${kw}px minmax(0,1fr)` }}>
      <span className="text-ink-3">{k}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

/** Vertical stage timeline (person inspector, participation history). */
export function Timeline({ items }: { items: Array<{ label: ReactNode; meta?: ReactNode; state: 'done' | 'current' | 'todo'; tone?: 'neutral' | 'warn' | 'staff' }> }) {
  return (
    <ol className="pl-1">
      {items.map((it, i) => (
        <li key={i} className="relative flex items-start gap-2.5 pb-3 last:pb-0">
          {i < items.length - 1 && <span aria-hidden className="absolute bottom-0 left-[6.5px] top-4 w-px bg-card" />}
          <i
            aria-hidden
            className={cx(
              'z-[1] mt-[3px] h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] bg-white',
              it.state === 'done' && 'border-ink bg-ink',
              it.state === 'current' && 'border-accent shadow-[0_0_0_3px_#E8F1EE]',
              it.state === 'todo' && 'border-control-hover',
            )}
          />
          <div className="flex flex-col text-125 leading-[1.3]">
            <span className={cx(it.state === 'todo' ? 'text-ink-4' : 'text-ink', it.state === 'current' && 'font-semibold')}>{it.label}</span>
            {it.meta && <span className="text-115 text-ink-3">{it.meta}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}
