'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ScrollProgress, useSmoothScroll } from './LandingMotion';
import { ChapterIntro, ChapterRail, ChapterZone, ModulesOverview } from './Chapters';
import { CodeStage } from './ScrollDepth';
import { CampusHero } from './CampusHero';
import { CustomPricing } from './CustomPricing';
import { LessonStudio } from './LessonStudio';
import { AssessmentJourney, CodingProfilesJourney, HallBookingJourney, LearningResourcesJourney, MoreModulesJourney, ReportsJourney, SkillGapJourney } from './ProductJourneys';
import './kalvi-landing.css';
import './kalvi-landing-light.css';
import './kalvi-landing-light-tune.css';
import './landing-motion.css';
import './scroll-scenes.css';
import './nav-modules.css';

type IconName = 'code' | 'book' | 'hall' | 'placement' | 'people' | 'grid' | 'check' | 'play' | 'shield' | 'bell' | 'layers' | 'calendar' | 'leave' | 'events' | 'hostel' | 'spark' | 'globe' | 'settings' | 'close' | 'menu' | 'refresh' | 'sun' | 'moon';
const paths: Record<IconName, ReactNode> = {
  code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 20" />,
  book: <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1Zm0 0v15" />,
  hall: <path d="M4 21V7l8-4 8 4v14M2 21h20M9 21v-6h6v6M8 8v2m8-2v2" />,
  placement: <><rect x="3" y="7" width="18" height="14" rx="3" /><path d="M8 7V4h8v3M3 12c5 4 13 4 18 0m-9 1v4" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  play: <path d="m9 5 11 7-11 7V5Z" />,
  shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" /><path d="m8 12 3 3 5-6" /></>,
  bell: <path d="M5 17v-7a7 7 0 0 1 14 0v7l2 2H3l2-2Zm5 5h4" />,
  layers: <path d="m12 2 10 6-10 6L2 8l10-6Zm-9 11 9 5 9-5M3 18l9 5 9-5" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18m-14 4h3m4 0h3m-10 3h3" /></>,
  leave: <path d="M20 4c-1 11-5 16-11 13C2 13 9 4 20 4ZM4 21l11-11" />,
  events: <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />,
  hostel: <path d="M3 21V3h12v18M15 9h6v12M1 21h22M7 7h4m-4 4h4m-4 4h4m7-2h1m-1 4h1M8 21v-3h3v3" />,
  spark: <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" />,
  globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
  settings: <><path d="m9 3-1 3-3 1v3l-2 2 2 2v3l3 1 1 3h6l1-3 3-1v-3l2-2-2-2V7l-3-1-1-3H9Z" /><circle cx="12" cy="12" r="3" /></>,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  refresh: <path d="M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M5 15a8 8 0 0 0 13 3" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
};
type Theme = 'dark' | 'light';
const THEME_KEY = 'kalvi-landing-theme';
// Runs before first paint: a saved light choice hides the dark server render until React applies it (no dark flash).
const THEME_BOOT = `try{var q=new URLSearchParams(location.search).get('theme'),t=q==='light'||q==='dark'?q:localStorage.getItem('${THEME_KEY}');if(t==='light'){var r=document.documentElement;r.classList.add('k-pref-light');setTimeout(function(){r.classList.remove('k-pref-light')},1500)}}catch(e){}`;
function useLandingTheme() {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('theme');
    let initial: Theme = 'dark';
    if (asked === 'light' || asked === 'dark') initial = asked;
    else { try { if (localStorage.getItem(THEME_KEY) === 'light') initial = 'light'; } catch { /* storage blocked */ } }
    if (initial === 'dark') return;
    const root = document.documentElement;
    root.classList.add('k-theme-instant'); // apply without animating every card from dark to light
    setTheme(initial);
    window.setTimeout(() => root.classList.remove('k-theme-instant', 'k-pref-light'), 80); // a timer, not rAF: rAF waits while the tab is in the background
  }, []);
  const toggle = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#f7f6fb' : '#090a0e');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || reduced) {
      // fallback: colours cross-fade
      root.classList.add('k-theme-switching');
      window.setTimeout(() => root.classList.remove('k-theme-switching'), 650);
      setTheme(next);
      return;
    }
    // the new theme spreads out as a circle from the toggle button
    const box = event.currentTarget.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.classList.add('k-theme-instant');
    const transition = doc.startViewTransition(() => { flushSync(() => setTheme(next)); });
    transition.ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => undefined).finally(() => root.classList.remove('k-theme-instant'));
  };
  return [theme, toggle] as const;
}
function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: (event: ReactMouseEvent<HTMLButtonElement>) => void }) {
  const light = theme === 'light';
  return <button type="button" className="k-theme-toggle" onClick={onToggle} aria-pressed={light} aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'} title={light ? 'Dark theme' : 'Light theme'}><span className="k-theme-icon k-theme-sun"><Icon name="sun" size={18} /></span><span className="k-theme-icon k-theme-moon"><Icon name="moon" size={17} /></span></button>;
}
function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Brand() {
  return <a href="#top" className="k-brand" aria-label="Kalvi home"><span className="k-brand-mark" aria-hidden="true"><i /><i /><i /></span><span>kalvi<span className="k-brand-dot">.</span></span></a>;
}
function Tag({ children, color }: { children: ReactNode; color?: string }) {
  return <span className="k-eyebrow" style={color ? { color } : undefined}>{children}</span>;
}
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { el.dataset.visible = 'true'; observer.unobserve(el); }
    }, { threshold: 0.08 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={`k-reveal ${className}`} style={{ '--reveal-delay': `${delay}ms` } as CSSProperties}>{children}</div>;
}

