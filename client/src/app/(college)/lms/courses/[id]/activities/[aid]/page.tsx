'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ActivityPage } from '@/components/lms/ActivityPage';

/** One We Do / You Do activity: questions and submissions (staff), answer and results (students). */
export default function LmsActivityPage() {
  const { id, aid } = useParams<{ id: string; aid: string }>();
  return (
    <Suspense>
      <ActivityPage courseId={id} id={aid} />
    </Suspense>
  );
}
