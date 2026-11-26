import type { Metadata } from 'next';
import { Bricolage_Grotesque, DM_Sans, Fraunces, Instrument_Serif, Inter_Tight, JetBrains_Mono, Manrope, Outfit, Sora, Space_Grotesk, Space_Mono, Unbounded } from 'next/font/google';
import '@/components/landing/landing.css';

// The landing pages' type: an editorial serif (Bloom), a crisp sans (Ledger), a geometric sans and a mono (Orbit),
// a chunky display with a mono (Prism), a soft geometric pair (Nova), a friendly grotesque (Campus) and a fine serif
// with a tight sans (Monolith). Only the first four preload; the rest load on the page that uses them.
const fraunces = Fraunces({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-fraunces', display: 'swap' });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const grotesk = Space_Grotesk({ subsets: ['latin'], variable: '--font-grotesk', display: 'swap' });
const jet = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jet', display: 'swap' });
const unbounded = Unbounded({ subsets: ['latin'], variable: '--font-unbounded', display: 'swap', preload: false });
const dmsans = DM_Sans({ subsets: ['latin'], variable: '--font-dmsans', display: 'swap', preload: false });
const spacemono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-spacemono', display: 'swap', preload: false });
const sora = Sora({ subsets: ['latin'], variable: '--font-sora', display: 'swap', preload: false });
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap', preload: false });
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-bricolage', display: 'swap', preload: false });
const iserif = Instrument_Serif({ subsets: ['latin'], weight: '400', style: ['normal', 'italic'], variable: '--font-iserif', display: 'swap', preload: false });
const intertight = Inter_Tight({ subsets: ['latin'], variable: '--font-intertight', display: 'swap', preload: false });

const FONTS = [fraunces, manrope, grotesk, jet, unbounded, dmsans, spacemono, sora, outfit, bricolage, iserif, intertight].map((f) => f.variable).join(' ');

export const metadata: Metadata = {
  title: 'Kalvi — one platform for the whole college',
  description: 'Placement, hall booking, LMS and more on one common core: structure, people and roles set once, read by every module.',
};

export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${FONTS} l-root`}>{children}</div>;
}
