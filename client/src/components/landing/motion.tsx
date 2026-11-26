'use client';

/**
 * Scroll and pointer motion for the landing pages, with no library: reveal-on-scroll (one element or a staggered
 * group), word-by-word headlines, parallax, counting numbers, marquees, a page progress bar, sticky scroll scenes,
 * a cursor spotlight and tilting cards. Every effect is off when the visitor prefers reduced motion.
 */
import { Children, Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { cx } from '@/lib/format';

type Tag = 'div' | 'section' | 'span' | 'p' | 'li' | 'ul' | 'article' | 'figure' | 'h1' | 'h2' | 'h3';
export type RevealVariant = 'up' | 'fade' | 'scale' | 'blur' | 'left' | 'right' | 'flip';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Whether an element has scrolled into view (once, unless `once: false`). */
export function useInView<T extends Element>(opts: { threshold?: number; rootMargin?: string; once?: boolean } = {}) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  const { threshold = 0.15, rootMargin = '0px 0px -8% 0px', once = true } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e!.isIntersecting) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) setInView(false);
      },
      { threshold, rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold, rootMargin, once]);
  return [ref, inView] as const;
}

/** One element that fades / slides in when scrolled to. */
export function Reveal({ children, as = 'div', className, variant = 'up', delay = 0, duration = 800, once = true, threshold, style }: { children?: ReactNode; as?: Tag; className?: string; variant?: RevealVariant; delay?: number; duration?: number; once?: boolean; threshold?: number; style?: CSSProperties }) {
  const [ref, inView] = useInView<HTMLElement>({ once, threshold });
  const T = as;
  return (
    <T ref={ref as never} data-v={variant} className={cx('lr', inView && 'lr-in', className)} style={{ ...style, transitionDelay: `${delay}ms`, transitionDuration: `${duration}ms` }}>
      {children}
    </T>
  );
}

/** Each child reveals a beat after the one before. */
export function Stagger({ children, className, step = 90, start = 0, variant = 'up', as = 'div', item = 'div' }: { children: ReactNode; className?: string; step?: number; start?: number; variant?: RevealVariant; as?: Tag; item?: Tag }) {
  const T = as;
  return (
    <T className={className}>
      {Children.map(children, (c, i) =>
        c == null || c === false ? null : (
          <Reveal as={item} variant={variant} delay={start + i * step}>
            {c}
          </Reveal>
        ),
      )}
    </T>
  );
}

/**
 * A headline whose words rise one after another. `gradient` paints the line with a gradient: each word carries its
 * own slice (background sized to the whole line, positioned per word) so the colour runs continuously across them.
 */
export function SplitWords({ text, className, delay = 0, step = 70, as = 'span', gradient }: { text: string; className?: string; delay?: number; step?: number; as?: Tag; gradient?: string }) {
  const [ref, inView] = useInView<HTMLElement>({ threshold: 0.2 });
  const T = as;
  const words = text.split(' ');
  const slice = (i: number): CSSProperties => (gradient ? { backgroundImage: gradient, backgroundSize: `${words.length * 100}% 100%`, backgroundPosition: `${(i / Math.max(words.length - 1, 1)) * 100}% 0` } : {});
  return (
    <T ref={ref as never} className={className} aria-label={text}>
      {words.map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="lw-clip" aria-hidden="true">
            <span className={cx('lw', gradient && 'l-text-clip', inView && 'lw-in')} style={{ animationDelay: `${delay + i * step}ms`, ...slice(i) }}>
              {w}
            </span>
          </span>
        </Fragment>
      ))}
    </T>
  );
}

/** How far an element has scrolled through the viewport: 0 as its top reaches the top, 1 as its bottom reaches the bottom. */
export function useScrollProgress<T extends HTMLElement>(ref: RefObject<T | null>) {
  const [p, setP] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      const v = total > 0 ? -r.top / total : r.top < 0 ? 1 : 0;
      setP(Math.min(1, Math.max(0, v)));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(calc);
    };
    calc();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref]);
  return p;
}

