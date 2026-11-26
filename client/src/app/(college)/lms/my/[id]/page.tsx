'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { CourseSectionPage } from '@/components/lms/CourseSections';

/** My courses → a course: it opens straight in its Resources (the outline, I Do / We Do / You Do), at /lms/my/<id>. */
export default function MyCoursePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <CourseSectionPage id={id} section="resources" base="/lms/my" />
    </Suspense>
  );
}
