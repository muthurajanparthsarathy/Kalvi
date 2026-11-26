'use client';

import { useSignedOutGuard } from '@/lib/signedOut';

/**
 * A window of the app: signed out in another tab, it closes (or goes to the sign-in page). `checkOnShow`: also asks the
 * server whenever it comes back into view (an exercise's own window, which has no other way to find out).
 */
export function SignedOutGuard({ checkOnShow = true }: { checkOnShow?: boolean }) {
  useSignedOutGuard({ checkOnShow });
  return null;
}
