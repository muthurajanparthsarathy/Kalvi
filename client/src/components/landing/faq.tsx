'use client';

/** Questions that open one at a time (the first open to start), light or dark. */
import { useState } from 'react';
import { cx } from '@/lib/format';

export function Faq({ items, dark, className }: { items: Array<{ q: string; a: string }>; dark?: boolean; className?: string }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <ul className={cx('flex flex-col divide-y', dark ? 'divide-white/10' : 'divide-ink/10', className)}>
      {items.map((it, i) => {
        const on = open === i;
        return (
          <li key={it.q}>
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : i)} className={cx('flex w-full items-center gap-4 py-5 text-left text-[17px] font-semibold tracking-[-.01em] max-[700px]:text-15', dark ? 'text-white' : 'text-ink')}>
              {it.q}
              <span className={cx('ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[18px] font-light leading-none transition-transform duration-300', on && 'rotate-45', dark ? 'border-white/20 text-white/80' : 'border-ink/15 text-ink-2')} aria-hidden="true">
                +
              </span>
            </button>
            <div className="l-acc" data-open={on}>
              <div>
                <p className={cx('max-w-[720px] pb-5 text-15 leading-[1.65]', dark ? 'text-white/65' : 'text-ink-3')}>{it.a}</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
