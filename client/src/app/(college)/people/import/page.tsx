'use client';

import { Suspense } from 'react';
import { BulkUpload } from './BulkUpload';

/** People → Students / Staff → Bulk upload (?group=staff for staff). */
export default function Page() {
  return (
    <Suspense>
      <BulkUpload />
    </Suspense>
  );
}
