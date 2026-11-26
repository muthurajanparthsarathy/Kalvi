'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A number that counts up to its value (the sign-in dashboard's counters): from 0 when it first shows, then from the
 * number it showed to the new one whenever the value changes (a filter, say) — easing out, so it slows as it lands.
 * Someone who asks their device for less motion sees the number straight away. Written the Indian way (1,00,000).
 */
export function CountUp({ value, duration = 1200, delay = 0 }: { value: number; duration?: number; delay?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = from.current;
    const begin = performance.now() + delay;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - begin) / duration));
      const v = Math.round(start + (value - start) * (1 - Math.pow(1 - p, 3)));
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, delay]);
  return <>{shown.toLocaleString('en-IN')}</>;
}
