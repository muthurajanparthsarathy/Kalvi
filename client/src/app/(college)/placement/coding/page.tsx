'use client';

import { Suspense } from 'react';
import { CodingPlatforms } from '@/components/placement/platforms/CodingPlatforms';

/** Placement → Coding platforms: the students' coding profiles alone, as a dashboard and a report. */
export default function PlacementCodingPage() {
  return (
    <Suspense>
      <CodingPlatforms />
    </Suspense>
  );
}