/** A tall sticky scene split into `n` steps: which step is on, and how far through it. */
export function useScrollSteps<T extends HTMLElement>(ref: RefObject<T | null>, n: number) {
  const p = useScrollProgress(ref);
  const active = Math.min(n - 1, Math.floor(p * n));
  return { progress: p, active, within: Math.min(1, Math.max(0, p * n - active)) };
}

/** Drifts slower (or faster) than the page as it scrolls. */
export function Parallax({ children, speed = 0.18, className, style }: { children: ReactNode; speed?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [y, setY] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      setY(-(r.top + r.height / 2 - window.innerHeight / 2) * speed);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(calc);
    };
    calc();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [speed, reduced]);
  return (
    <div ref={ref} className={className} style={{ ...style, transform: `translate3d(0, ${y.toFixed(1)}px, 0)`, willChange: 'transform' }}>
      {children}
    </div>
  );
}

/** A number that counts up when it scrolls into view. */
export function CountUp({ to, from = 0, duration = 1500, decimals = 0, prefix = '', suffix = '', className, format }: { to: number; from?: number; duration?: number; decimals?: number; prefix?: string; suffix?: string; className?: string; format?: (v: number) => string }) {
  const [ref, inView] = useInView<HTMLSpanElement>({ threshold: 0.5 });
  const [v, setV] = useState(from);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setV(to);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      setV(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, from, duration, reduced]);
  const text = format ? format(v) : v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <span ref={ref} className={className}>
      {prefix}
      {text}
      {suffix}
    </span>
  );
}

/** A strip that scrolls sideways forever (pauses on hover). */
export function Marquee({ children, seconds = 40, reverse, className, gap = 28 }: { children: ReactNode; seconds?: number; reverse?: boolean; className?: string; gap?: number }) {
  const half = (hidden: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={hidden || undefined} style={{ gap, paddingRight: gap }}>
      {children}
    </div>
  );
  return (
    <div className={cx('lmarq', reverse && 'lmarq-rev', className)} style={{ '--lmarq-s': `${seconds}s` } as CSSProperties}>
      <div className="lmarq-track">
        {half(false)}
        {half(true)}
      </div>
    </div>
  );
}

/** A thin bar along the top that fills as the page scrolls. */
export function ScrollProgressBar({ className, color = '#1d5d52' }: { className?: string; color?: string }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0;
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      setP(total > 0 ? h.scrollTop / total : 0);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(calc);
    };
    calc();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return <div aria-hidden="true" className={cx('fixed left-0 top-0 z-[70] h-[3px] origin-left', className)} style={{ width: '100%', transform: `scaleX(${p})`, background: color, transition: 'transform 80ms linear' }} />;
}

/** A soft light that follows the pointer across its parent (the parent needs `relative`). */
export function Spotlight({ color = 'rgba(29, 93, 82, 0.16)', size = 560, className }: { color?: string; size?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el || reduced) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      setPos({ x: e.clientX - r.left, y: e.clientY - r.top });
    };
    const leave = () => setPos(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, [reduced]);
  return <div ref={ref} aria-hidden="true" className={cx('pointer-events-none absolute inset-0 transition-opacity duration-700', className)} style={{ opacity: pos ? 1 : 0, background: pos ? `radial-gradient(${size}px circle at ${pos.x}px ${pos.y}px, ${color}, transparent 62%)` : undefined }} />;
}

/** A card that tilts toward the pointer. */
export function TiltCard({ children, className, max = 7, style }: { children: ReactNode; className?: string; max?: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState<string>('');
  const reduced = useReducedMotion();
  return (
    <div
      ref={ref}
      className={cx('l-tilt', className)}
      style={{ ...style, transform: t || undefined }}
      onPointerMove={(e) => {
        if (reduced || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        setT(`perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) translateZ(0)`);
      }}
      onPointerLeave={() => setT('')}
    >
      {children}
    </div>
  );
}

/** A frame that turns its mock's animations on when it scrolls into view (adds `.on`). */
export function Animate({ children, className, as = 'div', threshold = 0.35, style }: { children: ReactNode; className?: string; as?: Tag; threshold?: number; style?: CSSProperties }) {
  const [ref, inView] = useInView<HTMLElement>({ threshold });
  const T = as;
  return (
    <T ref={ref as never} className={cx(className, inView && 'on')} style={style}>
      {children}
    </T>
  );
}
