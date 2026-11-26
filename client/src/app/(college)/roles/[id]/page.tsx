'use client';

/** Settings → Roles & access → a role: its details, modules & access and people on one form. */
import { useParams } from 'next/navigation';
import { RoleForm } from '@/components/settings/RoleForm';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <RoleForm key={id} roleId={id} />;
}
