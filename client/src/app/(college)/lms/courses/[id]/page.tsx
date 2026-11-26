'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { CourseView } from '@/components/lms/CourseView';

/** One course's home: its header and its actions as cards, each opening its own page ([section]). */
export default function LmsCoursePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <CourseView id={id} />
    </Suspense>
  );
}
