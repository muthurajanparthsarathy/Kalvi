'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { MyBookings } from '@/components/hall/MyBookings';

export default function HallBookingsPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={8} />}>
      <MyBookings />
    </Suspense>
  );
}