const languages = {
  Python: { file: 'possibilities.py', lines: ['# Small steps. Extraordinary possibilities.', 'def build_your_future(skills):', '    return [skill ** 2 for skill in skills]', '', 'skills = [1, 2, 3, 4, 5]', 'future = build_your_future(skills)', 'print(future)'] },
  JavaScript: { file: 'possibilities.js', lines: ['// Small steps. Extraordinary possibilities.', 'function buildYourFuture(skills) {', '  return skills.map(skill => skill ** 2);', '}', 'const skills = [1, 2, 3, 4, 5];', 'const future = buildYourFuture(skills);', 'console.log(future);'] },
};
function Highlight({ text }: { text: string }) {
  if (text.trim().startsWith('#') || text.trim().startsWith('//')) return <span className="k-token-comment">{text}</span>;
  return <>{text.split(/(\b(?:def|return|for|in|const|function)\b|\b\d+\b|\b(?:print|console|log|map|build_your_future|buildYourFuture)\b)/g).map((part, i) => <span key={i} className={/^(def|return|for|in|const|function)$/.test(part) ? 'k-token-purple' : /^\d+$/.test(part) ? 'k-token-orange' : /^(print|console|log|map|build_your_future|buildYourFuture)$/.test(part) ? 'k-token-blue' : undefined}>{part}</span>)}</>;
}
function CodePlayground({ compact = false }: { compact?: boolean }) {
  const [language, setLanguage] = useState<keyof typeof languages>('Python');
  const [count, setCount] = useState(0);
  const [run, setRun] = useState<'idle' | 'running' | 'done'>('idle');
  const [replay, setReplay] = useState(0);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const code = languages[language].lines.join('\n');
  const typedLines = code.slice(0, count).split('\n');
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { setVisible(true); observer.disconnect(); } }, { threshold: 0.2 });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setCount(0); setRun('idle');
    if (!visible) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setCount(code.length); return; }
    const timer = window.setInterval(() => setCount(n => { if (n >= code.length) { window.clearInterval(timer); return n; } return n + 3; }), 22);
    return () => window.clearInterval(timer);
  }, [code, visible, replay]);
  useEffect(() => {
    if (run !== 'running') return;
    const timer = window.setTimeout(() => setRun('done'), 750);
    return () => window.clearTimeout(timer);
  }, [run]);
  return <div ref={ref} className={`k-editor ${compact ? 'k-editor-compact' : ''}`}>
    <div className="k-editor-tabs"><span><Icon name="code" size={15} />{languages[language].file}</span><div className="k-language-switch" aria-label="Example language">{(Object.keys(languages) as Array<keyof typeof languages>).map(lang => <button key={lang} type="button" aria-pressed={language === lang} onClick={() => setLanguage(lang)}>{lang}</button>)}</div></div>
    <div className="k-code-area" aria-label={`${language} animated code example`}><pre>{typedLines.map((line, i) => <div className="k-code-line" key={i}><span className="k-line-no">{i + 1}</span><code><Highlight text={line} />{i === typedLines.length - 1 && count < code.length && <span className="k-caret" />}</code></div>)}</pre></div>
    <div className="k-editor-bottom"><span><span className="k-tiny-dot" />{count < code.length ? 'Writing the next possibility…' : 'Ready when you are'}</span><div><button type="button" className="k-replay" onClick={() => setReplay(n => n + 1)} aria-label="Replay typing animation"><Icon name="refresh" size={15} /></button><button type="button" className="k-run" disabled={run === 'running'} onClick={() => { setCount(code.length); setRun('running'); }}><Icon name="play" size={13} />{run === 'running' ? 'Running…' : 'Run example'}</button></div></div>
    <div className={`k-console ${run === 'done' ? 'k-console-done' : ''}`} aria-live="polite"><span className="k-console-label">OUTPUT</span>{run === 'done' ? <><code>[{[1, 2, 3, 4, 5].map(n => n ** 2).join(', ')}]</code><span className="k-console-success"><Icon name="check" size={14} /> Example complete</span></> : <span className="k-console-idle">{run === 'running' ? 'Preparing sample output…' : 'Run the example to see its output.'}</span>}</div>
    {!compact && <div className="k-code-caption">Interactive illustration · sample output</div>}
  </div>;
}

