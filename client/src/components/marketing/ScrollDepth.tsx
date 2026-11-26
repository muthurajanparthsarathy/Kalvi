'use client';

import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useRef, type ReactNode } from 'react';
import './scroll-depth.css';

/** Code that flies past the editor. depth > 1 passes in front of it, < 1 behind (slower, dimmer). */
const chips: Array<{ text: string; left: string; top: string; depth: number; spin: number; drift: number; tone?: 'ok' | 'lang' }> = [
  { text: 'def solve(nums):', left: '1%', top: '6%', depth: 1.25, spin: 14, drift: -40 },
  { text: '</>', left: '15%', top: '-4%', depth: 0.55, spin: -25, drift: 20 },
  { text: 'Python', left: '84%', top: '2%', depth: 0.8, spin: 10, drift: 30, tone: 'lang' },
  { text: 'for i in range(n):', left: '80%', top: '22%', depth: 1.35, spin: -12, drift: 50 },
  { text: '{ }', left: '93%', top: '46%', depth: 0.5, spin: 30, drift: -20 },
  { text: 'Java', left: '0%', top: '40%', depth: 0.7, spin: -14, drift: -30, tone: 'lang' },
  { text: '✓ 5 / 5 tests passed', left: '78%', top: '74%', depth: 1.45, spin: 8, drift: 40, tone: 'ok' },
  { text: 'print(future)', left: '-2%', top: '72%', depth: 1.15, spin: -10, drift: -50 },
  { text: 'C++', left: '90%', top: '92%', depth: 0.6, spin: 18, drift: 20, tone: 'lang' },
  { text: 'O(n log n)', left: '12%', top: '96%', depth: 0.75, spin: -20, drift: -20 },
  { text: '#include <stdio.h>', left: '60%', top: '-8%', depth: 0.45, spin: 6, drift: 10 },
  { text: 'JavaScript', left: '28%', top: '104%', depth: 0.9, spin: 12, drift: 30, tone: 'lang' },
];

function FlyingChip({ chip, progress }: { chip: (typeof chips)[number]; progress: MotionValue<number> }) {
  const y = useTransform(progress, [0, 1], [chip.depth * 380, -chip.depth * 380]);
  const x = useTransform(progress, [0, 0.5, 1], [chip.drift, 0, -chip.drift]);
  const rotate = useTransform(progress, [0, 0.5, 1], [chip.spin, 0, -chip.spin]);
  return <motion.span className="k-fly-chip" data-front={chip.depth > 1} data-tone={chip.tone} aria-hidden="true"
    style={{ left: chip.left, top: chip.top, x, y, rotate, scale: 0.62 + chip.depth * 0.32, opacity: Math.min(1, 0.35 + chip.depth * 0.5) }}>{chip.text}</motion.span>;
}

/** The coding editor arrives tilted and turned, swings flat while it is in the middle of the screen, then tips away. */
export function CodeStage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const rotateX = useTransform(p, [0, 0.4, 0.62, 1], [52, 0, 0, -16]);
  const rotateY = useTransform(p, [0, 0.4, 0.62, 1], [-26, 0, 0, 10]);
  const rotateZ = useTransform(p, [0, 0.4], [-7, 0]);
  const scale = useTransform(p, [0, 0.4, 0.62, 1], [0.7, 1, 1, 0.9]);
  const y = useTransform(p, [0, 0.4, 0.62, 1], [200, 0, 0, -70]);
  const opacity = useTransform(p, [0, 0.2], [0.15, 1]);
  const glow = useTransform(p, [0.18, 0.42, 0.7, 0.9], [0, 1, 1, 0]);
  return <div ref={ref} className="k-code-stage">
    <motion.div className="k-code-stage-glow" style={{ opacity: reduce ? 1 : glow }} aria-hidden="true" />
    {!reduce && chips.map(chip => <FlyingChip key={chip.text} chip={chip} progress={p} />)}
    <motion.div className="k-code-stage-editor" style={reduce ? undefined : { rotateX, rotateY, rotateZ, scale, y, opacity }}>{children}</motion.div>
  </div>;
}

/** The hero product window starts leaning back and lies flat as the page scrolls. */
export function HeroTilt({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const rotateX = useTransform(scrollY, [0, 520], [24, 0]);
  const scale = useTransform(scrollY, [0, 520], [0.92, 1]);
  const y = useTransform(scrollY, [0, 520], [-10, 0]);
  return <div className="k-hero-tilt"><motion.div style={reduce ? undefined : { rotateX, scale, y }}>{children}</motion.div></div>;
}
