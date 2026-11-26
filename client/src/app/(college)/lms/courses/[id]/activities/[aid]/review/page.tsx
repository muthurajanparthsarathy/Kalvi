'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ReviewConsole } from '@/components/lms/ReviewConsole';

/** The review console: a teacher marks each student's hand-in of one exercise, question by question. */
export default function LmsActivityReviewPage() {
  const { id, aid } = useParams<{ id: string; aid: string }>();
  return (
    <Suspense>
      <ReviewConsole courseId={id} activityId={aid} />
    </Suspense>
  );
}
