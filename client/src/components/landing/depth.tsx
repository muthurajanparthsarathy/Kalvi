'use client';

/**
 * 3D motion for the landing pages, CSS transforms and one canvas — no library: a spinning cube of modules, a ring
 * carousel that turns as you scroll, a dotted globe with flight arcs, a screen that rises out of the page, slogans
 * whose words light up as you scroll, cards that flip, an exploded stack of layers (the core and its modules), an
 * isometric campus whose buildings rise, a pinned horizontal gallery and a pointer-driven 3D scene. Everything stays
 * still when the visitor prefers reduced motion.
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { useInView, useReducedMotion, useScrollProgress } from './motion';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/** 0 → 1 while an element travels from just below the viewport to `end` (a fraction of the viewport from the top). */
export function useEnterProgress<T extends HTMLElement>(end = 0.3) {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const top = el.getBoundingClientRect().top;
      const vh = window.innerHeight;
      setP(clamp((vh - top) / (vh - vh * end)));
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
  }, [end]);
  return [ref, p] as const;
}

/** 0 → 1 over an element's whole pass: its top entering at the bottom to its bottom leaving at the top. */
export function usePassProgress<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      setP(clamp((vh - r.top) / (vh + r.height)));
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
  }, []);
  return [ref, p] as const;
}

function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const f = () => setOn(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [query]);
  return on;
}

/* ────────────────────────────── Cube ────────────────────────────── */

export type Face = { label: string; sub?: string; color: string; ink?: string };
const FACE_TURN = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];

