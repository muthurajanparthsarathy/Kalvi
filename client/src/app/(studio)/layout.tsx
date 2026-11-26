import type { Metadata } from 'next';
import { SignedOutGuard } from '@/components/auth/SignedOutGuard';

export const metadata: Metadata = { title: 'Animation studio' };

/**
 * The animation studio's own full workspace (components/studio): no college shell around it — the editor needs the whole
 * window — with Back to course in its own top bar. Sign-in is checked as everywhere (middleware, then the API).
 */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {/* Signed out in another tab: this one closes too. */}
      <SignedOutGuard checkOnShow={false} />
    </>
  );
}
