'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { StudioHome } from '@/components/studio/StudioHome';

/** Create Animation — a course's animation studio: create manually, generate automatically, or reopen a project. */
export default function StudioCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  return (
    <Suspense fallback={<SkeletonLines rows={8} />}>
      <StudioHome courseId={courseId} />
    </Suspense>
  );
}
