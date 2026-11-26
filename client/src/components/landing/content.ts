/**
 * What the landing pages say about Kalvi — one source for all three variants. Prices and modules match the platform's
 * catalog (each module's manifest.ts on the server, Platform → Plans & pricing); the quotes and figures marked
 * "illustrative" are placeholders to swap for real ones.
 */

export type Module = { key: string; name: string; color: string; status: 'Live' | 'Coming soon'; blurb: string; points: string[]; price: string };

export const MODULES: Module[] = [
  {
    key: 'placement',
    name: 'Placement',
    color: '#b5602a',
    status: 'Live',
    blurb: 'Run the whole placement season: companies, drives with rounds, eligibility, verified registrations, offers — and analytics that show every drive and every student.',
    points: ['Drives with rounds, results and offers', 'Eligibility rules checked automatically', 'DPC verification → PC confirmation', 'Analytics: overall, one drive, one student'],
    price: '₹60 / student / year',
  },
  {
    key: 'hall',
    name: 'Hall booking',
    color: '#7a5bb0',
    status: 'Live',
    blurb: 'Halls and labs booked by session — FN, AN, full day or custom — approved in steps, and made ready by a team that is told exactly what to do.',
    points: ['FN / AN / Full day / Custom sessions', 'Approval chains per hall', 'Team duties, readiness and notes', 'Schedule, calendar and analytics'],
    price: '₹18,000 / year',
  },
  {
    key: 'lms',
    name: 'LMS',
    color: '#4a58b8',
    status: 'Coming soon',
    blurb: 'Courses, content, exercises and assessments — with in-browser coding practice and proctored tests through SmartCliff LMS.',
    points: ['Courses mapped to departments', 'Content, exercises, assessments', 'Coding practice in the browser', 'Results back into Placement'],
    price: '₹120 / student / year',
  },
  {
    key: 'leave',
    name: 'Leave',
    color: '#2c7a8a',
    status: 'Coming soon',
    blurb: 'Leave and on-duty policies with approvals that follow your structure.',
    points: ['Leave and on-duty types', 'Policies per role', 'Approvals by HOD or Principal', 'Balances and reports'],
    price: '₹30 / person / year',
  },
  {
    key: 'events',
    name: 'Events',
    color: '#a0436f',
    status: 'Coming soon',
    blurb: 'College events with registrations, venues and certificates.',
    points: ['Event pages and registrations', 'Venues from Hall booking', 'Attendance and certificates', 'Feedback'],
    price: '₹25,000 / year',
  },
  {
    key: 'hostel',
    name: 'Hostel',
    color: '#5d7a2e',
    status: 'Coming soon',
    blurb: 'Rooms, allotment and outpasses for residential campuses.',
    points: ['Blocks, rooms and beds', 'Allotment by batch', 'Outpass requests and approvals', 'Warden dashboards'],
    price: '₹45 / resident / year',
  },
];

export const CORE = [
  { title: 'Academic structure', body: 'Degrees, departments, batches, sections and semesters — set once, read by every module.' },
  { title: 'People', body: 'Students and staff with profiles, photos and roles. Import once; never copy a person into a module.' },
  { title: 'Roles & access', body: 'College Admin, HOD, faculty, module admins and custom roles, each reaching only what it should.' },
  { title: 'Terminology', body: 'Your words — "drive", "section", "placement officer" — across every screen and email.' },
  { title: 'Notifications', body: 'In-app and email, per event, with everyone told exactly what changed.' },
  { title: 'Audit log', body: 'Who did what, when — on every record, in every module.' },
];

export const STEPS = [
  { n: '01', title: 'Onboard in three steps', body: 'College details, then the plan with its modules and features, then the admin’s login. Nothing goes live until you activate.' },
  { n: '02', title: 'Shape the college once', body: 'Degrees, departments, batches, sections, people and roles. Every module reads the same structure — no second copy of anyone.' },
  { n: '03', title: 'Switch modules on', body: 'Placement and Hall booking today, LMS, Leave, Events and Hostel next. Each admin sees only their own module.' },
];

