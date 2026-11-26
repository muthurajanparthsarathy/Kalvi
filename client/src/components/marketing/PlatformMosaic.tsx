'use client';

import { motion, useMotionValue, useSpring } from 'motion/react';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { CountUp } from './LandingMotion';
import { FileBadge } from './LessonResources';
import './platform-mosaic.css';

/**
 * Every part of the product as a bento mosaic. The numbers are the product's own:
 * resource kinds (lib/lms.ts RES_KIND + links + pages), languages (lib/coderun.ts), question types (server lms/questions.ts),
 * coding platforms (lib/coding.ts), access levels (prisma AccessLevel), hall duty types (server hall/common.ts DUTY_ROLES),
 * modules with their own reports (each module's server manifest.ts). Each module chapter shows its own tiles.
 */
type Tile = { key: string; href: string; label: string; title: string; color: string; count?: number; unit?: string; big?: string; art: ReactNode };

/** orange, banana, pear, apple, grape: only the apple leaves its basket */
const fruits = ['#f5a524', '#f5d90a', '#8bc34a', '#e5484d', '#a78bfa'];
const tiles: Tile[] = [
  { key: 'lms', href: '#learning-resources', label: 'Student LMS', title: 'Every lesson, in the format it was made.', color: '#a593ff', count: 10, unit: 'resource kinds', art: <div className="pm-files">{(['pdf', 'ppt', 'doc', 'mp4'] as const).map((kind, i) => <span key={kind} style={{ '--i': i } as CSSProperties}><FileBadge kind={kind} /></span>)}<div className="pm-ido"><b>I do</b><b>We do</b><b>You do</b></div></div> },
  { key: 'studio', href: '#learning-resources', label: 'Animation studio', title: 'Say what happens. Watch it animate.', color: '#c084fc', big: 'AI', unit: 'one sentence → a lesson video', art: <div className="pm-scene"><span className="pm-prompt">“5 baskets, one fruit each. Take out the apple.”<i /></span><div className="pm-baskets">{fruits.map((c, i) => <span key={i}><i style={{ background: c } as CSSProperties} data-out={i === 3} /></span>)}</div><span className="pm-export">▶ Export MP4 · add to course</span></div> },
  { key: 'code', href: '#coding', label: 'Coding playground', title: 'Write, run and test in the browser.', color: '#7fc6ff', count: 6, unit: 'languages', art: <div className="pm-chips">{['Python', 'Java', 'C', 'C++', 'JavaScript', 'HTML · CSS'].map(n => <span key={n}>{n}</span>)}</div> },
  { key: 'assess', href: '#assessments', label: 'Assessments', title: 'From a quick check to a coding test.', color: '#9d92ff', count: 11, unit: 'question types', art: <div className="pm-chips">{['Single', 'Multiple', 'True / false', 'Matching', 'Ordering', 'Numeric', 'Code', 'File'].map(n => <span key={n}>{n}</span>)}</div> },
  { key: 'profiles', href: '#coding-integrations', label: 'Coding profiles', title: 'Their practice, everywhere, in one view.', color: '#79d8b3', count: 6, unit: 'coding platforms', art: <div className="pm-dots">{['#ffa116', '#4f8ff7', '#c1946c', '#2ec866', '#e05a43', '#3fae5f'].map(c => <i key={c} style={{ background: c }} />)}</div> },
  { key: 'hall', href: '#hall-booking', label: 'Hall booking', title: 'Request, approve, prepare, reset.', color: '#e9b87c', count: 6, unit: 'steps, request to reset', art: <div className="pm-week">{['M', 'T', 'W', 'T', 'F'].map((d, i) => <span key={i} data-booked={i === 2}><small>{d}</small><i /></span>)}</div> },
  { key: 'place', href: '#placements', label: 'Placements', title: 'One season, every drive.', color: '#64d9b1', count: 4, unit: 'stages to an offer', art: <div className="pm-path">{['Discover', 'Register', 'Progress', 'Offer'].map((s, i) => <span key={s} style={{ '--i': i } as CSSProperties}><i />{s}</span>)}</div> },
  { key: 'gap', href: '#skill-gap', label: 'Skill gap', title: 'See the gap before the drive.', color: '#4fd1a5', big: 'vs', unit: 'what drives ask vs. what students have', art: <div className="pm-gap-bars">{[['JavaScript', '90%', '70%'], ['React', '80%', '45%'], ['SQL', '85%', '40%']].map(([name, need, have]) => <span key={name}>{name}<i style={{ '--need': need, '--have': have } as CSSProperties} /></span>)}</div> },
  { key: 'duties', href: '#hall-booking', label: 'Hall team duties', title: 'Every person knows their part.', color: '#f0a868', count: 11, unit: 'duty types', art: <div className="pm-duty-list">{['Cleaning', 'Chairs', 'Stage', 'Water', 'Projector', 'Mic', 'Sound', 'Lights', 'Recording', 'AC', 'Security'].map((name, i) => <span key={name} style={{ '--i': i } as CSSProperties}>{name}</span>)}</div> },
  { key: 'reports', href: '#reports', label: 'Reports', title: 'Every module reports to one place.', color: '#7fa8ff', count: 3, unit: 'modules, one picture', art: <div className="pm-report">{['55%', '80%', '42%', '95%', '68%', '86%'].map((h, i) => <i key={i} style={{ '--h': h, '--i': i } as CSSProperties} />)}</div> },
  { key: 'access', href: '#platform', label: 'Roles & access', title: 'The right view for everyone.', color: '#8fbfff', count: 5, unit: 'access levels', art: <div className="pm-levels">{[1, 2, 3, 4, 5].map(n => <i key={n} style={{ '--h': n } as CSSProperties} />)}</div> },
];

