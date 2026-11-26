import type { Metadata, Viewport } from 'next';
import { KalviLanding } from '@/components/marketing/KalviLanding';

export const metadata: Metadata = {
  title: { absolute: 'Kalvi — A connected campus. A world of possibilities.' },
  description: 'Bring learning, coding, placements and hall booking together. Discover Kalvi, the connected platform built around your college.',
  icons: { icon: '/kalvi-mark.svg' },
};

export const viewport: Viewport = { themeColor: '#090a0e', width: 'device-width', initialScale: 1 };

export default function Index() {
  return <KalviLanding />;
}
