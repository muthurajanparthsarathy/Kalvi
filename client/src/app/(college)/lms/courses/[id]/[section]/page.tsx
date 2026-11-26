'use client';

import { notFound, useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { SECTIONS, type CourseSection } from '@/components/lms/CourseHub';
import { CourseSectionPage } from '@/components/lms/CourseSections';

/** One of a course's sections as its own page: details, structure, calendar, resources, exercises, enrolment, grades, reports, feedback. */
export default function LmsCourseSectionPage() {
  const { id, section } = useParams<{ id: string; section: string }>();
  if (!(SECTIONS as readonly string[]).includes(section)) notFound();
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <CourseSectionPage id={id} section={section as CourseSection} />
    </Suspense>
  );
}
