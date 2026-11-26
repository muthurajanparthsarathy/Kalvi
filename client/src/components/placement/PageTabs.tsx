'use client';

/** Page tabs with icons and counts; the ink underline glides to the active tab (Companies, drive workspace). */
import { useLayoutEffect, useRef, useState } from 'react';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import styles from './PageTabs.module.css';

export type PageTab<T extends string> = { value: T; label: string; icon: IconName; count?: number };

export function PageTabs<T extends string>({ label, value, onChange, items, className }: { label: string; value: T; onChange: (t: T) => void; items: Array<PageTab<T>>; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (on) setBar({ x: on.offsetLeft, w: on.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);
  return (
    <div ref={root} role="tablist" aria-label={label} className={cx(styles.tabs, className)}>
      {bar && <span className={styles.indicator} style={{ width: bar.w, transform: `translateX(${bar.x}px)` }} aria-hidden="true" />}
      {items.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} className={cx(styles.tab, value === t.value && styles.on)}>
          <Icon name={t.icon} size={15} />
          {t.label}
          {t.count !== undefined && <span className={styles.count}>{fmt.int(t.count)}</span>}
        </button>
      ))}
    </div>
  );
}
