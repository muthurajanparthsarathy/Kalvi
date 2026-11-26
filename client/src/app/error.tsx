'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="flex min-h-[calc(60*var(--vh))] items-center justify-center p-8">
      <ErrorState title="Something went wrong" message="The page hit an unexpected error. Try again — if it keeps happening, tell your administrator." onRetry={reset} />
    </div>
  );
}
