'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui';
import { api } from '@/lib/api';
import type { Doc } from '@/lib/placementHub';

export const HUB_KEY = ['placement', 'me', 'profile'] as const;

/** Open a document in a new tab via a short-lived signed link. The tab opens on click so pop-up blockers allow it. */
export function useViewDoc() {
  const toast = useToast();
  return useCallback(
    async (d: Pick<Doc, 'id'>) => {
      const w = window.open('about:blank', '_blank');
      if (w) w.opener = null;
      try {
        const r = await api.get<{ url: string }>(`/placement/documents/${d.id}`);
        if (w) w.location.href = r.url;
        else window.location.assign(r.url);
      } catch (e) {
        w?.close();
        toast({ message: (e as Error).message, tone: 'error' });
      }
    },
    [toast],
  );
}