const pipeline = [
  { title: 'Discover', detail: 'Every opportunity. One place.', label: 'Upcoming campus drive', icon: 'globe' as IconName, body: 'See company profiles, job roles and drive schedules in one connected workspace.', chips: ['Company profiles', 'Drive calendar', 'Role details'] },
  { title: 'Register', detail: 'The right people. Ready to apply.', label: 'Student registration', icon: 'people' as IconName, body: 'Check eligibility, collect student registrations and coordinate verification with your department.', chips: ['Eligibility rules', 'Verified profiles', 'Department review'] },
  { title: 'Progress', detail: 'Every round. Clearly tracked.', label: 'Selection progress', icon: 'layers' as IconName, body: 'Coordinate rounds, share schedules and record results so everyone knows what comes next.', chips: ['Round schedules', 'Candidate lists', 'Results & updates'] },
  { title: 'Get placed', detail: 'Potential becomes possibility.', label: 'Offers & outcomes', icon: 'placement' as IconName, body: 'Bring offers, student outcomes and placement analytics together for a clear view of the season.', chips: ['Offer tracking', 'Student outcomes', 'Placement reports'] },
];
function PlacementPreview({ compact = false }: { compact?: boolean }) {
  const [step, setStep] = useState(0);
  const current = pipeline[step]!;
  return <div className={`k-placement-preview ${compact ? 'k-placement-compact' : ''}`}>
    <div className="k-preview-heading"><span><Icon name="placement" size={17} /> Placement journey</span><span className="k-sample-label">INTERACTIVE PREVIEW</span></div>
    <div className="k-pipeline" aria-label="Explore placement stages">{pipeline.map((item, i) => <button key={item.title} type="button" aria-pressed={step === i} onClick={() => setStep(i)} className={i <= step ? 'k-pipeline-reached' : ''}><span>{i < step ? <Icon name="check" size={15} /> : <Icon name={item.icon} size={17} />}</span><small>{item.title}</small></button>)}</div>
    <div className="k-pipeline-detail" key={step}><div className="k-opportunity-icon"><Icon name={current.icon} size={27} /></div><Tag color="#64d9b1">{current.label}</Tag><h3>{current.detail}</h3><p>{current.body}</p><div className="k-pipeline-chips">{current.chips.map(chip => <span key={chip}><Icon name="check" size={12} />{chip}</span>)}</div></div>
  </div>;
}
const core = [
  { icon: 'layers' as IconName, title: 'Academic structure', text: 'Degrees, departments, batches and semesters. Set up once.' },
  { icon: 'people' as IconName, title: 'One people directory', text: 'Students and staff, with a single profile across modules.' },
  { icon: 'shield' as IconName, title: 'Roles & permissions', text: 'The right access for every admin, faculty member and student.' },
  { icon: 'bell' as IconName, title: 'Connected updates', text: 'In-app notifications and email keep everyone in the loop.' },
  { icon: 'settings' as IconName, title: 'Your college, your way', text: 'Custom roles, terminology and module feature controls.' },
  { icon: 'layers' as IconName, title: 'A clear audit trail', text: 'See who changed what, and when, across the platform.' },
];
const faqs = [
  { q: 'What is Kalvi?', a: 'Kalvi is a connected college platform. Learning, coding, placement management and hall booking share the same people, academic structure and permissions, so your teams can work together without maintaining separate copies of the same information.' },
  { q: 'Which modules can we use today?', a: 'Learning management, in-browser coding and assessments, placement management and hall booking are built into the platform. Leave, Events and Hostel are planned modules, clearly marked as coming next.' },
  { q: 'How does coding work in Kalvi?', a: 'Students can practice programming in the browser through course exercises and programming assessments. Kalvi also includes question banks, grading, and visual learning tools. The animated examples on this page illustrate that experience; sign in to access your actual courses and coding workspace.' },
  { q: 'Can we choose the modules our college needs?', a: 'Yes. Modules and individual features can be configured for your college. The common foundation of people, structure and access remains shared, so enabling another module does not mean starting over.' },
  { q: 'Does everyone see the same workspace?', a: 'Your role and permissions decide what you can access. College administrators, module administrators, HODs, faculty and students each have an appropriate view of their work. College data is scoped to that college on the server.' },
  { q: 'How do I access my college account?', a: 'Use any Login or Open Kalvi button on this page to go to the Kalvi sign-in page. Sign in with the college account supplied by your administrator. Existing users continue into their role-specific workspace.' },
];
/** The nav's Modules menu: the product's own modules (server/src/modules/*), each feature linking to its section. */
type NavGroup = { name: string; color: string; icon: IconName; items: Array<{ name: string; href: string; icon: IconName }> };
const moduleGroups: NavGroup[] = [
  { name: 'Student LMS', color: '#a593ff', icon: 'book', items: [
    { name: 'Courses & resources', href: '#learning-resources', icon: 'book' },
    { name: 'Animation studio', href: '#learning', icon: 'play' },
    { name: 'Coding playground', href: '#coding', icon: 'code' },
    { name: 'Assessments & question bank', href: '#assessments', icon: 'check' },
  ] },
  { name: 'Placements', color: '#64d9b1', icon: 'placement', items: [
    { name: 'Drives & offers', href: '#placements', icon: 'placement' },
    { name: 'Coding profiles', href: '#coding-integrations', icon: 'globe' },
    { name: 'Skill gap', href: '#skill-gap', icon: 'layers' },
  ] },
  { name: 'Hall booking', color: '#e9b87c', icon: 'hall', items: [
    { name: 'Book a hall', href: '#hall-booking', icon: 'calendar' },
    { name: 'Approvals & duties', href: '#hall-booking', icon: 'shield' },
  ] },
  { name: 'Across campus', color: '#8fbfff', icon: 'grid', items: [
    { name: 'Reports', href: '#reports', icon: 'grid' },
    { name: 'People, roles & access', href: '#platform', icon: 'people' },
  ] },
];
const comingNext = ['Leave', 'Events', 'Hostel'];
function ModulesMenu({ onNavigate }: { onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', escape); };
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // hover opens it on desktop; touch and the phone menu use the button
  const hover = (value: boolean) => {
    if (!window.matchMedia('(hover: hover) and (min-width: 641px)').matches) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(value), value ? 70 : 180);
  };
  const go = () => { setOpen(false); onNavigate(); };
  return <div ref={wrap} className="k-nav-modules" data-open={open} onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)}>
    <button type="button" className="k-nav-modules-button" aria-expanded={open} aria-controls="kalvi-modules-menu" onClick={() => setOpen(value => !value)}>Modules<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
    <AnimatePresence>{open && <motion.div id="kalvi-modules-menu" className="k-mega" initial={{ opacity: 0, y: -12, rotateX: -14, scale: 0.97 }} animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.16 } }} transition={{ type: 'spring', stiffness: 260, damping: 24 }} style={{ transformPerspective: 1200 }}>
      <div className="k-mega-groups">{moduleGroups.map((group, gi) => <motion.div key={group.name} className="k-mega-group" style={{ '--g': group.color } as CSSProperties} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + gi * 0.05, type: 'spring', stiffness: 260, damping: 24 }}>
        <span className="k-mega-title"><i><Icon name={group.icon} size={15} /></i>{group.name}</span>
        {group.items.map(item => <a key={item.name} href={item.href} onClick={go}><Icon name={item.icon} size={16} />{item.name}</a>)}
      </motion.div>)}</div>
      <div className="k-mega-foot"><span>Coming next</span>{comingNext.map(name => <a key={name} href="#coming-next" onClick={go}>{name}</a>)}<a href="#modules" className="k-mega-all" onClick={go}>See every module →</a></div>
    </motion.div>}</AnimatePresence>
  </div>;
}

