'use client';

import { useEffect, useRef, useState } from 'react';

/** Stories only advance while visible. A reduced-motion preference disables autoplay. */
export function useStory(length: number, pace = 2300) {
  const ref = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [inView, setInView] = useState(false);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), { threshold: 0.12 });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!inView || started.current) return;
    started.current = true;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }, [inView]);
  useEffect(() => {
    if (!playing || !inView) return;
    if (step >= length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setStep(value => value + 1), pace);
    return () => window.clearTimeout(timer);
  }, [step, playing, inView, length, pace]);
  const select = (value: number) => { started.current = true; setPlaying(false); setStep(value); };
  const replay = () => { started.current = true; setStep(0); setPlaying(true); };
  return { ref, step, playing, finished: step === length - 1, select, replay, pause: () => setPlaying(false), resume: () => { started.current = true; setPlaying(true); } };
}