export const ROLES = [
  { name: 'College Admin', sees: 'Everything', blurb: 'Runs the college: structure, people, roles and every module.' },
  { name: 'Placement Admin', sees: 'Placement only', blurb: 'Companies, drives, registrations, results and reports.' },
  { name: 'Hall Admin', sees: 'Hall booking only', blurb: 'Halls, approvals, teams and the schedule.' },
  { name: 'HOD & faculty', sees: 'Their department', blurb: 'Verify students, approve bookings, coordinate drives.' },
  { name: 'Students', sees: 'Their own journey', blurb: 'Register, apply, see results and offers.' },
];

export type Plan = { name: string; price: number; unit: string; tagline: string; extra?: string; includes: string[]; featured?: boolean };
export const PLANS: Plan[] = [
  { name: 'Starter', price: 60, unit: 'per student / year', tagline: 'Placement for a college getting started.', includes: ['Placement module', 'Common core: structure, people, roles', '30-day free trial', 'Up to 2,000 students'] },
  { name: 'Standard', price: 60, unit: 'per student / year', tagline: 'Placement and Hall booking — the most chosen plan.', extra: '+ ₹18,000 / year for Hall booking', includes: ['Placement + Hall booking', 'Common core: structure, people, roles', '30-day free trial', 'Up to 5,000 students', 'Priority support'], featured: true },
  { name: 'Premium', price: 180, unit: 'per student / year', tagline: 'Every module, every feature, no limits.', includes: ['All six modules', 'Every feature switched on', '30-day free trial', 'No student limit', 'Dedicated onboarding'] },
];
export const PLATFORM_FEE = '₹50,000 platform fee / year · GST extra';

export const STATS = [
  { value: 6, label: 'modules on one core', suffix: '' },
  { value: 3, label: 'steps to onboard a college', suffix: '' },
  { value: 30, label: 'day free trial on every plan', suffix: '-day' },
  { value: 1, label: 'login per person, every module', suffix: '' },
];

/** Illustrative — swap for real customer quotes. */
export const QUOTES = [
  { quote: 'Our placement season used to live in five spreadsheets and a WhatsApp group. Now every drive, every round and every offer is in one place — and the analytics write our report.', name: 'Dr. Meena K.', role: 'Professor & Head, CSE', org: 'RVS College' },
  { quote: 'Hall booking stopped being a phone call. Staff pick the sessions, the in-charge approves, and housekeeping sees their own duties. The hall is simply ready.', name: 'Mr. Senthil P.', role: 'Hall In-charge', org: 'RVS College' },
  { quote: 'We onboarded in an afternoon: college details, the plan, and the admin login. The structure we set up once is what every module uses.', name: 'Ms. Anitha J.', role: 'Placement Admin', org: 'RVS College' },
];

export const FAQS = [
  { q: 'Is Kalvi one system or several?', a: 'One. A common core — academic structure, people, roles, terminology, notifications and audit — that every module plugs into. Nobody is copied into a module; a person exists once.' },
  { q: 'Which modules are available today?', a: 'Placement and Hall booking are fully built. LMS, Leave, Events and Hostel are registered on the platform — their roles and permissions exist — and their screens ship next.' },
  { q: 'How does pricing work?', a: 'A platform fee of ₹50,000 a year covers the common core. Modules are priced per student (Placement ₹60, LMS ₹120), per person (Leave ₹30), per resident (Hostel ₹45) or flat (Hall booking ₹18,000, Events ₹25,000) a year. Plans bundle these; every plan starts with a 30-day free trial.' },
  { q: 'Can we switch off parts of a module?', a: 'Yes. Each module’s features — say, Placement reports or Hall booking approvals — can be switched off for your college, from onboarding or later. Off features disappear for everyone there.' },
  { q: 'Who can see what?', a: 'Roles decide. A College Admin sees everything; a Placement Admin only Placement; a Hall Admin only Hall booking; HODs and faculty their department. Students see their own journey.' },
  { q: 'Is our data separate from other colleges?', a: 'Every record carries your college’s id and the platform enforces that boundary on every request. Backups run nightly; the audit log records every change.' },
];

