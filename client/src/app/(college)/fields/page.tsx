'use client';

/** Settings → Dynamic fields (the lists themselves: components/settings/DynamicFields). */
import { Suspense } from 'react';
import { Fields } from '@/components/settings/DynamicFields';

export default function Page() {
  return (
    <Suspense>
      <Fields />
    </Suspense>
  );
}
