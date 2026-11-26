import type { Metadata } from 'next';
import { SignedOutGuard } from '@/components/auth/SignedOutGuard';

export const metadata: Metadata = { title: 'Answering' };

/**
 * An exercise's own window (lib/exam.ts): nothing of the app around it — no sidebar, no search, no links away. Signed
 * out in another tab: it saves, then closes; the session gone: it leaves for the sign-in page (SignedOutGuard).
 */
export default function ExamLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <SignedOutGuard />
    </>
  );
}
