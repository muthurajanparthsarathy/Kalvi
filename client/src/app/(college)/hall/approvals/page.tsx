'use client';

import { Suspense } from 'react';
import { SkeletonLines } from '@/components/ui';
import { Approvals } from '@/components/hall/Lists';

export default function HallApprovalsPage() {
  return (
    <Suspense fallback={<SkeletonLines rows={8} />}>
      <Approvals />
    </Suspense>
  );
}