/** A tile leans toward the cursor (3D), with a light that follows it. */
function MosaicTile({ tile, index, big }: { tile: Tile; index: number; big: boolean }) {
  const rx = useMotionValue(0), ry = useMotionValue(0);
  const rotateX = useSpring(rx, { stiffness: 160, damping: 16 }), rotateY = useSpring(ry, { stiffness: 160, damping: 16 });
  const move = (event: PointerEvent<HTMLAnchorElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - box.left) / box.width, py = (event.clientY - box.top) / box.height;
    event.currentTarget.style.setProperty('--mx', `${event.clientX - box.left}px`);
    event.currentTarget.style.setProperty('--my', `${event.clientY - box.top}px`);
    if (event.pointerType !== 'mouse') return;
    rx.set((0.5 - py) * 9); ry.set((px - 0.5) * 11);
  };
  const leave = () => { rx.set(0); ry.set(0); };
  return <motion.a href={tile.href} className={`pm-tile pm-${tile.key}${big ? ' pm-big' : ''}`} onPointerMove={move} onPointerLeave={leave}
    style={{ '--c': tile.color, rotateX, rotateY, transformPerspective: 1000 } as unknown as CSSProperties}
    initial={{ opacity: 0, y: 60, scale: 0.92 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} whileHover={{ y: -6 }} viewport={{ once: true, margin: '0px 0px -8% 0px' }}
    transition={{ type: 'spring', stiffness: 80, damping: 17, delay: (index % 3) * 0.09 }}>
    <span className="pm-label">{tile.label}<em>↗</em></span>
    <span className="pm-figure">{tile.count !== undefined ? <CountUp to={tile.count} className="pm-number" /> : <span className="pm-number">{tile.big}</span>}<small>{tile.unit}</small></span>
    <strong className="pm-title">{tile.title}</strong>
    <span className="pm-art" aria-hidden="true">{tile.art}</span>
  </motion.a>;
}

export type TileKey = 'lms' | 'studio' | 'code' | 'assess' | 'profiles' | 'hall' | 'place' | 'gap' | 'duties' | 'reports' | 'access';
/** The chosen tiles in order; with four, the first two are the big ones. */
export function PlatformMosaic({ keys }: { keys: TileKey[] }) {
  const chosen = keys.map(key => tiles.find(tile => tile.key === key)!);
  return <div className={`pm-grid pm-n${chosen.length}`}>{chosen.map((tile, i) => <MosaicTile key={tile.key} tile={tile} index={i} big={chosen.length === 4 && i < 2} />)}</div>;
}
