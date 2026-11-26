import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui';
import { PageBar } from './PageBar';

/** Temporary screen for routes delivered in a later phase — keeps navigation honest. */
export function Placeholder({ crumbs, title, children, platform }: { crumbs: string[]; title: string; children?: ReactNode; platform?: boolean }) {
  return (
    <>
      <PageBar crumbs={crumbs} platform={platform} />
      <div className="p-8">
        <EmptyState title={title}>{children}</EmptyState>
      </div>
    </>
  );
}
