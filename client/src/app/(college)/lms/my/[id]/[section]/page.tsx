'use client';

import { notFound, useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { SECTIONS, type CourseSection } from '@/components/lms/CourseHub';
import { CourseSectionPage } from '@/components/lms/CourseSections';

/** My courses → a course → another of its pages (All actions), still under My courses. */
export default function MyCourseSectionPage() {
  const { id, section } = useParams<{ id: string; section: string }>();
  if (!(SECTIONS as readonly string[]).includes(section)) notFound();
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <CourseSectionPage id={id} section={section as CourseSection} base="/lms/my" />
    </Suspense>
  );
}
