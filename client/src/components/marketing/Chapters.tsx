'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CountUp } from './LandingMotion';
import { CODING_PLATFORMS } from '@/lib/coding';
import { QTYPE, RES_KIND } from '@/lib/lms';
import './chapters.css';
import './campus-tour.css';

const chapters = [
  { id: 'lms', num: '01', name: 'Student LMS', color: '#a593ff' },
  { id: 'placement', num: '02', name: 'Placements', color: '#64d9b1' },
  { id: 'hall', num: '03', name: 'Hall booking', color: '#e9b87c' },
];
const coreChapter = { id: 'campus', num: '+', name: 'Across campus', color: '#8fbfff' };

const measures = [
  { count: Object.keys(RES_KIND).length, label: 'Resource upload categories', href: '#learning-resources' },
  { count: Object.keys(QTYPE).length, label: 'Assessment question types', href: '#assessments' },
  { count: CODING_PLATFORMS.length, label: 'Coding platforms', href: '#coding-integrations' },
  { count: 4, label: 'Hall support specialties', href: '#hall-booking' },
];

export function ModulesOverview() {
  return <section className="kt-index" id="modules" aria-label="Explore Kalvi modules">
    <div className="k-container">
      <nav className="kt-contents" aria-label="Explore a module">
        <span>Explore Kalvi</span>
        {chapters.map(chapter => <a key={chapter.id} href={`#${chapter.id}`}>{chapter.name} <span aria-hidden="true">↘</span></a>)}
      </nav>
      <ul className="kt-measures" aria-label="Platform capabilities">
        {measures.map(metric => <li key={metric.href}>
          <a href={metric.href} aria-label={`${metric.count} ${metric.label.toLowerCase()}`}>
            <b aria-hidden="true"><CountUp to={metric.count} duration={1.15} /></b>
            <span>{metric.label}</span>
          </a>
        </li>)}
      </ul>
    </div>
  </section>;
}

export function ChapterIntro({ id }: { id: string }) {
  const chapter = [...chapters, coreChapter].find(item => item.id === id)!;
  return <div className="k-container kt-chapter" id={chapter.id} style={{ '--chapter': chapter.color } as CSSProperties}>
    <span>{chapter.name}</span><i aria-hidden="true" />
  </div>;
}

/** A module's chapter: everything between its intro and the next one. The rail reads these. */
export function ChapterZone({ id, children }: { id: string; children: ReactNode }) {
  return <div className="kc-zone" data-chapter={id}>{children}</div>;
}

/** A bar under the header while reading the modules: which chapter, and how far through each (past ones full). */
export function ChapterRail() {
  const [active, setActive] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const middle = window.innerHeight * 0.5;
      const zones = [...document.querySelectorAll<HTMLElement>('.kc-zone')];
      let current: string | null = null;
      const progress = new Map<string, number>();
      for (const zone of zones) {
        const box = zone.getBoundingClientRect();
        const id = zone.dataset.chapter ?? '';
        progress.set(id, Math.min(1, Math.max(0, (middle - box.top) / box.height)));
        if (box.top <= middle && box.bottom > middle) current = id;
      }
      setActive(current);
      list.current?.querySelectorAll<HTMLElement>('.kc-rail-item').forEach(item => item.style.setProperty('--p', String(progress.get(item.dataset.chapter ?? '') ?? 0)));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, []);
  return <nav className="kc-rail" data-show={!!active} aria-label="Module chapters" aria-hidden={!active}>
    <div className="kc-rail-list" ref={list}>{[...chapters, coreChapter].map(item => <a key={item.id} href={`#${item.id}`} tabIndex={active ? 0 : -1} className="kc-rail-item" data-chapter={item.id} data-active={item.id === active} style={{ '--c': item.color } as CSSProperties}>
      <span className="kc-rail-num">{item.num}</span><span className="kc-rail-name">{item.name}</span><i className="kc-rail-line" />
    </a>)}</div>
  </nav>;
}
