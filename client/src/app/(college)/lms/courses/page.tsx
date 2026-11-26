'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { Courses } from '@/components/lms/Courses';

/** LMS → Courses: every course in reach, and New course. */
export default function LmsCoursesPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <Courses />
    </Suspense>
  );
}
