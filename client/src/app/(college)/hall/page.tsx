'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { BookHall } from '@/components/hall/BookHall';

/** Hall booking → Book a hall (movie-ticket style: a day, a hall, its free slots). */
export default function HallPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={10} />}>
      <BookHall />
    </Suspense>
  );
}
