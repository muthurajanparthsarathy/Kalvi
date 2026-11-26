'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui';

/** Errors inside the platform shell keep the navigation usable. */
export default function PlatformError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <ErrorState title="This page hit a problem" message="Your data is safe. Try again — if it keeps happening, tell your administrator what you were doing." onRetry={reset} />
    </div>
  );
}
