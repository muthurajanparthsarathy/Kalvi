'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { LmsReports } from '@/components/lms/Reports';

/** LMS → Reports: the college's courses read across — courses, enrolment, marks and a consolidated line per student. */
export default function LmsReportsPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <LmsReports />
    </Suspense>
  );
}
