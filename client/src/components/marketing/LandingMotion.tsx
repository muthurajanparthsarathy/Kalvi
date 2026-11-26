'use client';

import Lenis from 'lenis';
import { animate, motion, useInView, useScroll, useSpring } from 'motion/react';
import { useEffect, useRef } from 'react';
import 'lenis/dist/lenis.css';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number that counts up once it scrolls into view. The server renders the final value. */
export function CountUp({ to, duration = 1.6, className }: { to: number; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -12% 0px' });
  const armed = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    if (!inView) { if (!armed.current) { armed.current = true; el.textContent = '0'; } return; }
    const controls = animate(0, to, { duration, ease: [0.16, 1, 0.3, 1], onUpdate: value => { el.textContent = Math.round(value).toLocaleString('en-IN'); } });
    return () => controls.stop();
  }, [inView, to, duration]);
  return <span ref={ref} className={className}>{to.toLocaleString('en-IN')}</span>;
}

/** Inertia scrolling for the landing page (off for reduced motion). In-page links glide to their section. */
export function useSmoothScroll() {
  useEffect(() => {
    if (reducedMotion()) return;
    const lenis = new Lenis({ duration: 1.1, easing: t => 1 - Math.pow(1 - t, 4), anchors: { offset: -130 }, autoRaf: true });
    return () => lenis.destroy();
  }, []);
}

/** A thin bar under the header that fills as the page is read. */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.3 });
  return <motion.div className="k-scroll-progress" style={{ scaleX }} aria-hidden="true" />;
}