export function KalviLanding() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeFaq, setActiveFaq] = useState<number | null>(0);
  const [theme, toggleTheme] = useLandingTheme();
  useSmoothScroll();
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  return <div className="k-site" id="top" data-theme={theme}>
    <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
    <a href="#main" className="k-skip-link">Skip to content</a>
    <header className="k-header"><ScrollProgress /><div className="k-nav k-container"><Brand /><nav className={menuOpen ? 'k-nav-links k-nav-open' : 'k-nav-links'} aria-label="Main navigation" id="kalvi-navigation" data-lenis-prevent><ModulesMenu onNavigate={() => setMenuOpen(false)} />{[{ href: '#how-it-works', title: 'How it works' }, { href: '#faq', title: 'FAQ' }, { href: '#pricing', title: 'Pricing' }].map(item => <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>{item.title}</a>)}</nav><div className="k-nav-actions"><ThemeToggle theme={theme} onToggle={toggleTheme} /><Link href="/sign-in" className="k-login">Login</Link><Link href="/sign-in" className="k-button k-button-small">Open Kalvi</Link><button type="button" className="k-menu-toggle" aria-expanded={menuOpen} aria-controls="kalvi-navigation" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMenuOpen(value => !value)}><Icon name={menuOpen ? 'close' : 'menu'} /></button></div></div><ChapterRail /></header>
    <main id="main">
      <CampusHero />
      <ModulesOverview />
      <ChapterZone id="lms"><ChapterIntro id="lms" />
      <LessonStudio />
      <LearningResourcesJourney />
      <section className="k-section k-coding-section" id="coding"><div className="k-container"><Reveal className="k-section-heading k-centered"><Tag color="#8fbfff">CODING PLAYGROUND</Tag><h2>Less just watching.<br /><span>More “I made that.”</span></h2><p>Turn concepts into working code. Explore the animated example,<br className="k-desktop-break" /> switch languages and see how small inputs become bigger possibilities.</p></Reveal><CodeStage><div className="k-coding-demo"><div className="k-coding-demo-header"><div className="k-window-dots"><i /><i /><i /></div><span><Icon name="code" size={15} /> Programming foundations</span><span>TRY THE EXAMPLE</span></div><CodePlayground /><div className="k-coding-demo-footer"><span><Icon name="globe" size={16} /> Practice in your browser</span><span><Icon name="layers" size={16} /> Learn through exercises</span><span><Icon name="check" size={16} /> Understand through feedback</span></div></div></CodeStage></div></section>
      <AssessmentJourney /></ChapterZone>
      <ChapterZone id="placement"><ChapterIntro id="placement" />
      <section className="k-section k-placement-section" id="placements"><div className="k-container"><Reveal className="k-section-heading k-heading-split"><div><Tag color="#79d8b3">AMBITION, MEET OPPORTUNITY</Tag><h2>A clearer path.<br /><span>A bigger future.</span></h2></div><p>From the first registration to the final offer, give your placement team a complete view—and every student a clear next step.</p></Reveal><Reveal><PlacementPreview /></Reveal><div className="k-placement-notes"><span><Icon name="people" size={17} /> Verified student profiles</span><span><Icon name="code" size={17} /> Coding profile insights</span><span><Icon name="layers" size={17} /> Round-by-round progress</span><span><Icon name="placement" size={17} /> Reports & analytics</span></div></div></section>
      <CodingProfilesJourney />
      <SkillGapJourney /></ChapterZone>
      <ChapterZone id="hall"><ChapterIntro id="hall" />
      <HallBookingJourney /></ChapterZone>
      <ChapterZone id="campus"><ChapterIntro id="campus" />
      <ReportsJourney />
      <section className="k-section" id="platform"><div className="k-container"><Reveal className="k-section-heading k-heading-split"><div><Tag>THE BIG PICTURE</Tag><h2>Your campus works better<br /><span>when it works together.</span></h2></div><p>Great colleges are built by connected people. Kalvi brings their everyday work into one thoughtful system, so nothing gets in the way of what comes next.</p></Reveal><Reveal><div className="k-core-visual"><div className="k-core-grid" aria-hidden="true" /><svg className="k-connection-lines" viewBox="0 0 1100 320" preserveAspectRatio="none" aria-hidden="true"><path d="M230 90H350Q400 90 400 160H550M230 230H350Q400 230 400 160M870 90H750Q700 90 700 160H550M870 230H750Q700 230 700 160" /><path className="k-flow-path" d="M230 90H350Q400 90 400 160H550H700Q700 90 750 90H870M230 230H350Q400 230 400 160H550H700Q700 230 750 230H870" /></svg><div className="k-core-nodes"><span><i className="k-node-purple"><Icon name="book" /></i>Learn & grow</span><span><i className="k-node-blue"><Icon name="code" /></i>Practice & create</span></div><div className="k-core-center"><span className="k-core-halo" /><span className="k-core-logo">k<span>.</span></span><strong>One shared core</strong><small>People · Structure · Access</small></div><div className="k-core-nodes"><span><i className="k-node-green"><Icon name="placement" /></i>Prepare & get placed</span><span><i className="k-node-orange"><Icon name="hall" /></i>Plan & bring together</span></div></div></Reveal><div className="k-core-features">{core.map((item, i) => <Reveal key={item.title} delay={(i % 3) * 70}><Icon name={item.icon} size={21} /><h3>{item.title}</h3><p>{item.text}</p></Reveal>)}</div></div></section></ChapterZone>
      <MoreModulesJourney />
      <section className="k-section k-how-section" id="how-it-works"><div className="k-container"><Reveal className="k-section-heading k-centered"><Tag>A THOUGHTFUL START</Tag><h2>Your college. Your rhythm.<br /><span>Ready for what’s next.</span></h2><p>A shared foundation that fits the way your campus works.</p></Reveal><div className="k-onboarding-grid">{[{ icon: 'hall', label: 'Make it your college', text: 'Set your college details, academic structure, departments and semesters.' }, { icon: 'people', label: 'Bring your people together', text: 'Add students and staff. Give everyone the roles and access they need.' }, { icon: 'spark', label: 'Let the possibilities begin', text: 'Enable your modules. Learn, code, place and plan from one connected workspace.' }].map((item, i) => <Reveal key={item.label} delay={i * 100}><span className="k-onboarding-icon"><Icon name={item.icon as IconName} size={26} /></span><span className="k-onboarding-connector" aria-hidden="true" /><h3>{item.label}</h3><p>{item.text}</p></Reveal>)}</div><Reveal><div className="k-role-strip"><span>A place for everyone.</span><div>{['College admins', 'Placement teams', 'HODs & faculty', 'Students'].map(role => <span key={role}><Icon name="check" size={13} />{role}</span>)}</div></div></Reveal></div></section>
      <section className="k-section k-faq-section" id="faq"><div className="k-container k-faq-layout"><Reveal className="k-section-copy"><Tag>A LITTLE MORE CLARITY</Tag><h2>Good questions.<br /><span>Clear answers.</span></h2><p>Get to know the platform<br />before you step inside.</p><Link href="/sign-in" className="k-faq-login">Already part of Kalvi? <strong>Login</strong></Link></Reveal><div className="k-faq-list">{faqs.map((faq, i) => <Reveal key={faq.q} delay={i * 30}><div className="k-faq-item" data-open={activeFaq === i}><h3><button type="button" aria-expanded={activeFaq === i} aria-controls={`kalvi-answer-${i}`} onClick={() => setActiveFaq(activeFaq === i ? null : i)}>{faq.q}<span aria-hidden="true">{activeFaq === i ? '−' : '+'}</span></button></h3><div id={`kalvi-answer-${i}`} hidden={activeFaq !== i}><p>{faq.a}</p></div></div></Reveal>)}</div></div></section>
      <CustomPricing />
    </main>
    <footer className="k-footer"><div className="k-container"><div className="k-footer-main"><div><Brand /><p>A connected campus.<br />A world of possibilities.</p></div><div><span>THE PLATFORM</span><a href="#learning">Learning & LMS</a><a href="#coding">Coding & assessments</a><a href="#placements">Placement management</a><a href="#hall-booking">Hall booking</a></div><div><span>EXPLORE KALVI</span><a href="#platform">One shared core</a><a href="#modules">All modules</a><a href="#how-it-works">How it works</a><a href="#faq">FAQs</a><a href="#pricing">Pricing</a></div><div className="k-footer-access"><span>YOUR CAMPUS AWAITS</span><p>Pick up where<br />possibility begins.</p><Link href="/sign-in">Login to Kalvi <Icon name="shield" size={14} /></Link></div></div><div className="k-footer-bottom"><span>© {new Date().getFullYear()} Kalvi. Built for the way colleges grow.</span><a href="#top">Back to top <span>↑</span></a><span>Thoughtfully connected.</span></div></div></footer>
  </div>;
}