/** A cube with a module on each face: it spins on its own, and scrolling turns it further. */
export function ModuleCube({ faces, size = 240, className, faceClass, seconds = 22 }: { faces: Face[]; size?: number; className?: string; faceClass?: string; seconds?: number }) {
  const [ref, p] = usePassProgress<HTMLDivElement>();
  const reduced = useReducedMotion();
  const half = size / 2;
  return (
    <div ref={ref} className={cx('relative', className)} style={{ width: size, height: size, perspective: size * 4.5 }}>
      <div className="h-full w-full [transform-style:preserve-3d]" style={{ transform: reduced ? 'rotateX(-20deg) rotateY(-30deg)' : `rotateX(${-24 + p * 30}deg) rotateY(${p * 220}deg)`, transition: 'transform 120ms linear' }}>
        <div className="l-cube h-full w-full [transform-style:preserve-3d]" style={{ '--l-dur': `${seconds}s` } as CSSProperties}>
          {faces.slice(0, 6).map((f, i) => (
            <div key={f.label} className={cx('absolute inset-0 flex flex-col items-center justify-center gap-1 text-center', faceClass)} style={{ transform: `${FACE_TURN[i]} translateZ(${half}px)`, background: f.color, color: f.ink ?? '#fff' }}>
              <b className="text-[22px] font-bold leading-tight tracking-[-.02em]">{f.label}</b>
              {f.sub && <span className="px-4 text-12 opacity-80">{f.sub}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Ring carousel ─────────────────────────── */

/** Cards on a ring in 3D; the ring drifts on its own and turns as the section scrolls past. */
export function Carousel3D({ items, radius = 440, card = { w: 250, h: 320 }, className, tilt = -8 }: { items: ReactNode[]; radius?: number; card?: { w: number; h: number }; className?: string; tilt?: number }) {
  const [ref, p] = usePassProgress<HTMLDivElement>();
  const reduced = useReducedMotion();
  const small = useMedia('(max-width: 700px)');
  const r = small ? radius * 0.55 : radius;
  const w = small ? card.w * 0.75 : card.w;
  const h = small ? card.h * 0.75 : card.h;
  const step = 360 / items.length;
  return (
    <div ref={ref} className={cx('relative flex items-center justify-center', className)} style={{ height: Math.round(h * 1.55 + 60), perspective: 2200 }}>
      <div className="relative [transform-style:preserve-3d]" style={{ width: w, height: h, transform: `rotateX(${tilt}deg) rotateY(${reduced ? 0 : -p * 300}deg)`, transition: 'transform 120ms linear' }}>
        <div className="l-ring-spin absolute inset-0 [transform-style:preserve-3d]">
          {items.map((it, i) => (
            <div key={i} className="absolute inset-0 [backface-visibility:hidden]" style={{ transform: `rotateY(${i * step}deg) translateZ(${r}px)` }}>
              {it}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Dotted globe ─────────────────────────── */

/**
 * A dotted sphere that turns, with arcs flying between points and a light travelling each arc. Follows the pointer
 * a little; pauses when off screen; draws one still frame for reduced motion.
 */
export function ParticleGlobe({ size = 520, points = 1100, color = [124, 156, 255], accent = [34, 211, 238], arcs = 9, className }: { size?: number; points?: number; color?: [number, number, number]; accent?: [number, number, number]; arcs?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  // Colours as strings so the effect doesn't restart on every parent render.
  const ck = color.join(',');
  const ak = accent.join(',');
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0;
    const fit = () => {
      W = cv.clientWidth;
      cv.width = W * dpr;
      cv.height = W * dpr;
    };
    fit();
    // Fibonacci sphere.
    const pts: Array<[number, number, number]> = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < points; i++) {
      const y = 1 - (i / (points - 1)) * 2;
      const rr = Math.sqrt(1 - y * y);
      const t = golden * i;
      pts.push([Math.cos(t) * rr, y, Math.sin(t) * rr]);
    }
    // Arcs between fixed pairs (seeded so they don't jump between renders).
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const pairs = Array.from({ length: arcs }, () => [pts[Math.floor(rnd() * points)]!, pts[Math.floor(rnd() * points)]!, rnd()] as const);

    let rotY = 0.6;
    let tiltX = 0.38;
    let targetTilt = 0.38;
    let speed = 0.0032;
    let targetSpeed = 0.0032;
    let raf = 0;
    let visible = true;
    let t0 = performance.now();

    const project = (v: readonly [number, number, number], R: number, cx0: number) => {
      const [x, y, z] = v;
      const cy = Math.cos(rotY), sy = Math.sin(rotY);
      const x1 = x * cy + z * sy;
      const z1 = -x * sy + z * cy;
      const cx = Math.cos(tiltX), sx = Math.sin(tiltX);
      const y2 = y * cx - z1 * sx;
      const z2 = y * sx + z1 * cx;
      const persp = 3.2 / (3.2 - z2);
      return { x: cx0 + x1 * R * persp, y: cx0 + y2 * R * persp, z: z2, s: persp };
    };

    const slerp = (a: readonly [number, number, number], b: readonly [number, number, number], t: number, lift: number): [number, number, number] => {
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
      const len = Math.hypot(x, y, z) || 1;
      const k = (1 + lift * Math.sin(Math.PI * t)) / len;
      return [x * k, y * k, z * k];
    };

    const draw = (now: number) => {
      const S = W * dpr;
      ctx.clearRect(0, 0, S, S);
      const R = S * 0.38;
      const c = S / 2;
      // Glow behind.
      const g = ctx.createRadialGradient(c, c, R * 0.2, c, c, R * 1.35);
      g.addColorStop(0, `rgba(${ck},0.16)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (const v of pts) {
        const q = project(v, R, c);
        const depth = (q.z + 1) / 2;
        ctx.fillStyle = `rgba(${ck},${0.08 + depth * 0.85})`;
        ctx.beginPath();
        ctx.arc(q.x, q.y, (0.6 + depth * 1.1) * dpr * q.s, 0, Math.PI * 2);
        ctx.fill();
      }
      const time = (now - t0) / 1000;
      for (const [a, b, off] of pairs) {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= 28; i++) {
          const q = project(slerp(a, b, i / 28, 0.35), R, c);
          if (q.z < -0.15) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(q.x, q.y);
            started = true;
          } else ctx.lineTo(q.x, q.y);
        }
        ctx.strokeStyle = `rgba(${ak},0.45)`;
        ctx.lineWidth = 1.1 * dpr;
        ctx.stroke();
        const f = (time * 0.22 + off) % 1;
        const q = project(slerp(a, b, f, 0.35), R, c);
        if (q.z > -0.15) {
          ctx.fillStyle = `rgba(${ak},1)`;
          ctx.shadowColor = `rgba(${ak},1)`;
          ctx.shadowBlur = 12 * dpr;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 2.4 * dpr, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
    };

    const loop = (now: number) => {
      raf = 0;
      speed += (targetSpeed - speed) * 0.05;
      tiltX += (targetTilt - tiltX) * 0.05;
      rotY += speed;
      draw(now);
      if (visible) raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      targetSpeed = 0.0032 + nx * 0.012;
      targetTilt = 0.38 + ny * 0.5;
    };
    const onLeave = () => {
      targetSpeed = 0.0032;
      targetTilt = 0.38;
    };
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible && !reduced && !raf) {
        t0 = performance.now() - 1000;
        raf = requestAnimationFrame(loop);
      }
    });
    const ro = new ResizeObserver(() => {
      fit();
      if (reduced) draw(performance.now());
    });
    ro.observe(cv);
    if (reduced) draw(performance.now());
    else {
      io.observe(cv);
      cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerleave', onLeave);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerleave', onLeave);
    };
  }, [points, arcs, ck, ak, reduced]);
  return <canvas ref={canvas} className={cx('block aspect-square w-full', className)} style={{ maxWidth: size }} aria-hidden="true" />;
}

/* ─────────────────────────── Screen rising ─────────────────────────── */

/** Lies tilted back into the page, then rises flat and full-size as it scrolls up — the "screen reveal". */
export function TiltOnScroll({ children, className, from = 30, scaleFrom = 0.84 }: { children: ReactNode; className?: string; from?: number; scaleFrom?: number }) {
  const [ref, p] = useEnterProgress<HTMLDivElement>(0.25);
  const reduced = useReducedMotion();
  const e = reduced ? 1 : easeOut(p);
  return (
    <div ref={ref} className={className} style={{ perspective: 1500 }}>
      <div style={{ transform: `rotateX(${from * (1 - e)}deg) scale(${scaleFrom + (1 - scaleFrom) * e})`, transformOrigin: 'center top', opacity: 0.35 + 0.65 * e, transition: 'transform 90ms linear, opacity 90ms linear', willChange: 'transform' }}>{children}</div>
    </div>
  );
}

/* ─────────────────────────── Slogan lighting ─────────────────────────── */

/**
 * A pinned slogan whose words light up one by one as you scroll. Mark accent words with *stars*: they light in the
 * accent colour. `/` starts a new line.
 */
export function ScrollSlogan({ text, className, dim, lit, accent, vh = 240, eyebrow }: { text: string; className?: string; dim: string; lit: string; accent: string; vh?: number; eyebrow?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const p = useScrollProgress(ref);
  const reduced = useReducedMotion();
  const tokens = text.split(' ');
  const words = tokens.filter((t) => t !== '/').length;
  let n = -1;
  return (
    <section ref={ref} className="relative" style={{ height: `${vh}vh` }}>
      <div className="sticky top-0 flex h-screen items-center">
        <div className="mx-auto w-full max-w-[1200px] px-6 max-[700px]:px-4">
          {eyebrow}
          <p className={className}>
            {tokens.map((t, i) => {
              if (t === '/') return <br key={i} />;
              n++;
              const star = t.startsWith('*');
              const word = t.replace(/\*/g, '');
              const on = reduced || p * (words + 1.5) > n + 1;
              return (
                <Fragment key={i}>
                  <span className="inline-block transition-[color,transform,filter] duration-500" style={{ color: on ? (star ? accent : lit) : dim, transform: on ? 'none' : 'translateY(6px)', filter: on ? 'none' : 'blur(1.5px)' }}>
                    {word}
                  </span>{' '}
                </Fragment>
              );
            })}
          </p>
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────── Flip card ─────────────────────────── */

/** A card that turns over on hover (or tap) to show its back. */
export function FlipCard({ front, back, className, height = 280 }: { front: ReactNode; back: ReactNode; className?: string; height?: number }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" aria-pressed={on} onClick={() => setOn((v) => !v)} className={cx('l-flip block w-full text-left', className)} style={{ height }}>
      <span className={cx('l-flip-inner', on && 'is-on')}>
        <span className="l-flip-face">{front}</span>
        <span className="l-flip-face l-flip-back">{back}</span>
      </span>
    </button>
  );
}

/* ─────────────────────────── Exploded stack ─────────────────────────── */

export type Layer = { label: string; sub: string; color: string; ink?: string };

/**
 * Layers lying flat in isometric view, pressed together at first, pulling apart as you scroll — the common core at
 * the bottom and the modules above it — with a label for each layer on the side.
 */
export function ExplodedStack({ layers, dark, className, vh = 220 }: { layers: Layer[]; dark?: boolean; className?: string; vh?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(ref);
  const reduced = useReducedMotion();
  const small = useMedia('(max-width: 800px)');
  const e = reduced ? 1 : easeOut(clamp(p * 1.25));
  const tile = small ? 190 : 300;
  // Whole pixels: fractional sizes serialise differently on the server and in the browser and break hydration.
  const gap = Math.round(10 + e * (small ? 46 : 78));
  const total = Math.round((layers.length - 1) * gap * 0.848);
  return (
    <div ref={ref} className={cx('relative', className)} style={{ height: `${vh}vh` }}>
      <div className="sticky top-0 flex h-screen items-center justify-center overflow-hidden">
        <div className="relative flex items-center gap-16 max-[800px]:gap-4">
          <div className="relative" style={{ width: tile * 1.5, height: Math.round(tile * 1.1) + total }}>
            <div className="absolute left-1/2 [transform-style:preserve-3d]" style={{ bottom: tile * 0.25, width: tile, height: tile, marginLeft: -tile / 2, transform: 'rotateX(58deg) rotateZ(-45deg)' }}>
              {layers.map((l, i) => (
                <div
                  key={l.label}
                  className="absolute inset-0 flex items-end justify-start rounded-[18px] p-4"
                  style={{
                    transform: `translateZ(${i * gap}px)`,
                    background: l.color,
                    color: l.ink ?? '#fff',
                    boxShadow: `0 0 0 1px ${dark ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.08)'}, 8px 8px 0 ${dark ? 'rgba(0,0,0,.45)' : 'rgba(23,24,27,.12)'}`,
                    transition: 'transform 90ms linear',
                    opacity: i === 0 ? 1 : 0.94,
                  }}
                >
                  <b className="text-[15px] font-bold tracking-[-.01em]">{l.label}</b>
                </div>
              ))}
            </div>
          </div>
          <ol className="flex flex-col-reverse gap-3 max-[800px]:hidden">
            {layers.map((l, i) => (
              <li key={l.label} className="flex items-center gap-3 transition-opacity duration-500" style={{ opacity: reduced || e > i / layers.length ? 1 : 0.25 }}>
                <span className="h-3 w-3 shrink-0 rounded-[4px]" style={{ background: l.color }} aria-hidden="true" />
                <span className="flex flex-col leading-tight">
                  <b className={cx('text-15 font-semibold', dark ? 'text-white' : 'text-ink')}>{l.label}</b>
                  <span className={cx('text-13', dark ? 'text-white/55' : 'text-ink-3')}>{l.sub}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Isometric campus ─────────────────────────── */

export type Block = { x: number; y: number; w: number; d: number; h: number; color: string; label?: string };
const shade = (c: string, k: number) => `color-mix(in oklab, ${c} ${100 - k}%, #000)`;

/** An isometric plot whose buildings rise one after another when it scrolls into view. Units are pixels on the plot. */
export function IsoCampus({ blocks, plot = { w: 420, d: 420 }, ground = '#e9e4f7', className, scale = 1 }: { blocks: Block[]; plot?: { w: number; d: number }; ground?: string; className?: string; scale?: number }) {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.25 });
  const reduced = useReducedMotion();
  const up = inView || reduced;
  return (
    <div ref={ref} className={cx('relative flex items-center justify-center', className)} style={{ height: plot.d * 1.05 * scale }}>
      <div className="relative [transform-style:preserve-3d]" style={{ width: plot.w, height: plot.d, transform: `scale(${scale}) rotateX(58deg) rotateZ(-45deg)` }}>
        <div className="absolute inset-0 rounded-[28px]" style={{ background: ground, boxShadow: `0 0 0 1px ${shade(ground, 8)}, 14px 14px 0 ${shade(ground, 14)}` }} />
        {blocks.map((b, i) => (
          <div
            key={i}
            className="absolute [transform-style:preserve-3d]"
            style={{ left: b.x, top: b.y, width: b.w, height: b.d, transform: `scale3d(1, 1, ${up ? 1 : 0.02})`, transition: `transform 900ms cubic-bezier(.2,.9,.25,1.25) ${150 + i * 120}ms` }}
          >
            {/* top */}
            <div className="absolute inset-0 flex items-center justify-center rounded-[3px] text-center" style={{ background: b.color, transform: `translateZ(${b.h}px)` }}>
              {b.label && <span className="px-1 text-[11px] font-bold leading-tight text-white [text-shadow:0_1px_0_rgba(0,0,0,.18)]">{b.label}</span>}
            </div>
            {/* front (south) */}
            <div className="absolute left-0" style={{ top: b.d, width: b.w, height: b.h, background: shade(b.color, 14), transformOrigin: 'top', transform: 'rotateX(90deg)' }} />
            {/* right (east) */}
            <div className="absolute top-0" style={{ left: b.w, width: b.h, height: b.d, background: shade(b.color, 28), transformOrigin: 'left', transform: 'rotateY(-90deg)' }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── Pinned horizontal gallery ─────────────────────────── */

/** On wide screens the section pins and its panels slide sideways as you scroll down; on phones they stack. */
export function HorizontalScroll({ children, className, trackClass }: { children: ReactNode; className?: string; trackClass?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(ref);
  const wide = useMedia('(min-width: 900px)');
  const [span, setSpan] = useState(0);
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    const ro = new ResizeObserver(() => setSpan(Math.max(0, t.scrollWidth - window.innerWidth)));
    ro.observe(t);
    return () => ro.disconnect();
  }, [wide]);
  return (
    <div ref={ref} className={cx('relative', className)} style={wide ? { height: `calc(100vh + ${span}px)` } : undefined}>
      <div className={wide ? 'sticky top-0 flex h-screen items-center overflow-hidden' : ''}>
        <div ref={track} className={cx(wide ? 'flex w-max gap-6 px-[6vw]' : 'flex flex-col gap-5 px-4', trackClass)} style={wide ? { transform: `translate3d(${-p * span}px, 0, 0)`, willChange: 'transform' } : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Pointer scene ─────────────────────────── */

/** A 3D stage that leans toward the pointer; put `Depth` layers inside to float them at different distances. */
export function Scene3D({ children, className, max = 10, style }: { children: ReactNode; className?: string; max?: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [rot, setRot] = useState({ x: 0, y: 0 });
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const on = (e: PointerEvent) => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      setRot({ x: -ny * max, y: nx * max * 1.4 });
    };
    window.addEventListener('pointermove', on, { passive: true });
    return () => window.removeEventListener('pointermove', on);
  }, [max, reduced]);
  return (
    <div ref={ref} className={className} style={{ perspective: 1400, ...style }}>
      <div className="relative h-full w-full [transform-style:preserve-3d]" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`, transition: 'transform 600ms cubic-bezier(.2,.7,.2,1)' }}>
        {children}
      </div>
    </div>
  );
}

export function Depth({ z, children, className, style }: { z: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx('absolute [transform-style:preserve-3d]', className)} style={{ ...style, transform: `translateZ(${z}px) ${style?.transform ?? ''}` }}>
      {children}
    </div>
  );
}

/** Extruded headline: stacked copies behind the text give it depth; it leans with the pointer. */
export function Extrude({ children, className, layers = 10, color = 'rgba(0,0,0,.12)', step = 1.2 }: { children: ReactNode; className?: string; layers?: number; color?: string; step?: number }) {
  const shadow = Array.from({ length: layers }, (_, i) => `${(i + 1) * step}px ${(i + 1) * step}px 0 ${color}`).join(', ');
  return (
    <span className={className} style={{ textShadow: shadow }}>
      {children}
    </span>
  );
}
