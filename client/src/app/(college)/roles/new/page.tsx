'use client';

/** Settings → Roles & access → New role. ?from=<role id> starts with that role's access (Roles → ⋯ → New role with this access). */
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { RoleForm } from '@/components/settings/RoleForm';

function NewRole() {
  const params = useSearchParams();
  return <RoleForm copyFrom={params.get('from') ?? undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <NewRole />
    </Suspense>
  );
}
