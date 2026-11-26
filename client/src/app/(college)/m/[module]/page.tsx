'use client';

import { useParams } from 'next/navigation';
import { EmptyState, ModuleGlyph } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { useMe } from '@/lib/session';

/** Registered-but-not-built modules (LMS, Leave, Events, Hall booking, Hostel). */
export default function StubModule() {
  const { module } = useParams<{ module: string }>();
  const { data: me } = useMe();
  const m = me?.modules.find((x) => x.key === module);
  return (
    <>
      <PageBar crumbs={[m?.name ?? 'Module', 'Overview']} />
      <div className="flex flex-col items-center gap-4 p-10">
        {m && <ModuleGlyph color={m.color} icon={m.icon} size={36} />}
        <EmptyState title={m ? `${m.name} is enabled — screens are on the way` : 'Module not available'}>
          {m
            ? `${m.name} is registered on the platform: its permissions, roles, widgets and settings are live, and people keep one account across every module. The workspace screens ship in a later release.`
            : 'This module isn’t enabled for your college, or your role doesn’t include it.'}
        </EmptyState>
      </div>
    </>
  );
}
