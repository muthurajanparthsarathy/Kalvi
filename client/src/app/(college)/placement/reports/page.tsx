'use client';

import { Suspense } from 'react';
import { ReportsPage } from '@/components/placement/reports/ReportsPage';

export default function PlacementReportsPage() {
  return (
    <Suspense>
      <ReportsPage />
    </Suspense>
  );
}
