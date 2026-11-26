import { ButtonLink, EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="flex min-h-[var(--app-h)] items-center justify-center bg-shell p-8">
      <div className="rounded-14 border border-card bg-white px-10">
        <EmptyState title="This page doesn’t exist" actions={<ButtonLink href="/" variant="primary">Go home</ButtonLink>}>
          The link may be old, or the page moved. Use ⌘K to jump anywhere.
        </EmptyState>
      </div>
    </div>
  );
}