export const NAV_LINKS = [
  { label: 'Product', href: '#product' },
  { label: 'Modules', href: '#modules' },
  { label: 'How it works', href: '#how' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

export const DEMO_MAIL = 'mailto:hello@kalvi.app?subject=Kalvi%20demo';

/** Taglines the pages draw on. */
export const SLOGANS = {
  main: 'Your whole college. One calm system.',
  once: 'Set it up once. Run it all year.',
  core: 'One college. One core. Every module.',
  placement: 'From the first drive to the last offer.',
  hall: 'Book the hall. The team gets it ready.',
  less: 'Less chasing. More teaching.',
  made: 'Built in Tamil Nadu, for India’s colleges.',
};

/** Every landing-page variant — the picker, the floating switcher and the footer all list these. */
export const VARIANTS = [
  { slug: 'bloom', name: 'Bloom', kind: 'Aesthetic', fonts: 'Fraunces · Manrope', blurb: 'Warm and editorial: a serif headline that flows with colour, drifting light, a cube of modules and slogans that light up as you scroll.', swatch: 'linear-gradient(135deg, #fbf8f3 0%, #ffd9bf 35%, #dfd2ff 70%, #cdeee0 100%)', ink: '#17181b' },
  { slug: 'ledger', name: 'Ledger', kind: 'Professional', fonts: 'Manrope', blurb: 'Clean and credible: a sticky walkthrough, an exploded view of the core and its modules, a rising product screen, tables and trust.', swatch: 'linear-gradient(135deg, #ffffff 0%, #e8f1ee 60%, #1d5d52 100%)', ink: '#17181b' },
  { slug: 'orbit', name: 'Orbit', kind: 'Modern', fonts: 'Space Grotesk · JetBrains Mono', blurb: 'In the spirit of Linear and Vercel: glow and grid, a bento of tilting tiles, a turning globe and a 3D ring of modules.', swatch: 'linear-gradient(135deg, #0b0c10 0%, #1a1f3a 45%, #7c9cff 80%, #22d3ee 100%)', ink: '#ffffff' },
  { slug: 'prism', name: 'Prism', kind: 'Bold · neo-brutalist', fonts: 'Unbounded · DM Sans · Space Mono', blurb: 'Loud and fun: thick outlines, hard shadows, a spinning 3D cube, crossing tapes, stickers and cards that flip over.', swatch: 'linear-gradient(135deg, #ffd23f 0%, #ff5fa2 50%, #3a86ff 100%)', ink: '#111111' },
  { slug: 'nova', name: 'Nova', kind: '3D · immersive', fonts: 'Sora · Outfit', blurb: 'Deep space: a dotted globe with flights between colleges, a ring carousel of modules, an exploded core and a screen that rises.', swatch: 'radial-gradient(circle at 30% 30%, #6d5dfc 0%, #1b1446 45%, #05060f 100%)', ink: '#ffffff' },
  { slug: 'campus', name: 'Campus', kind: 'Playful · isometric', fonts: 'Bricolage Grotesque · DM Sans', blurb: 'Friendly and bright: an isometric campus whose buildings rise, a day on campus hour by hour, and role cards that flip.', swatch: 'linear-gradient(135deg, #f6f1ff 0%, #c9f2e3 45%, #ffe0b8 100%)', ink: '#1f1640' },
  { slug: 'monolith', name: 'Monolith', kind: 'Editorial · luxury', fonts: 'Instrument Serif · Inter Tight', blurb: 'Quiet and premium: enormous serif type, a floating 3D stack that leans to your cursor, and a pinned gallery that slides sideways.', swatch: 'linear-gradient(135deg, #0e0e0c 0%, #2a2925 55%, #f2efe8 100%)', ink: '#f2efe8' },
] as const;
