'use client';

import { useParams } from 'next/navigation';
import { ModulePeople } from '@/components/people/ModulePeople';
import { EmptyState } from '@/components/ui';
import { useMe } from '@/lib/session';

/** LMS → People (a module whose screens live elsewhere): who it's on for — students and staff are added here. */
export default function StubModulePeople() {
  const { module } = useParams<{ module: string }>();
  const { data: me } = useMe();
  const m = me?.modules.find((x) => x.key === module);
  if (module !== 'lms') return <EmptyState title="No People page here">This module doesn’t have a People page.</EmptyState>;
  return <ModulePeople module="lms" moduleName={m?.name ?? 'LMS'} tabs intro="Students and staff LMS is on for. Add someone here and LMS opens for them — nobody gets it until they’re added." />;
}
