'use client';

/** The student list now lives on Registrations ("Student-wise list" — the same table). Old links land there with their filters. */
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { SkeletonLines } from '@/components/ui';

const STAGE: Record<string, string> = { registered: 'registered', not_registered: 'notRegistered', verified: 'verified', not_verified: 'notVerified', confirmed: 'confirmed', not_confirmed: 'notConfirmed' };
const FILTER: Record<string, string> = { batchId: 'batch', degreeId: 'degree', departmentId: 'department', sectionId: 'section' };

function Redirect() {
  const params = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    const q = new URLSearchParams({ view: 'students' });
    for (const [from, to] of Object.entries(FILTER)) {
      const v = params.get(from);
      if (v) q.set(to, v);
    }
    const stage = STAGE[params.get('stage') ?? ''];
    if (stage) q.set('stage', stage);
    router.replace(`/placement/registrations?${q.toString()}`);
  }, [params, router]);
  return <SkeletonLines rows={8} className="p-8" />;
}

export default function StudentsPage() {
  return (
    <Suspense>
      <Redirect />
    </Suspense>
  );
}
