'use client';

/**
 * Mock, on a page of its own — the same window Preview gets (lib/exam.ts → openMock), not a layer over the question
 * form. Every question read back as it was written: the wording, the choices with the right ones marked, the accepted
 * answers, the test cases and the explanation. Edit this question hands the question back to the course's window
 * (`tellMockEdit`) and closes this one.
 */
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Spinner } from '@/components/ui';
import { MockQuestions } from '@/components/lms/MockQuestions';
import { api } from '@/lib/api';
import { tellMockEdit } from '@/lib/exam';
import type { ActivityDetail } from '@/lib/lms';

export default function MockPage() {
  const { aid } = useParams<{ aid: string }>();
  // ?at= — read once, from the address itself (useSearchParams would need a Suspense boundary around the whole page).
  const [at] = useState(() => (typeof window === 'undefined' ? 0 : Number(new URLSearchParams(window.location.search).get('at')) || 0));
  const q = useQuery({ queryKey: ['lms', 'activity', aid], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${aid}`) });
  const close = () => window.close();

  if (q.isError)
    return (
      <main className="flex h-[var(--app-h)] flex-col items-center justify-center gap-2 bg-sheet px-6 text-center">
        <h1 className="text-16 font-semibold text-ink">This can’t be opened</h1>
        <p className="text-13 text-ink-3">{(q.error as Error).message}</p>
      </main>
    );
  if (!q.data)
    return (
      <main role="status" className="flex h-[var(--app-h)] items-center justify-center gap-2 bg-sheet text-13 text-ink-3">
        <Spinner size={18} /> Opening…
      </main>
    );
  return (
    <MockQuestions
      d={q.data}
      startAt={at}
      onEdit={(x) => (tellMockEdit(aid, x.id), close())}
      onClose={close}
    />
  );
}
