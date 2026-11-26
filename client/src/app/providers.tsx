'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmProvider } from '@/components/ui/Confirm';
import { ToastProvider } from '@/components/ui/Toast';
import { ApiError } from '@/lib/api';
import { useTrackPages } from '@/lib/back';

export function Providers({ children }: { children: React.ReactNode }) {
  // Counts the pages moved between, so a Back link knows whether there is one of ours behind this one (lib/back.ts).
  useTrackPages();
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // The server busy (503 — its database had no connection free): tried for about a minute, 1 s, 2 s, 4 s … apart.
            retry: (count, err) => (err instanceof ApiError && err.status === 503 ? count < 6 : !(err instanceof ApiError && err.status < 500) && count < 2),
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
